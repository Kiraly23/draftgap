import { isDraftRecord, MIN_GAME_SECONDS, MODEL_VERSION } from "@draftgap/core/src/draft/calibration";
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

/** Exported predictions use the player's perspective. Never concatenate them
 * with the blue-side samples reconstructed from Riot's post-game positions. */
export function recordedSamples(input: unknown[], cohort: Cohort) {
    const samples: Sample[] = [];
    let replayMismatches = 0;
    for (const r of input) {
        if (!isDraftRecord(r) || r.void || typeof r.win !== "boolean" ||
            r.queueId !== RANKED_SOLO_QUEUE || r.ignoreChampionWinrates ||
            r.riskLevel !== cohort.risk) continue;
        const m = r.model;
        if (!m || m.version !== MODEL_VERSION || m.bracket !== cohort.bracket ||
            !m.terms || !m.weights || !m.patch ||
            !(Date.parse(m.patchDataAt) <= r.recordedAt) ||
            !(Date.parse(m.fullDataAt) <= r.recordedAt)) continue;
        // JSON nulls can silently become zero in a product. Check before replay.
        const replay = finiteTerms(m.terms) && finiteTerms(m.weights)
            ? predict(m.terms, m.weights)
            : NaN;
        if (!Number.isFinite(replay) || Math.abs(replay - r.winrate) > 1e-8) {
            replayMismatches++;
            continue;
        }
        samples.push({ id: String(r.gameId), at: r.recordedAt, won: r.win, terms: m.terms });
    }
    return { samples, replayMismatches };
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
 * both files' own timestamps. Today's mutable URLs are never a fallback. */
export function sampleFromArchive(d: DatedDraft, source: Archive, cohort: Cohort) {
    if (!d.matchId || !d.gameVersion || typeof d.allyWon !== "boolean" || d.queueId !== RANKED_SOLO_QUEUE ||
        !(d.duration >= MIN_GAME_SECONDS) || !(source.capturedAt < d.startedAt) ||
        source.bracket !== cohort.bracket || !patchNumber(d.gameVersion) ||
        patchNumber(d.gameVersion) !== patchNumber(source.patch.version) ||
        !(Date.parse(source.full.date) <= source.capturedAt) ||
        !(Date.parse(source.patch.date) <= source.capturedAt)) return;
    const allies = asComp(d.allyTeam, source);
    const enemies = asComp(d.enemyTeam, source);
    if (!allies || !enemies) return;
    const terms = draftTerms(source.patch, source.full, allies, enemies, {
        riskLevel: cohort.risk, minGames: 0, ignoreChampionWinrates: false,
    });
    if (terms) return { id: d.matchId, at: d.startedAt, won: d.allyWon, terms };
}
