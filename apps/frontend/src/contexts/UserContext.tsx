import {
    JSXElement,
    createContext,
    createEffect,
    createSignal,
    useContext,
} from "solid-js";
import { createStore } from "solid-js/store";
import { Role } from "@draftgap/core/src/models/Role";
import { DraftGapConfig } from "@draftgap/core/src/models/user/Config";
import {
    DEFAULT_ELO_BRACKET,
    isEloBracket,
} from "@draftgap/core/src/models/rank/elo-bracket";
import { PersonalStats } from "@draftgap/core/src/draft/personal-stats";

type FavouritePick = `${string}:${Role}`;

const DEFAULT_CONFIG: DraftGapConfig = {
    // DRAFT CONFIG
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 1000,
    // 2% keeps every pick a role is commonly played with and drops the off-meta
    // ones only their specialists play, the bottom-lane mages for one
    minPickrate: 0.02,
    eloBracket: DEFAULT_ELO_BRACKET,
    marginalizeRoles: true,
    showUncertainty: true,
    weights: { champion: 1, duo: 1, matchup: 1 },
    anticipateEnemyPicks: false,
    usePersonalStats: false,
    personalStatsPriorGames: 30,
    tieBreak: "learn",
    focusFollowsPick: true,

    // UI
    showFavouritesAtTop: false,
    banPlacement: "bottom",
    unownedPlacement: "bottom",
    showAdvancedWinrates: false,
    language: "en_US",

    // MISC
    defaultStatsSite: "lolalytics",
    enableBetaFeatures: false,

    // LOL CLIENT
    disableLeagueClientIntegration: false,
};

const FAVOURITE_PICKS_KEY = "draftgap-favourite-picks";
const CONFIG_KEY = "draftgap-config";
const PERSONAL_STATS_KEY = "draftgap-personal-stats";

const EMPTY_PERSONAL_STATS: Omit<PersonalStats, "priorGames"> = {
    overall: { games: 0, wins: 0 },
    byChampionRole: {},
};

const CHAMPION_MASTERY_KEY = "draftgap-champion-mastery";

/**
 * Mastery points per champion key. Unlike a winrate this stays informative with
 * very few games — it says whether you know the champion at all, which is the
 * question when the statistics cannot separate a crowd of picks.
 */
function createChampionMastery() {
    const stored = localStorage.getItem(CHAMPION_MASTERY_KEY);
    const [championMastery, setChampionMastery] = createSignal<
        Record<string, number>
    >(stored ? JSON.parse(stored) : {});

    createEffect(() => {
        localStorage.setItem(
            CHAMPION_MASTERY_KEY,
            JSON.stringify(championMastery()),
        );
    });

    return [championMastery, setChampionMastery] as const;
}

function createPersonalStats() {
    const stored = localStorage.getItem(PERSONAL_STATS_KEY);
    const [personalStats, setPersonalStats] = createSignal<
        Omit<PersonalStats, "priorGames">
    >(stored ? JSON.parse(stored) : EMPTY_PERSONAL_STATS);

    createEffect(() => {
        localStorage.setItem(
            PERSONAL_STATS_KEY,
            JSON.stringify(personalStats()),
        );
    });

    return [personalStats, setPersonalStats] as const;
}

function createConfig() {
    const partialInitialConfig = JSON.parse(
        localStorage.getItem(CONFIG_KEY) || "{}",
    );

    const [config, setConfig] = createStore<DraftGapConfig>({
        ...DEFAULT_CONFIG,
        ...partialInitialConfig,
        // A bracket that has since been dropped would otherwise stay selected
        // with no way to change it, since the settings only offer current ones
        eloBracket: isEloBracket(partialInitialConfig.eloBracket)
            ? partialInitialConfig.eloBracket
            : DEFAULT_ELO_BRACKET,
    });
    createEffect(() => {
        localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    });

    return [config, setConfig] as const;
}

function createFavouritePicks() {
    const favouriteInitial = localStorage.getItem(FAVOURITE_PICKS_KEY);
    const favouriteInitialParsed = JSON.parse(favouriteInitial || "[]");

    const [favouritePicks, setFavouritePicks] = createSignal<
        Set<FavouritePick>
    >(new Set(favouriteInitialParsed));
    createEffect(() => {
        localStorage.setItem(
            "draftgap-favourite-picks",
            JSON.stringify([...favouritePicks()]),
        );
    });

    return [favouritePicks, setFavouritePicks] as const;
}

function createUserContext() {
    const [config, setConfig] = createConfig();
    const [favouritePicks, setFavouritePicks] = createFavouritePicks();
    const [personalStats, setPersonalStats] = createPersonalStats();
    const [championMastery, setChampionMastery] = createChampionMastery();

    function setFavourite(championKey: string, role: Role, value: boolean) {
        const favouritePick: FavouritePick = `${championKey}:${role}`;
        const newFavourites = new Set(favouritePicks());

        if (value) {
            newFavourites.add(favouritePick);
        } else {
            newFavourites.delete(favouritePick);
        }

        setFavouritePicks(newFavourites);
    }

    const isFavourite = (championKey: string, role: Role) => {
        const favouritePick: FavouritePick = `${championKey}:${role}`;

        return favouritePicks().has(favouritePick);
    };

    // Undefined unless the feature is on and there is something to learn from,
    // so the analysis is untouched by default.
    const activePersonalStats = (): PersonalStats | undefined => {
        if (!config.usePersonalStats) return undefined;
        const stats = personalStats();
        if (stats.overall.games <= 0) return undefined;

        return { ...stats, priorGames: config.personalStatsPriorGames };
    };

    return {
        config,
        setConfig,
        favouritePicks,
        setFavourite,
        isFavourite,
        personalStats,
        setPersonalStats,
        activePersonalStats,
        championMastery,
        setChampionMastery,
    };
}

const UserContext =
    createContext<ReturnType<typeof createUserContext>>(undefined);

export function UserProvider(props: { children: JSXElement }) {
    const ctx = createUserContext();

    return (
        <UserContext.Provider value={ctx}>
            {props.children}
        </UserContext.Provider>
    );
}

export function useUser() {
    const useCtx = useContext(UserContext);
    if (!useCtx) throw new Error("No UserContext found");

    return useCtx;
}
