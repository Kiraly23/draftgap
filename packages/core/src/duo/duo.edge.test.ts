import { describe, expect, it } from "bun:test";
import { LcuGame } from "../focus/lcu-games";
import {
    DEFAULT_LP_RATES,
    DEFAULT_RULES,
    Division,
    DuoGame,
    MASTER_POINTS,
    MIN_MEASURED_GAMES,
    Rank,
    RankSnapshot,
    SESSION_GAP,
    Tier,
    addSnapshot,
    averageGamesTo,
    currentSession,
    findFriend,
    findPlayer,
    forecastClimb,
    formatRank,
    frequentAllies,
    gamesPerWeek,
    ladderPoints,
    lpPerGame,
    lpRates,
    parseDuoGame,
    parseRankedStats,
    pendingDuoGameIds,
    plannedWinrate,
    playedPairs,
    playerName,
    pointsLabel,
    queueOf,
    rankAtPoints,
    sameRiotId,
    sessionVerdict,
    streakOf,
    weekStart,
    weeklySummaries,
} from "./duo";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const snap = (
    tier: Tier,
    division: Division | undefined,
    lp: number,
    wins: number,
    losses: number,
    at = 0,
): RankSnapshot => ({ tier, division, lp, wins, losses, at });

const duoGame = (
    gameId: number,
    playedAt: number,
    win: boolean,
    over: Partial<DuoGame> = {},
): DuoGame => ({
    gameId,
    playedAt,
    duration: 1800,
    win,
    me: { championKey: "222", kills: 0, deaths: 0, assists: 0 },
    partner: { championKey: "64", kills: 0, deaths: 0, assists: 0 },
    ...over,
});

// Ladder points and ranks

describe("ladderPoints and rankAtPoints at the boundaries", () => {
    it("is continuous across divisions and tiers", () => {
        // The top of a division is the bottom of the next one
        expect(ladderPoints({ tier: "GOLD", division: "IV", lp: 100 })).toBe(
            ladderPoints({ tier: "GOLD", division: "III", lp: 0 }),
        );
        expect(ladderPoints({ tier: "GOLD", division: "I", lp: 100 })).toBe(
            ladderPoints({ tier: "PLATINUM", division: "IV", lp: 0 }),
        );
        expect(ladderPoints({ tier: "DIAMOND", division: "I", lp: 100 })).toBe(
            MASTER_POINTS,
        );
        expect(ladderPoints({ tier: "IRON", division: "IV", lp: 0 })).toBe(0);
    });

    it("never counts more than 100 LP in a division", () => {
        expect(ladderPoints({ tier: "GOLD", division: "II", lp: 250 })).toBe(
            ladderPoints({ tier: "GOLD", division: "II", lp: 100 }),
        );
    });

    it("counts LP above 100 from Master up, with no division", () => {
        expect(ladderPoints({ tier: "MASTER", lp: 0 })).toBe(MASTER_POINTS);
        expect(ladderPoints({ tier: "GRANDMASTER", lp: 500 })).toBe(
            MASTER_POINTS + 500,
        );
        // Grandmaster and Challenger share the apex scale
        expect(ladderPoints({ tier: "CHALLENGER", lp: 500 })).toBe(
            ladderPoints({ tier: "MASTER", lp: 500 }),
        );
    });

    it("reads a tier below Master without a division as division IV", () => {
        expect(ladderPoints({ tier: "GOLD", lp: 40 })).toBe(
            ladderPoints({ tier: "GOLD", division: "IV", lp: 40 }),
        );
    });

    it("names the division of the points on an axis", () => {
        expect(rankAtPoints(0)).toBe("Fer IV");
        expect(rankAtPoints(99)).toBe("Fer IV");
        expect(rankAtPoints(100)).toBe("Fer III");
        expect(rankAtPoints(399)).toBe("Fer I");
        expect(rankAtPoints(400)).toBe("Bronze IV");
        expect(rankAtPoints(1599)).toBe("Or I");
        expect(rankAtPoints(1600)).toBe("Platine IV");
        expect(rankAtPoints(2799)).toBe("Diamant I");
        expect(rankAtPoints(2800)).toBe("Master");
        expect(rankAtPoints(99999)).toBe("Master");
    });

    it("labels points as the client shows them", () => {
        expect(pointsLabel(0)).toBe("Fer IV · 0 LP");
        expect(pointsLabel(1284)).toBe("Or IV · 84 LP");
        expect(pointsLabel(1599)).toBe("Or I · 99 LP");
        expect(pointsLabel(1600)).toBe("Platine IV · 0 LP");
        expect(pointsLabel(2799)).toBe("Diamant I · 99 LP");
        expect(pointsLabel(2800)).toBe("Master · 0 LP");
        expect(pointsLabel(3150)).toBe("Master · 350 LP");
    });

    it("round trips a rank through points and back to its label", () => {
        const rank = { tier: "EMERALD", division: "II", lp: 37 } as const;
        expect(pointsLabel(ladderPoints(rank))).toBe("Émeraude II · 37 LP");
    });

    // Suspected bug, see report: a negative number of points has no tier, so
    // the label reads "Fer undefined". Not reachable from the climb (points are
    // clamped at 0) but the axis helper has no guard of its own.
    it.skip("labels negative points as the lowest rank instead of 'undefined'", () => {
        expect(rankAtPoints(-50)).not.toContain("undefined");
    });
});

describe("formatRank", () => {
    it("shows the division below Master and none above", () => {
        const base = { lp: 12, wins: 0, losses: 0 };
        expect(formatRank({ ...base, tier: "GOLD", division: "II" })).toBe(
            "Or II · 12 LP",
        );
        expect(formatRank({ ...base, tier: "MASTER" })).toBe("Master · 12 LP");
        expect(formatRank({ ...base, tier: "CHALLENGER", lp: 1200 })).toBe(
            "Challenger · 1200 LP",
        );
    });
});

describe("parseRankedStats: unreadable answers", () => {
    it("cannot read what is not an object", () => {
        for (const raw of [undefined, null, 0, "RANKED_SOLO_5x5", true, ""]) {
            expect(parseRankedStats(raw)).toBeUndefined();
        }
        expect(parseRankedStats({})).toBeUndefined();
        expect(parseRankedStats({ other: 1 })).toBeUndefined();
    });

    it("is null for a player unranked this season", () => {
        expect(parseRankedStats({ queueMap: {} })).toBeNull();
        expect(parseRankedStats({ queues: [] })).toBeNull();
        expect(
            parseRankedStats({ queues: [{ queueType: "RANKED_FLEX_SR" }] }),
        ).toBeNull();
        expect(
            parseRankedStats({ queueMap: { RANKED_SOLO_5x5: { tier: "" } } }),
        ).toBeNull();
        expect(
            parseRankedStats({ queueMap: { RANKED_SOLO_5x5: { tier: "NONE" } } }),
        ).toBeNull();
    });

    it("cannot read a ranked tier below Master with no valid division", () => {
        expect(
            parseRankedStats({
                queueMap: { RANKED_SOLO_5x5: { tier: "GOLD" } },
            }),
        ).toBeUndefined();
        expect(
            parseRankedStats({
                queueMap: { RANKED_SOLO_5x5: { tier: "GOLD", division: "V" } },
            }),
        ).toBeUndefined();
        expect(
            parseRankedStats({
                queueMap: { RANKED_SOLO_5x5: { tier: "GOLD", division: "NA" } },
            }),
        ).toBeUndefined();
    });

    it("does not match a tier in another case", () => {
        expect(
            parseRankedStats({
                queueMap: { RANKED_SOLO_5x5: { tier: "gold", division: "I" } },
            }),
        ).toBeNull();
    });

    it("skips null entries of the queues list", () => {
        expect(
            parseRankedStats({
                queues: [
                    null,
                    {
                        queueType: "RANKED_SOLO_5x5",
                        tier: "SILVER",
                        division: "III",
                        leaguePoints: 15,
                        wins: 3,
                        losses: 4,
                    },
                ],
            }),
        ).toEqual({
            tier: "SILVER",
            division: "III",
            lp: 15,
            wins: 3,
            losses: 4,
        });
    });
});

describe("parseRankedStats: ranks", () => {
    it("defaults missing LP and counts to zero", () => {
        expect(
            parseRankedStats({
                queueMap: { RANKED_SOLO_5x5: { tier: "IRON", division: "IV" } },
            }),
        ).toEqual({ tier: "IRON", division: "IV", lp: 0, wins: 0, losses: 0 });
    });

    it("drops the division from Master up, whatever the client sends", () => {
        for (const division of ["I", "NA", undefined]) {
            const rank = parseRankedStats({
                queueMap: {
                    RANKED_SOLO_5x5: {
                        tier: "GRANDMASTER",
                        division,
                        leaguePoints: 640,
                    },
                },
            }) as Rank;
            expect(rank.division).toBeUndefined();
            expect(rank.lp).toBe(640);
        }
    });

    it("prefers the queue map to the list", () => {
        const rank = parseRankedStats({
            queueMap: {
                RANKED_SOLO_5x5: { tier: "BRONZE", division: "I", leaguePoints: 1 },
            },
            queues: [
                {
                    queueType: "RANKED_SOLO_5x5",
                    tier: "GOLD",
                    division: "I",
                    leaguePoints: 1,
                },
            ],
        }) as Rank;
        expect(rank.tier).toBe("BRONZE");
    });

    it("reads a player at 100 LP in their promotion series", () => {
        const rank = parseRankedStats({
            queueMap: {
                RANKED_SOLO_5x5: {
                    tier: "PLATINUM",
                    division: "I",
                    leaguePoints: 100,
                },
            },
        }) as Rank;
        expect(ladderPoints(rank)).toBe(
            ladderPoints({ tier: "EMERALD", division: "IV", lp: 0 }),
        );
    });
});

describe("addSnapshot", () => {
    const rank = (over: Partial<Rank> = {}): Rank => ({
        tier: "GOLD",
        division: "IV",
        lp: 50,
        wins: 10,
        losses: 10,
        ...over,
    });

    it("starts a log with the first rank", () => {
        const log = addSnapshot([], rank(), 5);
        expect(log).toEqual([{ ...rank(), at: 5 }]);
    });

    it("returns the very same log when nothing moved", () => {
        const log = addSnapshot([], rank(), 5);
        expect(addSnapshot(log, rank(), 99)).toBe(log);
    });

    it("keeps a loss that cost no LP, as the counts moved", () => {
        const log = addSnapshot([], rank({ lp: 0 }), 1);
        const next = addSnapshot(log, rank({ lp: 0, losses: 11 }), 2);
        expect(next).toHaveLength(2);
        expect(next[1].at).toBe(2);
    });

    it("keeps every kind of move: LP, tier, division, wins", () => {
        let log = addSnapshot([], rank(), 1);
        for (const over of [
            { lp: 51 },
            { tier: "PLATINUM" as const },
            { division: "III" as const },
            { wins: 11 },
        ]) {
            const before = log.length;
            log = addSnapshot(log, { ...log[log.length - 1], ...over }, 2);
            expect(log).toHaveLength(before + 1);
        }
    });

    it("does not mutate the log it is given", () => {
        const log = addSnapshot([], rank(), 1);
        const copy = JSON.parse(JSON.stringify(log));
        addSnapshot(log, rank({ lp: 60 }), 2);
        expect(log).toEqual(copy);
    });

    it("compares apex ranks, which have no division", () => {
        const apex: Rank = { tier: "MASTER", lp: 10, wins: 1, losses: 1 };
        const log = addSnapshot([], apex, 1);
        expect(addSnapshot(log, apex, 2)).toBe(log);
        expect(addSnapshot(log, { ...apex, lp: 25 }, 2)).toHaveLength(2);
    });
});

// LP rates

describe("lpRates", () => {
    it("falls back to the defaults for no log or a single snapshot", () => {
        const expected = {
            gain: DEFAULT_LP_RATES.gain,
            loss: DEFAULT_LP_RATES.loss,
            measuredWins: 0,
            measuredLosses: 0,
        };
        expect(lpRates([])).toEqual(expected);
        expect(lpRates([snap("GOLD", "IV", 50, 10, 10)])).toEqual(expected);
    });

    const winsOf = (lps: number[]) => {
        const log = [snap("MASTER", undefined, 0, 0, 0)];
        let lp = 0;
        lps.forEach((delta, i) => {
            lp += delta;
            log.push(snap("MASTER", undefined, lp, i + 1, 0));
        });
        return log;
    };

    it("keeps the default until three games of an outcome are measured", () => {
        expect(MIN_MEASURED_GAMES).toBe(3);
        const two = lpRates(winsOf([20, 20]));
        expect(two.gain).toBe(DEFAULT_LP_RATES.gain);
        expect(two.measuredWins).toBe(0);
        const three = lpRates(winsOf([20, 20, 20]));
        expect(three.gain).toBe(20);
        expect(three.measuredWins).toBe(3);
        // Nothing measured on the other side
        expect(three.loss).toBe(DEFAULT_LP_RATES.loss);
        expect(three.measuredLosses).toBe(0);
    });

    it("spreads a stretch of several wins over its games", () => {
        const log = [
            snap("GOLD", "IV", 0, 0, 0),
            snap("GOLD", "IV", 60, 3, 0),
        ];
        expect(lpRates(log)).toMatchObject({ gain: 20, measuredWins: 3 });
    });

    it("measures losses as positive costs", () => {
        const log = [snap("GOLD", "II", 80, 0, 0)];
        let lp = 80;
        for (let i = 1; i <= 3; i++) {
            lp -= 18;
            log.push(snap("GOLD", "II", lp, 0, i));
        }
        expect(lpRates(log)).toMatchObject({ loss: 18, measuredLosses: 3 });
    });

    it("skips a stretch mixing wins and losses, since it cannot be split", () => {
        const log = [
            snap("GOLD", "IV", 0, 0, 0),
            snap("GOLD", "IV", 10, 1, 1),
            snap("GOLD", "IV", 20, 2, 2),
            snap("GOLD", "IV", 30, 3, 3),
        ];
        expect(lpRates(log)).toMatchObject({
            gain: 25,
            loss: 25,
            measuredWins: 0,
            measuredLosses: 0,
        });
    });

    it("skips an unchanged pair and a new season that resets the counts", () => {
        const log = [
            snap("GOLD", "IV", 50, 50, 50),
            snap("GOLD", "IV", 50, 50, 50),
            snap("SILVER", "II", 10, 1, 0),
            snap("SILVER", "II", 30, 2, 0),
            snap("SILVER", "II", 50, 3, 0),
            snap("SILVER", "II", 70, 4, 0),
        ];
        const rates = lpRates(log);
        // Only the three wins after the reset count
        expect(rates).toMatchObject({ gain: 20, measuredWins: 3 });
    });

    it("counts a win across a promotion as the points really gained", () => {
        const log = [
            snap("GOLD", "I", 90, 0, 0),
            snap("PLATINUM", "IV", 15, 1, 0),
            snap("PLATINUM", "IV", 40, 2, 0),
            snap("PLATINUM", "IV", 65, 3, 0),
        ];
        // 25 each: 90 -> 15 of the next tier is +25 in points
        expect(lpRates(log)).toMatchObject({ gain: 25, measuredWins: 3 });
    });

    it("counts a loss across a demotion as the points really lost", () => {
        const log = [
            snap("GOLD", "IV", 10, 0, 0),
            snap("SILVER", "I", 85, 0, 1),
            snap("SILVER", "I", 60, 0, 2),
            snap("SILVER", "I", 35, 0, 3),
        ];
        expect(lpRates(log)).toMatchObject({ loss: 25, measuredLosses: 3 });
    });

    it("does not count a win that moved no LP or lost some", () => {
        const log = [
            snap("GOLD", "IV", 50, 0, 0),
            snap("GOLD", "IV", 50, 1, 0),
            snap("GOLD", "IV", 40, 2, 0),
            snap("GOLD", "IV", 40, 3, 0),
        ];
        expect(lpRates(log).measuredWins).toBe(0);
    });

    it("does not count a loss that gained LP", () => {
        const log = [
            snap("GOLD", "IV", 50, 0, 0),
            snap("GOLD", "IV", 55, 0, 1),
            snap("GOLD", "IV", 60, 0, 2),
            snap("GOLD", "IV", 65, 0, 3),
        ];
        expect(lpRates(log).measuredLosses).toBe(0);
    });

    it("measures a loss that cost nothing as nothing, at the floor of the ladder", () => {
        const log = [
            snap("IRON", "IV", 0, 0, 0),
            snap("IRON", "IV", 0, 0, 1),
            snap("IRON", "IV", 0, 0, 2),
            snap("IRON", "IV", 0, 0, 3),
        ];
        expect(lpRates(log)).toMatchObject({ loss: 0, measuredLosses: 3 });
    });

    it("sets the rate from the latest 20 games only", () => {
        const deltas = [...Array.from({ length: 10 }, () => 10), ...Array.from({ length: 20 }, () => 30)];
        const rates = lpRates(winsOf(deltas));
        expect(rates.gain).toBe(30);
        expect(rates.measuredWins).toBe(20);
        // 15 wins at 10 then 5 at 30: the window takes 5 + 15 wins
        const mixed = lpRates(
            winsOf([
                ...Array.from({ length: 15 }, () => 10),
                ...Array.from({ length: 5 }, () => 30),
            ]),
        );
        expect(mixed.measuredWins).toBe(20);
        expect(mixed.gain).toBeCloseTo((15 * 10 + 5 * 30) / 20, 10);
    });

    it("takes a whole stretch even when it crosses the window", () => {
        const log = [
            snap("MASTER", undefined, 0, 0, 0),
            snap("MASTER", undefined, 10, 1, 0),
            snap("MASTER", undefined, 20, 2, 0),
            snap("MASTER", undefined, 30, 3, 0),
            snap("MASTER", undefined, 330, 33, 0),
        ];
        // The last stretch alone is 30 games, over the window of 20
        const rates = lpRates(log);
        expect(rates.measuredWins).toBe(30);
        expect(rates.gain).toBe(10);
    });
});

describe("plannedWinrate, lpPerGame and averageGamesTo", () => {
    it("is 50 percent with no game and never leaves 0 to 1", () => {
        expect(plannedWinrate(0, 0)).toBe(0.5);
        expect(plannedWinrate(0, 1)).toBeGreaterThan(0);
        expect(plannedWinrate(1, 1)).toBeLessThan(1);
        expect(plannedWinrate(5, 10)).toBe(0.5);
    });

    it("pulls a short streak toward 50 percent and lets a long record speak", () => {
        expect(plannedWinrate(10, 10)).toBeCloseTo(20 / 30, 10);
        expect(plannedWinrate(0, 10)).toBeCloseTo(10 / 30, 10);
        expect(plannedWinrate(600, 1000)).toBeCloseTo(610 / 1020, 10);
    });

    it("averages the LP of a game at a winrate", () => {
        expect(lpPerGame({ gain: 20, loss: 10 }, 0.5)).toBe(5);
        expect(lpPerGame({ gain: 20, loss: 10 }, 0)).toBe(-10);
        expect(lpPerGame({ gain: 20, loss: 10 }, 1)).toBe(20);
        expect(lpPerGame({ gain: 25, loss: 25 }, 0.5)).toBe(0);
    });

    it("is zero games for nothing to climb", () => {
        const rates = { gain: 25, loss: 20 };
        expect(averageGamesTo(0, rates, 0.6)).toBe(0);
        expect(averageGamesTo(-100, rates, 0.1)).toBe(0);
    });

    it("rounds the games up", () => {
        const rates = { gain: 25, loss: 25 };
        // 0.75 winrate: 12.5 LP a game
        expect(averageGamesTo(100, rates, 0.75)).toBe(8);
        expect(averageGamesTo(101, rates, 0.75)).toBe(9);
        expect(averageGamesTo(1, rates, 0.75)).toBe(1);
    });

    it("is undefined when the average game does not climb, ties included", () => {
        const rates = { gain: 25, loss: 25 };
        expect(averageGamesTo(100, rates, 0.5)).toBeUndefined();
        expect(averageGamesTo(100, rates, 0.3)).toBeUndefined();
        expect(averageGamesTo(100, { gain: 0, loss: 0 }, 0.9)).toBeUndefined();
    });
});

// Forecast

describe("forecastClimb", () => {
    const rates = { gain: 25, loss: 20 };

    it("is at the target from the start when already there", () => {
        const f = forecastClimb({
            points: MASTER_POINTS + 100,
            rates,
            wins: 10,
            games: 20,
            runs: 20,
            cap: 5,
        });
        expect(f.games).toEqual({ low: 0, median: 0, high: 0 });
        expect(f.path[0]).toMatchObject({ game: 0 });
    });

    it("is exactly at the target, not just above it", () => {
        const f = forecastClimb({
            points: MASTER_POINTS,
            rates,
            wins: 0,
            games: 0,
            runs: 10,
            cap: 3,
        });
        expect(f.games.median).toBe(0);
    });

    it("is reproducible for a seed and differs between seeds", () => {
        const options = { points: 2000, rates, wins: 12, games: 20, runs: 100, cap: 100 };
        const a = forecastClimb({ ...options, seed: 7 });
        const b = forecastClimb({ ...options, seed: 7 });
        const c = forecastClimb({ ...options, seed: 8 });
        expect(a).toEqual(b);
        expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
    });

    it("lists a point every game, then every fifth, to the cap", () => {
        const f = forecastClimb({
            points: 1000,
            rates,
            wins: 5,
            games: 10,
            runs: 20,
            cap: 200,
        });
        const games = f.path.map((p) => p.game);
        expect(games.slice(0, 151)).toEqual(Array.from({ length: 151 }, (_, i) => i));
        expect(games.slice(150)).toEqual(
            Array.from({ length: 11 }, (_, i) => 150 + i * 5).filter((g) => g <= 200),
        );
        expect(games[games.length - 1]).toBe(200);
    });

    it("starts every path at the points given, whatever the spread", () => {
        const f = forecastClimb({
            points: 1234,
            rates,
            wins: 5,
            games: 10,
            runs: 50,
            cap: 10,
        });
        expect(f.path[0]).toEqual({ game: 0, low: 1234, median: 1234, high: 1234 });
    });

    it("keeps low <= median <= high and never goes below zero points", () => {
        const f = forecastClimb({
            points: 30,
            rates: { gain: 20, loss: 50 },
            wins: 0,
            games: 40,
            runs: 200,
            cap: 60,
        });
        for (const p of f.path) {
            expect(p.low).toBeGreaterThanOrEqual(0);
            expect(p.low).toBeLessThanOrEqual(p.median);
            expect(p.median).toBeLessThanOrEqual(p.high);
        }
        // A player who loses nearly everything sits on the floor
        expect(f.path[f.path.length - 1].median).toBe(0);
    });

    it("never gets there for a target out of reach within the cap", () => {
        const f = forecastClimb({
            points: 0,
            rates: { gain: 1, loss: 1 },
            wins: 50,
            games: 100,
            runs: 50,
            cap: 20,
        });
        expect(f.games.low).toBe(Infinity);
        expect(f.games.median).toBe(Infinity);
        expect(f.games.high).toBe(Infinity);
    });

    it("takes a custom target, and reaches it faster at a better winrate", () => {
        const options = {
            points: 1000,
            rates,
            games: 100,
            target: 1400,
            runs: 200,
            cap: 300,
        };
        const strong = forecastClimb({ ...options, wins: 80 });
        const weak = forecastClimb({ ...options, wins: 30 });
        expect(strong.games.median).toBeLessThan(weak.games.median);
        expect(strong.games.low).toBeLessThanOrEqual(strong.games.median);
        expect(strong.games.median).toBeLessThanOrEqual(strong.games.high);
        expect(Number.isFinite(strong.games.median)).toBe(true);
    });

    it("plays no game with a cap of zero", () => {
        const f = forecastClimb({
            points: 100,
            rates,
            wins: 1,
            games: 2,
            runs: 10,
            cap: 0,
        });
        expect(f.path).toHaveLength(1);
        expect(f.games.median).toBe(Infinity);
    });

    it("is not thrown off by a record with more wins than games or a huge sample", () => {
        const f = forecastClimb({
            points: 1000,
            rates,
            wins: 500,
            games: 500,
            runs: 50,
            cap: 20,
        });
        expect(f.path.every((p) => Number.isFinite(p.median))).toBe(true);
        // A 95 percent ceiling per run: at least a few losses show up
        expect(f.path[f.path.length - 1].low).toBeLessThanOrEqual(
            f.path[f.path.length - 1].high,
        );
    });
});

// Pace

describe("gamesPerWeek", () => {
    const at = (day: number) => duoGame(day, day * DAY, true);

    it("is undefined without a game in the window", () => {
        expect(gamesPerWeek([], 30 * DAY, 0)).toBeUndefined();
        // All games older than two weeks
        expect(gamesPerWeek([at(1), at(2)], 30 * DAY, 0)).toBeUndefined();
        // All games before the duo started
        expect(gamesPerWeek([at(1)], 10 * DAY, 5 * DAY)).toBeUndefined();
    });

    it("never reads over less than a week: one evening is not a pace", () => {
        const now = 100 * DAY;
        const games = [0, 1, 2].map((i) => duoGame(i, now - 3 * HOUR + i, true));
        expect(gamesPerWeek(games, now, now - DAY)).toBeCloseTo(3, 10);
        expect(gamesPerWeek(games, now, now - 4 * HOUR)).toBeCloseTo(3, 10);
    });

    it("reads over the two last weeks, and over fewer days when the duo is younger", () => {
        const now = 100 * DAY;
        const games = [now - 13 * DAY, now - 6 * DAY, now - DAY].map((t, i) =>
            duoGame(i, t, true),
        );
        // 3 games in 14 days
        expect(gamesPerWeek(games, now, 0)).toBeCloseTo(1.5, 10);
        // Started 10 days ago: 2 games in 10 days
        expect(gamesPerWeek(games, now, now - 10 * DAY)).toBeCloseTo(
            (2 / 10) * 7,
            10,
        );
    });

    it("includes a game exactly at the start of the window and excludes the one before", () => {
        const now = 100 * DAY;
        const from = now - 14 * DAY;
        expect(gamesPerWeek([duoGame(1, from, true)], now, 0)).toBeCloseTo(0.5, 10);
        expect(gamesPerWeek([duoGame(1, from - 1, true)], now, 0)).toBeUndefined();
    });

    it("is undefined when the duo started in the future", () => {
        expect(gamesPerWeek([at(5)], 5 * DAY, 9 * DAY)).toBeUndefined();
    });
});

// Sessions

describe("currentSession", () => {
    it("is empty without a game or after a long break", () => {
        expect(currentSession([], 1000)).toEqual([]);
        const g = duoGame(1, 0, true);
        const end = g.playedAt + g.duration * 1000;
        expect(currentSession([g], end + SESSION_GAP + 1)).toEqual([]);
    });

    it("keeps a game that ended exactly three hours ago, not one millisecond more", () => {
        const g = duoGame(1, 0, true);
        const end = g.duration * 1000;
        expect(currentSession([g], end + SESSION_GAP)).toEqual([g]);
        expect(currentSession([g], end + SESSION_GAP + 1)).toEqual([]);
    });

    it("splits two games on a gap over three hours between the end and the next start", () => {
        const a = duoGame(1, 0, true);
        const endA = a.duration * 1000;
        const b = duoGame(2, endA + SESSION_GAP, true);
        const c = duoGame(3, endA + SESSION_GAP + 1, true);
        const now = c.playedAt + 3000_000;
        expect(currentSession([a, b], now).map((g) => g.gameId)).toEqual([1, 2]);
        expect(currentSession([a, c], now).map((g) => g.gameId)).toEqual([3]);
    });

    it("returns the games oldest first whatever the input order", () => {
        const games = [
            duoGame(3, 2 * HOUR, true),
            duoGame(1, 0, false),
            duoGame(2, HOUR, true),
        ];
        expect(currentSession(games, 3 * HOUR).map((g) => g.gameId)).toEqual([
            1, 2, 3,
        ]);
        // The input is left as it was
        expect(games.map((g) => g.gameId)).toEqual([3, 1, 2]);
    });

    it("stops at the first break going back, ignoring older games", () => {
        const old = duoGame(1, 0, true);
        const recent = duoGame(2, 10 * HOUR, true);
        expect(
            currentSession([old, recent], 10 * HOUR + HOUR).map((g) => g.gameId),
        ).toEqual([2]);
    });

    it("includes a game still in progress, started after now", () => {
        const g = duoGame(1, 5000, true);
        expect(currentSession([g], 1000)).toEqual([g]);
    });

    it("counts a game of no duration from its start", () => {
        const g = duoGame(1, 0, true, { duration: 0 });
        expect(currentSession([g], SESSION_GAP)).toEqual([g]);
        expect(currentSession([g], SESSION_GAP + 1)).toEqual([]);
    });
});

describe("streakOf", () => {
    it("is undefined for no game", () => {
        expect(streakOf([])).toBeUndefined();
    });

    it("is one for a single game", () => {
        expect(streakOf([duoGame(1, 0, false)])).toEqual({ win: false, count: 1 });
    });

    it("counts the run at the end, whatever the input order", () => {
        const games = [
            duoGame(3, 3 * HOUR, false),
            duoGame(1, 1 * HOUR, true),
            duoGame(4, 4 * HOUR, false),
            duoGame(2, 2 * HOUR, false),
            duoGame(5, 0, false),
        ];
        // By time: L(0) W(1) L(2) L(3) L(4)
        expect(streakOf(games)).toEqual({ win: false, count: 3 });
    });

    it("is the whole log when every game has the same result", () => {
        const games = [1, 2, 3, 4].map((i) => duoGame(i, i, true));
        expect(streakOf(games)).toEqual({ win: true, count: 4 });
    });

    it("breaks a tie on the time of two games the way they came in", () => {
        const win = duoGame(1, 1000, true);
        const loss = duoGame(2, 1000, false);
        expect(streakOf([win, loss])).toEqual({ win: false, count: 1 });
        expect(streakOf([loss, win])).toEqual({ win: true, count: 1 });
    });
});

describe("sessionVerdict", () => {
    const at = (n: number, win: boolean) => duoGame(n, n * HOUR / 2, win);
    const now = 100 * HOUR;

    it("is fresh for no game", () => {
        expect(sessionVerdict([], DEFAULT_RULES, now)).toEqual({ kind: "fresh" });
    });

    it("goes on after a win, whatever the losses before", () => {
        const session = [at(1, false), at(2, false), at(3, true)];
        expect(sessionVerdict(session, DEFAULT_RULES, now)).toEqual({
            kind: "go",
            lossStreak: 0,
        });
    });

    it("goes on after a single loss", () => {
        expect(sessionVerdict([at(1, true), at(2, false)], DEFAULT_RULES, now))
            .toEqual({ kind: "go", lossStreak: 1 });
    });

    it("pauses after two losses until the pause is over, to the millisecond", () => {
        const session = [at(1, true), at(2, false), at(3, false)];
        const end = session[2].playedAt + session[2].duration * 1000;
        const until = end + 15 * MINUTE;
        expect(sessionVerdict(session, DEFAULT_RULES, end)).toEqual({
            kind: "pause",
            until,
        });
        expect(sessionVerdict(session, DEFAULT_RULES, until - 1)).toEqual({
            kind: "pause",
            until,
        });
        expect(sessionVerdict(session, DEFAULT_RULES, until)).toEqual({
            kind: "go",
            lossStreak: 2,
        });
    });

    it("stops at three losses even if the pause would be over, then the game cap", () => {
        const three = [at(1, false), at(2, false), at(3, false)];
        expect(sessionVerdict(three, DEFAULT_RULES, now)).toEqual({
            kind: "stop",
            reason: "losses",
        });
        const six = Array.from({ length: 6 }, (_, i) => at(i + 1, i % 2 === 0));
        expect(sessionVerdict(six, DEFAULT_RULES, now)).toEqual({
            kind: "stop",
            reason: "games",
        });
    });

    it("names the losses first when both limits are hit", () => {
        const six = Array.from({ length: 6 }, (_, i) => at(i + 1, i < 3));
        // W W W L L L
        expect(sessionVerdict(six, DEFAULT_RULES, now)).toEqual({
            kind: "stop",
            reason: "losses",
        });
    });

    it("stops before pausing when the game cap is hit during a pause", () => {
        const rules = { ...DEFAULT_RULES, maxGames: 2 };
        const session = [at(1, false), at(2, false)];
        expect(sessionVerdict(session, rules, session[1].playedAt)).toEqual({
            kind: "stop",
            reason: "games",
        });
    });

    it("has no pause when the pause is zero minutes", () => {
        const rules = { ...DEFAULT_RULES, pauseMinutes: 0 };
        const session = [at(1, false), at(2, false)];
        const end = session[1].playedAt + session[1].duration * 1000;
        expect(sessionVerdict(session, rules, end)).toEqual({
            kind: "go",
            lossStreak: 2,
        });
    });

    it("reads the games in time order whatever the order given", () => {
        const session = [at(3, false), at(1, true), at(2, false)];
        const verdict = sessionVerdict(session, DEFAULT_RULES, session[0].playedAt);
        expect(verdict.kind).toBe("pause");
    });
});

// Weeks

describe("weekStart", () => {
    const local = (y: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0) =>
        new Date(y, m - 1, d, h, min, s, ms).getTime();

    it("is the same Monday midnight for a time at midnight on Monday", () => {
        // 5 January 2026 is a Monday
        expect(weekStart(local(2026, 1, 5))).toBe(local(2026, 1, 5));
    });

    it("maps a whole week to its Monday, down to the last millisecond of Sunday", () => {
        const monday = local(2026, 1, 5);
        for (const t of [
            local(2026, 1, 5, 0, 0, 0, 1),
            local(2026, 1, 7, 12),
            local(2026, 1, 10, 23, 59),
            local(2026, 1, 11, 23, 59, 59, 999),
        ]) {
            expect(weekStart(t)).toBe(monday);
        }
        expect(weekStart(local(2026, 1, 12))).toBe(local(2026, 1, 12));
        expect(weekStart(local(2026, 1, 11, 23, 59, 59, 999) + 1)).toBe(
            local(2026, 1, 12),
        );
    });

    it("is a Monday at 00:00:00.000 for any time", () => {
        for (let i = 0; i < 60; i++) {
            const d = new Date(weekStart(1_700_000_000_000 + i * 37 * HOUR));
            expect(d.getDay()).toBe(1);
            expect([d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()]).toEqual([0, 0, 0, 0]);
        }
    });

    it("crosses a year boundary", () => {
        // Thursday 1 January 2026
        expect(weekStart(local(2026, 1, 1, 15))).toBe(local(2025, 12, 29));
    });

    it("is idempotent", () => {
        const t = local(2026, 3, 29, 23, 30);
        expect(weekStart(weekStart(t))).toBe(weekStart(t));
    });

    it("stays on the right Monday around a daylight saving change", () => {
        // The clocks change on the last Sunday of March in Europe and the
        // second one in the US: a local Monday midnight stays a Monday
        for (const [y, m, d] of [
            [2026, 3, 29],
            [2026, 3, 8],
            [2026, 10, 25],
            [2026, 11, 1],
        ]) {
            const sunday = local(y, m, d, 23, 30);
            const start = new Date(weekStart(sunday));
            expect(start.getDay()).toBe(1);
            expect(start.getHours()).toBe(0);
            expect(sunday - start.getTime()).toBeLessThan(7 * DAY + 2 * HOUR);
            expect(sunday - start.getTime()).toBeGreaterThan(6 * DAY);
        }
    });
});

describe("weeklySummaries", () => {
    const local = (y: number, m: number, d: number, h = 0, min = 0) =>
        new Date(y, m - 1, d, h, min).getTime();

    it("is empty for no game", () => {
        expect(weeklySummaries([], () => "x")).toEqual([]);
    });

    it("puts Sunday night and Monday morning in two weeks, newest first", () => {
        const games = [
            duoGame(1, local(2026, 1, 11, 23, 59), true),
            duoGame(2, local(2026, 1, 12, 0, 0), false),
            duoGame(3, local(2026, 1, 12, 10, 0), true),
        ];
        const weeks = weeklySummaries(games, () => undefined);
        expect(weeks.map((w) => [w.start, w.games, w.wins])).toEqual([
            [local(2026, 1, 12), 2, 1],
            [local(2026, 1, 5), 1, 1],
        ]);
    });

    it("sorts the weeks whatever the order of the games", () => {
        const games = [
            duoGame(1, local(2026, 1, 20), true),
            duoGame(2, local(2026, 1, 6), true),
            duoGame(3, local(2026, 1, 13), true),
        ];
        const starts = weeklySummaries(games, () => undefined).map((w) => w.start);
        expect(starts).toEqual([...starts].sort((a, b) => b - a));
        expect(starts).toHaveLength(3);
    });

    it("asks for the cause of losses only, and ignores a loss without a cause", () => {
        const asked: number[] = [];
        const games = [
            duoGame(1, local(2026, 1, 5, 12), true),
            duoGame(2, local(2026, 1, 5, 13), false),
            duoGame(3, local(2026, 1, 5, 14), false),
        ];
        const [week] = weeklySummaries(games, (id) => {
            asked.push(id);
            return id === 2 ? "lane" : undefined;
        });
        expect(asked).toEqual([2, 3]);
        expect(week.lossCauses).toEqual([["lane", 1]]);
        expect(week.games).toBe(3);
        expect(week.wins).toBe(1);
    });

    it("lists the causes most frequent first and keeps a tie in the order met", () => {
        const causes: Record<number, string> = {
            1: "tilt",
            2: "lane",
            3: "lane",
            4: "draft",
            5: "lane",
            6: "tilt",
        };
        const games = [1, 2, 3, 4, 5, 6].map((i) =>
            duoGame(i, local(2026, 1, 5, 10 + i), false),
        );
        const [week] = weeklySummaries(games, (id) => causes[id]);
        expect(week.lossCauses).toEqual([
            ["lane", 3],
            ["tilt", 2],
            ["draft", 1],
        ]);
    });

    it("has no loss cause for a week of wins", () => {
        const [week] = weeklySummaries(
            [duoGame(1, local(2026, 1, 5), true)],
            () => "never asked",
        );
        expect(week.lossCauses).toEqual([]);
    });
});

// Pairs and the log

describe("playedPairs", () => {
    const pair = (id: number, mine: string, theirs: string, win: boolean) =>
        duoGame(id, id, win, {
            me: { championKey: mine, kills: 0, deaths: 0, assists: 0 },
            partner: { championKey: theirs, kills: 0, deaths: 0, assists: 0 },
        });

    it("is empty for no game", () => {
        expect(playedPairs([])).toEqual([]);
    });

    it("keeps (mine, theirs) apart from (theirs, mine)", () => {
        const pairs = playedPairs([pair(1, "1", "2", true), pair(2, "2", "1", false)]);
        expect(pairs).toHaveLength(2);
        expect(pairs.find((p) => p.mine === "1")).toMatchObject({
            theirs: "2",
            games: 1,
            wins: 1,
        });
    });

    it("sorts by games, then wins, and keeps a full tie in the order met", () => {
        const pairs = playedPairs([
            pair(1, "1", "1", false),
            pair(2, "2", "2", true),
            pair(3, "3", "3", false),
            pair(4, "3", "3", true),
            pair(5, "3", "3", true),
            pair(6, "4", "4", true),
            pair(7, "4", "4", false),
        ]);
        expect(pairs.map((p) => p.mine)).toEqual(["3", "4", "2", "1"]);
        expect(pairs[0]).toEqual({ mine: "3", theirs: "3", games: 3, wins: 2 });
    });

    it("does not mutate the games", () => {
        const games = [pair(1, "1", "2", true)];
        const copy = JSON.parse(JSON.stringify(games));
        playedPairs(games);
        expect(games).toEqual(copy);
    });
});

describe("queueOf", () => {
    it("is ranked for a game kept before normals were followed", () => {
        expect(queueOf(duoGame(1, 0, true))).toBe("ranked");
        expect(queueOf(duoGame(1, 0, true, { queue: "normal" }))).toBe("normal");
    });
});

// Reading the client's games

const lcu = (
    gameId: number,
    over: Partial<LcuGame> = {},
    players: { puuid?: string; team: number; champion?: number; name?: string; tag?: string; summoner?: string }[] = [
        { puuid: "me", team: 100, champion: 1 },
        { puuid: "duo", team: 100, champion: 2 },
        { puuid: "foe", team: 200, champion: 3 },
    ],
): LcuGame => ({
    gameId,
    gameCreation: 1000,
    gameDuration: 1800,
    queueId: 420,
    participants: players.map((p, i) => ({
        participantId: i + 1,
        teamId: p.team,
        championId: p.champion,
        stats: { win: p.team === 100 },
    })),
    participantIdentities: players.map((p, i) => ({
        participantId: i + 1,
        player: {
            puuid: p.puuid,
            gameName: p.name ?? p.puuid,
            tagLine: p.tag,
            summonerName: p.summoner,
        },
    })),
    ...over,
});

describe("playerName", () => {
    it("builds the Riot ID, or the bare name without a tag", () => {
        expect(playerName({ player: { gameName: "Bob", tagLine: "EUW" } })).toBe("Bob#EUW");
        expect(playerName({ player: { gameName: "Bob" } })).toBe("Bob");
        expect(playerName({ player: { gameName: "Bob", tagLine: "" } })).toBe("Bob");
    });

    it("falls back to the old summoner name, then to a placeholder", () => {
        expect(playerName({ player: { summonerName: "Old" } })).toBe("Old");
        expect(playerName({ player: { gameName: "", summonerName: "Old" } })).toBe("Old");
        expect(playerName({ player: {} })).toBe("Joueur");
        expect(playerName({})).toBe("Joueur");
        expect(playerName(undefined)).toBe("Joueur");
    });
});

describe("sameRiotId", () => {
    it("ignores case and the spaces around the tag separator and the ends", () => {
        expect(sameRiotId("Bob#EUW", "bob#euw")).toBe(true);
        expect(sameRiotId("  Bob # EUW ", "bob#euw")).toBe(true);
        expect(sameRiotId("Bob#EUW", "Bob#NA1")).toBe(false);
        expect(sameRiotId("Bob#EUW", "Bobby#EUW")).toBe(false);
    });

    it("does not equate an ID with a tag and the same name without one", () => {
        expect(sameRiotId("Bob#EUW", "Bob")).toBe(false);
    });

    it("keeps spaces inside a name", () => {
        expect(sameRiotId("Big Bob#EUW", "BigBob#EUW")).toBe(false);
        expect(sameRiotId("Big Bob#EUW", "big bob#euw")).toBe(true);
    });
});

describe("findPlayer and findFriend", () => {
    it("finds a player of a game by Riot ID, any case", () => {
        const game = lcu(1, {}, [
            { puuid: "a", team: 100, name: "Alice", tag: "EUW" },
            { puuid: "b", team: 100, name: "Bob", tag: "EUW" },
        ]);
        expect(findPlayer(game, "bob # euw")).toEqual({ puuid: "b", name: "Bob#EUW" });
        expect(findPlayer(game, "carol#EUW")).toBeUndefined();
        expect(findPlayer({}, "bob#euw")).toBeUndefined();
    });

    it("skips a player without a puuid", () => {
        const game = lcu(1, {}, [{ team: 100, name: "Ghost", tag: "EUW" }]);
        expect(findPlayer(game, "ghost#euw")).toBeUndefined();
    });

    it("finds a friend and skips entries that are not usable", () => {
        const friends = [
            null,
            "text",
            { gameName: "NoPuuid", gameTag: "EUW" },
            { puuid: "x" },
            { puuid: "p1", gameName: "Bob", gameTag: "EUW" },
            { puuid: "p2", gameName: "Solo" },
        ];
        expect(findFriend(friends, "BOB#euw")).toEqual({ puuid: "p1", name: "Bob#EUW" });
        expect(findFriend(friends, "solo")).toEqual({ puuid: "p2", name: "Solo" });
        expect(findFriend(friends, "nopuuid#euw")).toBeUndefined();
        expect(findFriend(friends, "Bob")).toBeUndefined();
    });

    it("has no friend in anything but a list", () => {
        for (const raw of [undefined, null, {}, "x", 3, { length: 1 }]) {
            expect(findFriend(raw, "bob#euw")).toBeUndefined();
        }
        expect(findFriend([], "bob#euw")).toBeUndefined();
    });
});

describe("pendingDuoGameIds: edges", () => {
    const pending = (history: LcuGame[], since = 0, known = new Set<number>()) =>
        pendingDuoGameIds(history, since, known);

    it("keeps each followed queue and no other", () => {
        const queues = [420, 400, 430, 480, 490, 440, 450, 700, 0, 1700];
        const ids = pending(queues.map((q, i) => lcu(i + 1, { queueId: q })));
        expect(ids).toEqual([1, 2, 3, 4, 5]);
    });

    it("takes the start date and the five minute floor as inclusive", () => {
        expect(pending([lcu(1, { gameCreation: 99 })], 100)).toEqual([]);
        expect(pending([lcu(1, { gameCreation: 100 })], 100)).toEqual([1]);
        expect(pending([lcu(1, { gameDuration: 299 })])).toEqual([]);
        expect(pending([lcu(1, { gameDuration: 300 })])).toEqual([1]);
    });

    it("treats a game with no creation date as the epoch", () => {
        expect(pending([lcu(1, { gameCreation: undefined })], 0)).toEqual([1]);
        expect(pending([lcu(1, { gameCreation: undefined })], 1)).toEqual([]);
    });

    it("skips known games and games without an id, and handles no history", () => {
        expect(pending([lcu(1), lcu(2)], 0, new Set([1]))).toEqual([2]);
        expect(pending([lcu(1, { gameId: undefined })])).toEqual([]);
        expect(pending([])).toEqual([]);
        // A game with id 0 is a game
        expect(pending([lcu(0)])).toEqual([0]);
    });
});

describe("parseDuoGame: edges", () => {
    it("is undefined for a game without an id or with a missing champion", () => {
        expect(parseDuoGame(lcu(1, { gameId: undefined }), "me", "duo")).toBeUndefined();
        const noMe = lcu(1, {}, [
            { puuid: "me", team: 100 },
            { puuid: "duo", team: 100, champion: 2 },
        ]);
        expect(parseDuoGame(noMe, "me", "duo")).toBeUndefined();
        const noPartner = lcu(1, {}, [
            { puuid: "me", team: 100, champion: 1 },
            { puuid: "duo", team: 100 },
        ]);
        expect(parseDuoGame(noPartner, "me", "duo")).toBeUndefined();
    });

    it("tells a partner on the other team from one missing, before reading their champion", () => {
        const foe = lcu(1, {}, [
            { puuid: "me", team: 100, champion: 1 },
            { puuid: "duo", team: 200 },
        ]);
        expect(parseDuoGame(foe, "me", "duo")).toBeNull();
        expect(parseDuoGame(lcu(1), "me", "stranger")).toBeNull();
    });

    it("reads a game with no stats, date or duration as a loss at zero", () => {
        const game = lcu(1, { gameCreation: undefined, gameDuration: undefined });
        game.participants!.forEach((p) => (p.stats = undefined));
        expect(parseDuoGame(game, "me", "duo")).toMatchObject({
            playedAt: 0,
            duration: 0,
            win: false,
            me: { kills: 0, deaths: 0, assists: 0 },
        });
    });

    it("marks every queue but ranked solo/duo as normal", () => {
        expect(parseDuoGame(lcu(1, { queueId: 420 }), "me", "duo")?.queue).toBe("ranked");
        for (const queueId of [400, 430, 480, 490, 440, undefined]) {
            expect(parseDuoGame(lcu(1, { queueId }), "me", "duo")?.queue).toBe("normal");
        }
    });
});

describe("frequentAllies: edges", () => {
    it("is empty for no game, a lone game, or a game you are not in", () => {
        expect(frequentAllies([], "me")).toEqual([]);
        expect(frequentAllies([lcu(1)], "me")).toEqual([]);
        expect(frequentAllies([lcu(1), lcu(2)], "stranger")).toEqual([]);
    });

    it("counts a teammate met twice, not an opponent met twice", () => {
        const allies = frequentAllies([lcu(1), lcu(2)], "me");
        expect(allies.map((a) => [a.puuid, a.games])).toEqual([["duo", 2]]);
    });

    it("does not count yourself, nor players without a puuid", () => {
        const game = (id: number) =>
            lcu(id, {}, [
                { puuid: "me", team: 100 },
                { team: 100, name: "Ghost" },
            ]);
        expect(frequentAllies([game(1), game(2)], "me")).toEqual([]);
    });

    it("sorts by games, then by the latest game", () => {
        const withAllies = (id: number, at: number, allies: string[]) =>
            lcu(
                id,
                { gameCreation: at },
                [
                    { puuid: "me", team: 100 },
                    ...allies.map((puuid) => ({ puuid, team: 100 })),
                ],
            );
        const games = [
            withAllies(1, 100, ["a", "b", "c"]),
            withAllies(2, 200, ["a", "b"]),
            withAllies(3, 300, ["a", "c"]),
            withAllies(4, 400, ["b", "d"]),
        ];
        const result = frequentAllies(games, "me");
        // a: 3 games, b: 3 games (latest 400), c: 2 games, d: 1
        expect(result.map((a) => [a.puuid, a.games, a.lastPlayed])).toEqual([
            ["b", 3, 400],
            ["a", 3, 300],
            ["c", 2, 300],
        ]);
    });

    it("keeps the name of the latest game even when games come oldest last", () => {
        const named = (id: number, at: number, name: string) =>
            lcu(id, { gameCreation: at }, [
                { puuid: "me", team: 100 },
                { puuid: "duo", team: 100, name, tag: "EUW" },
            ]);
        const [ally] = frequentAllies(
            [named(1, 500, "NewName"), named(2, 100, "OldName")],
            "me",
        );
        expect(ally.name).toBe("NewName#EUW");
        expect(ally.lastPlayed).toBe(500);
    });
});
