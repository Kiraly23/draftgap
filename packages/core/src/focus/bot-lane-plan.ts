import { ChampionData } from "../models/dataset/ChampionData";

/**
 * How a bottom-lane carry wins, after the five archetypes of the ADC guides:
 * scalers lose lane and win late, lane bullies win lane and must convert it,
 * poke wins trades at range, skirmishers fight on their spikes, and bottom-lane
 * mages out-range everyone.
 *
 * This is coaching knowledge, not something the dataset measures: the
 * dataset knows how matchups end, not how their lanes are played. It is kept
 * apart from the winrates for that reason, and every champion it does not
 * name is left unclassified rather than guessed.
 */
export type BotArchetype = "scaler" | "bully" | "poke" | "skirmisher" | "mage";

/** A support either starts fights up close or plays the lane at range. */
export type SupportStyle = "engage" | "enchanter" | "poke";

/** Keyed by Data Dragon id, the id the dataset carries. */
const ADC_ARCHETYPES: Record<string, BotArchetype> = {
    Jinx: "scaler",
    Aphelios: "scaler",
    KogMaw: "scaler",
    Twitch: "scaler",
    Vayne: "scaler",
    Smolder: "scaler",
    Draven: "bully",
    Lucian: "bully",
    Kalista: "bully",
    MissFortune: "bully",
    Caitlyn: "bully",
    Samira: "bully",
    Jhin: "poke",
    Varus: "poke",
    Ashe: "poke",
    Ezreal: "poke",
    Kaisa: "skirmisher",
    Xayah: "skirmisher",
    Tristana: "skirmisher",
    Zeri: "skirmisher",
    Karthus: "mage",
    Velkoz: "mage",
    Ziggs: "mage",
    Xerath: "mage",
    Syndra: "mage",
    Hwei: "mage",
};

const SUPPORT_STYLES: Record<string, SupportStyle> = {
    Leona: "engage",
    Nautilus: "engage",
    Thresh: "engage",
    Alistar: "engage",
    Rakan: "engage",
    Rell: "engage",
    Blitzcrank: "engage",
    Pyke: "engage",
    Braum: "engage",
    Maokai: "engage",
    Poppy: "engage",
    TahmKench: "engage",
    Lulu: "enchanter",
    Janna: "enchanter",
    Nami: "enchanter",
    Soraka: "enchanter",
    Milio: "enchanter",
    Yuumi: "enchanter",
    Sona: "enchanter",
    Renata: "enchanter",
    Lux: "poke",
    Karma: "poke",
    Xerath: "poke",
    Zyra: "poke",
    Brand: "poke",
    Velkoz: "poke",
    Swain: "poke",
    Seraphine: "poke",
    Senna: "poke",
    Morgana: "poke",
    Hwei: "poke",
};

/**
 * The archetype of a bottom-lane pick. A mage the guides do not list is still
 * a mage by Riot's own tags; a marksman they do not list stays unknown.
 */
export function botArchetype(
    champion: Pick<ChampionData, "id" | "attributes">,
): BotArchetype | undefined {
    const known = ADC_ARCHETYPES[champion.id];
    if (known) return known;

    const tags = champion.attributes?.tags ?? [];
    return tags.includes("Mage") && !tags.includes("Marksman")
        ? "mage"
        : undefined;
}

/**
 * The style of a support. Outside the named ones, Riot's tags decide: a tank
 * engages, a mage pokes, anything else tagged support enchants.
 */
export function supportStyle(
    champion: Pick<ChampionData, "id" | "attributes">,
): SupportStyle | undefined {
    const known = SUPPORT_STYLES[champion.id];
    if (known) return known;

    const tags = champion.attributes?.tags ?? [];
    if (tags.includes("Tank")) return "engage";
    if (tags.includes("Mage")) return "poke";
    if (tags.includes("Support")) return "enchanter";
    return undefined;
}

/**
 * Which archetype wins the lane against which, as the matchup grid of the
 * guides lays it out: bullies beat scalers and skirmishers but cannot stick
 * to poke; poke harasses scalers and skirmishers; scalers lose to everyone
 * but break even against skirmishers; mages out-range them all.
 *
 * About the lane only. The same guides stress that a lost lane is often an
 * even game: a scaler is expected to lose it.
 */
const WINS_LANE_AGAINST: Record<BotArchetype, BotArchetype[]> = {
    mage: ["scaler", "bully", "poke", "skirmisher"],
    bully: ["scaler", "skirmisher"],
    poke: ["scaler", "skirmisher", "bully"],
    skirmisher: [],
    scaler: [],
};

export type LaneEdge = "ahead" | "behind" | "even";

export function laneEdge(ours: BotArchetype, theirs: BotArchetype): LaneEdge {
    if (WINS_LANE_AGAINST[ours].includes(theirs)) return "ahead";
    if (WINS_LANE_AGAINST[theirs].includes(ours)) return "behind";
    return "even";
}

export type BotLanePlan = {
    you?: BotArchetype;
    enemy?: BotArchetype;
    /** Who wins this kind of lane, once both carries are known. */
    edge?: LaneEdge;
    partner?: SupportStyle;
    enemySupport?: SupportStyle;
};

export function botLanePlan(
    you: Pick<ChampionData, "id" | "attributes">,
    enemy?: Pick<ChampionData, "id" | "attributes">,
    partner?: Pick<ChampionData, "id" | "attributes">,
    enemySupport?: Pick<ChampionData, "id" | "attributes">,
): BotLanePlan {
    const yours = botArchetype(you);
    const theirs = enemy ? botArchetype(enemy) : undefined;

    return {
        you: yours,
        enemy: theirs,
        edge: yours && theirs ? laneEdge(yours, theirs) : undefined,
        partner: partner ? supportStyle(partner) : undefined,
        enemySupport: enemySupport ? supportStyle(enemySupport) : undefined,
    };
}
