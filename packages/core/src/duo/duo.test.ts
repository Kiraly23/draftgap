import { describe, expect, it } from "bun:test";
import { LcuGame } from "../focus/lcu-games";
import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { ratingToWinrate, winrateToRating } from "../rating/ratings";
import {
    DEFAULT_LP_RATES,
    DEFAULT_RULES,
    Division,
    DuoGame,
    MASTER_POINTS,
    RankSnapshot,
    Tier,
    addSnapshot,
    averageGamesTo,
    PoolData,
    bestInRole,
    championStrength,
    currentSession,
    findFriend,
    findPlayer,
    forecastClimb,
    frequentAllies,
    gamesPerWeek,
    ladderPoints,
    lpPerGame,
    lpRates,
    pairOutlook,
    pairOutlooks,
    pairSynergy,
    parseDuoGame,
    parseRankedStats,
    pendingDuoGameIds,
    plannedWinrate,
    queueOf,
    playedPairs,
    pointsLabel,
    rankAtPoints,
    sameRiotId,
    sessionVerdict,
    weekStart,
    weeklySummaries,
} from "./duo";

const ME = "me-puuid";
const DUO = "duo-puuid";

function game(
    gameId: number,
    options: {
        queueId?: number;
        duoTeam?: number;
        win?: boolean;
        others?: string[];
        at?: number;
    } = {},
): LcuGame {
    const players = [
        { puuid: ME, team: 100, champion: 222 },
        { puuid: DUO, team: options.duoTeam ?? 100, champion: 64 },
        ...(options.others ?? []).map((puuid, i) => ({
            puuid,
            team: 100,
            champion: 1 + i,
        })),
    ];
    return {
        gameId,
        gameCreation: options.at ?? 1_000_000,
        gameDuration: 1800,
        queueId: options.queueId ?? 420,
        participants: players.map((p, i) => ({
            participantId: i + 1,
            teamId: p.team,
            championId: p.champion,
            stats: {
                win: p.team === 100 ? (options.win ?? true) : !options.win,
                kills: 5,
                deaths: 2,
                assists: 7,
            },
        })),
        participantIdentities: players.map((p, i) => ({
            participantId: i + 1,
            player: { puuid: p.puuid, gameName: p.puuid, tagLine: "EUW" },
        })),
    };
}

const duoGame = (
    gameId: number,
    playedAt: number,
    win: boolean,
    mine = "222",
    theirs = "64",
): DuoGame => ({
    gameId,
    playedAt,
    duration: 1800,
    win,
    me: { championKey: mine, kills: 0, deaths: 0, assists: 0 },
    partner: { championKey: theirs, kills: 0, deaths: 0, assists: 0 },
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("parseDuoGame", () => {
    it("reads both players' lines from a game played together", () => {
        expect(parseDuoGame(game(1), ME, DUO)).toEqual({
            gameId: 1,
            playedAt: 1_000_000,
            duration: 1800,
            win: true,
            queue: "ranked",
            me: { championKey: "222", kills: 5, deaths: 2, assists: 7 },
            partner: { championKey: "64", kills: 5, deaths: 2, assists: 7 },
        });
        expect(parseDuoGame(game(1, { queueId: 400 }), ME, DUO)?.queue).toBe(
            "normal",
        );
    });

    it("tells a solo game, with the partner absent or against you", () => {
        expect(parseDuoGame(game(1), ME, "someone-else")).toBeNull();
        expect(parseDuoGame(game(1, { duoTeam: 200 }), ME, DUO)).toBeNull();
    });

    it("cannot read a game you are not in", () => {
        expect(parseDuoGame(game(1), "stranger", DUO)).toBeUndefined();
    });
});

describe("pendingDuoGameIds", () => {
    it("keeps solo/duo and normal games since the start not read yet", () => {
        const history = [
            game(1, { at: 500 }),
            game(2, { at: 2000 }),
            // Flex and ARAM are not the climb
            game(3, { at: 2000, queueId: 440 }),
            game(4, { at: 3000 }),
            { ...game(5, { at: 3000 }), gameDuration: 200 },
            game(6, { at: 3000, queueId: 480 }),
            game(7, { at: 3000, queueId: 450 }),
        ];
        expect(pendingDuoGameIds(history, 1000, new Set([4]))).toEqual([2, 6]);
    });

    it("counts a game kept before normals were followed as ranked", () => {
        const { queue: _, ...old } = parseDuoGame(game(1), ME, DUO)!;
        expect(queueOf(old)).toBe("ranked");
        expect(queueOf({ ...old, queue: "normal" })).toBe("normal");
    });
});

describe("frequentAllies", () => {
    it("finds the player on your team game after game, in any queue", () => {
        const games = [
            game(1, { others: ["random-1"], at: 1 }),
            game(2, { others: ["random-2"], at: 2 }),
            game(3, { duoTeam: 200, at: 3 }),
            // A normal draft: accounts under level 30 play nothing else
            game(4, { queueId: 400, at: 4 }),
        ];
        expect(frequentAllies(games, ME)).toEqual([
            { puuid: DUO, name: "duo-puuid#EUW", games: 3, lastPlayed: 4 },
        ]);
    });
});

describe("Riot IDs", () => {
    it("match whatever the case and the spaces around the tag", () => {
        expect(sameRiotId("JustSleeping#4433", "justsleeping # 4433")).toBe(
            true,
        );
        expect(sameRiotId("JustSleeping#4433", "JustSleeping#4434")).toBe(
            false,
        );
    });

    it("find a player of a game by Riot ID", () => {
        expect(findPlayer(game(1), "DUO-PUUID#euw")).toEqual({
            puuid: DUO,
            name: "duo-puuid#EUW",
        });
        expect(findPlayer(game(1), "someone#EUW")).toBeUndefined();
    });

    it("find a friend by Riot ID", () => {
        const friends = [
            { puuid: "a", gameName: "Someone", gameTag: "EUW" },
            { puuid: "b", gameName: "JustSleeping", gameTag: "4433" },
        ];
        expect(findFriend(friends, "JustSleeping#4433")).toEqual({
            puuid: "b",
            name: "JustSleeping#4433",
        });
        expect(findFriend(friends, "Nobody#EUW")).toBeUndefined();
        expect(findFriend({ error: "not ready" }, "Someone#EUW")).toBe(
            undefined,
        );
    });
});

describe("ranks", () => {
    it("reads the solo/duo queue of the client's ranked stats", () => {
        expect(
            parseRankedStats({
                queueMap: {
                    RANKED_SOLO_5x5: {
                        tier: "EMERALD",
                        division: "II",
                        leaguePoints: 45,
                        wins: 30,
                        losses: 25,
                    },
                },
            }),
        ).toEqual({
            tier: "EMERALD",
            division: "II",
            lp: 45,
            wins: 30,
            losses: 25,
        });
        expect(
            parseRankedStats({
                queues: [
                    { queueType: "RANKED_FLEX_SR", tier: "GOLD" },
                    {
                        queueType: "RANKED_SOLO_5x5",
                        tier: "MASTER",
                        division: "NA",
                        leaguePoints: 120,
                    },
                ],
            }),
        ).toEqual({ tier: "MASTER", lp: 120, wins: 0, losses: 0 });
    });

    it("tells an unranked player from an answer it cannot read", () => {
        expect(
            parseRankedStats({ queueMap: { RANKED_SOLO_5x5: { tier: "" } } }),
        ).toBeNull();
        expect(parseRankedStats({ queueMap: {} })).toBeNull();
        expect(parseRankedStats("nope")).toBeUndefined();
    });

    it("puts every rank on one ladder, Master at 2800", () => {
        expect(ladderPoints({ tier: "IRON", division: "IV", lp: 0 })).toBe(0);
        expect(ladderPoints({ tier: "EMERALD", division: "II", lp: 45 })).toBe(
            5 * 400 + 2 * 100 + 45,
        );
        expect(ladderPoints({ tier: "DIAMOND", division: "I", lp: 100 })).toBe(
            MASTER_POINTS,
        );
        expect(ladderPoints({ tier: "MASTER", lp: 120 })).toBe(
            MASTER_POINTS + 120,
        );
        expect(rankAtPoints(2245)).toBe("Émeraude II");
        expect(rankAtPoints(2900)).toBe("Master");
        expect(pointsLabel(2245)).toBe("Émeraude II · 45 LP");
        expect(pointsLabel(2920)).toBe("Master · 120 LP");
    });

    it("logs a rank only when it or the games played move", () => {
        const rank = {
            tier: "GOLD" as const,
            division: "I" as const,
            lp: 10,
            wins: 1,
            losses: 0,
        };
        const once = addSnapshot([], rank, 1);
        expect(addSnapshot(once, { ...rank }, 2)).toBe(once);
        expect(addSnapshot(once, { ...rank, lp: 30 }, 3)).toHaveLength(2);
        // A loss that costs no LP still tells what a loss costs
        expect(addSnapshot(once, { ...rank, losses: 1 }, 4)).toHaveLength(2);
    });
});

describe("forecast", () => {
    const snap = (
        lp: number,
        wins: number,
        losses: number,
        tier: Tier = "GOLD",
        division: Division = "I",
    ): RankSnapshot => ({ tier, division, lp, wins, losses, at: 0 });

    it("measures LP per win and per loss between snapshots", () => {
        const rates = lpRates([
            snap(10, 0, 0),
            snap(35, 1, 0),
            snap(60, 2, 0),
            snap(40, 2, 1),
            snap(90, 4, 1),
            // A promotion counts the LP across it
            snap(12, 5, 1, "PLATINUM", "IV"),
            snap(0, 5, 2, "PLATINUM", "IV"),
            // A mix of a win and a loss cannot be split
            snap(5, 6, 3, "PLATINUM", "IV"),
            // Neither can a new season
            snap(0, 0, 0, "SILVER", "II"),
            snap(0, 0, 1, "SILVER", "II"),
        ]);
        // Wins: +25, +25, +50 over two, +22; losses: −20, −12, a shielded 0
        expect(rates.gain).toBeCloseTo(122 / 5);
        expect(rates.loss).toBeCloseTo(32 / 3);
        expect(rates.measuredWins).toBe(5);
        expect(rates.measuredLosses).toBe(3);
    });

    it("keeps the default rates until three games of an outcome", () => {
        expect(lpRates([snap(10, 0, 0), snap(35, 1, 0)])).toEqual({
            ...DEFAULT_LP_RATES,
            measuredWins: 0,
            measuredLosses: 0,
        });
    });

    it("plans on a winrate pulled to 50 % while games are few", () => {
        expect(plannedWinrate(0, 0)).toBe(0.5);
        expect(plannedWinrate(15, 20)).toBe(25 / 40);
        expect(plannedWinrate(600, 1000)).toBeCloseTo(0.598, 3);
    });

    it("counts the games to climb on average", () => {
        const rates = { gain: 25, loss: 20 };
        expect(lpPerGame(rates, 0.6)).toBeCloseTo(7);
        expect(averageGamesTo(100, rates, 0.6)).toBe(15);
        expect(averageGamesTo(0, rates, 0.4)).toBe(0);
        expect(averageGamesTo(100, { gain: 25, loss: 25 }, 0.5)).toBe(
            undefined,
        );
    });

    it("plays the climb out, the same way each time", () => {
        const options = {
            points: MASTER_POINTS - 400,
            rates: { gain: 30, loss: 10 },
            wins: 90,
            games: 100,
        };
        const forecast = forecastClimb(options);
        expect(forecastClimb(options)).toEqual(forecast);
        // About 23 LP a game at that winrate: 17 games, give or take
        expect(forecast.games.median).toBeGreaterThanOrEqual(14);
        expect(forecast.games.median).toBeLessThanOrEqual(18);
        expect(forecast.games.low).toBeLessThanOrEqual(forecast.games.median);
        expect(forecast.games.high).toBeGreaterThanOrEqual(
            forecast.games.median,
        );
        expect(forecast.path[0]).toEqual({
            game: 0,
            low: MASTER_POINTS - 400,
            median: MASTER_POINTS - 400,
            high: MASTER_POINTS - 400,
        });
    });

    it("sees no Master in reach when a game is worth nothing", () => {
        const forecast = forecastClimb({
            points: 1200,
            rates: { gain: 25, loss: 25 },
            wins: 0,
            games: 0,
        });
        expect(forecast.games.median).toBe(Infinity);
        expect(
            forecastClimb({
                points: MASTER_POINTS,
                rates: { gain: 25, loss: 25 },
                wins: 0,
                games: 0,
            }).games,
        ).toEqual({ low: 0, median: 0, high: 0 });
    });

    it("reads the duo's pace over the last two weeks", () => {
        const now = 100 * DAY;
        const games = [
            duoGame(1, now - 20 * DAY, true),
            duoGame(2, now - 10 * DAY, true),
            duoGame(3, now - 2 * DAY, false),
        ];
        expect(gamesPerWeek(games, now, 0)).toBe(1);
        // Started three days ago: a week is the shortest span
        expect(gamesPerWeek(games, now, now - 3 * DAY)).toBe(1);
        expect(gamesPerWeek([], now, 0)).toBeUndefined();
    });
});

describe("sessions", () => {
    const now = 10 * HOUR;
    // Each game lasts 30 minutes
    const at = (minutesAgo: number) => now - minutesAgo * MINUTE;

    it("groups the games without a long break, up to now", () => {
        const games = [
            duoGame(1, at(600), true),
            duoGame(2, at(100), true),
            duoGame(3, at(60), false),
        ];
        expect(currentSession(games, now).map((g) => g.gameId)).toEqual([2, 3]);
        expect(currentSession(games, now + 5 * HOUR)).toEqual([]);
    });

    it("plays on, pauses, then stops on losses in a row", () => {
        const rules = DEFAULT_RULES;
        expect(sessionVerdict([], rules, now)).toEqual({ kind: "fresh" });

        const oneLoss = [duoGame(1, at(100), true), duoGame(2, at(40), false)];
        expect(sessionVerdict(oneLoss, rules, now)).toEqual({
            kind: "go",
            lossStreak: 1,
        });

        // The second loss ended 5 minutes ago: 10 more minutes of pause
        const twoLosses = [...oneLoss, duoGame(3, at(35), false)];
        expect(sessionVerdict(twoLosses, rules, now)).toEqual({
            kind: "pause",
            until: now + 10 * MINUTE,
        });
        expect(sessionVerdict(twoLosses, rules, now + 11 * MINUTE)).toEqual({
            kind: "go",
            lossStreak: 2,
        });

        const threeLosses = [...twoLosses, duoGame(4, at(0), false)];
        expect(sessionVerdict(threeLosses, rules, now)).toEqual({
            kind: "stop",
            reason: "losses",
        });
    });

    it("stops after the session's games, even winning", () => {
        const games = Array.from({ length: 6 }, (_, i) =>
            duoGame(i, at(300 - i * 40), true),
        );
        expect(sessionVerdict(games, DEFAULT_RULES, now)).toEqual({
            kind: "stop",
            reason: "games",
        });
    });
});

describe("reviews", () => {
    it("starts weeks on Monday", () => {
        // Wednesday 16 December 2026, 21:00 local time
        const wednesday = new Date(2026, 11, 16, 21).getTime();
        expect(weekStart(wednesday)).toBe(new Date(2026, 11, 14).getTime());
        const sunday = new Date(2026, 11, 20, 23).getTime();
        expect(weekStart(sunday)).toBe(new Date(2026, 11, 14).getTime());
    });

    it("sums each week and ranks its causes of defeat", () => {
        const monday = new Date(2026, 11, 14, 20).getTime();
        const games = [
            duoGame(1, monday, false),
            duoGame(2, monday + HOUR, false),
            duoGame(3, monday + 2 * HOUR, false),
            duoGame(4, monday + 3 * HOUR, true),
            duoGame(5, monday - 24 * HOUR, true),
        ];
        const causes: Record<number, string> = {
            1: "Draft",
            2: "Lane",
            3: "Lane",
            4: "Draft",
        };
        const weeks = weeklySummaries(games, (id) => causes[id]);
        expect(weeks).toHaveLength(2);
        expect(weeks[0]).toEqual({
            start: new Date(2026, 11, 14).getTime(),
            games: 4,
            wins: 1,
            lossCauses: [
                ["Lane", 2],
                ["Draft", 1],
            ],
        });
    });

    it("counts the champion pairs played", () => {
        const pairs = playedPairs([
            duoGame(1, 0, true),
            duoGame(2, 0, false),
            duoGame(3, 0, true, "51", "64"),
        ]);
        expect(pairs[0]).toEqual({
            mine: "222",
            theirs: "64",
            games: 2,
            wins: 1,
        });
    });
});
// Bottom: Jinx 52 %, Ezreal 48 %; Jungle: Lee Sin 50 %, Sion 50 %. Jinx and
// Lee Sin win 55 % together on 2000 games, Ezreal and Lee Sin 80 % on 100.
function dataset(ezreal = { games: 10000, wins: 4800 }): Dataset {
    const role = (
        stats: { games: number; wins: number },
        partners: Record<string, { games: number; wins: number }>,
        partnerRole: Role,
    ) => ({ ...stats, synergy: { [partnerRole]: partners } });
    const together = (games: number, wins: number) => ({ games, wins });
    const bottom = (stats: { games: number; wins: number }, partners = {}) => ({
        statsByRole: { [Role.Bottom]: role(stats, partners, Role.Jungle) },
    });
    const jungle = (partners = {}) => ({
        statsByRole: {
            [Role.Jungle]: role(
                { games: 10000, wins: 5000 },
                partners,
                Role.Bottom,
            ),
        },
    });
    return {
        championData: {
            "222": bottom(
                { games: 10000, wins: 5200 },
                { "64": together(2000, 1100), "14": together(2000, 1000) },
            ),
            "81": bottom(ezreal, { "64": together(100, 80) }),
            "64": jungle({
                "222": together(2000, 1100),
                "81": together(100, 80),
            }),
            "14": jungle({ "222": together(2000, 1000) }),
        },
    } as unknown as Dataset;
}

const PRIORS = {
    champion: 1000,
    duo: 2000,
    laneMatchup: 600,
    crossMatchup: 1600,
};
const pools = (patch = dataset()): PoolData => ({
    patch,
    month: dataset(),
    priors: PRIORS,
});
/** The winrate points a rating is worth at 50 %. */
const points = (rating: number) => ratingToWinrate(rating) - 0.5;

describe("pools", () => {
    it("pulls a champion on few patch games toward its 30 days", () => {
        // Ezreal wins 70 % of 100 games this patch, 48 % over 30 days
        const ezreal = championStrength(
            pools(dataset({ games: 100, wins: 70 })),
            Role.Bottom,
            "81",
        )!;
        expect(ezreal.winrate).toBeCloseTo((70 + 1000 * 0.48) / 1100, 6);
        expect(ezreal.error).toBeGreaterThan(0);
        expect(championStrength(pools(), Role.Jungle, "222")).toBeUndefined();
    });

    it("ranks a role's champions by their shrunk winrate", () => {
        expect(
            bestInRole(pools(), Role.Bottom, 0, 5).map((c) => c.championKey),
        ).toEqual(["222", "81"]);
        // Ezreal's 70 % on 100 games does not outrank Jinx's 52 % on 10000
        expect(
            bestInRole(
                pools(dataset({ games: 100, wins: 70 })),
                Role.Bottom,
                0,
                5,
            ).map((c) => c.championKey),
        ).toEqual(["222", "81"]);
    });

    describe("a rare pick", () => {
        // Kalista on 300 games at 60 %: some 3 % of the bottom lanes
        const withRare = () => {
            const add = (d: Dataset) => {
                d.championData["429"] = {
                    statsByRole: {
                        [Role.Bottom]: {
                            games: 300,
                            wins: 180,
                            synergy: { [Role.Jungle]: {} },
                        },
                    },
                } as unknown as Dataset["championData"][string];
                return d;
            };
            return {
                patch: add(dataset()),
                month: add(dataset()),
                priors: PRIORS,
                pickrateHalf: 0.2,
            } satisfies PoolData;
        };

        it("keeps only the share of its edge that carries over", () => {
            const data = withRare();
            const raw = championStrength(
                { ...data, pickrateHalf: 0 },
                Role.Bottom,
                "429",
            )!;
            const kept = championStrength(data, Role.Bottom, "429")!;
            expect(kept.kept).toBeCloseTo(
                kept.pickrate / (kept.pickrate + 0.2),
                9,
            );
            expect(kept.rating).toBeCloseTo(raw.rating * kept.kept, 9);
            expect(kept.winrate).toBeLessThan(raw.winrate);
            expect(
                bestInRole(data, Role.Bottom, 0, 5).map((c) => c.championKey),
            ).toEqual(["222", "429", "81"]);
            expect(
                bestInRole({ ...data, pickrateHalf: 0 }, Role.Bottom, 0, 5).map(
                    (c) => c.championKey,
                )[0],
            ).toBe("429");
        });

        it("keeps all of it when it is one of yours", () => {
            const data = withRare();
            expect(
                championStrength(data, Role.Bottom, "429", { own: true })!.kept,
            ).toBe(1);
            expect(
                bestInRole(data, Role.Bottom, 0, 5, ["429"])[0].championKey,
            ).toBe("429");
            const pairs = pairOutlooks(data, Role.Bottom, Role.Jungle, {
                minPickrate: 0,
                among: { theirs: ["14"] },
                own: { mine: ["429"] },
            });
            expect(pairs[0].mine.championKey).toBe("429");
        });

        it("keeps a losing pick's deficit whole", () => {
            const data = withRare();
            const ezreal = championStrength(data, Role.Bottom, "81")!;
            expect(ezreal.rating).toBeLessThan(0);
            expect(ezreal.kept).toBe(1);
        });
    });

    it("shrinks a pair's synergy toward none by its games together", () => {
        const jinx = pairSynergy(
            pools(),
            "222",
            Role.Bottom,
            "64",
            Role.Jungle,
        )!;
        // Expected 52 %; 2000 games at 55 % plus 2000 prior games at 52 %
        const expected = winrateToRating(0.52);
        expect(jinx.games).toBe(2000);
        expect(jinx.delta).toBeCloseTo(
            points(winrateToRating(0.535) - expected),
            6,
        );
        expect(jinx.rawDelta).toBeCloseTo(
            points(winrateToRating(0.55) - expected),
            6,
        );
        expect(jinx.significant).toBe(true);

        // 80 % on 100 games: the biggest gap measured, a twentieth of it kept
        const ezreal = pairSynergy(
            pools(),
            "81",
            Role.Bottom,
            "64",
            Role.Jungle,
        )!;
        expect(ezreal.rawDelta).toBeGreaterThan(0.3);
        expect(ezreal.delta).toBeGreaterThan(0);
        expect(ezreal.delta).toBeLessThan(ezreal.rawDelta / 10);

        // Jinx and Sion win what their two winrates promise, a bit less
        const sion = pairSynergy(
            pools(),
            "222",
            Role.Bottom,
            "14",
            Role.Jungle,
        )!;
        expect(sion.delta).toBeLessThan(0);
        expect(
            pairSynergy(pools(), "81", Role.Bottom, "14", Role.Jungle),
        ).toBeUndefined();
    });

    it("adds both champions and their synergy into a pair's winrate", () => {
        const pair = pairOutlook(
            pools(),
            "222",
            Role.Bottom,
            "64",
            Role.Jungle,
        )!;
        expect(pair.winrate).toBeCloseTo(
            ratingToWinrate(
                pair.mine.rating + pair.theirs.rating + pair.synergy!.rating,
            ),
            9,
        );
        expect(pair.error).toBeGreaterThan(pair.synergy!.error);
        // Never played together: the two champions alone
        const apart = pairOutlook(
            pools(),
            "81",
            Role.Bottom,
            "14",
            Role.Jungle,
        )!;
        expect(apart.synergy).toBeUndefined();
        expect(apart.winrate).toBeCloseTo(
            ratingToWinrate(apart.mine.rating + apart.theirs.rating),
            9,
        );
    });

    it("ranks every pair of the two roles by what it wins", () => {
        const pairs = pairOutlooks(pools(), Role.Bottom, Role.Jungle, {
            minPickrate: 0,
        });
        expect(
            pairs.map((p) => `${p.mine.championKey}+${p.theirs.championKey}`),
        ).toEqual(["222+64", "222+14", "81+64", "81+14"]);
    });

    it("keeps to the champions given, whatever their pickrate", () => {
        const pairs = pairOutlooks(pools(), Role.Bottom, Role.Jungle, {
            minPickrate: 1.01,
            among: { theirs: ["14"] },
        });
        // No champion reaches the minimum: none on the side not given
        expect(pairs).toEqual([]);
        const given = pairOutlooks(pools(), Role.Bottom, Role.Jungle, {
            minPickrate: 1.01,
            among: { mine: ["81", "222"], theirs: ["14"] },
        });
        expect(
            given.map((p) => `${p.mine.championKey}+${p.theirs.championKey}`),
        ).toEqual(["222+14", "81+14"]);
    });
});
