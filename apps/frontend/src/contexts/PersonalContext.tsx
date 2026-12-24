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
    claimPools,
    NO_POOLS,
    parsePools,
    Pools,
    poolsOf,
    removePool,
    withActive,
} from "../utils/pools";
import { createAccountStore } from "../utils/accountStore";
import { parseWishes, Wishes } from "../utils/poolWishes";
import { readStored, writeStored } from "../utils/storage";
import { step } from "../utils/timings";
import { useDataset } from "./DatasetContext";
import { useUser } from "./UserContext";

const POOLS_KEY = "draftgap-pools";

/** What the app knows of you: your games, pools and wishes, by account. */
export function createPersonalContext(user = useUser(), data = useDataset()) {
    const {
        config,
        account,
        unclaimed: unclaimedPicks,
        claim: claimPicks,
    } = user;
    const { dataset, dataset30Days } = data;

    const histories = createAccountStore<PersonalHistory>({
        key: "draftgap-history",
        account,
        parse: (value, keepCopy) => {
            const { history, damaged } = parseHistory(value);
            if (damaged) keepCopy();
            return history;
        },
        empty: () => EMPTY_HISTORY,
    });
    const history = histories.value;
    /** Changes the history of `owner`, ignored once another is logged in. */
    const updateHistory = (
        owner: string,
        change: (history: PersonalHistory) => PersonalHistory,
    ) => histories.update(change, owner);

    /** What you asked of the pool planner, by role. */
    const wishes = createAccountStore<Wishes>({
        key: "draftgap-pool-plan",
        account,
        parse: parseWishes,
        empty: () => ({}),
    });

    const stats = createMemo(() => {
        const patch = dataset();
        const month = dataset30Days();
        if (!patch || !month) return undefined;
        const priors = getPriorGames(
            config.riskLevel,
            resolvePublishedPriorGames(month.priorGames),
        );
        const queues = [...config.historyQueues];
        const mine = history();
        return step("tes statistiques", () =>
            buildPersonalStats(
                { patch, month, priors },
                mine,
                queues,
                Date.now(),
            ),
        );
    });

    const [pools, _setPools] = createSignal(
        readStored<Pools>(POOLS_KEY, parsePools, () => NO_POOLS),
    );
    const setPools = (next: Pools) => {
        _setPools(next);
        writeStored(POOLS_KEY, next);
    };

    const answered = createAccountStore<boolean>({
        key: "draftgap-claimed",
        account,
        parse: (value) => value === true,
        empty: () => false,
    });
    /**
     * What was saved before accounts were told apart. No account is given it
     * for sure, so it is used by none until you say whose it is.
     */
    const unclaimed = createMemo(() => {
        if (!account() || answered.value()) return undefined;
        const found = {
            ...unclaimedPicks(),
            pools: pools().list.filter((p) => p.account === undefined).length,
            wishes: Object.keys(wishes.unclaimed()).length,
        };
        return Object.values(found).some(Boolean) ? found : undefined;
    });
    function claim(mine: boolean) {
        const owner = account();
        if (!owner) return;
        batch(() => {
            if (mine) {
                claimPicks();
                setPools(claimPools(pools(), owner));
                wishes.update((own) => ({ ...wishes.unclaimed(), ...own }));
            }
            answered.update(() => true);
        });
    }

    const [syncing, setSyncing] = createSignal(false);
    const [syncError, setSyncError] = createSignal<string>();
    /** Bumped to ask for a sync outside of its usual moments. */
    const [syncAsked, askSync] = createSignal(0);

    return {
        account,
        history,
        updateHistory,
        wishes: wishes.value,
        changeWishes: wishes.update,
        unclaimed,
        claim,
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
