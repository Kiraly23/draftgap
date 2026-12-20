import { Show } from "solid-js";
import {
    GameScore,
    ScorePartId,
    WIN_BONUS,
} from "@draftgap/core/src/duo/game-score";
import { cn } from "../../../utils/style";
import { tooltip } from "../../../directives/tooltip";
// eslint-disable-next-line
tooltip;

const PART_NAME: Record<ScorePartId, string> = {
    participation: "Participation aux kills",
    kda: "KDA",
    damage: "Part des dégâts",
    lane: "Lane à 15 min (or + XP)",
    farm: "CS/min",
    vision: "Vision/min",
    epic: "Objectifs face à leur jungler",
    early: "Kills avant 14 min face à leur jungler",
};

/** Points a part brought, out of what it could. */
const pointsOf = (value: number, weight: number) =>
    `${Math.round(value * weight * (100 - WIN_BONUS))} / ${Math.round(weight * (100 - WIN_BONUS))}`;

const tone = (score: number) =>
    score >= 70
        ? "text-green-400"
        : score <= 35
          ? "text-red-400"
          : "text-white";

/**
 * A player's score for one game, with its place in the lobby, and what made
 * it on hover.
 */
export function ScoreBadge(props: {
    score: GameScore;
    /** The place in the lobby beside the number. */
    detailed?: boolean;
    win: boolean;
}) {
    const s = () => props.score;
    return (
        <span
            class="inline-flex cursor-help items-baseline gap-1.5 tabular-nums"
            // @ts-ignore
            use:tooltip={{
                content: (
                    <span class="flex flex-col gap-0.5">
                        <span>
                            Score {s().score} / 100, {s().rank}
                            {s().rank === 1 ? "er" : "e"} sur 10 de la partie.
                        </span>
                        {/* eslint-disable-next-line solid/prefer-for */}
                        {s().parts.map((p) => (
                            <span>
                                {PART_NAME[p.id]} :{" "}
                                {pointsOf(p.value, p.weight)}
                            </span>
                        ))}
                        <span>
                            Victoire : {props.win ? WIN_BONUS : 0} / {WIN_BONUS}
                        </span>
                        <span class="text-neutral-400">
                            Chaque stat est classée parmi les 10 joueurs de la
                            partie : un repère relatif à cette partie, pas une
                            mesure de niveau.
                        </span>
                    </span>
                ),
            }}
        >
            <span class={cn("font-semibold", tone(s().score))}>
                {s().score}
            </span>
            <Show when={props.detailed}>
                <span class="text-neutral-400 text-[12px]">
                    {s().rank}
                    {s().rank === 1 ? "er" : "e"}/10
                </span>
            </Show>
            <Show when={s().badge}>
                {(badge) => (
                    <span
                        class={cn(
                            "rounded px-1 text-[11px] font-semibold",
                            badge() === "mvp"
                                ? "bg-amber-400/20 text-amber-300"
                                : "bg-violet-400/20 text-violet-300",
                        )}
                    >
                        {badge() === "mvp" ? "MVP" : "ACE"}
                    </span>
                )}
            </Show>
        </span>
    );
}
