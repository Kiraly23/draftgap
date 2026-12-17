import {
    JSXElement,
    createContext,
    createEffect,
    createMemo,
    useContext,
} from "solid-js";
import { createStore } from "solid-js/store";
import { Role } from "@draftgap/core/src/models/Role";
import { getDuoSuggestions } from "@draftgap/core/src/draft/duo";
import { useDataset } from "./DatasetContext";
import { useDraft } from "./DraftContext";
import { useDraftAnalysis } from "./DraftAnalysisContext";
import { useLolClient } from "./LolClientContext";

export type DuoSlot = "me" | "duo";

type DuoSettings = {
    me: { role: Role; pool: string[] };
    duo: { role: Role; pool: string[] };
};

const DUO_SETTINGS_KEY = "draftgap-duo";

const DEFAULT_DUO_SETTINGS: DuoSettings = {
    me: { role: Role.Bottom, pool: [] },
    duo: { role: Role.Support, pool: [] },
};

const LCU_ROLES: Record<string, Role> = {
    top: Role.Top,
    jungle: Role.Jungle,
    middle: Role.Middle,
    bottom: Role.Bottom,
    utility: Role.Support,
};

function loadSettings(): DuoSettings {
    try {
        const saved = JSON.parse(localStorage.getItem(DUO_SETTINGS_KEY) ?? "");
        return {
            me: { ...DEFAULT_DUO_SETTINGS.me, ...saved.me },
            duo: { ...DEFAULT_DUO_SETTINGS.duo, ...saved.duo },
        };
    } catch {
        return structuredClone(DEFAULT_DUO_SETTINGS);
    }
}

function createDuoContext() {
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const { bans, ownedChampions } = useDraft();
    const { draftAnalysisConfig, allyTeamComp, opponentTeamComp } =
        useDraftAnalysis();
    const { champSelectSession } = useLolClient();

    const [settings, setSettings] = createStore<DuoSettings>(loadSettings());
    createEffect(() => {
        localStorage.setItem(DUO_SETTINGS_KEY, JSON.stringify(settings));
    });

    /** The role the League client assigned to the local player, if any. */
    const clientRole = createMemo(() => {
        const session = champSelectSession;
        const me = session.myTeam.find(
            (c) => c.cellId === session.localPlayerCellId,
        );
        return me?.assignedPosition
            ? LCU_ROLES[me.assignedPosition]
            : undefined;
    });

    const myRole = () => {
        const role = clientRole();
        return role !== undefined && role !== settings.duo.role
            ? role
            : settings.me.role;
    };

    function setRole(slot: DuoSlot, role: Role) {
        const other: DuoSlot = slot === "me" ? "duo" : "me";
        if (settings[other].role === role) {
            // Swap instead of letting both players share a role.
            setSettings(other, "role", settings[slot].role);
        }
        setSettings(slot, "role", role);
    }

    function togglePoolChampion(slot: DuoSlot, championKey: string) {
        const pool = settings[slot].pool;
        setSettings(
            slot,
            "pool",
            pool.includes(championKey)
                ? pool.filter((c) => c !== championKey)
                : [...pool, championKey],
        );
    }

    function clearPool(slot: DuoSlot) {
        setSettings(slot, "pool", []);
    }

    function swapPlayers() {
        setSettings({ me: settings.duo, duo: settings.me });
    }

    const result = createMemo(() => {
        if (!isLoaded()) return undefined;

        // Only keep champions I actually own when the client tells us.
        const owned = ownedChampions();
        const myPool =
            owned.size > 0
                ? settings.me.pool.filter((c) => owned.has(c))
                : [...settings.me.pool];

        return getDuoSuggestions(
            dataset()!,
            dataset30Days()!,
            allyTeamComp(),
            opponentTeamComp(),
            draftAnalysisConfig(),
            {
                me: { role: myRole(), pool: myPool },
                duo: { role: settings.duo.role, pool: [...settings.duo.pool] },
                bans: [...bans],
                limit: 30,
            },
        );
    });

    return {
        settings,
        myRole,
        clientRole,
        setRole,
        togglePoolChampion,
        clearPool,
        swapPlayers,
        result,
    };
}

const DuoContext = createContext<ReturnType<typeof createDuoContext>>();

export function DuoProvider(props: { children: JSXElement }) {
    const ctx = createDuoContext();
    return (
        <DuoContext.Provider value={ctx}>{props.children}</DuoContext.Provider>
    );
}

export function useDuo() {
    const ctx = useContext(DuoContext);
    if (!ctx) throw new Error("No DuoContext found");
    return ctx;
}
