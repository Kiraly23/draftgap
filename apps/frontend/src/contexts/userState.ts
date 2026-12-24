import { createEffect, createSignal, batch, on, untrack } from "solid-js";
import { createStore, unwrap } from "solid-js/store";
import { Role } from "@draftgap/core/src/models/Role";
import {
    AdviceMode,
    DraftGapConfig,
} from "@draftgap/core/src/models/user/Config";
import {
    DEFAULT_ELO_BRACKET,
    isEloBracket,
} from "@draftgap/core/src/models/rank/elo-bracket";
import { createAccountStore } from "../utils/accountStore";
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
const FOCUS_KEY = "draftgap-focus";
const ACCOUNT_KEY = "draftgap-personal-account";

function createConfig(focusState: FocusState) {
    const partialInitialConfig = readStored<Partial<DraftGapConfig>>(
        CONFIG_KEY,
        (value) => asRecord(value) as Partial<DraftGapConfig>,
        () => ({}),
    );

    const [config, setConfig] = createStore<DraftGapConfig>({
        ...DEFAULT_CONFIG,
        ...partialInitialConfig,
        focus: focusState.focus,
        focusHistory: focusState.focusHistory,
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
    createEffect(
        () =>
            void writeStored(CONFIG_KEY, {
                ...config,
                // Saved for the account that has it
                focus: undefined,
                focusHistory: undefined,
            }),
    );

    return [config, setConfig] as const;
}

type FocusState = Pick<DraftGapConfig, "focus" | "focusHistory">;

/** The focus was part of the settings, shared by every account. */
function moveSharedFocus() {
    if (localStorage.getItem(FOCUS_KEY) !== null) return;
    const { focus, focusHistory } = readStored<FocusState>(
        CONFIG_KEY,
        (value) => asRecord(value) as FocusState,
        () => ({}),
    );
    if (focus || focusHistory) writeStored(FOCUS_KEY, { focus, focusHistory });
}

export function createUserContext() {
    moveSharedFocus();
    // The last account seen stays the one shown until another logs in
    const [account, _setAccount] = createSignal(
        readStored<string | undefined>(
            ACCOUNT_KEY,
            (value) => (typeof value === "string" && value ? value : undefined),
            () => undefined,
        ),
    );
    const favourites = createAccountStore<Set<FavouritePick>>({
        key: FAVOURITE_PICKS_KEY,
        account,
        parse: (value) => new Set(value as FavouritePick[]),
        empty: () => new Set(),
        save: (picks) => [...picks],
    });
    const focusState = createAccountStore<FocusState>({
        key: FOCUS_KEY,
        account,
        parse: (value) => asRecord(value) as FocusState,
        empty: () => ({}),
    });
    const [config, setConfig] = createConfig(
        structuredClone(untrack(focusState.value)),
    );

    function showFocus(state: FocusState) {
        // A copy, emptied first: a store writes into the objects it is given
        const { focus, focusHistory } = structuredClone(state);
        setConfig({ focus: undefined, focusHistory: undefined });
        setConfig({ focus, focusHistory });
    }
    function setAccount(next: string) {
        if (!next || next === account()) return;
        batch(() => {
            _setAccount(next);
            showFocus(focusState.value());
        });
        writeStored(ACCOUNT_KEY, next);
    }
    createEffect(
        on(
            () =>
                JSON.stringify({
                    focus: config.focus,
                    focusHistory: config.focusHistory,
                }),
            (focus) => focusState.update(() => JSON.parse(focus) as FocusState),
            { defer: true },
        ),
    );

    const favouritePicks = favourites.value;
    function setFavourite(championKey: string, role: Role, value: boolean) {
        favourites.update((picks) => {
            const next = new Set(picks);
            if (value) next.add(`${championKey}:${role}`);
            else next.delete(`${championKey}:${role}`);
            return next;
        });
    }
    const isFavourite = (championKey: string, role: Role) =>
        favouritePicks().has(`${championKey}:${role}`);

    /** Favourites and focuses from before accounts were told apart. */
    const unclaimed = () => ({
        favourites: favourites.unclaimed().size,
        focuses: Object.keys(focusState.unclaimed().focusHistory ?? {}).length,
    });
    /** Gives them to the current account, on the user's word. */
    function claim() {
        favourites.update(
            (mine) => new Set([...mine, ...favourites.unclaimed()]),
        );
        const { focus, focusHistory } = focusState.unclaimed();
        showFocus({
            focus: unwrap(config.focus) ?? focus,
            focusHistory: { ...focusHistory, ...unwrap(config.focusHistory) },
        });
    }

    return {
        account,
        setAccount,
        unclaimed,
        claim,
        config,
        setConfig,
        favouritePicks,
        setFavourite,
        isFavourite,
    };
}
