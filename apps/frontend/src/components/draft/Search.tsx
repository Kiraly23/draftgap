import { Icon } from "solid-heroicons";
import { magnifyingGlass, xMark } from "solid-heroicons/outline";
import { onCleanup, onMount, Show } from "solid-js";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { useUser } from "../../contexts/UserContext";

export function Search() {
    const { search, setSearch } = useDraftFilters();
    const { setConfig } = useUser();

    // eslint-disable-next-line prefer-const -- solid js ref
    let inputEl: HTMLInputElement | undefined = undefined;

    function onInput(e: Event) {
        const input = e.currentTarget as HTMLInputElement;
        setSearch(input.value);
        if (input.value === "DANGEROUSLY_ENABLE_BETA_FEATURES") {
            setConfig((config) => ({ ...config, enableBetaFeatures: true }));
            setSearch("");
        }
        if (input.value === "DANGEROUSLY_DISABLE_BETA_FEATURES") {
            setConfig((config) => ({ ...config, enableBetaFeatures: false }));
            setSearch("");
        }
    }

    onMount(() => {
        if (!inputEl) return;
        const el = inputEl as HTMLInputElement;

        const onControlF = (e: KeyboardEvent) => {
            if (el.getClientRects().length && e.ctrlKey && (e.key === "f" || e.key == "k")) {
                e.preventDefault();
                el.focus();
            }
        };
        window.addEventListener("keydown", onControlF);

        const onTabOrEnter = (e: KeyboardEvent) => {
            if ((e.key === "Tab" && !e.shiftKey) || e.key === "Enter") {
                const first = el.closest("main")?.querySelector<HTMLElement>(
                    "#draft-table tbody tr[data-index], [data-express-pick]",
                );
                if (first) {
                    e.preventDefault();
                    first.focus();
                }
            }
        };

        el.addEventListener("keydown", onTabOrEnter);
        onCleanup(() => {
            el.removeEventListener("keydown", onTabOrEnter);
            window.removeEventListener("keydown", onControlF);
        });
    });

    return (
        <div class="flex rounded-md flex-1">
            <div class="relative flex grow items-stretch">
                <div class="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                    <Icon
                        path={magnifyingGlass}
                        class="h-4 w-4 text-ink-3"
                        aria-hidden="true"
                    />
                </div>
                <input
                    ref={inputEl}
                    id="draftTableSearch"
                    class="text-[13px] py-1.5 block w-full rounded-md border border-line pl-9 bg-surface placeholder:text-ink-3 text-ink focus:border-neutral-600"
                    placeholder="Rechercher"
                    value={search()}
                    onInput={onInput}
                />
                <Show when={search().length}>
                    <button
                        class="absolute inset-y-0 right-0 flex items-center pr-3"
                        onClick={() => setSearch("")}
                    >
                        <Icon
                            path={xMark}
                            class="h-4 w-4 text-ink-3"
                            aria-hidden="true"
                        />
                    </button>
                </Show>
            </div>
        </div>
    );
}
