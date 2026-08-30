import { Role } from "../models/Role";
import { Suggestion } from "./suggestions";

export type SuggestionReason =
    | {
          kind: "champion";
          /** Contribution in rating points; positive helps. */
          rating: number;
          games: number;
      }
    | {
          kind: "matchup" | "duo";
          rating: number;
          games: number;
          /** The champion on the other side of the pairing. */
          otherChampionKey: string;
          otherRole: Role;
      };

/**
 * The suggested champion's own contribution, before any pairing.
 *
 * This is the champion measured alone in its role — the current patch blended
 * with its 30-day winrate, and your own record on it when personal stats are
 * on. Every other term in the draft describes a pairing rather than the
 * champion, so this is the only one that still means something outside of it.
 *
 * Absent when champion winrates are switched off entirely, in which case the
 * analysis has no opinion on the champion by itself.
 */
export function championTerm(suggestion: Suggestion) {
    const { championKey, role, draftResult } = suggestion;

    return draftResult.allyChampionRating.championResults.find(
        (result) => result.championKey === championKey && result.role === role,
    );
}

/**
 * What actually drives a suggestion's score.
 *
 * The rating is assembled from a champion term and one term per pairing, then
 * collapsed into a single number — so a pick recommended for its matchups and
 * one recommended because the champion is simply strong look identical. Pulling
 * the terms back out says which it is, which is the part worth learning: the
 * matchup knowledge stays useful long after this draft.
 *
 * Only the terms involving the suggested champion are returned. The rest of the
 * draft contributes to every candidate equally and explains nothing about the
 * choice between them.
 *
 * On a marginalised suggestion these come from the most likely role assignment,
 * so they explain the headline rating without exactly reproducing it.
 */
export function explainSuggestion(
    suggestion: Suggestion,
    { limit = 4 }: { limit?: number } = {},
): SuggestionReason[] {
    const { championKey, role, draftResult } = suggestion;
    const reasons: SuggestionReason[] = [];

    const champion = championTerm(suggestion);
    if (champion) {
        reasons.push({
            kind: "champion",
            rating: champion.rating,
            games: champion.games,
        });
    }

    for (const matchup of draftResult.matchupRating.matchupResults) {
        if (matchup.championKeyA !== championKey || matchup.roleA !== role)
            continue;

        reasons.push({
            kind: "matchup",
            rating: matchup.rating,
            games: matchup.games,
            otherChampionKey: matchup.championKeyB,
            otherRole: matchup.roleB,
        });
    }

    for (const duo of draftResult.allyDuoRating.duoResults) {
        const isA = duo.championKeyA === championKey && duo.roleA === role;
        const isB = duo.championKeyB === championKey && duo.roleB === role;
        if (!isA && !isB) continue;

        reasons.push({
            kind: "duo",
            rating: duo.rating,
            games: duo.games,
            otherChampionKey: isA ? duo.championKeyB : duo.championKeyA,
            otherRole: isA ? duo.roleB : duo.roleA,
        });
    }

    // Whatever moves the score most, in either direction — a bad matchup is as
    // worth knowing as a good one
    return reasons
        .sort((a, b) => Math.abs(b.rating) - Math.abs(a.rating))
        .slice(0, limit);
}

/**
 * The thinnest evidence a suggestion rests on, given the draft as it stands.
 *
 * A champion's own sample says nothing about the pairings, and those are what
 * the estimate actually turns on once champions are picked: each is a separate
 * cell, far sparser than the champion's total. The weakest of them bounds how
 * much the whole thing can be trusted.
 *
 * Returns undefined when nothing is picked yet and there are no pairings, which
 * leaves the champion's own sample as the only thing to report.
 */
export function thinnestPairingSample(
    suggestion: Suggestion,
): { games: number; pairings: number } | undefined {
    const pairings = explainSuggestion(suggestion, {
        limit: Number.POSITIVE_INFINITY,
    }).filter((reason) => reason.kind !== "champion");

    if (pairings.length === 0) return undefined;

    return {
        games: Math.min(...pairings.map((pairing) => pairing.games)),
        pairings: pairings.length,
    };
}
