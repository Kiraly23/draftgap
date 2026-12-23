import {
    JSXElement,
    createContext,
    createEffect,
    createSignal,
    useContext,
} from "solid-js";
import { createStore } from "solid-js/store";
import { Role } from "@draftgap/core/src/models/Role";
import { AdviceMode, DraftGapConfig } from "@draftgap/core/src/models/user/Config";
import {
    DEFAULT_ELO_BRACKET,
    isEloBracket,
} from "@draftgap/core/src/models/rank/elo-bracket";
import { asRecord, readStored, writeStored } from "../utils/storage";
import { isHistoryQueue } from "@draftgap/core/src/draft/personal-history";

type FavouritePick = `${string}:${Role}`;

const DEFAULT_CONFIG: DraftGapConfig = {
    // DRAFT CONFIG
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 1000,
    minPickrate: 0,
    pickrateHalf: 0.02,
    eloBracket: DEFAULT_ELO_BRACKET,
    marginalizeRoles: true,
    showUncertainty: true,
    weights: { champion: 1, duo: 1, matchup: 1 },
    anticipateEnemyPicks: false,
    adviceMode: "personal",
    historyQueues: ["solo"],
    tieBreak: "familiar",
    focusFollowsPick: true,
    analyzeHovers: true,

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

function createConfig() {
    const partialInitialConfig = readStored<Partial<DraftGapConfig>>(
        CONFIG_KEY,
        (value) => asRecord(value) as Partial<DraftGapConfig>,
        () => ({}),
    );

    const [config, setConfig] = createStore<DraftGapConfig>({
        ...DEFAULT_CONFIG,
        ...partialInitialConfig,
        // A bracket that has since been dropped would otherwise stay selected
        // with no way to change it, since the settings only offer current ones
        eloBracket: isEloBracket(partialInitialConfig.eloBracket)
            ? partialInitialConfig.eloBracket
            : DEFAULT_ELO_BRACKET,
        adviceMode: AdviceMode.includes(partialInitialConfig.adviceMode!)
            ? partialInitialConfig.adviceMode!
            : DEFAULT_CONFIG.adviceMode,
        historyQueues: Array.isArray(partialInitialConfig.historyQueues)
            ? partialInitialConfig.historyQueues.filter(isHistoryQueue)
            : DEFAULT_CONFIG.historyQueues,
    });
    createEffect(() => void writeStored(CONFIG_KEY, config));

    return [config, setConfig] as const;
}

function createFavouritePicks() {
    const [favouritePicks, setFavouritePicks] = createSignal<
        Set<FavouritePick>
    >(
        readStored(
            FAVOURITE_PICKS_KEY,
            (value) => new Set(value as FavouritePick[]),
            () => new Set<FavouritePick>(),
        ),
    );
    createEffect(
        () => void writeStored(FAVOURITE_PICKS_KEY, [...favouritePicks()]),
    );

    return [favouritePicks, setFavouritePicks] as const;
}

function createUserContext() {
    const [config, setConfig] = createConfig();
    const [favouritePicks, setFavouritePicks] = createFavouritePicks();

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

    return {
        config,
        setConfig,
        favouritePicks,
        setFavourite,
        isFavourite,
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
