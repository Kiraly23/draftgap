import type { Dataset } from "../models/dataset/Dataset";
import type { Role } from "../models/Role";
import { ratingToWinrate } from "../rating/ratings";
import { MASTERY_CAP } from "./advice";
import { compareChoices } from "./choices";
import { EXPOSURE_TIE } from "./pick-order";
import {
    type Exposure,
    type ExposureLevel,
    type LaneAnswer,
    MIN_COVERAGE,
    SURE_ROLES,
} from "./robustness";
import type { Suggestion } from "./suggestions";
import type { WeightedTeamComp } from "./team-comp";
import { analyzeTeamShape } from "./team-shape";

type Lane = {
    exposure?: Exposure;
    level?: ExposureLevel;
    answers: LaneAnswer[];
};

type Safety = { kind: "blind" } | { kind: "counter"; enemy: string };
type TeamBenefit =
    | { kind: "frontline" | "range" }
    | {
          kind: "balance";
          damage: "physical" | "magic";
          before: number;
          after: number;
      }
    | { kind: "duo"; partner: string };

export type ExpressCard = {
    suggestion: Suggestion;
    lane?: Lane;
    safety?: Safety;
    team?: TeamBenefit;
};

export type ExpressPlan = {
    verdict: "only" | "close" | "clear" | "unknown";
    cards: ExpressCard[];
};

type Benefit<T> = { reason: T; gain: number };

const exposureRank = { low: 0, medium: 1, high: 2 };

function safer(a: ExpressCard, b: ExpressCard): Benefit<Safety> | undefined {
    const x = a.lane,
        y = b.lane;
    if (!x || !y) return;
    if (x.level && y.level) {
        const first = x.exposure,
            other = y.exposure;
        if (
            !first?.feared.length ||
            !other ||
            Math.min(first.coverage, other.coverage) < MIN_COVERAGE ||
            exposureRank[y.level] >= exposureRank[x.level] ||
            other.points >= first.points
        )
            return;
        // A smaller drop alone does not mean a better outcome after a bad reply.
        const gain =
            100 *
            (ratingToWinrate(
                b.suggestion.draftResult.totalRating + other.adverse,
            ) -
                ratingToWinrate(
                    a.suggestion.draftResult.totalRating + first.adverse,
                ));
        if (gain >= EXPOSURE_TIE) return { reason: { kind: "blind" }, gain };
        return;
    }
    // With a known lane, require an actual reversal on the very same opponent.
    // In bot lane, do not trade it for a worse matchup into the other half.
    let best: Benefit<Safety> | undefined;
    let total = 0;
    for (const bad of x.answers) {
        const reply = y.answers.find(
            (r) => r.role === bad.role && r.championKey === bad.championKey,
        );
        if (!reply) return;
        const gain = reply.rating - bad.rating;
        total += gain;
        if (
            bad.clear &&
            bad.rating < 0 &&
            reply.clear &&
            reply.rating > 0 &&
            gain > (best?.gain ?? 0)
        ) {
            best = {
                reason: { kind: "counter", enemy: bad.championKey },
                gain,
            };
        }
    }
    if (best && total > 0) return { reason: best.reason, gain: total };
}

type Team = Map<Role, string>;

function shape(data: Dataset | undefined, team: Team, s: Suggestion) {
    if (!data || team.size < 3) return;
    const lineup = new Map(team).set(s.role, s.championKey);
    const complete = [...lineup].every(([role, key]) => {
        const stats = data.championData[key]?.statsByRole[role];
        const d = stats?.damageProfile;
        return (
            stats?.games > 0 &&
            d &&
            [d.magic, d.physical, d.true].every(
                (v) => Number.isFinite(v) && v >= 0,
            ) &&
            d.magic + d.physical + d.true > 0
        );
    });
    const result = analyzeTeamShape(data, lineup);
    return {
        ...result,
        complete,
        alerts: new Set(
            result.findings
                .filter((f) => complete || f.id !== "damage-imbalance")
                .map((f) => f.id),
        ),
    };
}

function pairing(s: Suggestion, role: Role, partner: string) {
    const { role: mine, championKey: key } = s;
    return s.draftResult.allyDuoRating.duoResults.find(
        (d) =>
            (d.roleA === mine &&
                d.championKeyA === key &&
                d.roleB === role &&
                d.championKeyB === partner) ||
            (d.roleB === mine &&
                d.championKeyB === key &&
                d.roleA === role &&
                d.championKeyA === partner),
    );
}

function teamBenefit(
    team: Team,
    first: Suggestion,
    other: Suggestion,
    before: ReturnType<typeof shape>,
    data: Dataset | undefined,
    duos: boolean,
): Benefit<TeamBenefit> | undefined {
    const after = shape(data, team, other);
    if (before && after) {
        // Never credit missing data with removing a warning.
        if (
            (before.complete && !after.complete) ||
            (before.frontlineCount !== undefined &&
                after.frontlineCount === undefined) ||
            [...after.alerts].some((id) => !before.alerts.has(id))
        )
            return;
        if (before.alerts.has("no-frontline") && after.frontlineCount)
            return { reason: { kind: "frontline" }, gain: 1 };
        if (
            before.alerts.has("all-melee") &&
            after.meleeCount !== undefined &&
            !after.alerts.has("all-melee")
        )
            return { reason: { kind: "range" }, gain: 1 };
        if (
            before.alerts.has("damage-imbalance") &&
            !after.alerts.has("damage-imbalance")
        ) {
            const gain =
                before.damage.dominantShare - after.damage.dominantShare;
            if (gain >= 0.05) {
                const damage = before.damage.dominantType;
                const d = after.damage;
                return {
                    reason: {
                        kind: "balance",
                        damage,
                        before: before.damage.dominantShare,
                        after: d[damage] / (d.physical + d.magic + d.true),
                    },
                    gain,
                };
            }
        }
    }
    if (!duos) return;
    let best: Benefit<TeamBenefit> | undefined;
    for (const [role, partner] of team) {
        const a = pairing(first, role, partner),
            b = pairing(other, role, partner);
        if (!a || !b || !(a.games > 0 && b.games > 0)) continue;
        const gain = b.rating - a.rating;
        if (
            b.rating > 2 * b.ratingStdError &&
            gain > 2 * Math.hypot(a.ratingStdError, b.ratingStdError) &&
            gain > (best?.gain ?? 0)
        )
            best = { reason: { kind: "duo", partner }, gain };
    }
    return best;
}

/** Start with rankedChoices so bans, ownership, pools and the actual personal
 * tie break stay authoritative. No extra term is added to the prediction. */
export function expressPlan(options: {
    choices: Suggestion[];
    tied: ReadonlySet<string>;
    read: (s: Suggestion) => Lane | undefined;
    allies: WeightedTeamComp[];
    dataset?: Dataset;
    duos: boolean;
}): ExpressPlan {
    const { choices, tied, read, dataset, duos } = options;
    const [first, ...others] = choices;
    if (!first) return { cards: [], verdict: "unknown" };
    const main: ExpressCard = { suggestion: first, lane: read(first) };
    const cards = [main];
    const team = options.allies.find(
        (c) => c.probability >= SURE_ROLES && !c.comp.has(first.role),
    )?.comp;
    const before = team && shape(dataset, team, first);
    type Alternative<T> = { card: ExpressCard; benefit: Benefit<T> };
    let saferPick: Alternative<Safety> | undefined;
    let teamPick: Alternative<TeamBenefit> | undefined;
    let uncertain = false,
        close = false;
    const seen = new Set([first.championKey]);
    const needLane =
        main.lane?.answers.some((a) => a.clear && a.rating < 0) ||
        (main.lane?.level &&
            main.lane.level !== "low" &&
            main.lane.exposure?.feared.length);
    for (const s of others) {
        if (s.role !== first.role || seen.has(s.championKey)) continue;
        seen.add(s.championKey);
        const delta = compareChoices(first, s);
        if (!delta || delta.gap <= 0) uncertain = true;
        if (!delta?.close || !tied.has(`${s.championKey}:${s.role}`)) continue;
        close = true;
        // Large uncertainties alone must not promote a much weaker pick.
        if (delta.gap > MASTERY_CAP + 1e-9) continue;
        const card: ExpressCard = { suggestion: s };
        if (needLane) {
            card.lane = read(s);
            const safety = safer(main, card);
            if (safety && safety.gain > (saferPick?.benefit.gain ?? 0))
                saferPick = { card, benefit: safety };
        }
        if (!team?.size) continue;
        const benefit = teamBenefit(team, first, s, before, dataset, duos);
        if (!benefit) continue;
        // Resolve structural warnings first. Keep the higher-ranked choice
        // on equal evidence, and never compare duo ratings with damage shares.
        const prior = teamPick?.benefit;
        if (
            !prior ||
            (prior.reason.kind === "duo" && benefit.reason.kind !== "duo") ||
            (prior.reason.kind === benefit.reason.kind &&
                benefit.gain > prior.gain)
        )
            teamPick = { card, benefit };
    }
    if (saferPick) {
        saferPick.card.safety = saferPick.benefit.reason;
        cards.push(saferPick.card);
    }
    if (teamPick) {
        const { card, benefit } = teamPick;
        card.team = benefit.reason;
        if (card !== saferPick?.card) {
            if (!needLane) card.lane = read(card.suggestion);
            cards.push(card);
        }
    }
    return {
        cards,
        verdict:
            seen.size === 1
                ? "only"
                : close
                  ? "close"
                  : uncertain
                    ? "unknown"
                    : "clear",
    };
}
