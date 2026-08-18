import { For, Show } from "solid-js";
import { Team } from "@draftgap/core/src/models/Team";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";

/**
 * Structural warnings about the composition as a whole — the things the rating
 * model cannot represent, since each of its terms involves at most two
 * champions. Deliberately shown apart from the winrate: these are observations
 * to weigh yourself, not an adjustment to the prediction.
 */
export function TeamShapeFindings(props: { team: Team }) {
    const { allyTeamShape, opponentTeamShape } = useDraftAnalysis();

    const findings = () =>
        (props.team === "ally" ? allyTeamShape() : opponentTeamShape())
            ?.findings ?? [];

    return (
        <Show when={findings().length}>
            <div class="px-3 py-2 flex flex-col gap-1 border-t border-neutral-800">
                <For each={findings()}>
                    {(finding) => (
                        <div
                            class="text-sm font-body leading-snug"
                            classList={{
                                "text-yellow-500":
                                    finding.severity === "warning",
                                "text-neutral-400": finding.severity === "note",
                            }}
                        >
                            {finding.message}
                        </div>
                    )}
                </For>
            </div>
        </Show>
    );
}
