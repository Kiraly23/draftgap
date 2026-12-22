import { describe, expect, it } from "bun:test";
import {
    kill,
    puuidOf,
    rift,
    RiftOptions,
} from "../focus/lcu-fixtures.test-util";
import { LcuTimelineEvent } from "../focus/lcu-games";
import { buildGameReview, ReviewFlagKind } from "./game-review";

/*
 * The rift fixture: ids 1-5 blue (100), 6-10 red (200), in top, jungle,
 * middle, ADC, support order. You are 4, blue's ADC; your duo is 2, your
 * jungler. Their jungler is 7.
 */
const ME = puuidOf(4);
const DUO = puuidOf(2);

const monster = (
    seconds: number,
    monsterType: string,
    killerId = 7,
): LcuTimelineEvent => ({
    type: "ELITE_MONSTER_KILL",
    timestamp: seconds * 1000,
    killerId,
    monsterType,
});

/** Experience for a level: 5 is 1720, 6 is 2400, 7 is 3180. */
const XP: Record<number, number> = { 4: 1140, 5: 1720, 6: 2400, 7: 3180 };

function signals(kind: ReviewFlagKind, options: RiftOptions = {}) {
    const { game, timeline } = rift(options);
    const r = buildGameReview(game, timeline, ME, DUO)!;
    return r.flags.filter((f) => f.kind === kind);
}

describe("objective level gaps", () => {
    const levels =
        (ours: number, theirs: number, from = 0) =>
        (id: number, minute: number) =>
            minute < from
                ? {}
                : id === 2
                  ? { xp: XP[ours] }
                  : id === 7
                    ? { xp: XP[theirs] }
                    : {};

    it("flags your jungler short of 6 against theirs at 6", () => {
        const flags = signals("objective-level-gap", {
            events: [monster(510, "DRAGON")],
            stats: levels(5, 6),
        });
        expect(flags).toHaveLength(1);
        expect(flags[0]).toMatchObject({
            at: 510,
            lost: "DRAGON",
            levels: [5, 6],
            severity: 1,
            mine: false,
        });
    });

    it("reads the levels before the objective, never the one it gives", () => {
        // The minute-9 record already shows yours at 7: the dragon gave it
        const flags = signals("objective-level-gap", {
            events: [monster(540, "DRAGON")],
            stats: (id, minute) =>
                minute >= 9 && id === 2
                    ? { xp: XP[7] }
                    : levels(5, 6)(id, minute),
        });
        expect(flags.map((f) => f.levels)).toEqual([[5, 6]]);
    });

    it("says nothing when yours is level or ahead", () => {
        expect(
            signals("objective-level-gap", {
                events: [monster(510, "DRAGON")],
                stats: levels(7, 6),
            }),
        ).toHaveLength(0);
        expect(
            signals("objective-level-gap", {
                events: [monster(510, "DRAGON")],
                stats: levels(6, 7),
            }),
        ).toHaveLength(0);
    });

    it("counts two levels behind past 6", () => {
        const flags = signals("objective-level-gap", {
            events: [monster(510, "BARON_NASHOR")],
            stats: (id) =>
                id === 2 ? { xp: 6120 } : id === 7 ? { xp: 8580 } : {},
        });
        expect(flags.map((f) => f.levels)).toEqual([[10, 12]]);
    });

    it("tells the grubs once, not once per grub", () => {
        const flags = signals("objective-level-gap", {
            events: [
                monster(370, "HORDE"),
                monster(380, "HORDE"),
                monster(395, "HORDE"),
            ],
            stats: levels(4, 6),
        });
        expect(flags).toHaveLength(1);
    });

    it("leaves out what is not a jungle objective", () => {
        expect(
            signals("objective-level-gap", {
                events: [monster(510, "SCUTTLE_CRAB")],
                stats: levels(4, 6),
            }),
        ).toHaveLength(0);
    });
});

describe("jungler away from the team", () => {
    const FAR = { x: 11000, y: 11000 };
    /** By default your jungler stands next to the mid laner. */
    const NEAR = { x: 7000, y: 7000 };
    const away = (minutes: number[]) => (id: number, minute: number) =>
        id !== 2 ? undefined : minutes.includes(minute) ? FAR : NEAR;

    it("tells a stretch of records away once, with its length", () => {
        const flags = signals("jungle-away", {
            minutes: 32,
            position: away([26, 27, 28]),
        });
        expect(flags).toEqual([
            expect.objectContaining({ at: 1560, amount: 3, severity: 1 }),
        ]);
    });

    it("needs two records in a row: one is a back or a ward", () => {
        expect(
            signals("jungle-away", { minutes: 32, position: away([26, 29]) }),
        ).toHaveLength(0);
    });

    it("waits for 25 minutes", () => {
        expect(
            signals("jungle-away", {
                minutes: 32,
                position: away([20, 21, 22]),
            }),
        ).toHaveLength(0);
    });

    it("does not count a record where the jungler is dead", () => {
        expect(
            signals("jungle-away", {
                minutes: 32,
                position: away([26, 27]),
                events: [kill(1555, 7, 2)],
            }),
        ).toHaveLength(0);
    });

    it("is not away in its own base", () => {
        expect(
            signals("jungle-away", {
                minutes: 32,
                position: (id, minute) =>
                    id === 2 && minute >= 26 ? { x: 1500, y: 1500 } : undefined,
            }),
        ).toHaveLength(0);
    });

    it("abstains when the teammates' positions are missing", () => {
        expect(
            signals("jungle-away", {
                minutes: 32,
                position: (id, minute) =>
                    minute >= 26 && id !== 2 && id <= 5
                        ? null
                        : away([26, 27, 28])(id, minute),
            }),
        ).toHaveLength(0);
    });
});

describe("deaths alone", () => {
    const at = (e: LcuTimelineEvent, x: number, y: number) => ({
        ...e,
        position: { x, y },
    });
    /** Your support walks to mid at 20:00, leaving you alone bot. */
    const supportMid = (id: number, minute: number) =>
        id === 5 && minute === 20 ? { x: 7500, y: 7500 } : undefined;

    it("flags your death with no teammate near, by a fresh record", () => {
        const flags = signals("death-alone", {
            minutes: 25,
            position: supportMid,
            events: [at(kill(1205, 9, 4), 13000, 1500)],
        });
        expect(flags).toEqual([
            expect.objectContaining({ at: 1205, mine: true, severity: 1 }),
        ]);
    });

    it("says nothing with your support next to you", () => {
        expect(
            signals("death-alone", {
                minutes: 25,
                events: [at(kill(1205, 9, 4), 13000, 1500)],
            }),
        ).toHaveLength(0);
    });

    it("says nothing on a record older than ten seconds", () => {
        expect(
            signals("death-alone", {
                minutes: 25,
                position: supportMid,
                events: [at(kill(1230, 9, 4), 13000, 1500)],
            }),
        ).toHaveLength(0);
    });

    it("needs the kill's own position", () => {
        expect(
            signals("death-alone", {
                minutes: 25,
                position: supportMid,
                events: [kill(1205, 9, 4)],
            }),
        ).toHaveLength(0);
    });
});

describe("review signals", () => {
    it("are none in a remake", () => {
        const { game, timeline } = rift({
            minutes: 3,
            duration: 200,
            events: [monster(150, "DRAGON")],
            stats: (id) =>
                id === 2 ? { xp: 0 } : id === 7 ? { xp: 9999 } : {},
        });
        const r = buildGameReview(game, timeline, ME, DUO)!;
        expect(r.flags.filter((f) => f.severity === 1)).toHaveLength(0);
    });

    it("survive a timeline with no frames", () => {
        const { game } = rift();
        const r = buildGameReview(game, { frames: [] }, ME, DUO)!;
        expect(r.flags).toEqual([]);
    });
});
