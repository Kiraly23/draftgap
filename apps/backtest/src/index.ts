import "dotenv/config";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { evaluateChronologically, type Sample } from "@draftgap/core/src/backtest/temporal";
import { verdictText } from "./report";
import { isEloBracket } from "@draftgap/core/src/models/rank/elo-bracket";
import { RiskLevel } from "@draftgap/core/src/risk/risk-level";
import { readArchived, recordedSamples, tally, type Archive, type Cohort, type Exclusion } from "./samples";
import { DATASET_VERSION } from "@draftgap/core/src/models/dataset/Dataset";
import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import { fetchDrafts, getPuuid, type DatedDraft } from "./riot";

const DATASET_BASE_URL =
    process.env.DATASET_BASE_URL || "https://bucket.draftgap.com";

function arg(name: string, fallback?: string) {
    const index = process.argv.indexOf(`--${name}`);
    const value = index === -1 ? undefined : process.argv[index + 1];
    return value ?? fallback;
}

async function loadDatasets(elo: string) {
    const url = (name: string) =>
        `${DATASET_BASE_URL}/datasets/v${DATASET_VERSION}/${elo}/${name}.json`;

    async function read(name: string) {
        const response = await fetch(url(name));
        if (!response.ok) throw new Error(`Dataset ${name} returned ${response.status}`);
        const data = (await response.json()) as Dataset;
        if (!data.championData || !data.version || !Number.isFinite(Date.parse(data.date)))
            throw new Error(`Invalid dataset: ${name}`);
        return data;
    }
    const [dataset, dataset30Days] = await Promise.all([
        read("current-patch"), read("30-days"),
    ]);

    return { dataset, dataset30Days };
}

async function commandFetch() {
    const apiKey = process.env.RIOT_API_KEY;
    if (!apiKey) {
        console.error(
            "Set RIOT_API_KEY (get one at https://developer.riotgames.com) in the environment or apps/backtest/.env",
        );
        process.exit(1);
    }

    const riotId = arg("riot-id");
    if (!riotId) {
        console.error('Pass --riot-id "Name#TAG"');
        process.exit(1);
    }

    const regionalHost = arg("region", "europe.api.riotgames.com")!;
    const count = Number(arg("count", "100"));
    const out = arg("out", "drafts.json")!;

    console.log(`Resolving ${riotId}...`);
    const puuid = await getPuuid(riotId, regionalHost, apiKey);

    console.log(`Fetching up to ${count} ranked games (this is rate limited)`);
    const { drafts, gameVersions } = await fetchDrafts(
        puuid,
        regionalHost,
        apiKey,
        count,
    );

    await Bun.write(out, JSON.stringify(drafts, null, 2));
    console.log(`\nWrote ${drafts.length} drafts to ${out}`);
    console.log(`Patches covered: ${[...gameVersions].sort().join(", ")}`);
}

function cohort(): Cohort {
    const bracket = arg("elo", "emerald_plus")!;
    const risk = RiskLevel.find((v) => v === arg("risk", "medium"));
    if (!isEloBracket(bracket) || !risk) throw new Error("Invalid --elo or --risk");
    return { bracket, risk };
}

const directory = () => arg("archive", "snapshots")!;

async function capture() {
    const { bracket } = cohort();
    const { dataset, dataset30Days } = await loadDatasets(bracket);
    const capturedAt = Date.now();
    const entry: Archive = { capturedAt, bracket, patch: dataset, full: dataset30Days };
    await mkdir(directory(), { recursive: true });
    const path = join(directory(), `${bracket}-${capturedAt}.json`);
    await writeFile(path, JSON.stringify(entry), { flag: "wx" });
    console.log(`Captured ${dataset.version} to ${path}`);
}

async function replay(input: DatedDraft[], options: Cohort) {
    if (input.some((r) => !r?.matchId || !r.startedAt || !r.gameVersion))
        throw new Error("Undated drafts cannot be scored prospectively. Fetch a dated export.");
    const names = (await readdir(directory()))
        .filter((name) => name.startsWith(options.bracket + "-") && name.endsWith(".json"))
        .sort();
    const drafts = [...input].sort((a, b) => a.startedAt - b.startedAt);
    const rows: Sample[] = [];
    const reasons: Exclusion[] = [];
    let i = 0;
    let previous: Archive | undefined;
    function consume(until: number) {
        while (i < drafts.length && drafts[i]!.startedAt <= until) {
            const draft = drafts[i++]!;
            if (!previous) {
                reasons.push("no-earlier-capture");
                continue;
            }
            const read = readArchived(draft, previous, options);
            if (typeof read === "string") reasons.push(read);
            else rows.push(read);
        }
    }
    // Stream full snapshots one at a time instead of retaining a season in RAM.
    for (const name of names) {
        const data: Archive = await Bun.file(join(directory(), name)).json();
        if (name !== `${options.bracket}-${data.capturedAt}.json` ||
            !Number.isSafeInteger(data.capturedAt) || data.bracket !== options.bracket ||
            data.capturedAt <= (previous?.capturedAt ?? 0))
            throw new Error(`Invalid or out-of-order archive: ${name}`);
        consume(data.capturedAt);
        previous = data;
    }
    consume(Infinity);
    return { samples: rows, excluded: tally(reasons), replayMismatches: undefined };
}

async function run() {
    const options = cohort();
    const records = arg("records");
    if (records && arg("drafts")) throw new Error("Choose either --records or --drafts");
    const path = records ?? arg("drafts", "drafts.json")!;
    const input: unknown = await Bun.file(path).json();
    if (!Array.isArray(input)) throw new Error("Expected an array of games");
    const { samples, excluded, replayMismatches } = records
        ? recordedSamples(input, options)
        : await replay(input, options);
    const excludedTotal = Object.values(excluded).reduce((a, b) => a + (b ?? 0), 0);
    // Every game is either scored or excluded for one reason, never both
    if (samples.length + excludedTotal !== input.length)
        throw new Error(`Exclusions do not add up: ${samples.length} + ${excludedTotal} ≠ ${input.length}`);
    console.error(`Retenues : ${samples.length}/${input.length}, écartées : ${excludedTotal}`);
    for (const [reason, count] of Object.entries(excluded))
        console.error(`  ${reason} : ${count}`);
    if (samples.length < 500)
        console.error("Résultats exploratoires : ne pas recopier les poids ajustés dans l'app.");
    const report = evaluateChronologically(samples);
    console.error(verdictText(report.verdict));
    console.log(JSON.stringify({
        perspective: records ? "local player, frozen prediction" : "blue, final positions",
        ...options,
        excluded: excludedTotal,
        exclusions: excluded,
        replayMismatches,
        ...report,
    }, null, 2));
}

const command = process.argv[2] ?? "run";
if (command === "fetch") await commandFetch();
else if (command === "capture") await capture();
else if (command === "run") await run();
else throw new Error("Choose fetch, capture or run. See apps/backtest/README.md.");
