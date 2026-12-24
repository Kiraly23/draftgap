/**
 * Does the exposure of a pick hold from one window to the next, and is it more
 * than how much the champion is played?
 *
 *   bun run apps/backtest/src/exposure-measure.ts <older 30 days> <newer 30 days>
 *
 * Exploratory while the two windows share days: they then agree in part
 * because they hold the same games. To be run again on windows apart.
 */
import type { AnalyzeDraftConfig } from "@draftgap/core/src/draft/analysis";
import { rolePickrates } from "@draftgap/core/src/draft/pickrate";
import { PLAUSIBLE_PICKRATE } from "@draftgap/core/src/draft/pick-order";
import {
    exposureScale,
    laneAnswers,
    lanesOf,
    pickExposure,
} from "@draftgap/core/src/draft/robustness";
import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import { displayNameByRole, ROLES } from "@draftgap/core/src/models/Role";
import { POINT } from "./simulation";

const load = async (path: string) => (await Bun.file(path).json()) as Dataset;
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
function correlation(a: number[], b: number[]) {
    const [ma, mb] = [mean(a), mean(b)];
    let ab = 0;
    let aa = 0;
    let bb = 0;
    a.forEach((x, i) => {
        ab += (x - ma) * (b[i] - mb);
        aa += (x - ma) ** 2;
        bb += (b[i] - mb) ** 2;
    });
    return ab / Math.sqrt(aa * bb);
}

const [olderPath, newerPath] = process.argv.slice(2);
if (!olderPath || !newerPath) throw new Error("Deux fichiers sont attendus");
const older = await load(olderPath);
const newer = await load(newerPath);
const DAY = 86_400_000;
const apart = Math.round(
    (new Date(newer.date).getTime() - new Date(older.date).getTime()) / DAY,
);
console.log(
    `${older.date} → ${newer.date} : ${Math.max(0, 30 - apart)} jours en commun sur 30\n`,
);
const settings = (data: Dataset): AnalyzeDraftConfig => ({
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 0,
    priorGames: data.priorGames,
});
const [oldConfig, newConfig] = [settings(older), settings(newer)];

const start = performance.now();
const words = [
    exposureScale(older, oldConfig),
    exposureScale(newer, newConfig),
];
console.table(
    ROLES.map((role) => {
        const share = [rolePickrates(older), rolePickrates(newer)];
        const keys = Object.keys(newer.championData).filter((k) =>
            share.every((s) => s(k, role) >= PLAUSIBLE_PICKRATE),
        );
        const points = (data: Dataset, config: AnalyzeDraftConfig) =>
            keys.map(
                (k) =>
                    pickExposure(data, k, role, [], [], config)!.points / POINT,
            );
        const [a, b] = [points(older, oldConfig), points(newer, newConfig)];
        const said = keys.map((k) => words.map((w) => w(k, role)));
        const sorted = [...b].sort((x, y) => x - y);
        const answers = keys.flatMap((k) =>
            keys.flatMap((o) =>
                k === o
                    ? []
                    : laneAnswers(
                          newer,
                          k,
                          role,
                          new Map([[lanesOf(role)[0], o]]),
                          newConfig,
                      ),
            ),
        );
        return {
            rôle: displayNameByRole[role],
            champions: keys.length,
            "pts, 10e à 90e": `${sorted[Math.floor(0.1 * keys.length)].toFixed(1)} à ${sorted[Math.floor(0.9 * keys.length)].toFixed(1)}`,
            "corrélation entre fenêtres": correlation(a, b).toFixed(2),
            "même mot": `${Math.round((100 * said.filter(([x, y]) => x === y).length) / keys.length)} %`,
            "mot opposé": said.filter(
                ([x, y]) =>
                    (x === "low" && y === "high") ||
                    (x === "high" && y === "low"),
            ).length,
            "corrélation avec la popularité": correlation(
                b,
                keys.map((k) => Math.log(share[1](k, role))),
            ).toFixed(2),
            "matchups nets": `${Math.round((100 * answers.filter((x) => x.clear).length) / answers.length)} %`,
        };
    }),
);
console.log(`${Math.round(performance.now() - start)} ms en tout`);
const timed = performance.now();
for (let i = 0; i < 50; i++)
    pickExposure(
        newer,
        Object.keys(newer.championData)[i],
        3,
        [],
        [],
        newConfig,
    );
console.log(
    `${((performance.now() - timed) / 50).toFixed(2)} ms par pick en botlane`,
);

console.log("\nLe mot après les bans");
const word = words[1];
console.table(
    ROLES.map((role) => {
        const share = rolePickrates(newer);
        const keys = Object.keys(newer.championData).filter(
            (k) => share(k, role) >= PLAUSIBLE_PICKRATE,
        );
        const popular = [...Object.keys(newer.championData)]
            .sort(
                (a, b) =>
                    Math.max(...ROLES.map((r) => share(b, r))) -
                    Math.max(...ROLES.map((r) => share(a, r))),
            )
            .slice(0, 10);
        const after = (bans: (key: string) => string[]) => {
            let lower = 0;
            let higher = 0;
            for (const key of keys) {
                const now = pickExposure(
                    newer,
                    key,
                    role,
                    [],
                    [],
                    newConfig,
                    bans(key),
                )!;
                const order = ["low", "medium", "high"];
                const step =
                    order.indexOf(word(key, role, now)!) -
                    order.indexOf(word(key, role)!);
                if (step < 0) lower++;
                if (step > 0) higher++;
            }
            const pct = (x: number) => Math.round((100 * x) / keys.length);
            return `${pct(lower)} % baisse, ${pct(higher)} % monte`;
        };
        const feared = (key: string) =>
            pickExposure(newer, key, role, [], [], newConfig)!.feared.map(
                (f) => f.championKey,
            );
        return {
            rôle: displayNameByRole[role],
            "pire contre banni": after((k) => feared(k).slice(0, 1)),
            "trois contres bannis": after(feared),
            "dix plus joués bannis": after((k) =>
                popular.filter((p) => p !== k),
            ),
        };
    }),
);
