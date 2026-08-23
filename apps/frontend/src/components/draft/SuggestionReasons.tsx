import { For, Show } from "solid-js";
import { Suggestion } from "@draftgap/core/src/draft/suggestions";
import { explainSuggestion } from "@draftgap/core/src/draft/explain";
import { displayNameByRole } from "@draftgap/core/src/models/Role";
import { useDataset } from "../../contexts/DatasetContext";
import { useUser } from "../../contexts/UserContext";
import { championName } from "../../utils/i18n";
import { formatRating } from "../../utils/rating";

/**
 * Why a suggestion scores what it does.
 *
 * The rating collapses a champion term and one term per pairing into a single
 * number, so a pick carried by its matchups looks the same as one that is just
 * a strong champion. Showing the terms tells them apart — and the matchup
 * knowledge outlasts the draft, which the winrate alone never teaches.
 */
export function SuggestionReasons(props: { suggestion: Suggestion }) {
    const { dataset } = useDataset();
    const { config } = useUser();

    const reasons = () => explainSuggestion(props.suggestion, { limit: 4 });

    const name = (championKey: string) => {
        const champion = dataset()?.championData[championKey];
        return champion ? championName(champion, config) : championKey;
    };

    const label = (reason: ReturnType<typeof reasons>[number]) => {
        if (reason.kind === "champion") return "Force propre";

        const other = `${name(reason.otherChampionKey)} ${
            displayNameByRole[reason.otherRole]
        }`;
        if (reason.kind === "duo") return `Avec ${other}`;
        return reason.rating >= 0 ? `Bat ${other}` : `Perd contre ${other}`;
    };

    return (
        <Show when={reasons().length} fallback={<span>Pas de détail</span>}>
            <div class="flex flex-col gap-0.5 text-left">
                <For each={reasons()}>
                    {(reason) => (
                        <div class="flex justify-between gap-4 whitespace-nowrap">
                            <span>{label(reason)}</span>
                            <span
                                classList={{
                                    "text-winrate-good": reason.rating > 0,
                                    "text-winrate-shiggo": reason.rating < 0,
                                }}
                            >
                                {reason.rating >= 0 ? "+" : "−"}
                                {Math.abs(
                                    Number(formatRating(reason.rating)) - 50,
                                ).toFixed(2)}
                            </span>
                        </div>
                    )}
                </For>
            </div>
        </Show>
    );
}
