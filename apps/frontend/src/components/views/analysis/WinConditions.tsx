import { createMemo, For, Show } from "solid-js";
import { Role } from "@draftgap/core/src/models/Role";
import {
    winPlan,
    type WinPlan,
} from "@draftgap/core/src/draft/win-conditions";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { useChampionName } from "../focus/FocusGameSection";
import { cn } from "../../../utils/style";
import {
    Condition,
    STYLE_LABEL,
    ourConditions,
    theirConditions,
} from "./winConditionText";

/** Both teams must be complete: an identity read on four champions misleads. */
export const FULL_TEAM = 5;

/** How each team wins, once both line-ups are complete; undefined before. */
export function useWinPlan(
    ally: () => Map<Role, string>,
    enemy: () => Map<Role, string>,
) {
    const { dataset, dataset30Days } = useDataset();
    const { draftAnalysisConfig } = useDraftAnalysis();
    const plan = createMemo(() => {
        if (!dataset() || !dataset30Days()) return undefined;
        if (ally().size < FULL_TEAM || enemy().size < FULL_TEAM) {
            return undefined;
        }
        return winPlan(
            dataset()!,
            dataset30Days()!,
            ally(),
            enemy(),
            draftAnalysisConfig(),
        );
    });
    return plan;
}

/** "Comment gagner" for your team, "Attention à" for theirs, side by side. */
export function WinPlanColumns(props: {
    plan: WinPlan;
    ally: Map<Role, string>;
    enemy: Map<Role, string>;
}) {
    const name = useChampionName();
    const styles = (team: WinPlan["ally"]) =>
        team.styles.map((s) =>
            s.style === "protect" && team.carries.length
                ? `Protéger ${team.carries.map(name).join(" et ")}`
                : STYLE_LABEL[s.style],
        );
    return (
        <div class="grid gap-4 md:grid-cols-2">
            <TeamCard
                title="Comment gagner"
                tone="ally"
                comp={props.ally}
                styles={styles(props.plan.ally)}
                conditions={ourConditions(props.plan, name)}
            />
            <TeamCard
                title="Attention à"
                tone="enemy"
                comp={props.enemy}
                styles={styles(props.plan.enemy)}
                conditions={theirConditions(props.plan, name)}
            />
        </div>
    );
}

/** Where the lines come from: coaching for identities, the dataset for tempo. */
export function WinPlanSource(props: { plan: WinPlan }) {
    return (
        <p class="text-[12px] text-neutral-500">
            Identités : ce que font les champions (connaissance coaching, pas
            une statistique). Tempo : taux de victoire selon la durée des
            parties, 30 derniers jours.
            <Show
                when={
                    props.plan.ally.known < FULL_TEAM ||
                    props.plan.enemy.known < FULL_TEAM
                }
            >
                {" "}
                Certains champions ne sont pas encore classés et ne comptent
                pas.
            </Show>
        </p>
    );
}

/**
 * The win plan on its own, for the loading screen where the draft analysis
 * is not open: the tempo, then both columns.
 */
export function WinConditions(props: {
    ally: Map<Role, string>;
    enemy: Map<Role, string>;
    class?: string;
}) {
    const plan = useWinPlan(
        () => props.ally,
        () => props.enemy,
    );
    return (
        <Show when={plan()}>
            {(p) => (
                <section
                    class={cn(
                        "flex flex-col gap-4 rounded-lg border border-neutral-800 bg-surface p-5",
                        props.class,
                    )}
                >
                    <header class="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 class="text-[16px] font-semibold">
                            Conditions de victoire
                        </h3>
                        <TempoTag side={p().tempo.side} />
                    </header>
                    <WinPlanColumns
                        plan={p()}
                        ally={props.ally}
                        enemy={props.enemy}
                    />
                    <WinPlanSource plan={p()} />
                </section>
            )}
        </Show>
    );
}

export function TempoTag(props: { side: "early" | "late" | "even" }) {
    const text = () =>
        props.side === "early"
            ? "Vous êtes plus forts tôt"
            : props.side === "late"
              ? "Vous êtes plus forts tard"
              : "Pas d'écart de tempo";
    return (
        <span
            class={cn(
                "rounded-full border px-2.5 py-0.5 text-[12px]",
                props.side === "even"
                    ? "border-neutral-700 text-neutral-400"
                    : "border-sky-500/40 text-sky-300",
            )}
        >
            {text()}
        </span>
    );
}

function TeamCard(props: {
    title: string;
    tone: "ally" | "enemy";
    comp: Map<Role, string>;
    styles: string[];
    conditions: Condition[];
}) {
    const champions = () =>
        [...props.comp.entries()].sort(([a], [b]) => a - b).map(([, k]) => k);

    return (
        <div
            class={cn(
                "flex flex-col gap-3 rounded-md border bg-neutral-900/40 p-4",
                props.tone === "ally"
                    ? "border-sky-500/25"
                    : "border-red-500/25",
            )}
        >
            <div class="flex flex-wrap items-center justify-between gap-2">
                <span
                    class={cn(
                        "text-[13px] font-semibold",
                        props.tone === "ally" ? "text-sky-300" : "text-red-300",
                    )}
                >
                    {props.title}
                </span>
                <div class="flex gap-1">
                    <For each={champions()}>
                        {(key) => <ChampionIcon championKey={key} size={26} />}
                    </For>
                </div>
            </div>
            <div class="flex flex-wrap gap-1.5">
                <For
                    each={props.styles}
                    fallback={
                        <span class="text-[12px] text-neutral-500">
                            Pas d'identité marquée
                        </span>
                    }
                >
                    {(style) => (
                        <span class="rounded bg-neutral-800 px-2 py-0.5 text-[12px] text-neutral-200">
                            {style}
                        </span>
                    )}
                </For>
            </div>
            <ol class="flex flex-col gap-3">
                <For each={props.conditions}>
                    {(c, i) => (
                        <li class="grid grid-cols-[1.25rem_1fr] gap-2">
                            <span class="text-[12px] tabular-nums text-neutral-500 pt-0.5">
                                {i() + 1}
                            </span>
                            <div class="flex flex-col gap-0.5">
                                <span class="font-medium text-neutral-100">
                                    {c.title}
                                </span>
                                <span class="text-[13px] leading-snug text-neutral-300">
                                    {c.detail}
                                </span>
                            </div>
                        </li>
                    )}
                </For>
            </ol>
        </div>
    );
}
