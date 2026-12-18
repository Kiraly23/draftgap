import { describe, expect, it } from "bun:test";
import {
    DuoGameAnalysis,
    GAME_ANALYSIS_VERSION,
    LANE_END_SECONDS,
    LANE_LEAD,
    PlayerRead,
} from "./game-analysis";
import {
    avoidedSide,
    duoTrends,
    focusTrend,
    MIN_TREND_GAMES,
    Trend,
} from "./trends";

const read = (over: Partial<PlayerRead> = {}): PlayerRead => ({
    championKey: "1",
    kills: 0,
    deaths: 0,
    assists: 0,
    cs: 0,
    csPerMinute: 0,
    killParticipation: 0,
    damageShare: 0,
    goldShare: 0,
    visionPerMinute: 0,
    controlWards: 0,
    deathReads: [],
    ...over,
});

const game = (
    win: boolean,
    over: Omit<Partial<DuoGameAnalysis>, "me" | "partner"> & {
        me?: Partial<PlayerRead>;
        partner?: Partial<PlayerRead>;
    } = {},
): DuoGameAnalysis => ({
    version: GAME_ANALYSIS_VERSION,
    duration: 1800,
    win,
    killsTogether: 0,
    gankKills: 0,
    gankedKills: 0,
    objectives: {
        dragons: { ours: 0, theirs: 0 },
        grubs: { ours: 0, theirs: 0 },
        heralds: { ours: 0, theirs: 0 },
        barons: { ours: 0, theirs: 0 },
        towers: { ours: 0, theirs: 0 },
    },
    goldDiff: [],
    moments: [],
    teamDeaths: [],
    ...over,
    me: read(over.me),
    partner: read(over.partner),
});

const lane = (gold: number) => ({ at15: { gold, cs: 0, xp: 0 } });
const deaths = (count: number, at = 300) =>
    Array.from({ length: count }, () => ({
        at,
        by: [],
        gank: false,
        traded: false,
    }));
const trendOf = (trends: Trend[], key: Trend["key"]) =>
    trends.find((t) => t.key === key);

describe("duoTrends", () => {
    it("waits for enough games", () => {
        const few = Array.from({ length: MIN_TREND_GAMES - 1 }, (_, i) =>
            game(i % 2 === 0, { me: lane(LANE_LEAD) }),
        );
        expect(duoTrends(few)).toEqual([]);
    });

    it("splits the record by whether the lane was won", () => {
        const trends = duoTrends([
            game(true, { me: lane(LANE_LEAD) }),
            game(true, { me: lane(800) }),
            game(false, { me: lane(1200) }),
            game(false, { me: lane(LANE_LEAD - 1) }),
            game(false, { me: lane(-900) }),
            // No figures: on neither side
            game(true),
        ]);

        const t = trendOf(trends, "lane")!;
        expect(t.with).toEqual({ wins: 2, games: 3 });
        expect(t.without).toEqual({ wins: 0, games: 2 });
        // (2 + 1) / (3 + 2) against (0 + 1) / (2 + 2)
        expect(t.gain).toBeCloseTo(0.6 - 0.25, 5);
        // The side to avoid came up in 2 of the 5 games read
        expect(t.impact).toBeCloseTo((0.6 - 0.25) * (2 / 5), 5);
    });

    it("counts deaths in the lane phase only, for either player", () => {
        const late = LANE_END_SECONDS + 60;
        const trends = duoTrends([
            game(false, { me: { deathReads: deaths(2) } }),
            game(false, { partner: { deathReads: deaths(3) } }),
            game(true, { me: { deathReads: deaths(4, late) } }),
            game(true, { me: { deathReads: deaths(1) } }),
            game(true, { me: { deathReads: deaths(2) } }),
        ]);

        expect(trendOf(trends, "earlyDeaths")!.with).toEqual({
            wins: 1,
            games: 2,
        });
        expect(trendOf(trends, "partnerDeaths")).toBeUndefined();
    });

    it("leaves out a habit seen in a single game", () => {
        const trends = duoTrends([
            game(true, { me: { controlWards: 3 } }),
            ...Array.from({ length: 6 }, (_, i) => game(i % 2 === 0)),
        ]);
        expect(trendOf(trends, "controlWards")).toBeUndefined();
    });

    it("puts first what would win the most games", () => {
        const games = [
            // Ganked in 4 games, all lost; the dragons split evenly
            ...Array.from({ length: 4 }, (_, i) =>
                game(false, {
                    gankedKills: 1,
                    objectives: {
                        ...game(false).objectives,
                        dragons: { ours: i % 2 ? 2 : 0, theirs: 1 },
                    },
                }),
            ),
            ...Array.from({ length: 4 }, (_, i) =>
                game(true, {
                    objectives: {
                        ...game(true).objectives,
                        dragons: { ours: i % 2 ? 2 : 0, theirs: 1 },
                    },
                }),
            ),
        ];

        const trends = duoTrends(games);
        expect(trends[0].key).toBe("ganked");
        expect(trendOf(trends, "dragons")!.gain).toBeCloseTo(0, 5);
    });
});

describe("focusTrend", () => {
    it("picks the strongest habit seen often enough", () => {
        const trends = duoTrends([
            ...Array.from({ length: 3 }, () =>
                game(false, { me: { deathReads: deaths(2) } }),
            ),
            ...Array.from({ length: 3 }, () => game(true)),
        ]);

        const focus = focusTrend(trends)!;
        expect(focus.key).toBe("earlyDeaths");
        expect(avoidedSide(focus)).toEqual({ wins: 0, games: 3 });
    });

    it("has nothing to say when no habit makes a difference", () => {
        const trends = duoTrends(
            Array.from({ length: 8 }, (_, i) =>
                game(i % 2 === 0, {
                    me: { deathReads: deaths(i % 4 < 2 ? 2 : 0) },
                }),
            ),
        );
        expect(focusTrend(trends)).toBeUndefined();
    });
});
