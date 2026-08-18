import "dotenv/config";
import {
    backtest,
    fitTermWeights,
    type BacktestDraft,
} from "@draftgap/core/src/backtest/backtest";
import { calibrationBins } from "@draftgap/core/src/backtest/metrics";
import { DATASET_VERSION } from "@draftgap/core/src/models/dataset/Dataset";
import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import type { AnalyzeDraftConfig } from "@draftgap/core/src/draft/analysis";
import { fetchDrafts, getPuuid } from "./riot";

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

    const [dataset, dataset30Days] = await Promise.all([
        fetch(url("current-patch")).then((r) => r.json() as Promise<Dataset>),
        fetch(url("30-days")).then((r) => r.json() as Promise<Dataset>),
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
    console.log(
        "Check these match the patch of the dataset you score them against.",
    );
}

function printReport(label: string, summary: ReturnType<typeof backtest>) {
    const pct = (n: number) => `${(n * 100).toFixed(2)}%`;

    console.log(`\n=== ${label} (${summary.count} drafts) ===`);
    console.log(
        `Brier score   ${summary.brierScore.toFixed(4)}  (coin flip: ${summary.baselineBrierScore.toFixed(4)}, lower is better)`,
    );
    console.log(
        `Log loss      ${summary.logLoss.toFixed(4)}  (coin flip: ${summary.baselineLogLoss.toFixed(4)}, lower is better)`,
    );
    console.log(`Accuracy      ${pct(summary.accuracy)}`);
    console.log(
        `Calibration   ${pct(summary.expectedCalibrationError)} average gap between predicted and observed`,
    );

    console.log("\nCalibration by confidence:");
    console.log("  predicted   observed    drafts");
    for (const bin of calibrationBins(summary.predictions)) {
        if (bin.count === 0) continue;
        console.log(
            `  ${pct(bin.meanPredicted).padStart(8)}   ${pct(bin.observed).padStart(8)}   ${String(bin.count).padStart(6)}`,
        );
    }
}

async function commandRun() {
    const draftsPath = arg("drafts", "drafts.json")!;
    const elo = arg("elo", "emerald_plus")!;

    const file = Bun.file(draftsPath);
    if (!(await file.exists())) {
        console.error(
            `No drafts at ${draftsPath}. Produce some first:\n  bun run src/index.ts fetch --riot-id "Name#TAG"`,
        );
        process.exit(1);
    }

    const drafts = (await file.json()) as BacktestDraft[];
    console.log(`Loaded ${drafts.length} drafts from ${draftsPath}`);
    console.log(`Loading ${elo} datasets...`);
    const { dataset, dataset30Days } = await loadDatasets(elo);

    const config: AnalyzeDraftConfig = {
        ignoreChampionWinrates: false,
        riskLevel: (arg("risk", "medium") as AnalyzeDraftConfig["riskLevel"])!,
        minGames: Number(arg("min-games", "1000")),
    };

    printReport(
        "Current settings",
        backtest(dataset, dataset30Days, drafts, config),
    );

    console.log("\n=== Fitting the term weights ===");
    console.log(
        "Champion, duo and matchup effects are each summed as if independent; this\nmeasures how much that overstates them. Copy the result into 'Term weights'.\n",
    );
    const { weights, best, baseline } = fitTermWeights(
        dataset,
        dataset30Days,
        drafts,
        config,
    );

    console.log(
        `  champions ${weights.champion}   duos ${weights.duo}   matchups ${weights.matchup}`,
    );
    console.log(
        `  log loss    ${baseline.logLoss.toFixed(4)} -> ${best.logLoss.toFixed(4)}`,
    );
    console.log(
        `  calibration ${(baseline.expectedCalibrationError * 100).toFixed(2)}% -> ${(best.expectedCalibrationError * 100).toFixed(2)}%`,
    );
    if (best.logLoss >= baseline.logLoss - 1e-6) {
        console.log(
            "  Nothing beat the plain sum — leave the settings at 100%.",
        );
    }

    if (drafts.length < 500) {
        console.log(
            `\nOnly ${drafts.length} drafts: differences this small are mostly noise.\nFetch a few thousand before trusting the fitted weight.`,
        );
    }
}

const command = process.argv[2];
if (command === "fetch") {
    await commandFetch();
} else if (command === "run" || command === undefined) {
    await commandRun();
} else {
    console.error(
        `Unknown command "${command}".\n\n` +
            `  bun run src/index.ts fetch --riot-id "Name#TAG" [--count 500] [--out drafts.json]\n` +
            `  bun run src/index.ts run [--drafts drafts.json] [--elo emerald_plus]`,
    );
    process.exit(1);
}
