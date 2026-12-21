import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";

/**
 * What a champion *is*, as opposed to how it performs. Taken from Riot rather
 * than inferred, so it survives reworks and new champions without maintenance.
 */
export type ChampionAttributes = {
    /** Riot's own classes: Fighter, Tank, Mage, Marksman, Assassin, Support. */
    tags: string[];
    /** Base attack range. */
    attackRange: number;
    /**
     * Whether the kit or base stats changed in the current patch. A champion
     * that was just changed is, for the analysis, a different champion from the
     * one the 30-day window measured, so its history deserves less weight.
     */
    changedThisPatch?: boolean;
};

/**
 * Melee champions sit at 125-175 and the shortest ranged ones start above 400,
 * so any value in between separates them cleanly.
 */
export const MELEE_ATTACK_RANGE = 350;

export const isMelee = (attributes: ChampionAttributes) =>
    attributes.attackRange <= MELEE_ATTACK_RANGE;

/**
 * A champion able to stand in front: a tank, or a melee fighter. Ranged
 * fighters (Quinn, Kayle) hold no ground, so range is part of the test.
 */
export const isFrontline = (attributes: ChampionAttributes) =>
    attributes.tags.includes("Tank") ||
    (attributes.tags.includes("Fighter") && isMelee(attributes));

/**
 * Thresholds are percentiles of 20 000 realistic compositions (champions drawn
 * per role in proportion to how often they are actually played), not opinions.
 * A finding therefore means "unusual", which is a measurable claim.
 */
const DOMINANT_DAMAGE_WARNING = 0.72; // top 10% most lopsided
const DOMINANT_DAMAGE_SEVERE = 0.77; // top 5%

export type TeamShapeFinding = {
    id: "damage-imbalance" | "no-frontline" | "all-melee";
    severity: "warning" | "note";
    message: string;
};

export type TeamShape = {
    damage: {
        magic: number;
        physical: number;
        true: number;
        /** Share of the dominant type, magic or physical. */
        dominantShare: number;
        dominantType: "magic" | "physical";
    };
    /** Undefined when the dataset carries no champion attributes. */
    frontlineCount?: number;
    meleeCount?: number;
    findings: TeamShapeFinding[];
};

/**
 * Structural properties of a whole team.
 *
 * These exist only at the level of the five picks together, which is precisely
 * why the rating model cannot see them: every one of its terms involves at most
 * two champions. A team that is 80% physical is not the sum of five separately
 * unremarkable picks — one armour item answers all of them at once.
 *
 * Findings are advisory. They never touch the predicted winrate, so the
 * prediction stays calibrated and the backtest keeps meaning something.
 */
export function analyzeTeamShape(
    dataset: Dataset,
    team: Map<Role, string>,
): TeamShape {
    let magic = 0;
    let physical = 0;
    let trueDamage = 0;

    let frontlineCount = 0;
    let meleeCount = 0;
    let known = 0;

    for (const [role, championKey] of team) {
        const champion = dataset.championData[championKey];
        if (!champion) continue;

        const profile = champion.statsByRole[role]?.damageProfile;
        if (profile) {
            magic += profile.magic;
            physical += profile.physical;
            trueDamage += profile.true;
        }

        const attributes = champion.attributes;
        if (attributes) {
            known++;
            if (isMelee(attributes)) meleeCount++;
            if (isFrontline(attributes)) frontlineCount++;
        }
    }

    const total = magic + physical + trueDamage;
    const dominantType = physical >= magic ? "physical" : "magic";
    const dominantShare = total > 0 ? Math.max(magic, physical) / total : 0;

    const findings: TeamShapeFinding[] = [];

    // Only meaningful once the composition is taking shape
    if (
        total > 0 &&
        team.size >= 4 &&
        dominantShare >= DOMINANT_DAMAGE_WARNING
    ) {
        findings.push({
            id: "damage-imbalance",
            severity:
                dominantShare >= DOMINANT_DAMAGE_SEVERE ? "warning" : "note",
            message: `${Math.round(dominantShare * 100)}% ${
                dominantType === "physical" ? "physical" : "magic"
            } damage — one resistance item answers the whole team`,
        });
    }

    // Attributes are absent on datasets published before they existed
    const hasAttributes = known === team.size && team.size > 0;
    if (hasAttributes && team.size >= 4) {
        if (frontlineCount === 0) {
            findings.push({
                id: "no-frontline",
                severity: "warning",
                message: "No frontline — nobody can hold ground on objectives",
            });
        }
        if (meleeCount === team.size && team.size === 5) {
            findings.push({
                id: "all-melee",
                severity: "note",
                message: "Entirely melee — vulnerable to poke and siege",
            });
        }
    }

    return {
        damage: {
            magic,
            physical,
            true: trueDamage,
            dominantShare,
            dominantType,
        },
        frontlineCount: hasAttributes ? frontlineCount : undefined,
        meleeCount: hasAttributes ? meleeCount : undefined,
        findings,
    };
}
