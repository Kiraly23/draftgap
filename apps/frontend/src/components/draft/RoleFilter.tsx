import { ComponentProps, For } from "solid-js";
import { useDraft } from "../../contexts/DraftContext";
import { ROLES } from "@draftgap/core/src/models/Role";
import { RoleIcon } from "../icons/roles/RoleIcon";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { cn } from "../../utils/style";

export function RoleFilter(props: ComponentProps<"span">) {
    const { selection, draftFinished } = useDraft();
    const { roleFilter, chooseRole } = useDraftFilters();
    const { getFilledRoles } = useDraftAnalysis();

    const filledRoles = () =>
        (selection.team && getFilledRoles(selection.team)) ?? new Set();

    return (
        <span
            {...props}
            class={cn("isolate inline-flex rounded-md", props.class)}
        >
            <For each={ROLES}>
                {(role, i) => (
                    <button
                        type="button"
                        class="w-full relative inline-flex justify-center items-center border text-ink-3 border-line bg-surface px-1 sm:px-3 py-1 hover:enabled:bg-raised hover:enabled:text-ink-2 focus:z-10 disabled:text-neutral-600 transition-colors"
                        classList={{
                            "rounded-r-md": i() === ROLES.length - 1,
                            "rounded-l-md": i() === 0,
                            "-ml-px": i() !== 0,
                            "text-ink! bg-raised!": roleFilter() === role,
                        }}
                        onClick={() =>
                            chooseRole(roleFilter() === role ? undefined : role)
                        }
                        disabled={filledRoles().has(role) || draftFinished()}
                    >
                        <RoleIcon role={role} class="h-5" />
                    </button>
                )}
            </For>
        </span>
    );
}
