import { For } from "solid-js";
import { useDraft } from "../../contexts/DraftContext";
import { Team } from "@draftgap/core/src/models/Team";

const TEAMS = ["ally", "opponent"] as const;

export function TeamSelector() {
    const { selection, select, allyTeam, opponentTeam } = useDraft();

    function selectTeam(team: Team) {
        const picks = team === "ally" ? allyTeam : opponentTeam;
        const index = picks.findIndex((pick) => !pick.championKey);

        select(team, index);
    }

    return (
        <span class="isolate inline-flex rounded-md">
            <For each={TEAMS}>
                {(team, i) => (
                    <button
                        type="button"
                        class="text-[13px] relative inline-flex items-center border text-ink-2 border-line bg-surface px-3 py-1 font-medium hover:bg-raised hover:text-ink capitalize disabled:pointer-events-none disabled:text-neutral-600 transition-colors"
                        classList={{
                            "rounded-r-md": i() === TEAMS.length - 1,
                            "rounded-l-md": i() === 0,
                            "-ml-px": i() !== 0,
                            "text-ink! bg-raised!": selection.team === team,
                        }}
                        onClick={() => selectTeam(team)}
                        disabled={
                            (team === "ally" ? allyTeam : opponentTeam).filter(
                                (p) => p.championKey !== undefined,
                            ).length === 5
                        }
                    >
                        {team === "ally" ? "Alliés" : "Adversaires"}
                    </button>
                )}
            </For>
        </span>
    );
}
