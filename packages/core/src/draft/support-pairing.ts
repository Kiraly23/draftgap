import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import {
    AnalyzeDraftConfig,
    analyzeChampion,
    analyzeDuo,
    analyzeMatchup,
    matchupPriorGames,
    resolvePriorGames,
} from "./analysis";
import { rolePickrates, transferableShare } from "./pickrate";

/**
 * Picked in 1 % of a role's games or more: the partners worth naming when no
 * pool narrows them down.
 */
export const PLAUSIBLE_PARTNER = 0.01;

/**
 * How far apart the best and the worst of `k` candidates must be, in standard
 * errors of their difference, before the gap is more than the noise: the
 * 95 % quantile of the studentized range for `k` means, divided by √2. The
 * best of several noisy pairs looks better than it is, the more so the more
 * there are, and a fixed 2 would call it real far too often.
 *
 * Measured on emerald_plus, 30 days ending 2026-12-11 (patch 16.24), the
 * duo prior at medium risk, 4 000 pools of plausible marksmen drawn by
 * pickrate with a support drawn by pickrate. With the synergies simulated
 * with no effect at all, this calls a gap real in 3 to 5 % of pools; with
 * the real ones:
 *
 *   pool of 2: 47 %   3: 62 %   4: 74 %   5: 80 %   6: 86 %   all 31: 100 %
 *
 * A fixed threshold of 2 called the noise real in 11 % of pools of 3, 17 %
 * of 4, 31 % of 6 and 96 % of all 31.
 *
 * The effect is real but small: over the 31 supports played in 2 % of games
 * or more, 34 % of their pairs with a plausible marksman are past twice
 * their error (5 % expected from noise), and the best marksman sits 1.8 pt
 * above the pickrate-weighted average one, 0.7 pt of which is the noise of
 * taking a maximum: about 1.1 pt is real. The average of the best three sits
 * 1.4 pt above (0.6 pt noise). Seen from a marksman, its best support is
 * 2.0 pt above average (0.8 pt noise). A few pairs stand far out (Yuumi with
 * Lucian or Tristana, Braum with Yunara, Nautilus with Samira, all past
 * +2 pt over 25 000 games or more).
 */
const RANGE_QUANTILE: [number, number][] = [
    [2, 1.96],
    [3, 2.343],
    [4, 2.569],
    [5, 2.728],
    [6, 2.85],
    [7, 2.949],
    [8, 3.031],
    [9, 3.102],
    [10, 3.164],
    [12, 3.268],
    [15, 3.391],
    [20, 3.544],
    [30, 3.745],
    [40, 3.892],
];

/** The threshold above for `count` candidates, interpolated between rows. */
export function rangeThreshold(count: number) {
    if (count <= RANGE_QUANTILE[0][0]) return RANGE_QUANTILE[0][1];
    for (let i = 1; i < RANGE_QUANTILE.length; i++) {
        const [k, z] = RANGE_QUANTILE[i];
        if (count <= k) {
            const [k0, z0] = RANGE_QUANTILE[i - 1];
            return z0 + ((z - z0) * (count - k0)) / (k - k0);
        }
    }
    return RANGE_QUANTILE[RANGE_QUANTILE.length - 1][1];
}

export type PairingCandidate = {
    championKey: string;
    /**
     * Its own strength in the role, this patch shrunk to its 30 days, as the
     * draft reads it: all of it for a champion of your pool, the part that
     * carries over (`transferableShare`) for any other. 0 when champion
     * winrates are ignored.
     */
    strength: number;
    strengthStdError: number;
    /** Synergy with the partner, as a rating beyond both winrates, shrunk. */
    synergy: number;
    synergyStdError: number;
    /** Games the two played together in 30 days. */
    games: number;
    /**
     * Its matchups against the enemy's bottom lane picks already known,
     * summed. Absent when neither is.
     */
    lane?: number;
    laneStdError?: number;
    /** Strength plus synergy plus lane: what ranks the candidates. */
    rating: number;
    ratingStdError: number;
};

export type SupportPairing = {
    partnerKey: string;
    partnerRole: Role;
    role: Role;
    /** Every candidate, the best first. */
    candidates: PairingCandidate[];
    /** The best one's rating minus the worst one's. */
    spread: number;
    /**
     * Whether that spread is more than the noise of `candidates.length`
     * estimates (see `rangeThreshold`). When it is not, play your best.
     */
    matters: boolean;
    /** Whether the enemy's bottom lane entered the ratings. */
    versusLane: boolean;
};

/**
 * Which champions of a bottom-lane role pair best with the partner already
 * known in the other one: the marksmen that go with your support, or the
 * supports that go with your marksman. Ranked as the draft would value the
 * pick: its own strength, plus its synergy with the partner, plus its
 * matchups against the enemy marksman and support once either is known (the
 * two-against-two is the same whichever candidate is picked for the
 * partner's own matchups, so only the candidate's count).
 *
 * The strength is not optional. Measured on emerald_plus, patch 16.24 (30
 * days to 2026-12-11), over the 31 supports played in 2 % of games or more:
 * between the plausible marksmen, strength varies twice as much as synergy
 * (standard deviation 1.43 pt against 0.75 pt), and ranked on synergy alone
 * the first marksman is not the best on strength plus synergy for 26 of 31
 * supports, 1.3 pt worse on average with the default `pickrateHalf` (Brand:
 * Ezreal, 1.5 pt of synergy but −3.0 pt of strength, against Kog'Maw at
 * +1.5 pt all told). Among the duo's pool of ten marksmen, the first changes
 * for 27 of 31 supports, 2.6 pt worse on average; the gap between best and
 * worst then clears `rangeThreshold` for all 31 (28 on synergy alone).
 *
 * Candidates are `among` when given (your pool: they keep all their
 * strength, you are one of their players), else every champion played in
 * 1 % of the role's games or more.
 */
export function supportPairing(
    dataset: Dataset,
    fullDataset: Dataset,
    partnerKey: string,
    partnerRole: Role,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
    options: {
        among?: string[];
        unavailable?: Iterable<string>;
        /**
         * The candidates' role, when not the other half of the bottom lane:
         * the jungle for a marksman, or the reverse.
         */
        role?: Role;
    } = {},
): SupportPairing | undefined {
    const role =
        options.role ??
        (partnerRole === Role.Support ? Role.Bottom : Role.Support);
    const pair = [role, partnerRole].sort().join();
    const known = [
        [Role.Bottom, Role.Support].sort().join(),
        [Role.Jungle, Role.Bottom].sort().join(),
    ];
    if (!known.includes(pair)) return undefined;
    if (!fullDataset.championData[partnerKey]?.statsByRole[partnerRole]) {
        return undefined;
    }

    const priors = resolvePriorGames(config);
    const pool = new Set(options.among ?? []);
    const taken = new Set(options.unavailable ?? []);
    taken.add(partnerKey);
    const pickrate = rolePickrates(fullDataset);
    const keys = [
        ...new Set(
            options.among ??
                Object.keys(fullDataset.championData).filter(
                    (key) => pickrate(key, role) >= PLAUSIBLE_PARTNER,
                ),
        ),
    ].filter(
        (key) =>
            !taken.has(key) &&
            (fullDataset.championData[key]?.statsByRole[role]?.games ?? 0) > 0,
    );

    // The candidate's own lane: the bottom two-against-two, or the jungler
    const laneRoles =
        role === Role.Jungle ? [Role.Jungle] : [Role.Bottom, Role.Support];
    const opponents = laneRoles.flatMap((enemyRole) => {
        const key = enemy.get(enemyRole);
        return key && fullDataset.championData[key]
            ? [{ role: enemyRole, key }]
            : [];
    });

    const candidates = keys
        .map((championKey): PairingCandidate => {
            let strength = 0;
            let strengthStdError = 0;
            if (
                !config.ignoreChampionWinrates &&
                dataset.championData[championKey]?.statsByRole[role]
            ) {
                const own = analyzeChampion(
                    dataset,
                    fullDataset,
                    role,
                    championKey,
                    priors.champion,
                );
                // As the suggestions and the pool gaps do: a rare pick's edge
                // may be its specialists', unless you are one of them
                const kept =
                    pool.has(championKey) || own.rating <= 0
                        ? 1
                        : transferableShare(
                              pickrate(championKey, role),
                              config.pickrateHalf ?? 0,
                          );
                strength = own.rating * kept;
                strengthStdError = own.ratingStdError * kept;
            }
            const duo = analyzeDuo(
                fullDataset,
                role,
                championKey,
                partnerRole,
                partnerKey,
                priors.duo,
            );
            let lane: number | undefined;
            let laneVariance = 0;
            for (const opponent of opponents) {
                const m = analyzeMatchup(
                    fullDataset,
                    role,
                    championKey,
                    opponent.role,
                    opponent.key,
                    matchupPriorGames(priors, role, opponent.role),
                );
                lane = (lane ?? 0) + m.rating;
                laneVariance += m.ratingStdError ** 2;
            }
            return {
                championKey,
                strength,
                strengthStdError,
                synergy: duo.rating,
                synergyStdError: duo.ratingStdError,
                games: duo.games,
                lane,
                laneStdError:
                    lane === undefined ? undefined : Math.sqrt(laneVariance),
                rating: strength + duo.rating + (lane ?? 0),
                ratingStdError: Math.sqrt(
                    strengthStdError ** 2 +
                        duo.ratingStdError ** 2 +
                        laneVariance,
                ),
            };
        })
        .sort((a, b) => b.rating - a.rating);

    if (!candidates.length) return undefined;
    const best = candidates[0];
    const worst = candidates[candidates.length - 1];
    const spread = best.rating - worst.rating;
    return {
        partnerKey,
        partnerRole,
        role,
        candidates,
        spread,
        matters:
            candidates.length >= 2 &&
            spread >
                rangeThreshold(candidates.length) *
                    Math.hypot(best.ratingStdError, worst.ratingStdError),
        versusLane: opponents.length > 0,
    };
}

/**
 * Whether a candidate is as good as the best, given how sure each one is:
 * within twice the error of their difference.
 */
export function tiedWithBest(
    pairing: SupportPairing,
    candidate: PairingCandidate,
) {
    const best = pairing.candidates[0];
    return (
        best.rating - candidate.rating <
        2 * Math.hypot(best.ratingStdError, candidate.ratingStdError)
    );
}
