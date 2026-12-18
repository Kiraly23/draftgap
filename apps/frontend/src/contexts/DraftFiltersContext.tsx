import {
    JSXElement,
    batch,
    createContext,
    createSignal,
    onMount,
    useContext,
} from "solid-js";
import { Role, ROLES } from "@draftgap/core/src/models/Role";

const PREFERRED_ROLE_KEY = "draftgap-preferred-role";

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
    const [search, setSearch] = createSignal("");
    const [roleFilter, setRoleFilter] = createSignal<Role | undefined>();

    const [favouriteFilter, setFavouriteFilter] = createSignal(false);

    /**
     * The role the table opens on and returns to after a pick: the last one
     * you chose yourself, so it follows you when you change role instead of
     * being fixed in the code.
     */
    const [preferredRole, setPreferredRole] = createSignal(readPreferredRole());
    /**
     * The position the game gave you in this champion select. It wins over
     * the preference while it lasts, without replacing it: being autofilled
     * once says nothing about the role you play.
     */
    const [assignedRole, setAssignedRole] = createSignal<Role>();

    const defaultRole = () => assignedRole() ?? preferredRole();

    onMount(() => setRoleFilter(defaultRole()));

    /** A role picked in the filter by hand, which becomes the preference. */
    function chooseRole(role: Role | undefined) {
        batch(() => {
            setRoleFilter(role);
            // Showing every role is a glance, not a change of role; and a
            // click during champion select is about that draft only
            if (role === undefined || assignedRole() !== undefined) return;
            setPreferredRole(role);
            try {
                localStorage.setItem(PREFERRED_ROLE_KEY, String(role));
            } catch {
                // The preference only lasts for the session then
            }
        });
    }

    function enterChampSelect(role: Role | undefined) {
        batch(() => {
            setAssignedRole(role);
            setRoleFilter(defaultRole());
        });
    }

    function leaveChampSelect() {
        setAssignedRole(undefined);
    }

    function resetDraftFilters() {
        batch(() => {
            setSearch("");
            setRoleFilter(defaultRole());
            setFavouriteFilter(false);
        });
    }

    return {
        search,
        setSearch,
        roleFilter,
        setRoleFilter,
        chooseRole,
        defaultRole,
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
