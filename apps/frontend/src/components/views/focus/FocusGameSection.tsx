import { For, JSXElement, Match, Show, Switch } from "solid-js";
import {
    DamageMix,
    FocusAnalysis,
    FocusPairing,
    FocusTiming,
    GAME_LENGTH_BUCKETS,
    LaneVerdict,
    laneVerdict,
} from "@draftgap/core/src/focus/focus-analysis";
import { MIN_BENCHMARK_GAMES } from "@draftgap/core/src/focus/mastery";
import { displayNameByRole } from "@draftgap/core/src/models/Role";
import { useFocus } from "../../../contexts/FocusContext";
import { useDataset } from "../../../contexts/DatasetContext";
import { useUser } from "../../../contexts/UserContext";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { championName } from "../../../utils/i18n";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import {
    directionClass,
    formatGames,
    percent,
    ratingPoints,
    signed,
} from "./format";

export function FocusBlock(props: { title: string; children: JSXElement }) {
    return (
        <div class="flex flex-col gap-2">
            <h3 class="text-sm uppercase font-semibold text-neutral-400 tracking-wide">
                {props.title}
            </h3>
            {props.children}
        </div>
    );
}

export function Muted(props: { children: JSXElement }) {
    return <p class="text-neutral-500">{props.children}</p>;
}

function useChampionName() {
    const { dataset } = useDataset();
    const { config } = useUser();
    return (key: string) => {
        const champion = dataset()?.championData[key];
        return champion ? championName(champion, config) : key;
    };
}

const LANE_ADVICE: Record<LaneVerdict, string> = {
    "lane-lost":
        "Tu perds la lane elle-même : joue safe, farme sous ta tour et vise ton pic de puissance.",
    "lane-won-game-lost":
        "Tu gagnes la lane mais la partie t'échappe ensuite : ne le poursuis pas, convertis ton avance en objectifs.",
    "lane-won": "Lane et matchup en ta faveur : punis-le tôt et souvent.",
    hard: "Matchup défavorable, sans que la lane soit perdue d'avance : c'est plus tard qu'il reprend l'avantage.",
    good: "Matchup favorable.",
    even: "Matchup équilibré : c'est ton exécution qui fera la différence.",
};

function LaneBlock(props: { analysis: FocusAnalysis }) {
    const { laneBenchmark } = useFocus();
    const name = useChampionName();

    return (
        <FocusBlock title="Ta lane">
            <Show
                when={props.analysis.lane}
                fallback={
                    <Muted>Ton adversaire de lane n'est pas encore connu.</Muted>
                }
            >
                {(lane) => {
                    const matchup = () =>
                        laneBenchmark()?.byOpponent[lane().otherChampionKey];
                    const reliable = () => {
                        const m = matchup();
                        return m && m.games >= MIN_BENCHMARK_GAMES ? m : undefined;
                    };
                    const verdict = () =>
                        laneVerdict(lane().winrate, reliable()?.gold);

                    return (
                        <div class="flex flex-col gap-2">
                            <div class="flex items-center gap-3">
                                <ChampionIcon
                                    championKey={lane().otherChampionKey}
                                    size={40}
                                />
                                <div class="flex flex-col">
                                    <span class="uppercase">
                                        {name(lane().otherChampionKey)}
                                    </span>
                                    <span class="text-sm text-neutral-500">
                                        {formatGames(lane().games)} parties
                                    </span>
                                </div>
                                <span
                                    class={`ml-auto text-2xl ${directionClass(lane().winrate - 0.5, 0.005)}`}
                                >
                                    {(lane().winrate * 100).toFixed(1)}%
                                </span>
                            </div>
                            <p>{LANE_ADVICE[verdict()]}</p>
                            <Show when={reliable()}>
                                {(m) => (
                                    <p class="text-sm text-neutral-400">
                                        À 15 min en moyenne :{" "}
                                        <span class={directionClass(m().gold, 50)}>
                                            {signed(m().gold, 0)} gold
                                        </span>
                                        {" · "}
                                        <span class={directionClass(m().xp, 50)}>
                                            {signed(m().xp, 0)} XP
                                        </span>
                                        {" · "}
                                        <span class={directionClass(m().cs, 1)}>
                                            {signed(m().cs, 1)} CS
                                        </span>
                                        <Show when={m().firstToLevel2 !== undefined}>
                                            {" · "}niveau 2 en premier{" "}
                                            {Math.round(m().firstToLevel2!)}%
                                        </Show>
                                        <span class="text-neutral-600">
                                            {" "}
                                            ({formatGames(m().games)} parties,
                                            dpm.lol)
                                        </span>
                                    </p>
                                )}
                            </Show>
                        </div>
                    );
                }}
            </Show>
        </FocusBlock>
    );
}

function PairingList(props: {
    title: string;
    items: FocusPairing[];
    empty: string;
}) {
    const name = useChampionName();

    return (
        <FocusBlock title={props.title}>
            <Show when={props.items.length} fallback={<Muted>{props.empty}</Muted>}>
                <div class="flex flex-col gap-1">
                    <For each={props.items}>
                        {(item) => (
                            <div class="flex items-center gap-3">
                                <ChampionIcon
                                    championKey={item.otherChampionKey}
                                    size={28}
                                />
                                <span class="uppercase">
                                    {name(item.otherChampionKey)}
                                </span>
                                <span title={displayNameByRole[item.otherRole]}>
                                    <RoleIcon
                                        role={item.otherRole}
                                        class="h-5 opacity-60"
                                    />
                                </span>
                                <span class="text-xs text-neutral-600">
                                    {formatGames(item.games)}
                                </span>
                                <span
                                    class={`ml-auto ${directionClass(ratingPoints(item.rating))}`}
                                >
                                    {signed(ratingPoints(item.rating), 2)}
                                </span>
                            </div>
                        )}
                    </For>
                </div>
            </Show>
        </FocusBlock>
    );
}

const TIMING_ADVICE: Record<FocusTiming["verdict"], string> = {
    early: "Ta compo est plus forte tôt : cherche les combats et les objectifs avant 25 minutes.",
    late: "Ta compo prend l'avantage avec le temps : temporise, et ne lance pas les combats trop tôt.",
    neutral: "Pas de fenêtre marquée : joue la partie comme elle vient.",
};

function TimingBlock(props: { timing: FocusTiming }) {
    return (
        <FocusBlock title="Le timing">
            <p>{TIMING_ADVICE[props.timing.verdict]}</p>
            <div class="flex gap-4 text-sm">
                <For each={props.timing.lead}>
                    {(lead, i) => (
                        <div class="flex flex-col items-center">
                            <span class="text-neutral-500">
                                {GAME_LENGTH_BUCKETS[i()]}
                            </span>
                            <span class={directionClass(lead, 0.2)}>
                                {signed(lead)}
                            </span>
                        </div>
                    )}
                </For>
            </div>
        </FocusBlock>
    );
}

/**
 * Past 60% one resistance covers most of what is coming; below it, the call
 * depends on who threatens you more than on the totals.
 */
const DOMINANT_SHARE = 0.6;

function bootsFor(mix: DamageMix) {
    if (mix.physical >= DOMINANT_SHARE) return "Coques en acier";
    if (mix.magic >= DOMINANT_SHARE) return "Sandales de Mercure";
    return undefined;
}

function ResistanceBlock(props: { analysis: FocusAnalysis }) {
    const name = useChampionName();

    return (
        <Show when={props.analysis.resistance}>
            {(resistance) => (
                <FocusBlock title="Tes résistances">
                    <Show when={resistance().lane && props.analysis.lane}>
                        <p>
                            Contre {name(props.analysis.lane!.otherChampionKey)}{" "}
                            ({percent(resistance().lane!.physical)} physique,{" "}
                            {percent(resistance().lane!.magic)} magique) :{" "}
                            <Switch fallback="bottes au choix, selon ce qui te fait mal.">
                                <Match when={bootsFor(resistance().lane!)}>
                                    {(boots) => <strong>{boots()}</strong>}
                                </Match>
                            </Switch>
                        </p>
                    </Show>
                    <p class="text-sm text-neutral-400">
                        Leur équipe : {percent(resistance().team.physical)}{" "}
                        physique, {percent(resistance().team.magic)} magique.
                    </p>
                </FocusBlock>
            )}
        </Show>
    );
}

export function FocusGameSection() {
    const { focusAnalysis } = useFocus();
    const { config } = useUser();
    const { opponentTeamComp } = useDraftAnalysis();
    const name = useChampionName();

    const unavailable = () => {
        const focus = config.focus!;
        return [...opponentTeamComp().values()].includes(focus.championKey)
            ? `L'adversaire a pris ${name(focus.championKey)}.`
            : `Un allié occupe le rôle ${displayNameByRole[focus.role]} dans la compo prédite.`;
    };

    return (
        <section class="flex flex-col gap-6 font-body">
            <h2 class="text-xl uppercase font-semibold">Cette partie</h2>
            <Show when={focusAnalysis()} fallback={<Muted>{unavailable()}</Muted>}>
                {(analysis) => (
                    <>
                        <LaneBlock analysis={analysis()} />
                        <PairingList
                            title="Leurs menaces"
                            items={analysis().threats}
                            empty="Aucun autre adversaire connu pour l'instant."
                        />
                        <PairingList
                            title="Tes alliés"
                            items={analysis().allies}
                            empty="Aucun allié connu pour l'instant."
                        />
                        <TimingBlock timing={analysis().timing} />
                        <ResistanceBlock analysis={analysis()} />
                    </>
                )}
            </Show>
        </section>
    );
}
