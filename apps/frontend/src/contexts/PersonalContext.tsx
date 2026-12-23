import {
    batch,
    createContext,
    createMemo,
    createSignal,
    JSXElement,
    useContext,
} from "solid-js";
import {
    buildPersonalStats,
    EMPTY_HISTORY,
    knowsRole,
    parseHistory,
    PersonalHistory,
} from "@draftgap/core/src/draft/personal-history";
import type { Role } from "@draftgap/core/src/models/Role";
import {
    getPriorGames,
    resolvePublishedPriorGames,
} from "@draftgap/core/src/risk/risk-level";
import {
    activePool,
    ChampionPool,
    addPool,
    changePool,
    NO_POOLS,
    parsePools,
    Pools,
    poolsOf,
    removePool,
    withActive,
} from "../utils/pools";
import { readStored, writeStored } from "../utils/storage";
import { useDataset } from "./DatasetContext";
import { useUser } from "./UserContext";

const ACCOUNT_KEY = "draftgap-personal-account";
/** One entry per account: nothing of one can reach another. */
const historyKey = (account: string) => `draftgap-history-${account}`;
const POOLS_KEY = "draftgap-pools";

const readHistory = (account: string) =>
    readStored<PersonalHistory>(
        historyKey(account),
        (value, keepCopy) => {
            const { history, damaged } = parseHistory(value);
            if (damaged) keepCopy();
            return history;
        },
        () => EMPTY_HISTORY,
    );

/** What the app knows of you: your games by account, and your pools. */
export function createPersonalContext() {
    const { config } = useUser();
    const { dataset, dataset30Days } = useDataset();

    // The last account seen stays the one shown until another logs in
    const lastAccount = readStored<string | undefined>(
        ACCOUNT_KEY,
        (value) => (typeof value === "string" && value ? value : undefined),
        () => undefined,
    );
    const [account, _setAccount] = createSignal(lastAccount);
    const [history, setHistory] = createSignal(
        lastAccount ? readHistory(lastAccount) : EMPTY_HISTORY,
    );

    function setAccount(next: string) {
        if (!next || next === account()) return;
        batch(() => {
            _setAccount(next);
            setHistory(readHistory(next));
        });
        writeStored(ACCOUNT_KEY, next);
    }

    /** Changes the history of `owner`, ignored once another is logged in. */
    function updateHistory(
        owner: string,
        change: (history: PersonalHistory) => PersonalHistory,
    ) {
        if (owner !== account()) return;
        const next = change(history());
        setHistory(next);
        writeStored(historyKey(owner), next);
    }

    const stats = createMemo(() => {
        const patch = dataset();
        const month = dataset30Days();
        if (!patch || !month) return undefined;
        return buildPersonalStats(
            {
                patch,
                month,
                priors: getPriorGames(
                    config.riskLevel,
                    resolvePublishedPriorGames(month.priorGames),
                ),
            },
            history(),
            config.historyQueues,
            Date.now(),
        );
    });

    const [pools, _setPools] = createSignal(
        readStored<Pools>(POOLS_KEY, parsePools, () => NO_POOLS),
    );
    const setPools = (next: Pools) => {
        _setPools(next);
        writeStored(POOLS_KEY, next);
    };

    const [syncing, setSyncing] = createSignal(false);
    const [syncError, setSyncError] = createSignal<string>();
    /** Bumped to ask for a sync outside of its usual moments. */
    const [syncAsked, askSync] = createSignal(0);

    return {
        account,
        setAccount,
        history,
        updateHistory,
        stats,
        /** Whether what is known of you can change a pick in this role. */
        knows: (role: Role) => {
            const known = stats();
            return !!known && knowsRole(known, role);
        },

        poolsIn: (role: Role) => poolsOf(pools(), account(), role),
        poolIn: (role: Role) => activePool(pools(), account(), role),
        selectPool: (role: Role, id: string) =>
            setPools(withActive(pools(), account(), role, id)),
        createPool: (role: Role, name: string, champions: string[]) =>
            setPools(
                addPool(pools(), { role, name, champions, account: account() }),
            ),
        changePool: (id: string, next: Partial<ChampionPool>) =>
            setPools(changePool(pools(), id, next)),
        removePool: (id: string) => setPools(removePool(pools(), id)),

        syncing,
        setSyncing,
        syncError,
        setSyncError,
        syncAsked,
        sync: () => askSync((n) => n + 1),
    };
}

const PersonalContext =
    createContext<ReturnType<typeof createPersonalContext>>();

export function PersonalProvider(props: { children: JSXElement }) {
    return (
        <PersonalContext.Provider value={createPersonalContext()}>
            {props.children}
        </PersonalContext.Provider>
    );
}

export function usePersonal() {
    const useCtx = useContext(PersonalContext);
    if (!useCtx) throw new Error("No PersonalContext found");

    return useCtx;
}
