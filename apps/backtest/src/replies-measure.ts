/**
 * Do players answer the champion they face, and by how much?
 *
 *   bun run apps/backtest/src/replies-measure.ts <older 30 days> <newer 30 days>
 *
 * The datasets do not say who picked first. Yet if the second to pick leans
 * towards what beats the first, by a factor e^(λ × advantage), lopsided
 * matchups are played more than popularity alone predicts, whoever is
 * favoured: half of the games lean one way, half the other, so a pair is
 * played cosh(λ × advantage) times what is expected. That is what is fitted
 * here. Bans pull the other way, as players ban what beats them: what is
 * found is the balance of the two.
 *
 * The advantages come from the older file and the counts from the newer one.
 * Roles that do not face each other are measured the same way: nobody picks a
 * marksman against the enemy top, so what they show is not counterpicking.
 */
import {
    analyzeMatchup,
    matchupPriorGames,
} from "@draftgap/core/src/draft/analysis";
import { getStats } from "@draftgap/core/src/draft/utils";
import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import {
    displayNameByRole,
    ROLES,
    type Role,
} from "@draftgap/core/src/models/Role";
import {
    getPriorGames,
    resolvePublishedPriorGames,
} from "@draftgap/core/src/risk/risk-level";
import { POINT } from "./simulation";

const MIN_SHARE = 0.005;
type Cell = { i: number; j: number; n: number; a: number };

const load = async (path: string) => (await Bun.file(path).json()) as Dataset;

const played = (data: Dataset, role: Role) => {
    const keys = Object.keys(data.championData);
    const total = keys.reduce((s, k) => s + getStats(data, k, role).games, 0);
    return keys.filter((k) => getStats(data, k, role).games > MIN_SHARE * total);
};

/** Counts expected from popularity alone, a champion never facing itself. */
function independent(cells: Cell[], rows: number, columns: number) {
    const r = new Float64Array(rows).fill(1);
    const c = new Float64Array(columns).fill(1);
    for (let step = 0; step < 60; step++) {
        const seen = new Float64Array(rows);
        const fit = new Float64Array(rows);
        for (const { i, j, n } of cells) {
            seen[i] += n;
            fit[i] += c[j];
        }
        for (let i = 0; i < rows; i++) r[i] = fit[i] ? seen[i] / fit[i] : 0;
        const seenC = new Float64Array(columns);
        const fitC = new Float64Array(columns);
        for (const { i, j, n } of cells) {
            seenC[j] += n;
            fitC[j] += r[i];
        }
        for (let j = 0; j < columns; j++) c[j] = fitC[j] ? seenC[j] / fitC[j] : 0;
    }
    return cells.map(({ i, j }) => r[i] * c[j]);
}

/** Extra plays by squared point of advantage, weighted by expected games. */
function slope(cells: Cell[], expected: number[]) {
    let sw = 0;
    let sx = 0;
    let sy = 0;
    cells.forEach(({ a, n }, k) => {
        sw += expected[k];
        sx += expected[k] * a * a;
        sy += n - expected[k];
    });
    let sxx = 0;
    let sxy = 0;
    cells.forEach(({ a, n }, k) => {
        const x = a * a - sx / sw;
        sxx += expected[k] * x * x;
        sxy += expected[k] * x * (n / expected[k] - 1 - sy / sw);
    });
    return sxy / sxx;
}

/** Bits by which knowing one champion tells the other. */
function information(cells: Cell[], expected: number[]) {
    const total = cells.reduce((s, c) => s + c.n, 0);
    // What chance alone adds, by the usual correction
    const bias = cells.length / (2 * total * Math.LN2);
    return (
        cells.reduce(
            (s, c, k) =>
                c.n > 0 ? s + (c.n / total) * Math.log2(c.n / expected[k]) : s,
            0,
        ) - bias
    );
}

function table(
    older: Dataset,
    newer: Dataset,
    mine: Role,
    theirs: Role,
    type: "matchup" | "duo",
) {
    const priors = getPriorGames(
        "medium",
        resolvePublishedPriorGames(older.priorGames),
    );
    const rows = played(newer, mine);
    const columns = played(newer, theirs);
    const cells: Cell[] = [];
    rows.forEach((x, i) =>
        columns.forEach((y, j) => {
            if (x === y) return;
            const n =
                type === "matchup"
                    ? getStats(newer, x, mine, "matchup", theirs, y).games
                    : getStats(newer, x, mine, "duo", theirs, y).games;
            const a =
                type === "matchup"
                    ? analyzeMatchup(
                          older,
                          mine,
                          x,
                          theirs,
                          y,
                          matchupPriorGames(priors, mine, theirs),
                      ).rating / POINT
                    : 0;
            cells.push({ i, j, n, a });
        }),
    );
    return { cells, rows: rows.length, columns: columns.length };
}

const [olderPath, newerPath] = process.argv.slice(2);
if (!olderPath || !newerPath) throw new Error("Deux fichiers sont attendus");
const older = await load(olderPath);
const newer = await load(newerPath);
console.log(`Avantages : ${older.date} · fréquences : ${newer.date}\n`);

console.table(
    ROLES.flatMap((mine) =>
        ROLES.filter((r) => r >= mine).map((theirs) => {
            const t = table(older, newer, mine, theirs, "matchup");
            const expected = independent(t.cells, t.rows, t.columns);
            const value = slope(t.cells, expected);
            // Champions are drawn again, not games: they are what differs
            const draws = Array.from({ length: 200 }, () => {
                const count = Array.from({ length: t.rows }, () => 0);
                for (let k = 0; k < t.rows; k++)
                    count[Math.floor(Math.random() * t.rows)]++;
                const kept = t.cells
                    .map((c, k) => ({ c, e: expected[k] * count[c.i] }))
                    .filter(({ e }) => e > 0);
                return slope(
                    kept.map(({ c }) => ({ ...c, n: c.n * count[c.i] })),
                    kept.map(({ e }) => e),
                );
            }).sort((x, y) => x - y);
            const lambda = (v: number) =>
                (Math.sign(v) * Math.sqrt(2 * Math.abs(v))).toFixed(3);
            return {
                rôles: `${displayNameByRole[mine]} / ${displayNameByRole[theirs]}`,
                "en face": mine === theirs || (mine === 3 && theirs === 4),
                "% de parties en plus par point²": (value * 100).toFixed(2),
                "90 %": `${(draws[10] * 100).toFixed(2)} à ${(draws[189] * 100).toFixed(2)}`,
                "λ par point (signe du carré)": lambda(value),
                bits: information(t.cells, expected).toFixed(4),
            };
        }),
    ),
);
console.log("Même équipe : ce que l'allié déjà choisi dit du pick\n");
console.table(
    ROLES.flatMap((mine) =>
        ROLES.filter((r) => r > mine).map((theirs) => {
            const t = table(older, newer, mine, theirs, "duo");
            return {
                rôles: `${displayNameByRole[mine]} + ${displayNameByRole[theirs]}`,
                bits: information(
                    t.cells,
                    independent(t.cells, t.rows, t.columns),
                ).toFixed(4),
            };
        }),
    ),
);
