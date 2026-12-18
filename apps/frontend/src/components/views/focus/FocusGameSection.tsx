import { For, JSXElement, Match, Show, Switch } from "solid-js";
import {
    DamageMix,
    FocusAnalysis,
    FocusDuoLane,
    FocusPairing,
    FocusTiming,
    GAME_LENGTH_BUCKETS,
    LaneVerdict,
    laneVerdict,
} from "@draftgap/core/src/focus/focus-analysis";
import { MIN_BENCHMARK_GAMES } from "@draftgap/core/src/focus/mastery";
import {
    BotArchetype,
    botLanePlan,
    LaneEdge,
    SupportStyle,
} from "@draftgap/core/src/focus/bot-lane-plan";
import { displayNameByRole, Role } from "@draftgap/core/src/models/Role";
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
    return <p class="text-neutral-400">{props.children}</p>;
}

export function useChampionName() {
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
                    <Muted>
                        Ton adversaire de lane n'est pas encore connu.
                    </Muted>
                }
            >
                {(lane) => {
                    const matchup = () =>
                        laneBenchmark()?.byOpponent[lane().otherChampionKey];
                    const reliable = () => {
                        const m = matchup();
                        return m && m.games >= MIN_BENCHMARK_GAMES
                            ? m
                            : undefined;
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
                                    <span class="text-sm text-neutral-400">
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
                                        <span
                                            class={directionClass(m().gold, 50)}
                                        >
                                            {signed(m().gold, 0)} gold
                                        </span>
                                        {" · "}
                                        <span
                                            class={directionClass(m().xp, 50)}
                                        >
                                            {signed(m().xp, 0)} XP
                                        </span>
                                        {" · "}
                                        <span class={directionClass(m().cs, 1)}>
                                            {signed(m().cs, 1)} CS
                                        </span>
                                        <Show
                                            when={
                                                m().firstToLevel2 !== undefined
                                            }
                                        >
                                            {" · "}niveau 2 en premier{" "}
                                            {Math.round(m().firstToLevel2!)}%
                                        </Show>
                                        <span class="text-neutral-400">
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

function LaneMember(props: {
    championKey: string;
    label: string;
    value: string;
    tone: number;
    title: string;
}) {
    const name = useChampionName();

    return (
        <div class="flex items-center gap-3" title={props.title}>
            <ChampionIcon championKey={props.championKey} size={32} />
            <div class="flex flex-col">
                <span class="uppercase">{name(props.championKey)}</span>
                <span class="text-xs text-neutral-400">{props.label}</span>
            </div>
            <span class={`ml-auto ${directionClass(props.tone)}`}>
                {props.value}
            </span>
        </div>
    );
}

/**
 * The bottom lane as it is played, two against two. The head to head with
 * the enemy ADC is one of four matchups here, so the lane is read from all of
 * them, plus both pairs.
 */
function DuoLaneBlock(props: { analysis: FocusAnalysis; duo: FocusDuoLane }) {
    const verdict = () => laneVerdict(props.duo.winrate);

    return (
        <FocusBlock title="Ta lane 2v2">
            <div class="flex flex-col gap-3">
                <div class="flex items-baseline gap-3">
                    <span
                        class={`text-3xl ${directionClass(props.duo.winrate - 0.5, 0.005)}`}
                    >
                        {(props.duo.winrate * 100).toFixed(1)}%
                    </span>
                    <span class="text-sm text-neutral-400">
                        {props.duo.known < 4
                            ? `sur ${props.duo.known} joueurs connus de la lane, sur 4`
                            : "les quatre joueurs de la lane"}
                    </span>
                </div>
                <Show when={props.duo.known > 1}>
                    <p>{LANE_ADVICE[verdict()]}</p>
                </Show>
                <Show when={props.analysis.lane}>
                    {(lane) => (
                        <LaneMember
                            championKey={lane().otherChampionKey}
                            label="leur ADC, en tête-à-tête"
                            value={`${(lane().winrate * 100).toFixed(1)}%`}
                            tone={(lane().winrate - 0.5) * 100}
                            title={`${formatGames(lane().games)} parties`}
                        />
                    )}
                </Show>
                <Show when={props.duo.opponent}>
                    {(support) => (
                        <LaneMember
                            championKey={support().otherChampionKey}
                            label="leur support, ton matchup face à lui"
                            value={signed(ratingPoints(support().rating), 2)}
                            tone={ratingPoints(support().rating)}
                            title={`${formatGames(support().games)} parties`}
                        />
                    )}
                </Show>
                <Show when={props.duo.partner}>
                    {(partner) => (
                        <LaneMember
                            championKey={partner().otherChampionKey}
                            label="ton support, la synergie du duo"
                            value={signed(ratingPoints(partner().rating), 2)}
                            tone={ratingPoints(partner().rating)}
                            title={`${formatGames(partner().games)} parties`}
                        />
                    )}
                </Show>
                <Show when={props.duo.known === 1}>
                    <Muted>
                        Personne d'autre n'est encore connu dans la lane.
                    </Muted>
                </Show>
            </div>
        </FocusBlock>
    );
}

export const ARCHETYPE_NAME: Record<BotArchetype, string> = {
    scaler: "scaler",
    bully: "lane bully",
    poke: "poke",
    skirmisher: "skirmisher",
    mage: "mage",
};

const ARCHETYPE_GOAL: Record<BotArchetype, string> = {
    scaler: "Ton rôle : perdre la lane le moins possible. Farme et ne meurs pas, ton moment vient après la phase de lane.",
    bully: "Ton rôle : gagner la lane, puis la convertir en plaques et en objectifs. Une avance qui ne sert à rien ne gagne pas la partie.",
    poke: "Ton rôle : gagner les échanges à distance et garder la poussée, sans chercher l'all-in.",
    skirmisher:
        "Ton rôle : jouer tes pics de niveau et d'objets, et les combats courts autour de ton support.",
    mage: "Ton rôle : dominer la lane par la portée et nettoyer les vagues.",
};

export const EDGE_ADVICE: Record<LaneEdge, string> = {
    ahead: "Sur le papier, tu gagnes ce type de lane : prends l'initiative dès le niveau 2.",
    behind: "Sur le papier, ce type de lane est contre toi : respecte leurs niveaux 2 et 3, et cède des sbires plutôt que de la vie.",
    even: "Lane équilibrée sur le papier : les niveaux et la vague feront la différence.",
};

const PARTNER_WAVE: Record<SupportStyle, string> = {
    engage: "Ton support engage : garde la vague de ton côté ou au milieu, laisse-la rebondir plutôt que de pousser sans arrêt, et joue le niveau 2 pour lui ouvrir l'engage.",
    enchanter:
        "Ton support joue à distance : pousse lentement pour garder plus de sbires, puis harcèle-les sous leur tour en échanges courts.",
    poke: "Ton support joue à distance : pousse lentement pour garder plus de sbires, puis harcèle-les sous leur tour en échanges courts.",
};

export const ENEMY_SUPPORT_THREAT: Record<SupportStyle, string> = {
    engage: "Leur support engage : reste en diagonale de lui, derrière tes sbires, et warde le buisson où il attend.",
    poke: "Leur support harcèle : ne perds pas plus de 30 % de ta vie pour des sbires.",
    enchanter:
        "Leur support protège son ADC : frappe quand ses sorts viennent d'être utilisés plutôt que dans les échanges longs.",
};

/**
 * How to play the bottom lane, from the ADC guides rather than the dataset:
 * what your archetype is there to do, who wins that kind of lane, how to hold
 * the wave for your support, what their support threatens, and the timers.
 */
function BotLanePlanBlock(props: {
    analysis: FocusAnalysis;
    duo: FocusDuoLane;
}) {
    const { config } = useUser();

    return (
        <Show when={config.focus?.championKey}>
            {(you) => (
                <BotLanePlanAdvice
                    you={you()}
                    enemy={props.analysis.lane?.otherChampionKey}
                    partner={props.duo.partner?.otherChampionKey}
                    enemySupport={props.duo.opponent?.otherChampionKey}
                />
            )}
        </Show>
    );
}

/** The bottom lane plan for a bottom lane known so far, by champion key. */
export function BotLanePlanAdvice(props: {
    you: string;
    enemy?: string;
    partner?: string;
    enemySupport?: string;
}) {
    const { dataset } = useDataset();
    const name = useChampionName();

    const champion = (key?: string) =>
        key ? dataset()?.championData[key] : undefined;

    const plan = () => {
        const you = champion(props.you);
        if (!you) return undefined;
        return botLanePlan(
            you,
            champion(props.enemy),
            champion(props.partner),
            champion(props.enemySupport),
        );
    };

    return (
        <Show when={plan()}>
            {(p) => (
                <FocusBlock title="Plan de lane">
                    <ul class="flex flex-col gap-2 list-disc pl-5">
                        <Show
                            when={p().you}
                            fallback={
                                <li class="text-neutral-400">
                                    {name(props.you)} n'est pas classé par tes
                                    guides.
                                </li>
                            }
                        >
                            {(you) => (
                                <li>
                                    <strong>{ARCHETYPE_NAME[you()]}</strong>
                                    <Show when={p().enemy}>
                                        {(enemy) => (
                                            <>
                                                {" "}
                                                contre {ARCHETYPE_NAME[enemy()]}
                                            </>
                                        )}
                                    </Show>
                                    {" — "}
                                    {ARCHETYPE_GOAL[you()]}
                                </li>
                            )}
                        </Show>
                        <Show when={p().edge}>
                            {(edge) => <li>{EDGE_ADVICE[edge()]}</li>}
                        </Show>
                        <Show when={p().partner}>
                            {(partner) => <li>{PARTNER_WAVE[partner()]}</li>}
                        </Show>
                        <Show when={p().enemySupport}>
                            {(support) => (
                                <li>{ENEMY_SUPPORT_THREAT[support()]}</li>
                            )}
                        </Show>
                    </ul>
                    <p class="text-sm text-neutral-400">
                        Niveau 2 : la 1re vague et les 3 mêlées de la 2e. Niveau
                        3 : 2 mêlées de la vague après le canon. Gank :
                        2:40–3:10 le plus souvent, 1:55–2:25 s'il est rapide,
                        puis vers 4:10.
                    </p>
                    <p class="text-xs text-neutral-400">
                        D'après tes guides ADC : des repères de coach, pas des
                        mesures du dataset.
                    </p>
                </FocusBlock>
            )}
        </Show>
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
            <Show
                when={props.items.length}
                fallback={<Muted>{props.empty}</Muted>}
            >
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
                                <span class="text-xs text-neutral-400">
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
                            <span class="text-neutral-400">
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
                    {/* An ADC's boots are not chosen against the lane's
                        damage type the way a bruiser's are */}
                    <Show when={props.analysis.duo && resistance().lane}>
                        {(lane) => (
                            <p>
                                Leur duo : {percent(lane().physical)} physique,{" "}
                                {percent(lane().magic)} magique.
                            </p>
                        )}
                    </Show>
                    <Show
                        when={
                            !props.analysis.duo &&
                            resistance().lane &&
                            props.analysis.lane
                        }
                    >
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
            <Show
                when={focusAnalysis()}
                fallback={<Muted>{unavailable()}</Muted>}
            >
                {(analysis) => (
                    <>
                        <Show
                            when={analysis().duo}
                            fallback={<LaneBlock analysis={analysis()} />}
                        >
                            {(duo) => (
                                <>
                                    <DuoLaneBlock
                                        analysis={analysis()}
                                        duo={duo()}
                                    />
                                    <Show
                                        when={
                                            config.focus?.role === Role.Bottom
                                        }
                                    >
                                        <BotLanePlanBlock
                                            analysis={analysis()}
                                            duo={duo()}
                                        />
                                    </Show>
                                </>
                            )}
                        </Show>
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
