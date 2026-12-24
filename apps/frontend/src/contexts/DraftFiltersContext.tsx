import {
    JSXElement,
    batch,
    createContext,
    createSignal,
    useContext,
} from "solid-js";
import { Role, ROLES } from "@draftgap/core/src/models/Role";
import { measure } from "../utils/timings";

const PREFERRED_ROLE_KEY = "draftgap-preferred-role";

const EXPRESS_MODE_KEY = "draftgap-express";

function readExpressMode() {
    try {
        return localStorage.getItem(EXPRESS_MODE_KEY) === "1";
    } catch {
        return false;
    }
}

function readPreferredRole(): Role {
    try {
        const stored = localStorage.getItem(PREFERRED_ROLE_KEY);
        const role = Number(stored);
        return stored !== null && (ROLES as readonly number[]).includes(role)
            ? (role as Role)
            : Role.Top;
    } catch {
        return Role.Top;
    }
}

export function createDraftFiltersContext() {
    const [expressMode, setMode] = createSignal(readExpressMode());
    function setExpressMode(enabled: boolean) {
        setMode(enabled);
        try {
            localStorage.setItem(EXPRESS_MODE_KEY, enabled ? "1" : "0");
        } catch {
            // Keep the preference for this session if storage is unavailable.
        }
    }

    const [search, setSearch] = createSignal("");
    const [roleFilter, setRoleFilter] = createSignal<Role | undefined>();

    const [favouriteFilter, setFavouriteFilter] = createSignal(false);

    /**
     * The role you play when nothing says otherwise: stored, and changed only
     * by an explicit setting (`setPreferredRole`). Clicking the table's role
     * filter never writes it: the filter is a view, and looking at the jungle
     * is not changing role.
     */
    const [preferredRole, _setPreferredRole] =
        createSignal(readPreferredRole());
    function setPreferredRole(role: Role) {
        measure("role");
        _setPreferredRole(role);
        try {
            localStorage.setItem(PREFERRED_ROLE_KEY, String(role));
        } catch {
            // The preference only lasts for the session then
        }
    }
    /**
     * The position the game gave you in this champion select. It wins over
     * the preference while it lasts, without replacing it: being autofilled
     * once says nothing about the role you play.
     */
    const [assignedRole, setAssignedRole] = createSignal<Role>();

    /**
     * The role you play in this draft, for the hints that need one (bans,
     * pick order, your pool, the table's recommended pick): the position the
     * game gave you, else your duo's role, else the preference.
     *
     * The duo lives under a provider nested below this one, so it cannot be
     * read here: callers that can see it pass `duo.setup()?.myRole`, which
     * slots between the assigned position and the preference. Called without
     * it (outside the duo's provider), the duo is skipped.
     */
    const myRole = (duoRole?: Role): Role =>
        assignedRole() ?? duoRole ?? preferredRole();

    /** A role picked in the filter by hand: a view, never a change of role. */
    function chooseRole(role: Role | undefined) {
        measure("role");
        setRoleFilter(role);
    }

    function enterChampSelect(role: Role | undefined) {
        const before = assignedRole();
        if (before !== undefined && before !== role) measure("role");
        // Your position feeds the hints (bans, pool), never the table's
        // filter: the table shows every role until you choose one
        setAssignedRole(role);
    }

    function leaveChampSelect() {
        setAssignedRole(undefined);
    }

    function resetDraftFilters() {
        batch(() => {
            setSearch("");
            setFavouriteFilter(false);
        });
    }

    return {
        expressMode,
        setExpressMode,
        search,
        setSearch,
        roleFilter,
        setRoleFilter,
        chooseRole,
        myRole,
        preferredRole,
        setPreferredRole,
        assignedRole,
        enterChampSelect,
        leaveChampSelect,
        favouriteFilter,
        setFavouriteFilter,
        resetDraftFilters,
    };
}

export const DraftFiltersContext =
    createContext<ReturnType<typeof createDraftFiltersContext>>(undefined);

export function DraftFiltersProvider(props: { children: JSXElement }) {
    const ctx = createDraftFiltersContext();

    return (
        <DraftFiltersContext.Provider value={ctx}>
            {props.children}
        </DraftFiltersContext.Provider>
    );
}

export function useDraftFilters() {
    const useCtx = useContext(DraftFiltersContext);
    if (!useCtx) throw new Error("No DraftFiltersContext found");

    return useCtx;
}
