import { createMemo, For, Show } from "solid-js";
import {
    PowerWindowAdvice,
    PowerWindows as Windows,
    powerWindowsOf,
    WINDOW_SPREAD,
} from "@draftgap/core/src/draft/power-windows";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { useExtraDraftAnalysis } from "../../../contexts/ExtraDraftAnalysisContext";
import { cn } from "../../../utils/style";

/** Teams need this many champions before their shape means anything. */
const MIN_CHAMPIONS = 3;

const decimal = (n: number) => n.toFixed(1).replace(".", ",");
const signed = (points: number) =>
    `${points < 0 ? "−" : "+"}${decimal(Math.abs(points))} pt`;

function adviceText(a: PowerWindowAdvice) {
    const how = a.strong ? "Nettement" : "Plutôt";
    switch (a.shape) {
        case "early":
            return `${how} plus forts tôt : forcez combats et objectifs (dragons, Nashor) avant ${a.minute} min, votre avance fond ensuite.`;
        case "late":
            return `${how} plus forts tard : jouez safe jusqu'à ${a.minute} min, cédez ce qui coûte trop cher, votre compo prend le dessus ensuite.`;
        case "middle":
            return `Votre pic est entre ${a.minute} et ${a.minute + 5} min : préparez les combats d'objectifs pour ce moment.`;
        case "dip":
            return `Creux entre ${a.minute} et ${a.minute + 5} min : prenez l'avance avant et ne forcez rien à ce moment-là.`;
    }
}

/**
 * When the draft wants the game to be played: your curve against theirs by
 * game length, and a word on it only when the gap between your best and your
 * worst length is both beyond noise and larger than most drafts'.
 */
export function PowerWindows() {
    const { dataset30Days } = useDataset();
    const { allyTeamComp, opponentTeamComp, draftAnalysisConfig } =
        useDraftAnalysis();
    const { allyDraftExtraAnalysis, opponentDraftExtraAnalysis } =
        useExtraDraftAnalysis();

    const windows = createMemo(() => {
        const full = dataset30Days();
        const ally = allyDraftExtraAnalysis();
        const enemy = opponentDraftExtraAnalysis();
        if (
            !full ||
            !ally ||
            !enemy ||
            allyTeamComp().size < MIN_CHAMPIONS ||
            opponentTeamComp().size < MIN_CHAMPIONS
        )
            return undefined;
        return powerWindowsOf(
            full,
            allyTeamComp(),
            opponentTeamComp(),
            draftAnalysisConfig(),
            ally,
            enemy,
        );
    });

    return (
        <Show when={windows()}>
            {(w) => (
                <section class="mb-10 flex flex-col gap-3 rounded-lg border border-neutral-800 bg-surface p-5">
                    <h3 class="text-[16px] font-semibold">
                        Fenêtres de puissance
                    </h3>
                    <div class="flex flex-wrap items-center gap-x-8 gap-y-3">
                        <p class="flex-1 basis-72 text-neutral-200">
                            {w().advice
                                ? adviceText(w().advice!)
                                : w().spread < WINDOW_SPREAD
                                  ? `Pas de fenêtre nette : ${decimal(w().spread)} pt entre votre meilleure et votre pire durée, sous la médiane des drafts. Jouez la partie qui se présente.`
                                  : `Écart de ${decimal(w().spread)} pt entre vos durées, mais trop incertain pour en tirer un plan.`}
                        </p>
                        <WindowBars windows={w()} />
                    </div>
                    <p class="text-neutral-400 text-[12px]">
                        Winrate de vos champions selon la durée de la partie,
                        moins celui des leurs, chacun rapporté à sa moyenne. Les
                        parties courtes sont souvent des abandons : lisez la
                        forme plutôt que la hauteur. Un conseil ne tombe que
                        quand l'écart dépasse la médiane mesurée sur 3 000
                        drafts ({decimal(WINDOW_SPREAD)} pt) et le bruit
                        statistique.
                    </p>
                </section>
            )}
        </Show>
    );
}

/** Your curve minus theirs by game length, above the line when ahead. */
function WindowBars(props: { windows: Windows }) {
    const scale = () =>
        Math.max(5, ...props.windows.windows.map((w) => Math.abs(w.gap)));
    const pct = (v: number) => `${(Math.max(0, v) / scale()) * 100}%`;
    return (
        <div
            class="flex items-center gap-1.5"
            role="img"
            aria-label={`Écart par durée de partie : ${props.windows.windows
                .map((w) => `${w.length} min ${signed(w.gap)}`)
                .join(", ")}`}
        >
            <For each={props.windows.windows}>
                {(w, i) => {
                    const marked = () =>
                        props.windows.advice !== undefined &&
                        (i() === props.windows.best ||
                            i() === props.windows.worst);
                    const bar = () =>
                        cn(
                            "absolute inset-x-0",
                            marked() ? "bg-neutral-200" : "bg-neutral-500",
                        );
                    return (
                        <div
                            class="flex w-10 flex-col items-center"
                            title={`${w.length} min : ${signed(w.gap)} ± ${decimal(w.gapStdError)}`}
                        >
                            <div class="relative h-10 w-3">
                                <div
                                    class={cn(bar(), "bottom-0 rounded-t-sm")}
                                    style={{ height: pct(w.gap) }}
                                />
                            </div>
                            <div class="h-px w-6 bg-neutral-600" />
                            <div class="relative h-10 w-3">
                                <div
                                    class={cn(bar(), "top-0 rounded-b-sm")}
                                    style={{ height: pct(-w.gap) }}
                                />
                            </div>
                            <span
                                class={cn(
                                    "text-[11px] tabular-nums",
                                    marked()
                                        ? "text-neutral-200"
                                        : "text-neutral-400",
                                )}
                            >
                                {w.length}
                            </span>
                        </div>
                    );
                }}
            </For>
        </div>
    );
}
