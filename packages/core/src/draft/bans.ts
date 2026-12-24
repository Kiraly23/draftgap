import { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";
import { ratingToWinrate } from "../rating/ratings";
import {
    AnalyzeDraftConfig,
    analyzeChampion,
    analyzeMatchup,
    matchupPriorGames,
    resolvePriorGames,
    resolveWeights,
} from "./analysis";
import { rolePickrates } from "./pickrate";
import { getStats } from "./utils";

/** A champion you may play, and how likely you are to pick it. */
export type PoolPick = { championKey: string; role: Role; weight: number };

export type BanOptions = {
    /**
     * What you may play, for the role you have not locked or hovered yet: the
     * enemy is weighed against each champion of it, by its weight. None of
     * them is proposed, as banning it would take it from you.
     */
    pool?: PoolPick[];
    /** Banned already, or picked or hovered by anyone: never proposed. */
    unavailable?: Iterable<string>;
    /** Never proposed either, but still weighed when in the pool. */
    keep?: ReadonlySet<string>;
    /**
     * Roles your side holds whoever ends up playing them, known pool or not:
     * yours, and your duo partner's. A strong champion counts there, as
     * nobody of yours would take it in their place.
     */
    heldRoles?: Iterable<Role>;
};

export type BanRole = {
    role: Role;
    /** Its share of the picks still possible in that role. */
    pickShare: number;
    /**
     * Rating you lose when the enemy plays it there, against the average of
     * what they would play there instead.
     */
    harm: number;
    harmStdError: number;
    /** Your champion it does the most damage to there, by matchup. */
    worstFor?: { championKey: string; role: Role; rating: number };
};

export type BanSuggestion = {
    championKey: string;
    /** Rating the ban saves on average: each role's harm by its chance. */
    value: number;
    valueStdError: number;
    /** The same, as winrate: 0.004 for 0.4 point. */
    winrateSaved: number;
    /** The roles it is played in, the one that weighs the most first. */
    roles: BanRole[];
};

type Harm = Omit<BanRole, "role" | "pickShare">;

/**
 * Which bans save the most winrate, given what is known of the draft.
 *
 * Banning a champion only matters when the enemy would have picked it, so
 * each one is worth its harm when played against you, over what they would
 * play instead, times the chance they play it. With a share `q` of the picks
 * still possible in a role and a harm `h` against the role's average `H`,
 * the ban saves `q (h - H) / (1 - q)`: the others share its picks once it is
 * gone. The harm counts its matchups against your locked and hovered
 * champions, plus your pool for a role still open.
 *
 * Its own strength only counts in the roles your side holds: picked or
 * hovered, covered by a pool, or held by you or your duo partner. Every ban
 * comes before every pick, so in a role a random teammate will fill, they
 * are as likely as the enemy to end up with it: what it gives the enemy in
 * one case it gives you in the other, and the ban saves nothing on average.
 * Measured on the pools of an ADC and their duo jungler (patch 16.24):
 * counting it everywhere put Ahri, Senna, Blitzcrank, Sion and Hwei first,
 * on their strength in mid and support; counted where it belongs, the top 5
 * is Lillia, Sivir, Karma, Zeri and Twitch, none of the earlier ones. Both
 * are worth under 0.1 point and tied within their uncertainty.
 *
 * The chance comes from pickrates, which count the games it was banned in:
 * a champion banned half the time is picked about twice as often when it is
 * left open, which this underrates. The dataset has no banrate to correct it.
 */
export function suggestBans(
    dataset: Dataset,
    fullDataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
    options: BanOptions = {},
): BanSuggestion[] {
    const priors = resolvePriorGames(config);
    const weights = resolveWeights(config);
    const pickrate = rolePickrates(fullDataset);
    const taken = new Set([
        ...(options.unavailable ?? []),
        ...team.values(),
        ...enemy.values(),
    ]);

    // Your side: the champions known, then the pool for the roles left
    const sides: { role: Role; picks: PoolPick[] }[] = [
        ...[...team].map(([role, championKey]) => ({
            role,
            picks: [{ championKey, role, weight: 1 }],
        })),
    ];
    const poolByRole = new Map<Role, PoolPick[]>();
    for (const pick of options.pool ?? []) {
        if (team.has(pick.role) || taken.has(pick.championKey)) continue;
        if (!fullDataset.championData[pick.championKey]) continue;
        poolByRole.set(pick.role, [...(poolByRole.get(pick.role) ?? []), pick]);
    }
    const held = new Set([
        ...team.keys(),
        ...poolByRole.keys(),
        ...(options.heldRoles ?? []),
    ]);
    const yours = new Set(
        [...poolByRole.values()].flat().map((p) => p.championKey),
    );
    for (const [role, picks] of poolByRole) {
        const total = picks.reduce((s, p) => s + p.weight, 0);
        if (total <= 0) continue;
        sides.push({
            role,
            picks: picks.map((p) => ({ ...p, weight: p.weight / total })),
        });
    }

    const harmOf = (championKey: string, role: Role): Harm => {
        let harm = 0;
        let variance = 0;
        if (!config.ignoreChampionWinrates && held.has(role)) {
            const champion = analyzeChampion(
                dataset,
                fullDataset,
                role,
                championKey,
                priors.champion,
            );
            harm += weights.champion * champion.rating;
            variance += (weights.champion * champion.ratingStdError) ** 2;
        }

        let worstFor: Harm["worstFor"];
        for (const side of sides) {
            for (const pick of side.picks) {
                const matchup = analyzeMatchup(
                    fullDataset,
                    side.role,
                    pick.championKey,
                    role,
                    championKey,
                    matchupPriorGames(priors, side.role, role),
                );
                const share = weights.matchup * pick.weight;
                harm -= share * matchup.rating;
                variance += (share * matchup.ratingStdError) ** 2;
                if (matchup.rating < (worstFor?.rating ?? 0)) {
                    worstFor = {
                        championKey: pick.championKey,
                        role: side.role,
                        rating: matchup.rating,
                    };
                }
            }
        }

        return { harm, harmStdError: Math.sqrt(variance), worstFor };
    };

    const byChampion = new Map<string, BanRole[]>();
    for (const role of ROLES) {
        // A role the enemy has filled will not pick anything else
        if (enemy.has(role)) continue;

        const candidates = Object.keys(dataset.championData).filter(
            (championKey) =>
                !taken.has(championKey) &&
                fullDataset.championData[championKey] !== undefined &&
                pickrate(championKey, role) > 0 &&
                (getStats(fullDataset, championKey, role).games / 30) * 7 >=
                    config.minGames,
        );
        const shares = candidates.map((c) => pickrate(c, role));
        const total = shares.reduce((s, p) => s + p, 0);
        if (total <= 0) continue;

        const harms = candidates.map((c) => harmOf(c, role));
        const average =
            harms.reduce((s, h, i) => s + h.harm * shares[i], 0) / total;

        candidates.forEach((championKey, i) => {
            if (yours.has(championKey) || options.keep?.has(championKey)) return;
            const pickShare = shares[i] / total;
            const roles = byChampion.get(championKey) ?? [];
            roles.push({
                role,
                pickShare,
                ...harms[i],
                harm: harms[i].harm - average,
            });
            byChampion.set(championKey, roles);
        });
    }

    // With the whole role on one champion nobody else would share its picks:
    // there is nothing to compare it with, so the ban is worth nothing
    const leverage = (r: BanRole) =>
        r.pickShare >= 1 ? 0 : r.pickShare / (1 - r.pickShare);
    const saved = (r: BanRole) => leverage(r) * r.harm;
    const suggestions: BanSuggestion[] = [];
    for (const [championKey, roles] of byChampion) {
        const value = roles.reduce((s, r) => s + saved(r), 0);
        const variance = roles.reduce(
            (s, r) => s + (leverage(r) * r.harmStdError) ** 2,
            0,
        );
        suggestions.push({
            championKey,
            value,
            valueStdError: Math.sqrt(variance),
            winrateSaved: ratingToWinrate(value) - 0.5,
            roles: roles.sort((a, b) => saved(b) - saved(a)),
        });
    }

    return suggestions.sort((a, b) => b.value - a.value);
}
