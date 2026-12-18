import { For, Show } from "solid-js";
import { displayNameByRole } from "@draftgap/core/src/models/Role";
import { useFocus } from "../../../contexts/FocusContext";
import { useUser } from "../../../contexts/UserContext";
import { useMedia } from "../../../hooks/useMedia";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { Switch } from "../../common/Switch";
import { useChampionName } from "./FocusGameSection";

/**
 * Whether the focus follows your pick, and the champions focused before, to
 * go back to one by hand.
 */
export function FocusPool() {
    const { otherFocuses, switchFocus } = useFocus();
    const { config, setConfig } = useUser();
    const { isDesktop } = useMedia();
    const name = useChampionName();

    return (
        <div class="flex flex-wrap items-center gap-x-10 gap-y-3 font-body">
            <Show when={isDesktop}>
                <div class="flex items-center gap-3">
                    <Switch
                        checked={config.focusFollowsPick}
                        onChange={() =>
                            setConfig({
                                focusFollowsPick: !config.focusFollowsPick,
                            })
                        }
                    />
                    <div class="flex flex-col">
                        <span class="text-sm uppercase">Suivre mon pick</span>
                        <span class="text-xs text-neutral-400">
                            En champion select, dans le rôle que la partie te
                            donne
                        </span>
                    </div>
                </div>
            </Show>
            <Show when={otherFocuses().length}>
                <div class="flex items-center gap-3">
                    <span class="text-sm uppercase text-neutral-400">
                        Tes autres focus
                    </span>
                    <div class="flex gap-2">
                        <For each={otherFocuses()}>
                            {(entry) => (
                                <button
                                    type="button"
                                    title={`${name(entry.focus.championKey)} ${displayNameByRole[entry.focus.role]} · ${entry.games} partie${entry.games > 1 ? "s" : ""}`}
                                    onClick={() =>
                                        switchFocus(
                                            entry.focus.championKey,
                                            entry.focus.role,
                                        )
                                    }
                                    class="opacity-60 hover:opacity-100 transition"
                                >
                                    <ChampionIcon
                                        championKey={entry.focus.championKey}
                                        size={32}
                                    />
                                </button>
                            )}
                        </For>
                    </div>
                </div>
            </Show>
        </div>
    );
}
