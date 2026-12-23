/// <reference types="bun" />
import { afterAll, beforeAll, beforeEach, describe, expect, it, setSystemTime } from "bun:test";
import "../test/solidClient";
import { defaultChampionRoleData } from "@draftgap/core/src/models/dataset/ChampionRoleData";
import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import { Role, ROLES } from "@draftgap/core/src/models/Role";
import type { HistoryGame } from "@draftgap/core/src/draft/personal-history";
import { getSuggestions } from "@draftgap/core/src/draft/suggestions";
import { adviseMe, personalInputs } from "@draftgap/core/src/draft/advice";
import { planPool } from "@draftgap/core/src/focus/pool-plan";
import { getPriorGames, resolvePublishedPriorGames } from "@draftgap/core/src/risk/risk-level";

// What a game weighs depends on its age
beforeAll(() => void setSystemTime(new Date("2026-12-20")));
afterAll(() => void setSystemTime());

const disk = new Map<string, string>();
beforeEach(() => {
    disk.clear();
    Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: {
            getItem: (key: string) => disk.get(key) ?? null,
            setItem: (key: string, value: string) => void disk.set(key, value),
        },
    });
});

const { createRoot } = await import("solid-js");
const { createUserContext } = await import("./userState");
const { createPersonalContext } = await import("./PersonalContext");
const { createFocusLog } = await import("../utils/focusLog");
const { championsPlayed } = await import("../utils/championsPlayed");
const { ownDuo } = await import("../utils/ownDuo");

const champion = (key: string, winrate: number, main: Role = Role.Bottom) => ({
    key, id: key, name: key, i18n: {},
    statsByRole: Object.fromEntries(ROLES.map((role) => {
        const games = role === main ? 20000 : 0;
        return [role, { ...defaultChampionRoleData(), games, wins: games * winrate }];
    })),
});
const dataset = {
    championData: Object.fromEntries(
        [["1", 0.52], ["2", 0.515], ["3", 0.51], ["4", 0.505], ["5", 0.5]]
            .map(([key, winrate]) => [key, champion(key as string, winrate as number)])
            .concat([["8", champion("8", 0.5, Role.Support)]]),
    ),
} as unknown as Dataset;
const data = { dataset: () => dataset, dataset30Days: () => dataset } as any;

/** A's hundred games, nine won out of ten, on a champion B never played. */
const hundred = Array.from({ length: 100 }, (_, i): HistoryGame => ({
    gameId: i + 1, championKey: "5", role: Role.Bottom, roleRead: true, tries: 1,
    playedAt: Date.UTC(2026, 11, 20) - i * 3600_000, queueId: 420, win: i % 10 > 0,
}));
const focusGame = (g: HistoryGame) =>
    ({ gameId: g.gameId, championKey: g.championKey, role: g.role, win: g.win, playedAt: g.playedAt }) as any;
const duoOfA = {
    setup: () => ({ me: { puuid: "A", name: "" }, myRole: Role.Bottom, partnerRole: Role.Jungle }) as any,
    allGames: () => hundred.map((g) => ({ gameId: g.gameId, me: { championKey: "5" }, partner: { championKey: "9" } })) as any,
    games: () => [],
    analyses: () => ({}),
};

/** The app, from what is on the disk. */
const start = () =>
    createRoot((quit) => {
        const user = createUserContext();
        const personal = createPersonalContext(user, data);
        const focus = createFocusLog(user.account, personal.history);
        const duo = ownDuo(duoOfA, user.account);
        /** All that advice is made from, and what comes out of it. */
        const seen = () => {
            const known = championsPlayed(Role.Bottom, focus.gameLog(), personal.history(), duo);
            const priors = getPriorGames("medium", resolvePublishedPriorGames(undefined));
            return {
                known: Object.keys(known),
                recommended: planPool({ patch: dataset, month: dataset, priors }, Role.Bottom, {
                    size: 3, known, pickrateHalf: 0,
                    keep: personal.wishes()[Role.Bottom]?.keep ?? [],
                    exclude: personal.wishes()[Role.Bottom]?.exclude ?? [],
                }),
                draft: getSuggestions(dataset, dataset, new Map(), new Map(), {
                    ignoreChampionWinrates: false, riskLevel: "medium", minGames: 0,
                    weights: user.config.weights, personalStats: personal.stats(), playerRole: Role.Bottom,
                } as any).map((s) => [s.championKey, s.draftResult.totalRating]),
                practice: personal.stats()!.practice,
                edges: personal.stats()!.edges,
                advisable: personal.knows(Role.Bottom),
                pool: personal.poolIn(Role.Bottom)?.name,
                favourites: [...user.favouritePicks()],
                focus: user.config.focus?.championKey,
                focusHistory: Object.keys(user.config.focusHistory ?? {}),
            };
        };
        return { quit, user, personal, focus, seen };
    });

function playAsA(app: ReturnType<typeof start>) {
    app.user.setAccount("A");
    app.personal.updateHistory("A", (h) => ({ ...h, games: hundred, mastery: { 5: 300_000 } }));
    app.focus.updateLog(() => ({ 1: focusGame(hundred[0]) }));
    app.personal.createPool(Role.Bottom, "Pool de A", ["5"]);
    app.personal.changeWishes(() => ({ [Role.Bottom]: { size: 3, keep: ["5"], exclude: ["1"] } }));
    app.user.setFavourite("5", Role.Bottom, true);
    app.user.setConfig("focus", { championKey: "5", role: Role.Bottom, startedAt: 1, targetGames: 65 });
    app.user.setConfig("focusHistory", { "5:3": { championKey: "5", role: Role.Bottom, startedAt: 1, targetGames: 65 } });
}
/** What someone whom the app never saw gets. */
function newcomer() {
    const kept = new Map(disk);
    disk.clear();
    const app = start();
    app.user.setAccount("B");
    const seen = app.seen();
    app.quit();
    disk.clear();
    for (const [key, value] of kept) disk.set(key, value);
    return seen;
}

describe("two accounts on one computer", () => {
    it("gives B nothing of A, and A all of it back, restarts included", () => {
        const fresh = newcomer();
        let app = start();
        playAsA(app);
        const asA = app.seen();
        expect(asA.known).toContain("5");
        expect(asA.practice["5:3"]).toBe(300_000);
        expect(asA.edges["5:3"].games).toBe(100);
        expect(asA).toMatchObject({ pool: "Pool de A", favourites: ["5:3"], focus: "5" });
        expect(asA.recommended).not.toEqual(fresh.recommended);
        expect(asA.draft).not.toEqual(fresh.draft);

        app.user.setAccount("B");
        expect(app.seen()).toEqual(fresh);
        // A sync of A that ends late changes nothing for B
        app.personal.updateHistory("A", (h) => ({ ...h, games: hundred }));
        app.focus.updateLog(() => ({ 1: focusGame(hundred[0]) }), "A");
        expect(app.seen()).toEqual(fresh);
        app.quit();

        app = start();
        expect(app.user.account()).toBe("B");
        expect(app.seen()).toEqual(fresh);
        app.user.setAccount("A");
        expect(app.seen()).toEqual(asA);
        app.quit();

        app = start();
        expect(app.seen()).toEqual(asA);
        app.quit();
    });

    it("keeps what B does from A", () => {
        const app = start();
        playAsA(app);
        const asA = app.seen();
        app.user.setAccount("B");
        app.user.setFavourite("1", Role.Bottom, true);
        app.personal.createPool(Role.Bottom, "Pool de B", ["1"]);
        app.user.setConfig("focus", { championKey: "1", role: Role.Bottom, startedAt: 1, targetGames: 65 });
        app.user.setAccount("A");
        expect(app.seen()).toEqual(asA);
        app.quit();
    });
});

describe("the Optimal mode", () => {
    it("scores and advises the same with a hundred games as with none", () => {
        const app = start();
        const advise = (mode: "optimal" | "personal" | "pool") => {
            const stats = app.personal.stats();
            const pool = app.personal.poolIn(Role.Bottom);
            const config = {
                ignoreChampionWinrates: false, riskLevel: "medium", minGames: 0, minPickrate: 0.1,
                pickrateHalf: 0.02, playerRole: Role.Bottom,
            };
            const rows = (mode: "optimal" | "personal" | "pool") =>
                getSuggestions(dataset, dataset, new Map(), new Map(), {
                    ...config, ...personalInputs(mode, stats, pool),
                } as any).filter((s) => s.role === Role.Bottom);
            const scored = rows(mode);
            const { pick } = adviseMe({
                mode, rows: scored, theory: rows("optimal"), pool, stats,
                known: app.personal.knows(Role.Bottom),
                rules: {
                    bans: new Set(), owned: undefined, playerRole: Role.Bottom,
                    favourite: app.user.isFavourite, objective: "familiar",
                },
            });
            return { scored, pick };
        };
        app.user.setAccount("B");
        const nothing = advise("optimal");
        playAsA(app);
        expect(app.personal.stats()!.edges["5:3"].games).toBe(100);
        expect(advise("optimal")).toEqual(nothing);
        expect(nothing.pick?.suggestion.championKey).toBe("1");
        // The same data does weigh in the other two
        expect(advise("personal").scored).not.toEqual(nothing.scored);
        expect(advise("pool").pick?.suggestion.championKey).toBe("5");
        app.quit();
    });
});

describe("what was saved before accounts were told apart", () => {
    const old = {
        "draftgap-config": {
            language: "fr_FR",
            focus: { championKey: "5", role: 3, startedAt: 1, targetGames: 65 },
            focusHistory: { "5:3": { championKey: "5", role: 3, startedAt: 1, targetGames: 65 } },
        },
        "draftgap-favourite-picks": ["5:3"],
        "draftgap-pool-plan": { 3: { size: 4, keep: ["5"], exclude: [] } },
        "draftgap-pools": { list: [{ id: "x", name: "Ancien", role: 3, champions: ["5"], priority: [] }], active: {} },
        "draftgap-focus-games": {
            1: focusGame(hundred[0]),
            // Another account's: a game A was not in, one on another champion, one with the other result
            900: focusGame({ ...hundred[0], gameId: 900 }),
            2: { ...focusGame(hundred[1]), championKey: "4" },
            3: { ...focusGame(hundred[2]), win: !hundred[2].win },
        },
    };
    beforeEach(() => {
        for (const [key, value] of Object.entries(old)) disk.set(key, JSON.stringify(value));
    });
    const intact = () => {
        for (const key of ["draftgap-favourite-picks", "draftgap-pool-plan", "draftgap-focus-games"] as const)
            expect(JSON.parse(disk.get(key)!)).toEqual(old[key]);
        expect(JSON.parse(disk.get("draftgap-focus")!)).toMatchObject({ focus: { championKey: "5" } });
    };

    it("goes to nobody, and stays", () => {
        const fresh = newcomer();
        const app = start();
        app.user.setAccount("B");
        expect(app.seen()).toEqual(fresh);
        expect(app.personal.unclaimed()).toEqual({ favourites: 1, focuses: 1, pools: 1, wishes: 1 });
        intact();
        app.quit();
    });

    it("goes to the account that says it is its own, once", () => {
        let app = start();
        app.user.setAccount("A");
        app.personal.claim(true);
        expect(app.seen()).toMatchObject({
            pool: "Ancien", favourites: ["5:3"], focus: "5", focusHistory: ["5:3"],
        });
        expect(app.personal.wishes()[3]).toEqual({ size: 4, keep: ["5"], exclude: [] });
        expect(app.personal.unclaimed()).toBeUndefined();
        app.user.setAccount("B");
        expect(app.seen()).toMatchObject({ favourites: [], focus: undefined, pool: undefined });
        app.personal.claim(false);
        expect(app.personal.unclaimed()).toBeUndefined();
        expect(app.seen()).toMatchObject({ favourites: [], focus: undefined, pool: undefined });
        intact();
        app.quit();
        app = start();
        app.user.setAccount("A");
        expect(app.seen()).toMatchObject({ pool: "Ancien", favourites: ["5:3"], focus: "5" });
        app.quit();
    });

    it("gives an account the focus games its own history proves", () => {
        const app = start();
        app.user.setAccount("A");
        expect(app.focus.gameLog()).toEqual({});
        app.personal.updateHistory("A", (h) => ({ ...h, games: hundred }));
        expect(Object.keys(app.focus.gameLog())).toEqual(["1"]);
        app.user.setAccount("B");
        expect(app.focus.gameLog()).toEqual({});
        intact();
        app.quit();
    });
});
