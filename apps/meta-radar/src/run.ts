/** Une tâche de recherche, écrite dans out/. Lancer plusieurs en parallèle. */
import { mkdirSync } from "node:fs";
import { loadPatch } from "./data";
import { STAGES } from "./scenarios";
import { beam, everyRune, exhaustive } from "./search";

const [mode, version, champion, stageName, part = "0", parts = "1"] =
    process.argv.slice(2);
const patch = await loadPatch(version);
const stage = STAGES.find((s) => s.name.startsWith(stageName))!;
const started = performance.now();
const found =
    mode === "runes"
        ? everyRune(patch, champion, stage, +part, +parts)
        : mode === "tout"
          ? exhaustive(patch, champion, stage, +part, +parts)
          : beam(patch, champion, stage, +(process.argv[6] ?? 150));
mkdirSync(`${import.meta.dir}/../out`, { recursive: true });
await Bun.write(
    `${import.meta.dir}/../out/${mode}-${version}-${champion}-${stageName}-${part}.json`,
    JSON.stringify(found),
);
console.log(
    mode,
    version,
    champion,
    stage.name,
    part,
    found.length,
    "builds",
    ((performance.now() - started) / 1000).toFixed(1),
    "s",
);
