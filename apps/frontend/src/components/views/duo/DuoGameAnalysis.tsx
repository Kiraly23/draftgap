import {
    For,
    Match,
    Show,
    Switch,
    createMemo,
    createSignal,
    onMount,
} from "solid-js";
import { displayNameByRole, Role } from "@draftgap/core/src/models/Role";
import { ScoreBadge } from "./ScoreBadge";
import { DuoGame } from "@draftgap/core/src/duo/duo";
import {
    DuoGameAnalysis,
    GameMoment,
    LANE_END_SECONDS,
    LANE_LEAD,
    LaneDiff,
    MIN_BASELINE_GAMES,
    ObjectiveKind,
    PlayerRead,
    Takeaway,
    Tally,
    Tone,
    baselineOf,
    gameTakeaways,
    headlineTakeaway,
} from "@draftgap/core/src/duo/game-analysis";
import { useDuo } from "../../../contexts/DuoContext";
import { useMedia } from "../../../hooks/useMedia";
import { LoadingIcon } from "../../icons/LoadingIcon";
import { useChampionName } from "../focus/FocusGameSection";
import { cn } from "../../../utils/style";
import { Icon } from "./parts";
import { ClipPlayer, useRecording } from "./GameClip";
import { VideoFile } from "@draftgap/core/src/duo/recordings";
import { useUser } from "../../../contexts/UserContext";
import {
    ME_COLOR,
    ME_RING,
    PARTNER_COLOR,
    PARTNER_RING,
    count,
    percent,
} from "./format";

/**
 * One game together, read from its timeline: the points to remember, the
 * team's gold minute by minute, each of you against your lane opponent, and
 * the objectives.
 */
export function GameAnalysis(props: { game: DuoGame }) {
    const duo = useDuo();
    const { isDesktop } = useMedia();
    const analysis = () => duo.analyses()[props.game.gameId];
    onMount(() => void duo.analyze(props.game.gameId));

    return (
        <Switch
            fallback={
                <p class="text-neutral-400 text-[13px]">
                    {isDesktop
                        ? "Cette partie n'a pas pu être lue depuis le client. Si elle vient de finir, DraftGap réessaie tout seul dans les minutes qui suivent ; sinon, à son prochain lancement."
                        : "L'analyse se lit depuis le client League : ouvre DraftGap sur ton PC."}
                </p>
            }
        >
            <Match when={analysis()}>
                {(a) => <AnalysisPanel analysis={a()} game={props.game} />}
            </Match>
            <Match when={duo.analyzing().has(props.game.gameId)}>
                <p class="flex items-center gap-2 text-neutral-400 text-[13px]">
                    <LoadingIcon class="h-4 w-4 animate-spin" />
                    Lecture de la partie dans le client…
                </p>
            </Match>
        </Switch>
    );
}

/**
 * The one sentence that sums a game up, for its line in the journal. Nothing
 * until the game has been read.
 */
export function GameHeadline(props: { game: DuoGame }) {
    const duo = useDuo();
    const name = useChampionName();
    const analysis = () => duo.analyses()[props.game.gameId];
    const headline = createMemo(() => {
        const a = analysis();
        if (!a) return undefined;
        const others = Object.values(duo.analyses()).filter((o) => o !== a);
        return headlineTakeaway(gameTakeaways(a, baselineOf(others)), a.win);
    });

    return (
        <Show when={headline()}>
            {(t) => (
                <span class="flex min-w-0 items-start gap-2">
                    <span
                        class={cn(
                            "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                            TONE_DOT[t().tone],
                        )}
                    />
                    <span class="text-neutral-200 text-[13px]">
                        {takeawayText(t(), {
                            name,
                            partner:
                                duo.setup()?.partner.name.split("#")[0] ??
                                "ton duo",
                            win: props.game.win,
                        })}
                    </span>
                </span>
            )}
        </Show>
    );
}

function AnalysisPanel(props: { analysis: DuoGameAnalysis; game: DuoGame }) {
    const duo = useDuo();
    const { config } = useUser();
    const myRecording = useRecording(
        () => config.videoFolder,
        () => props.game,
        true,
    );
    const duoRecording = useRecording(
        () => config.duoVideoFolder,
        () => props.game,
    );
    const name = useChampionName();
    const partnerName = () =>
        duo.setup()?.partner.name.split("#")[0] ?? "ton duo";
    const others = createMemo(() =>
        Object.values(duo.analyses()).filter((a) => a !== props.analysis),
    );
    const baseline = createMemo(() => baselineOf(others()));
    const takeaways = createMemo(() =>
        gameTakeaways(props.analysis, baseline()),
    );

    return (
        <div class="flex flex-col gap-5">
            <Show when={takeaways().length}>
                <ul class="flex flex-col gap-1.5">
                    <For each={takeaways()}>
                        {(t) => (
                            <li class="flex items-start gap-2">
                                <span
                                    class={cn(
                                        "mt-2 h-2 w-2 shrink-0 rounded-full",
                                        TONE_DOT[t.tone],
                                    )}
                                />
                                <span class="text-neutral-200">
                                    {takeawayText(t, {
                                        name,
                                        partner: partnerName(),
                                        win: props.analysis.win,
                                    })}
                                </span>
                            </li>
                        )}
                    </For>
                </ul>
            </Show>

            <Show when={props.analysis.goldDiff.length > 2}>
                <GoldChart analysis={props.analysis} />
            </Show>

            <div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <PlayerPanel
                    label="Toi"
                    color={ME_COLOR}
                    ring={ME_RING}
                    read={props.analysis.me}
                    jungleGanks={props.analysis.jungleGanks}
                    win={props.analysis.win}
                    recording={myRecording()}
                    gameDuration={props.analysis.duration}
                    baseline={
                        baseline().games >= MIN_BASELINE_GAMES
                            ? baseline()
                            : undefined
                    }
                />
                <PlayerPanel
                    label={partnerName()}
                    color={PARTNER_COLOR}
                    ring={PARTNER_RING}
                    read={props.analysis.partner}
                    jungleGanks={props.analysis.jungleGanks}
                    win={props.analysis.win}
                    recording={duoRecording()}
                    gameDuration={props.analysis.duration}
                />
            </div>

            <Objectives analysis={props.analysis} />
        </div>
    );
}

// What to remember

const TONE_DOT: Record<Tone, string> = {
    good: "bg-green-400",
    bad: "bg-red-400",
    neutral: "bg-neutral-500",
};

const gold = (n: number) => `${n >= 0 ? "+" : "−"}${count(Math.abs(n))} or`;
const decimal = (n: number, digits = 1) =>
    n.toLocaleString("fr-FR", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
const clockOf = (seconds: number) =>
    `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

const LOST_NAMES: Record<ObjectiveKind, [string, string]> = {
    dragon: ["un dragon", "dragons"],
    grubs: ["des larves", "larves"],
    herald: ["le Héraut", "Hérauts"],
    baron: ["Nashor", "Nashor"],
    atakhan: ["Atakhan", "Atakhan"],
    tower: ["une tour", "tours"],
    inhibitor: ["un inhibiteur", "inhibiteurs"],
};

function lostList(lost: ObjectiveKind[]) {
    const counts = new Map<ObjectiveKind, number>();
    for (const kind of lost) counts.set(kind, (counts.get(kind) ?? 0) + 1);
    return [...counts].map(([kind, n]) =>
        n === 1 ? LOST_NAMES[kind][0] : `${n} ${LOST_NAMES[kind][1]}`,
    );
}

function takeawayText(
    t: Takeaway,
    ctx: { name: (key: string) => string; partner: string; win: boolean },
) {
    switch (t.kind) {
        case "lane": {
            const against = t.opponentKey
                ? ` face à ${ctx.name(t.opponentKey)}`
                : "";
            const head =
                t.lead >= LANE_LEAD
                    ? `Lane gagnée : ${gold(t.lead)} à ${t.minute} min${against}`
                    : t.lead <= -LANE_LEAD
                      ? `Lane perdue : ${gold(t.lead)} à ${t.minute} min${against}`
                      : `Lane égale à ${t.minute} min${against} (${gold(t.lead)})`;
            const gap = t.csGap
                ? `. −${t.csGap} CS à 10 min : au-delà de 20, le matchup n'explique plus tout`
                : "";
            const conversion =
                t.lead >= LANE_LEAD && !ctx.win
                    ? ", mais partie perdue : l'avance ne gagne rien seule, c'est la conversion qui compte"
                    : "";
            return `${head}${gap}${conversion}.`;
        }
        case "laneDeaths":
            return t.deaths === 0
                ? "Aucune mort avant 14 min."
                : `${t.deaths} morts avant 14 min${
                      t.ganked
                          ? `, dont ${t.ganked} sur un gank du jungle adverse`
                          : ", sans gank du jungle adverse"
                  }.`;
        case "ganks":
            return `Ganks bot avant 14 min : ${t.ours} kill${
                t.ours > 1 ? "s" : ""
            } avec ${ctx.partner}, ${t.theirs} pour le jungle adverse.`;
        case "swing": {
            const lost = lostList(t.lost);
            return `La partie a tourné entre ${t.from} et ${t.to} min : ${gold(
                -t.gold,
            )} pour l'équipe, ${t.deaths} mort${t.deaths > 1 ? "s" : ""}${
                lost.length ? `, et ${lost.join(", ")} pour l'adversaire` : ""
            }.`;
        }
        case "throw":
            return `Vous meniez de ${count(t.lead)} or et la partie est perdue : regarde ce qui a suivi l'avance.`;
        case "comeback":
            return `Retour gagnant depuis −${count(t.deficit)} or.`;
        case "dryDeaths":
            return `${t.dry} de tes ${t.deaths} morts n'ont rien rapporté : aucun kill de ton équipe dans les 15 s.`;
        case "dragons":
            return `Dragons ${t.dragons.ours}–${t.dragons.theirs}.`;
        case "versus":
            return t.metric === "csPerMinute"
                ? `${decimal(t.value)} CS/min, ${
                      t.tone === "good" ? "au-dessus de" : "sous"
                  } ta moyenne de ${decimal(t.average)}.`
                : `${percent(t.value)} des dégâts de l'équipe, ${
                      t.tone === "good" ? "au-dessus de" : "sous"
                  } ta moyenne de ${percent(t.average)}.`;
    }
}

// The team's gold

const CHART = { width: 720, height: 210, top: 10, bottom: 22, left: 44 };
/** Objectives of a kind taken this close together show as one mark. */
const MERGE_SECONDS = 60;
/** Under the chart: your objectives, theirs, then your two deaths. */
const ROWS = { ours: 6, theirs: 23, deaths: 39 };
const STRIP = 46;

const MOMENT_LABEL: Record<ObjectiveKind, string> = {
    dragon: "D",
    grubs: "L",
    herald: "H",
    baron: "N",
    atakhan: "A",
    tower: "",
    inhibitor: "",
};
const MOMENT_TITLE: Record<ObjectiveKind, string> = {
    dragon: "Dragon",
    grubs: "Larves",
    herald: "Héraut",
    baron: "Nashor",
    atakhan: "Atakhan",
    tower: "Tour",
    inhibitor: "Inhibiteur",
};

function GoldChart(props: { analysis: DuoGameAnalysis }) {
    const diff = () => props.analysis.goldDiff;
    const span = () => Math.max(1000, ...diff().map((d) => Math.abs(d))) * 1.1;
    const plotWidth = CHART.width - CHART.left;
    const plotHeight = CHART.height - CHART.top - CHART.bottom;
    const zero = CHART.top + plotHeight / 2;
    const xAt = (minute: number) =>
        CHART.left + (minute / Math.max(1, diff().length - 1)) * plotWidth;
    const yAt = (gold: number) => zero - (gold / span()) * (plotHeight / 2);

    const line = () =>
        diff()
            .map((d, m) => `${m ? "L" : "M"}${xAt(m)},${yAt(d)}`)
            .join(" ");
    const area = () =>
        `${line()} L${xAt(diff().length - 1)},${zero} L${xAt(0)},${zero} Z`;
    const ticks = () =>
        Array.from(
            { length: Math.floor((diff().length - 1) / 5) + 1 },
            (_, i) => i * 5,
        );
    const atSecond = (s: number) => xAt(s / 60);
    // The three grubs of a fight, for one, show as a single mark
    const objectives = () => {
        const marks: (Extract<GameMoment, { ours: boolean }> & {
            count: number;
        })[] = [];
        for (const m of props.analysis.moments) {
            if (m.kind === "death" || !MOMENT_LABEL[m.kind]) continue;
            const last = marks[marks.length - 1];
            if (
                last &&
                last.kind === m.kind &&
                last.ours === m.ours &&
                m.at - last.at <= MERGE_SECONDS
            ) {
                last.count++;
            } else marks.push({ ...m, count: 1 });
        }
        return marks;
    };
    const deaths = () =>
        props.analysis.moments.filter(
            (m): m is Extract<GameMoment, { kind: "death" }> =>
                m.kind === "death",
        );
    const id = `gold-${Math.random().toString(36).slice(2)}`;

    return (
        <div class="flex flex-col gap-1">
            <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[13px]">
                <span class="whitespace-nowrap font-header text-neutral-300">
                    Écart d'or de l'équipe
                </span>
                <span class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-neutral-400 text-[12px]">
                    <span class="flex items-center gap-1 whitespace-nowrap">
                        <span
                            class="h-2 w-2 rounded-full"
                            style={{ background: ME_COLOR }}
                        />
                        ta mort
                    </span>
                    <span class="flex items-center gap-1 whitespace-nowrap">
                        <span
                            class="h-2 w-2 rounded-full"
                            style={{ background: PARTNER_COLOR }}
                        />
                        sa mort
                    </span>
                    <span>
                        D dragon · L larves · H Héraut · N Nashor · en haut les
                        vôtres, en bas les leurs
                    </span>
                </span>
            </div>
            <svg
                viewBox={`0 0 ${CHART.width} ${CHART.height + STRIP}`}
                class="w-full"
                role="img"
                aria-label="Écart d'or de l'équipe, minute par minute"
            >
                <defs>
                    <clipPath id={`${id}-up`}>
                        <rect x={0} y={0} width={CHART.width} height={zero} />
                    </clipPath>
                    <clipPath id={`${id}-down`}>
                        <rect
                            x={0}
                            y={zero}
                            width={CHART.width}
                            height={CHART.height}
                        />
                    </clipPath>
                </defs>
                {/* The lane phase */}
                <rect
                    x={xAt(0)}
                    y={CHART.top}
                    width={Math.max(
                        0,
                        Math.min(
                            atSecond(LANE_END_SECONDS),
                            xAt(diff().length - 1),
                        ) - xAt(0),
                    )}
                    height={plotHeight}
                    fill="#ffffff"
                    opacity={0.03}
                />
                <text
                    x={xAt(0) + 6}
                    y={CHART.top + 12}
                    font-size="11"
                    fill="#a3a3a3"
                >
                    LANE
                </text>
                <For each={[span() / 1.1 / 2, -span() / 1.1 / 2]}>
                    {(v) => (
                        <>
                            <line
                                x1={CHART.left}
                                x2={CHART.width}
                                y1={yAt(v)}
                                y2={yAt(v)}
                                stroke="#262626"
                                stroke-dasharray="3 4"
                            />
                            <text
                                x={CHART.left - 6}
                                y={yAt(v) + 4}
                                font-size="11"
                                fill="#a3a3a3"
                                text-anchor="end"
                            >
                                {`${v > 0 ? "+" : "−"}${decimal(Math.abs(v) / 1000)}k`}
                            </text>
                        </>
                    )}
                </For>
                <path
                    d={area()}
                    fill="#22c55e"
                    opacity={0.35}
                    clip-path={`url(#${id}-up)`}
                />
                <path
                    d={area()}
                    fill="#ef4444"
                    opacity={0.35}
                    clip-path={`url(#${id}-down)`}
                />
                <line
                    x1={CHART.left}
                    x2={CHART.width}
                    y1={zero}
                    y2={zero}
                    stroke="#525252"
                />
                <path
                    d={line()}
                    fill="none"
                    stroke="#e5e5e5"
                    stroke-width="1.5"
                />
                <For each={ticks()}>
                    {(m) => (
                        <text
                            x={xAt(m)}
                            y={CHART.height - 6}
                            font-size="11"
                            fill="#a3a3a3"
                            text-anchor="middle"
                        >
                            {m}
                        </text>
                    )}
                </For>
                {/* Objectives, then your two deaths, under the chart */}
                <For each={objectives()}>
                    {(m) => (
                        <g>
                            <title>
                                {`${MOMENT_TITLE[m.kind]}${m.count > 1 ? ` ×${m.count}` : ""} ${m.ours ? "pour vous" : "pour eux"} à ${clockOf(m.at)}`}
                            </title>
                            <circle
                                cx={atSecond(m.at)}
                                cy={
                                    CHART.height +
                                    (m.ours ? ROWS.ours : ROWS.theirs)
                                }
                                r={7}
                                fill={m.ours ? "#14532d" : "#7f1d1d"}
                                stroke={m.ours ? "#22c55e" : "#ef4444"}
                            />
                            <text
                                x={atSecond(m.at)}
                                y={
                                    CHART.height +
                                    (m.ours ? ROWS.ours : ROWS.theirs) +
                                    4
                                }
                                font-size="10"
                                fill="#f5f5f5"
                                text-anchor="middle"
                            >
                                {MOMENT_LABEL[m.kind]}
                                {m.count > 1 ? m.count : ""}
                            </text>
                        </g>
                    )}
                </For>
                <For each={deaths()}>
                    {(m) => (
                        <g>
                            <title>
                                {`${m.who === "me" ? "Ta mort" : "Sa mort"} à ${clockOf(m.at)}`}
                            </title>
                            <circle
                                cx={atSecond(m.at)}
                                cy={CHART.height + ROWS.deaths}
                                r={4}
                                fill={m.who === "me" ? ME_COLOR : PARTNER_COLOR}
                            />
                        </g>
                    )}
                </For>
            </svg>
        </div>
    );
}

// Each of you

function PlayerPanel(props: {
    label: string;
    color: string;
    /** A ring of the player's colour: a bare one would be white. */
    ring: string;
    read: PlayerRead;
    baseline?: ReturnType<typeof baselineOf>;
    /** This player's recording of the game, to replay a death. */
    recording?: VideoFile;
    gameDuration: number;
    /** Lane-phase kills the team's jungler took part in, lane by lane. */
    jungleGanks?: DuoGameAnalysis["jungleGanks"];
    win: boolean;
}) {
    const name = useChampionName();
    const r = () => props.read;
    const jungler = () => r().role === Role.Jungle;
    const [clipAt, setClipAt] = createSignal<number>();

    return (
        <div class="flex flex-col gap-3 rounded-lg bg-black/30 p-4">
            <div class="flex items-center gap-3">
                <Icon
                    championKey={r().championKey}
                    size={40}
                    class={cn("rounded-md ring-2", props.ring)}
                />
                <div class="flex min-w-0 flex-col">
                    <span
                        class="truncate font-header text-[13px] font-medium"
                        style={{ color: props.color }}
                    >
                        {props.label} · {name(r().championKey)}
                    </span>
                    <span class="text-neutral-400 text-[13px]">
                        {r().kills} / {r().deaths} / {r().assists}
                        <Show when={r().role !== undefined}>
                            {" "}
                            · {displayNameByRole[r().role!]}
                        </Show>
                    </span>
                </div>
                <Show when={r().score}>
                    {(score) => (
                        <span class="text-[22px] leading-none">
                            <ScoreBadge
                                score={score()}
                                win={props.win}
                                detailed
                            />
                        </span>
                    )}
                </Show>
                <Show when={r().opponentKey}>
                    <div class="ml-auto flex items-center gap-2 text-neutral-400 text-[13px]">
                        <span>contre</span>
                        <Icon
                            championKey={r().opponentKey}
                            size={32}
                            class="rounded-md opacity-80"
                        />
                    </div>
                </Show>
            </div>

            <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat
                    label="CS/min"
                    value={decimal(r().csPerMinute)}
                    note={
                        props.baseline
                            ? `moy. ${decimal(props.baseline.csPerMinute)}`
                            : r().cs10 !== undefined
                              ? `${r().cs10} à 10 min`
                              : undefined
                    }
                />
                <LaneStat minute={10} diff={r().at10} />
                <LaneStat minute={15} diff={r().at15} />
                <Stat
                    label="Participation"
                    value={percent(r().killParticipation)}
                />
                <Stat
                    label="Dégâts"
                    value={percent(r().damageShare)}
                    note={
                        props.baseline
                            ? `moy. ${percent(props.baseline.damageShare)}`
                            : "de l'équipe"
                    }
                />
                <Stat
                    label="Or"
                    value={percent(r().goldShare)}
                    note="de l'équipe"
                />
                <Stat
                    label="Vision/min"
                    value={decimal(r().visionPerMinute, 2)}
                />
                <Stat label="Pinks" value={String(r().controlWards)} />
                <Show when={jungler() && r().objectivesTaken !== undefined}>
                    <Stat
                        label="Objectifs"
                        value={String(r().objectivesTaken)}
                        note="drakes, grubs, Héraut, Nashor"
                    />
                </Show>
                <Show when={jungler() && props.jungleGanks}>
                    {(g) => (
                        <Stat
                            label="Kills avant 14 min"
                            value={`${g().top} · ${g().middle} · ${g().bot}`}
                            note="top · mid · bot"
                        />
                    )}
                </Show>
            </div>

            <Show when={r().deathReads.length}>
                <div class="flex flex-col gap-1.5">
                    <span class="text-neutral-400 text-[12px]">Morts</span>
                    <div class="flex flex-wrap gap-1.5">
                        <For each={r().deathReads}>
                            {(d) => (
                                <button
                                    type="button"
                                    disabled={!props.recording}
                                    onClick={() => setClipAt(d.at)}
                                    class={cn(
                                        "flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[12px] disabled:cursor-default enabled:hover:brightness-125",
                                        d.traded
                                            ? "border-neutral-700 text-neutral-400"
                                            : "border-red-900 bg-red-950/40 text-red-200",
                                    )}
                                    title={
                                        (d.traded
                                            ? "Ton équipe a pris un kill dans les 15 s"
                                            : "Aucun kill de ton équipe dans les 15 s") +
                                        (props.recording
                                            ? " · clique pour revoir"
                                            : "")
                                    }
                                >
                                    <Show when={props.recording}>
                                        <span aria-hidden>▶</span>
                                    </Show>
                                    <span class="tabular-nums">
                                        {clockOf(d.at)}
                                    </span>
                                    <For each={d.by.slice(0, 3)}>
                                        {(key) => (
                                            <Icon
                                                championKey={key}
                                                size={16}
                                                class="rounded-sm"
                                            />
                                        )}
                                    </For>
                                    <Show when={d.by.length > 3}>
                                        <span>+{d.by.length - 3}</span>
                                    </Show>
                                    <Show when={d.gank}>
                                        <span class="font-semibold text-amber-300">
                                            gank
                                        </span>
                                    </Show>
                                </button>
                            )}
                        </For>
                    </div>
                    <Show when={props.recording && clipAt() !== undefined}>
                        <ClipPlayer
                            recording={props.recording!}
                            at={clipAt()!}
                            gameDuration={props.gameDuration}
                            onClose={() => setClipAt(undefined)}
                        />
                    </Show>
                </div>
            </Show>
        </div>
    );
}

function Stat(props: {
    label: string;
    value: string;
    note?: string;
    tone?: Tone;
}) {
    return (
        <div class="flex flex-col rounded-md bg-white/[0.03] px-2.5 py-1.5">
            <span class="text-neutral-400 text-[12px]">{props.label}</span>
            <span
                class={cn("font-header tabular-nums text-[15px]", {
                    "text-green-400": props.tone === "good",
                    "text-red-400": props.tone === "bad",
                })}
            >
                {props.value}
            </span>
            <Show when={props.note}>
                <span class="text-neutral-400 text-[12px]">{props.note}</span>
            </Show>
        </div>
    );
}

function LaneStat(props: { minute: 10 | 15; diff?: LaneDiff }) {
    return (
        <Show
            when={props.diff}
            fallback={<Stat label={`À ${props.minute} min`} value="—" />}
        >
            {(diff) => (
                <Stat
                    label={`À ${props.minute} min`}
                    value={gold(diff().gold).replace(" or", "")}
                    note={`or · ${diff().cs >= 0 ? "+" : "−"}${Math.abs(diff().cs)} CS`}
                    tone={
                        diff().gold >= LANE_LEAD
                            ? "good"
                            : diff().gold <= -LANE_LEAD
                              ? "bad"
                              : undefined
                    }
                />
            )}
        </Show>
    );
}

// Objectives

function Objectives(props: { analysis: DuoGameAnalysis }) {
    const o = () => props.analysis.objectives;
    const rows = (): [string, Tally][] => [
        ["Dragons", o().dragons],
        ["Larves", o().grubs],
        ["Héraut", o().heralds],
        ["Nashor", o().barons],
        ["Tours", o().towers],
    ];
    return (
        <div class="flex flex-wrap gap-2 text-[13px]">
            <For each={rows()}>
                {([label, t]) => (
                    <span class="flex items-center gap-1.5 rounded-md bg-black/30 px-2.5 py-1">
                        <span class="text-neutral-400">{label}</span>
                        <span
                            class={cn("font-header tabular-nums", {
                                "text-green-400": t.ours > t.theirs,
                                "text-red-400": t.ours < t.theirs,
                            })}
                        >
                            {t.ours}–{t.theirs}
                        </span>
                    </span>
                )}
            </For>
            <span class="flex items-center gap-1.5 rounded-md bg-black/30 px-2.5 py-1">
                <span class="text-neutral-400">Kills à deux</span>
                <span class="font-header tabular-nums">
                    {props.analysis.killsTogether}
                </span>
            </span>
        </div>
    );
}
