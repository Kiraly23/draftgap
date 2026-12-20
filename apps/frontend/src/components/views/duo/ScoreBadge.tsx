import { Show } from "solid-js";
import {
    GameScore,
    ScorePart,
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
    damage: "Part des dégâts de l'équipe",
    lane: "Avance à 15 min sur ton vis-à-vis",
    farm: "CS par minute",
    vision: "Vision par minute",
    epic: "Objectifs pris",
    early: "Kills avant 14 min",
};

const pct = (v: number) => `${Math.round(v * 100)} %`;
const dec = (v: number, digits = 1) =>
    v.toLocaleString("fr-FR", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
const nth = (n: number) => `${n}${n === 1 ? "er" : "e"}`;

/** The player's own figure, in words, then where it stands. */
function describe(p: ScorePart) {
    if (p.stat === undefined) {
        return p.id === "lane" ? "pas de vis-à-vis à 15 min" : "—";
    }
    switch (p.id) {
        case "participation":
        case "damage":
            return `${pct(p.stat)} · ${nth(p.place!)} sur 10`;
        case "kda":
        case "farm":
            return `${dec(p.stat)} · ${nth(p.place!)} sur 10`;
        case "vision":
            return `${dec(p.stat, 2)} · ${nth(p.place!)} sur 10`;
        case "lane": {
            const lead = Math.round(p.stat / 50) * 50;
            if (lead === 0) return "à égalité (or + XP)";
            return `${lead > 0 ? "+" : "−"}${Math.abs(lead).toLocaleString("fr-FR")} or + XP`;
        }
        case "epic":
        case "early":
            return `${p.stat} contre ${p.versus ?? 0} pour leur jungler`;
    }
}

/** Whether a part lifted the score, held it or pulled it down. */
const partTone = (value: number) =>
    value >= 0.67
        ? "text-green-400"
        : value <= 0.33
          ? "text-red-400"
          : "text-neutral-200";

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
                            Score {s().score} / 100 : {nth(s().rank)} sur 10 de
                            la partie.
                        </span>
                        {/* eslint-disable-next-line solid/prefer-for */}
                        {[...s().parts]
                            .sort((a, b) => b.weight - a.weight)
                            .map((p) => (
                                <span class={partTone(p.value)}>
                                    {PART_NAME[p.id]} : {describe(p)}
                                </span>
                            ))}
                        <span class={props.win ? "text-green-400" : ""}>
                            {props.win
                                ? `Victoire : +${WIN_BONUS}`
                                : "Défaite : +0"}
                        </span>
                        <span class="text-neutral-400">
                            En vert ce qui fait monter le score, en rouge ce qui
                            le fait baisser. Chaque stat est comparée aux 10
                            joueurs de la partie, avec plus de poids sur ce qui
                            compte pour ton rôle : un repère sur cette partie,
                            pas une mesure de niveau.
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
