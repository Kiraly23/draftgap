import { isDraftRecord, MIN_GAME_SECONDS, MODEL_VERSION, type DraftRecord } from "@draftgap/core/src/draft/calibration";
import { ROLES, type Role } from "@draftgap/core/src/models/Role";
import { singleTeamComp } from "@draftgap/core/src/draft/team-comp";
import { draftTerms, predict, type Sample } from "@draftgap/core/src/backtest/temporal";
import type { TermWeights } from "@draftgap/core/src/draft/analysis";
import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import type { RiskLevel } from "@draftgap/core/src/risk/risk-level";
import { RANKED_SOLO_QUEUE, type DatedDraft } from "./riot";

export type Cohort = { bracket: string; risk: RiskLevel };
export type Archive = {
    capturedAt: number;
    bracket: string;
    patch: Dataset;
    full: Dataset;
};

function patchNumber(version: string) {
    return version.match(/^\d+\.\d+(?=\.|$)/)?.[0];
}

function finiteTerms(values: TermWeights) {
    return Number.isFinite(values.champion) && Number.isFinite(values.duo) &&
        Number.isFinite(values.matchup);
}

/**
 * Why a game was left out. Each excluded game gets one reason, the first
 * check it fails in this order, so the counts add up to the games excluded.
 */
export const EXCLUSIONS = [
    "not-a-game",
    "remake",
    "no-outcome",
    "other-queue",
    "winrates-off",
    "other-risk",
    "no-model",
    "other-model-version",
    "other-elo",
    "data-after-game",
    "replay-mismatch",
    "no-earlier-capture",
    "too-short",
    "other-patch",
    "capture-after-game",
    "unknown-champion",
    "no-terms",
] as const;
export type Exclusion = (typeof EXCLUSIONS)[number];

export const tally = (reasons: Exclusion[]) => {
    const counts: Partial<Record<Exclusion, number>> = {};
    for (const r of reasons) counts[r] = (counts[r] ?? 0) + 1;
    return counts;
};

/** The one reason an exported prediction cannot be scored, or none. */
function recordExclusion(r: unknown, cohort: Cohort): Exclusion | undefined {
    if (!isDraftRecord(r)) return "not-a-game";
    if (r.void) return "remake";
    if (typeof r.win !== "boolean") return "no-outcome";
    if (r.queueId !== RANKED_SOLO_QUEUE) return "other-queue";
    if (r.ignoreChampionWinrates) return "winrates-off";
    if (r.riskLevel !== cohort.risk) return "other-risk";
    const m = r.model;
    if (!m || !m.terms || !m.weights || !m.patch) return "no-model";
    if (m.version !== MODEL_VERSION) return "other-model-version";
    if (m.bracket !== cohort.bracket) return "other-elo";
    if (!(Date.parse(m.patchDataAt) <= r.recordedAt) ||
        !(Date.parse(m.fullDataAt) <= r.recordedAt)) return "data-after-game";
    // JSON nulls can silently become zero in a product. Check before replay.
    const replay = finiteTerms(m.terms) && finiteTerms(m.weights)
        ? predict(m.terms, m.weights)
        : NaN;
    if (!Number.isFinite(replay) || Math.abs(replay - r.winrate) > 1e-8)
        return "replay-mismatch";
}

/** Exported predictions use the player's perspective. Never concatenate them
 * with the blue-side samples reconstructed from Riot's post-game positions. */
export function recordedSamples(input: unknown[], cohort: Cohort) {
    const samples: Sample[] = [];
    const reasons: Exclusion[] = [];
    for (const r of input) {
        const reason = recordExclusion(r, cohort);
        if (reason) {
            reasons.push(reason);
            continue;
        }
        const record = r as DraftRecord;
        samples.push({
            id: String(record.gameId),
            at: record.recordedAt,
            won: record.win!,
            terms: record.model!.terms!,
        });
    }
    const excluded = tally(reasons);
    return { samples, excluded, replayMismatches: excluded["replay-mismatch"] ?? 0 };
}

function asComp(team: DatedDraft["allyTeam"], source: Archive) {
    const comp = new Map<Role, string>();
    for (const role of ROLES) {
        const id = team?.[role];
        if (!id || !source.patch.championData[id] || !source.full.championData[id])
            return;
        comp.set(role, id);
    }
    return singleTeamComp(comp);
}

/** Archives arrive oldest first. A capture must precede the match, including
 * both files' own timestamps. Today's mutable URLs are never a fallback.
 * Returns the sample, or the one reason the game cannot be scored. */
export function readArchived(
    d: DatedDraft,
    source: Archive,
    cohort: Cohort,
): Sample | Exclusion {
    if (!d.matchId || !d.gameVersion || !patchNumber(d.gameVersion)) return "not-a-game";
    if (typeof d.allyWon !== "boolean") return "no-outcome";
    if (d.queueId !== RANKED_SOLO_QUEUE) return "other-queue";
    if (!(d.duration >= MIN_GAME_SECONDS)) return "too-short";
    if (source.bracket !== cohort.bracket) return "other-elo";
    if (!(source.capturedAt < d.startedAt)) return "no-earlier-capture";
    if (patchNumber(d.gameVersion) !== patchNumber(source.patch.version)) return "other-patch";
    if (!(Date.parse(source.full.date) <= source.capturedAt) ||
        !(Date.parse(source.patch.date) <= source.capturedAt)) return "capture-after-game";
    const allies = asComp(d.allyTeam, source);
    const enemies = asComp(d.enemyTeam, source);
    if (!allies || !enemies) return "unknown-champion";
    const terms = draftTerms(source.patch, source.full, allies, enemies, {
        riskLevel: cohort.risk, minGames: 0, ignoreChampionWinrates: false,
    });
    if (!terms) return "no-terms";
    return { id: d.matchId, at: d.startedAt, won: d.allyWon, terms };
}

export function sampleFromArchive(d: DatedDraft, source: Archive, cohort: Cohort) {
    const read = readArchived(d, source, cohort);
    return typeof read === "string" ? undefined : read;
}
