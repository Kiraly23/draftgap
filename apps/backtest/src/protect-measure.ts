/**
 * What a protective ban is worth to one pick, against other ways to ban, and
 * whether it holds on another window than the one it was chosen on.
 *
 *   bun run apps/backtest/src/protect-measure.ts <older 30 days> <newer 30 days>
 */
import type { AnalyzeDraftConfig } from "@draftgap/core/src/draft/analysis";
import { rolePickrates } from "@draftgap/core/src/draft/pickrate";
import { PLAUSIBLE_PICKRATE } from "@draftgap/core/src/draft/pick-order";
import { protectiveBans } from "@draftgap/core/src/draft/protect";
import { pickExposure } from "@draftgap/core/src/draft/robustness";
import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import { displayNameByRole, ROLES } from "@draftgap/core/src/models/Role";
import { POINT } from "./simulation";

const load = async (path: string) => (await Bun.file(path).json()) as Dataset;
const [olderPath, newerPath] = process.argv.slice(2);
if (!olderPath || !newerPath) throw new Error("Deux fichiers sont attendus");
const older = await load(olderPath);
const newer = await load(newerPath);
const settings = (data: Dataset): AnalyzeDraftConfig => ({
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 0,
    priorGames: data.priorGames,
});
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;

console.table(
    ROLES.map((role) => {
        const share = rolePickrates(newer);
        const before = rolePickrates(older);
        const keys = Object.keys(newer.championData).filter(
            (k) =>
                share(k, role) >= PLAUSIBLE_PICKRATE &&
                before(k, role) >= PLAUSIBLE_PICKRATE,
        );
        const popular = [...keys].sort((a, b) => share(b, role) - share(a, role));
        const gain = (key: string, bans: string[]) => {
            const [then, now] = [bans, []].map(
                (b) =>
                    pickExposure(newer, key, role, [], [], settings(newer), b)!,
            );
            return {
                saved: (then.expected - now.expected) / POINT,
                exposure: (now.points - then.points) / POINT,
            };
        };
        const rows = keys.map((key, i) => {
            const chosen = (data: Dataset) =>
                protectiveBans(data, key, role, [], [], settings(data)).map(
                    (b) => b.championKey,
                );
            const [now, past] = [chosen(newer), chosen(older)];
            const top = popular.find((k) => k !== key)!;
            const random = keys[(i * 7 + 3) % keys.length];
            return {
                best: gain(key, now.slice(0, 1)),
                three: gain(key, now),
                past: gain(key, past.slice(0, 1)),
                popular: gain(key, [top]),
                random: gain(key, random === key ? [] : [random]),
                same: now[0] === past[0],
            };
        });
        const points = (pick: (r: (typeof rows)[number]) => number) =>
            mean(rows.map(pick)).toFixed(2);
        return {
            rôle: displayNameByRole[role],
            "gain : meilleur ban": points((r) => r.best.saved),
            "les trois": points((r) => r.three.saved),
            "choisi sur l'autre fenêtre": points((r) => r.past.saved),
            "le plus joué": points((r) => r.popular.saved),
            "au hasard": points((r) => r.random.saved),
            "baisse d'exposition": points((r) => r.best.exposure),
            "même ban": `${Math.round(100 * mean(rows.map((r) => +r.same)))} %`,
        };
    }),
);
const start = performance.now();
const keys = Object.keys(newer.championData).slice(0, 50);
for (const key of keys) protectiveBans(newer, key, 3, [], [], settings(newer));
console.log(
    `${((performance.now() - start) / keys.length).toFixed(1)} ms par pick en botlane`,
);
