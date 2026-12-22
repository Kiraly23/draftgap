import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { AnalyzeDraftConfig } from "./analysis";
import { analyzeDraftExtra } from "./extra-analysis";
import { GAME_LENGTHS, Tempo, jungleOf, tempoOf } from "./game-plan";

/**
 * How a team wins, read from what its champions do: who starts fights, who
 * catches, who pokes, who dives, who splits, who must be protected.
 *
 * Like the ADC archetypes, this is coaching knowledge, not something the
 * dataset measures: the dataset knows how games end, not how they are played.
 * A champion missing from the table is left unclassified rather than guessed,
 * and a team whose champions say nothing clear gets no identity.
 */
export type Trait =
    /** Starts a five-against-five fight on its own. */
    | "engage"
    /** Catches one player out of position. */
    | "pick"
    /** Deals its damage from far away, before any fight. */
    | "poke"
    /** Reaches the back line. */
    | "dive"
    /** Wins a side lane alone. */
    | "split"
    /** Keeps a carry alive. */
    | "peel"
    /** Wins the late game if protected. */
    | "carry";

/** Keyed by Data Dragon id, the id the dataset carries. */
const TRAITS: Record<Trait, string[]> = {
    engage: [
        "Alistar",
        "Amumu",
        "Annie",
        "Diana",
        "Fiddlesticks",
        "Galio",
        "Gragas",
        "Hecarim",
        "JarvanIV",
        "Kennen",
        "Kled",
        "Leona",
        "Lissandra",
        "Malphite",
        "Maokai",
        "MonkeyKing",
        "Nautilus",
        "Neeko",
        "Nunu",
        "Ornn",
        "Rakan",
        "Rammus",
        "Rell",
        "Sejuani",
        "Seraphine",
        "Sett",
        "Sion",
        "Skarner",
        "Sona",
        "Thresh",
        "Vi",
        "Volibear",
        "Zac",
    ],
    pick: [
        "Ahri",
        "Akali",
        "Ashe",
        "Bard",
        "Blitzcrank",
        "Camille",
        "Ekko",
        "Elise",
        "Evelynn",
        "Fizz",
        "Kassadin",
        "Katarina",
        "Kayn",
        "Khazix",
        "Leblanc",
        "Lillia",
        "Lux",
        "Morgana",
        "Naafiri",
        "Neeko",
        "Nidalee",
        "Nocturne",
        "Pantheon",
        "Pyke",
        "Qiyana",
        "Quinn",
        "Rengar",
        "Shaco",
        "Syndra",
        "Talon",
        "Thresh",
        "TwistedFate",
        "Varus",
        "Vex",
        "Zed",
        "Zoe",
    ],
    poke: [
        "AurelionSol",
        "Azir",
        "Brand",
        "Caitlyn",
        "Corki",
        "Ezreal",
        "Gangplank",
        "Heimerdinger",
        "Hwei",
        "Jayce",
        "Jhin",
        "Karma",
        "Lux",
        "Mel",
        "Nidalee",
        "Senna",
        "Seraphine",
        "Varus",
        "Velkoz",
        "Viktor",
        "Xerath",
        "Ziggs",
        "Zoe",
        "Zyra",
    ],
    dive: [
        "Akali",
        "Ambessa",
        "Belveth",
        "Briar",
        "Camille",
        "Diana",
        "Ekko",
        "Elise",
        "Evelynn",
        "Fizz",
        "Hecarim",
        "Irelia",
        "JarvanIV",
        "Kassadin",
        "Katarina",
        "Kayn",
        "Khazix",
        "Kled",
        "LeeSin",
        "MonkeyKing",
        "Naafiri",
        "Nilah",
        "Nocturne",
        "Olaf",
        "Pantheon",
        "Qiyana",
        "RekSai",
        "Rengar",
        "Samira",
        "Talon",
        "Vi",
        "Viego",
        "Volibear",
        "Warwick",
        "XinZhao",
        "Yone",
        "Zac",
        "Zed",
    ],
    split: [
        "Aatrox",
        "Ambessa",
        "Camille",
        "Darius",
        "Fiora",
        "Garen",
        "Gwen",
        "Illaoi",
        "Irelia",
        "Jax",
        "Kayle",
        "Mordekaiser",
        "Nasus",
        "Renekton",
        "Riven",
        "Shen",
        "Singed",
        "Teemo",
        "Trundle",
        "Tryndamere",
        "Udyr",
        "Urgot",
        "Yone",
        "Yorick",
    ],
    peel: [
        "Alistar",
        "Bard",
        "Braum",
        "Galio",
        "Ivern",
        "Janna",
        "Karma",
        "Lulu",
        "Maokai",
        "Milio",
        "Morgana",
        "Nami",
        "Orianna",
        "Poppy",
        "Rakan",
        "Renata",
        "Seraphine",
        "Shen",
        "Sona",
        "Soraka",
        "TahmKench",
        "Taric",
        "Thresh",
        "Yuumi",
        "Zilean",
    ],
    carry: [
        "Aphelios",
        "AurelionSol",
        "Azir",
        "Belveth",
        "Cassiopeia",
        "Gwen",
        "Jax",
        "Jinx",
        "Kaisa",
        "Kassadin",
        "Kayle",
        "Kindred",
        "KogMaw",
        "MasterYi",
        "Nasus",
        "Ryze",
        "Senna",
        "Sivir",
        "Smolder",
        "Twitch",
        "Vayne",
        "Veigar",
        "Viktor",
        "Vladimir",
        "Yunara",
        "Zeri",
    ],
};

const TRAITS_BY_ID = new Map<string, Trait[]>();
for (const [trait, ids] of Object.entries(TRAITS) as [Trait, string[]][]) {
    for (const id of ids) {
        TRAITS_BY_ID.set(id, [...(TRAITS_BY_ID.get(id) ?? []), trait]);
    }
}

/** What a champion does, by its Data Dragon id. Empty when not classified. */
export const traitsOf = (championId: string) =>
    TRAITS_BY_ID.get(championId) ?? [];

/** How a team plays to win. */
export type Style = "engage" | "pick" | "poke" | "dive" | "split" | "protect";

export type TeamStyle = {
    style: Style;
    /** The champions behind it, by dataset key, the most telling first. */
    champions: string[];
    weight: number;
};

export type TeamRead = {
    /** Its one or two identities, strongest first; empty when none is clear. */
    styles: TeamStyle[];
    /** Champions who win the late game if alive, by dataset key. */
    carries: string[];
    /** Champions who catch players, by dataset key. */
    pickers: string[];
    /** Champions who start fights, by dataset key. */
    engagers: string[];
    /** How many of its champions the table classifies. */
    known: number;
};

/**
 * Two champions of a kind make a style: one engage is a tool, two are a plan.
 * A splitter counts only in a side lane, and one is enough; a carry with
 * someone to keep it alive is a plan as well.
 */
export const STYLE_WEIGHT = 2;
const SPLIT_WEIGHT = 2;
const SIDE_LANES = new Set<Role>([Role.Top, Role.Middle]);

/** A team's identity, from the traits of its champions. */
export function readTeam(dataset: Dataset, comp: Map<Role, string>): TeamRead {
    const withTrait = (trait: Trait, roles?: Set<Role>) =>
        [...comp.entries()]
            .filter(([role]) => !roles || roles.has(role))
            .map(([, key]) => key)
            .filter((key) => {
                const id = dataset.championData[key]?.id;
                return id !== undefined && traitsOf(id).includes(trait);
            });

    const carries = withTrait("carry");
    const peelers = withTrait("peel");
    const splitters = withTrait("split", SIDE_LANES);
    const candidates: TeamStyle[] = [
        { style: "engage", champions: withTrait("engage"), weight: 0 },
        { style: "pick", champions: withTrait("pick"), weight: 0 },
        { style: "poke", champions: withTrait("poke"), weight: 0 },
        { style: "dive", champions: withTrait("dive"), weight: 0 },
        {
            style: "split",
            champions: splitters,
            weight: splitters.length ? SPLIT_WEIGHT : 0,
        },
        {
            style: "protect",
            champions: [
                ...carries,
                ...peelers.filter((k) => !carries.includes(k)),
            ],
            weight:
                carries.length && peelers.length
                    ? Math.min(carries.length, 2) + 0.5 * peelers.length
                    : carries.length >= 2
                      ? carries.length
                      : 0,
        },
    ];
    for (const c of candidates) {
        if (c.style !== "split" && c.style !== "protect") {
            c.weight = c.champions.length;
        }
    }
    const styles = candidates
        .filter((c) => c.weight >= STYLE_WEIGHT)
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 2);
    const known = [...comp.values()].filter((key) => {
        const id = dataset.championData[key]?.id;
        return id !== undefined && traitsOf(id).length > 0;
    }).length;
    return {
        styles,
        carries,
        pickers: withTrait("pick"),
        engagers: withTrait("engage"),
        known,
    };
}

export type WinPlan = {
    ally: TeamRead;
    enemy: TeamRead;
    /** Who wins the short games and who the long ones, from the dataset. */
    tempo: Tempo;
    /** The game length where the curves cross, as the dataset labels it. */
    turn?: string;
    /** Your jungler's curve minus theirs in the shortest games, in points. */
    jungleEarlyGap?: number;
};

/** Both teams' identities and the tempo between them, once both are full. */
export function winPlan(
    dataset: Dataset,
    fullDataset: Dataset,
    ally: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
): WinPlan {
    const allyExtra = analyzeDraftExtra(
        dataset,
        fullDataset,
        ally,
        enemy,
        config,
    );
    const enemyExtra = analyzeDraftExtra(
        dataset,
        fullDataset,
        enemy,
        ally,
        config,
    );
    const tempo = tempoOf(allyExtra, enemyExtra);
    const jungle =
        ally.has(Role.Jungle) && enemy.has(Role.Jungle)
            ? jungleOf(fullDataset, ally, enemy, config, allyExtra, enemyExtra)
            : undefined;
    return {
        ally: readTeam(fullDataset, ally),
        enemy: readTeam(fullDataset, enemy),
        tempo,
        turn: tempo.turn !== undefined ? GAME_LENGTHS[tempo.turn] : undefined,
        jungleEarlyGap: jungle?.earlyGap,
    };
}
