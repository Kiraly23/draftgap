import { ratingToWinrate } from "../rating/ratings";
import { championTerm } from "./explain";
import { Suggestion } from "./suggestions";

export const TIERS = [
    "S+",
    "S",
    "S-",
    "A+",
    "A",
    "A-",
    "B+",
    "B",
    "B-",
    "C+",
    "C",
    "C-",
    "D+",
    "D",
    "D-",
] as const;

export type Tier = (typeof TIERS)[number];

/**
 * Lowest shrunk winrate, in percent, that still earns each tier.
 *
 * Absolute rather than a percentile within the role, because the suggestion
 * list mixes every role still open. A percentile tier would make a bot laner
 * and a jungler incomparable on the same screen, which is the one comparison
 * the table exists to support — and it would manufacture an S+ in a role where
 * nothing is actually strong.
 *
 * The half-point step through the middle is not arbitrary either. A champion
 * with a full patch behind it carries a standard error near 0.35 winrate points
 * and a thin one near 0.8, so half a point is roughly one standard error: two
 * tiers apart is a real difference, one tier apart is within the noise. The
 * steps widen below 49% because nothing down there is ever picked, and the
 * resolution would only be spent separating bad from worse.
 *
 * Measured on emerald_plus 16.17.1, across the 489 champion/roles that clear
 * the default minimum, these cuts give 9 S+ down to 11 D- with the bulk in A
 * and B. The spread holds when the minimum is lowered: the rows it lets in are
 * off-role picks, and they land in the tail where they belong.
 */
const TIER_MIN_WINRATE: ReadonlyArray<readonly [Tier, number]> = [
    ["S+", 53],
    ["S", 52.5],
    ["S-", 52],
    ["A+", 51.5],
    ["A", 51],
    ["A-", 50.5],
    ["B+", 50],
    ["B", 49.5],
    ["B-", 49],
    ["C+", 48],
    ["C", 47],
    ["C-", 46],
    ["D+", 45],
    ["D", 43],
    ["D-", Number.NEGATIVE_INFINITY],
];

export function ratingToTier(rating: number): Tier {
    const winrate = ratingToWinrate(rating) * 100;

    return TIER_MIN_WINRATE.find(([, minimum]) => winrate >= minimum)![0];
}

/**
 * How strong the suggested champion is on its own, as a letter.
 *
 * Deliberately blind to the draft, and that is what makes it worth a column
 * next to the winrate. The winrate answers "is this good *here*"; the tier
 * answers "is this good at all". The gap between the two is the interesting
 * part: a C champion showing a high winrate is being carried by a counter, and
 * an S showing a low one has walked into a bad draft.
 *
 * It is the same term the winrate is built from, pulled back out rather than
 * recomputed, so the two can never quietly disagree.
 *
 * Undefined when champion winrates are switched off, which leaves nothing to
 * grade.
 */
export function suggestionTier(suggestion: Suggestion): Tier | undefined {
    const champion = championTerm(suggestion);

    return champion ? ratingToTier(champion.rating) : undefined;
}
