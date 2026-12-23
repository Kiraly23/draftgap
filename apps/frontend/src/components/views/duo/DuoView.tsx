import {
    createMemo,
    createSignal,
    For,
    Match,
    onCleanup,
    onMount,
    Show,
    Switch,
} from "solid-js";
import { Role, displayNameByRole } from "@draftgap/core/src/models/Role";
import {
    ChampionStrength,
    ClimbForecast,
    DEFAULT_LP_RATES,
    DuoGame,
    LpRates,
    MASTER_POINTS,
    MIN_MEASURED_GAMES,
    Rank,
    RankSnapshot,
    SessionRules,
    TIER_NAMES,
    averageGamesTo,
    bestInRole,
    forecastClimb,
    gamesPerWeek,
    ladderPoints,
    lpPerGame,
    lpRates,
    pairOutlook,
    plannedWinrate,
    playedPairs,
    TIERS,
    pointsLabel,
    rankAtPoints,
    streakOf,
    weekStart,
    weeklySummaries,
} from "@draftgap/core/src/duo/duo";
import { CAUSES, Cause, useDuo } from "../../../contexts/DuoContext";
import { useDataset } from "../../../contexts/DatasetContext";
import { useMedia } from "../../../hooks/useMedia";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { LoadingIcon } from "../../icons/LoadingIcon";
import { Chart } from "../../common/Chart";
import { TextInput } from "../../common/TextInput";
import { useChampionName } from "../focus/FocusGameSection";
import { formatMoment } from "../nuzlocke/format";
import { cn } from "../../../utils/style";
import { DuoSetup } from "./DuoSetup";
import { Synergy } from "./DuoSynergy";
import { Trends } from "./DuoTrends";
import { PoolGapsSection } from "./DuoPoolGaps";
import { MainChampionSection } from "./DuoMainChampion";
import { GameAnalysis, GameHeadline } from "./DuoGameAnalysis";
import { ScoreBadge } from "./ScoreBadge";
import { useDraftView } from "../../../contexts/DraftViewContext";
import { reviewNotes, setReviewGameId } from "../review/reviewState";
import duoEmblem from "../../../assets/duo-emblem.png";
import {
    Icon,
    PairIcons,
    Section,
    SynergyBadge,
    points,
    usePoolData,
} from "./parts";
import {
    ME_COLOR,
    ME_RING,
    PARTNER_COLOR,
    PARTNER_RING,
    TIER_COLORS,
    count,
    formatClock,
    formatWeek,
    percent,
    signedLp,
    width,
} from "./format";

const JOURNAL_PAGE = 15;

export default function DuoView() {
    const duo = useDuo();
    const [editing, setEditing] = createSignal(false);

    return (
        <div class="flex flex-col gap-8 font-body">
            <Show
                when={duo.setup() && !editing()}
                fallback={
                    <DuoSetup
                        onDone={
                            duo.setup() ? () => setEditing(false) : undefined
                        }
                    />
                }
            >
                <Show when={duo.otherAccount()}>
                    {(other) => (
                        <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-5 py-4">
                            <span class="text-amber-200">
                                Connecté sur <strong>{other().name}</strong> :
                                le suivi du rush ne lit que{" "}
                                <strong>{duo.setup()!.me?.name}</strong>. Ni les
                                parties ni le rang de ce compte ne comptent.
                            </span>
                            <button
                                class="text-amber-300 underline-offset-2 hover:underline text-[13px]"
                                onClick={() => setEditing(true)}
                            >
                                Changer de compte de rush
                            </button>
                        </div>
                    )}
                </Show>
                <Hero onEdit={() => setEditing(true)} />
                <SectionBar />
                <div class="grid grid-cols-1 gap-8 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <SessionPanel />
                    <LpChart />
                </div>
                <Journal />
                <Trends />
                <Forecast />
                <div class="grid grid-cols-1 gap-8 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <Weeks />
                    <PlayedPairs />
                </div>
            </Show>
            <Pools />
            <PoolGapsSection />
            <MainChampionSection />
            <Synergy />
            <GamePlan />
        </div>
    );
}

// The bar to move around a long page

const SECTIONS = [
    { id: "duo-session", label: "Session" },
    { id: "duo-journal", label: "Journal" },
    { id: "duo-trends", label: "Tendances" },
    { id: "duo-forecast", label: "Prévision" },
    { id: "duo-weeks", label: "Semaines" },
    { id: "duo-pools", label: "Pools" },
    { id: "duo-gaps", label: "Trous" },
    { id: "duo-main", label: "Ton champion" },
    { id: "duo-synergy", label: "Synergie" },
    { id: "duo-plan", label: "Ganks" },
];

/**
 * The page runs for several screens: this stays at the top, jumps to a
 * section, and lights the one being read.
 */
function SectionBar() {
    let nav: HTMLElement | undefined;
    const [current, setCurrent] = createSignal(SECTIONS[0].id);
    const look = useVerdictLook();

    // Sections are looked up next to the bar, in this copy of the view
    const sectionOf = (anchor: string) =>
        nav?.parentElement?.querySelector<HTMLElement>(
            `[data-anchor="${anchor}"]`,
        );

    onMount(() => {
        let frame = 0;
        const update = () => {
            frame = 0;
            const scroller = nav?.closest<HTMLElement>(".overflow-y-auto");
            if (!nav || !scroller || nav.offsetParent === null) return;

            // At the very bottom the last sections never reach the top
            if (
                scroller.scrollHeight > scroller.clientHeight + 4 &&
                scroller.scrollTop + scroller.clientHeight >=
                    scroller.scrollHeight - 4
            ) {
                setCurrent(SECTIONS[SECTIONS.length - 1].id);
                return;
            }
            const line = nav.getBoundingClientRect().bottom + 80;
            let reading = SECTIONS[0].id;
            for (const { id } of SECTIONS) {
                const top = sectionOf(id)?.getBoundingClientRect().top;
                if (top !== undefined && top <= line) reading = id;
            }
            setCurrent(reading);
        };
        const onScroll = () => {
            if (!frame) frame = requestAnimationFrame(update);
        };
        // Captured: the scroll happens on the view's container, not the page
        document.addEventListener("scroll", onScroll, {
            capture: true,
            passive: true,
        });
        // A panel opening or the window resized moves the sections too
        const resized = new ResizeObserver(onScroll);
        const scroller = nav?.closest<HTMLElement>(".overflow-y-auto");
        if (scroller) resized.observe(scroller);
        if (nav?.parentElement) resized.observe(nav.parentElement);
        onScroll();
        onCleanup(() => {
            document.removeEventListener("scroll", onScroll, {
                capture: true,
            });
            resized.disconnect();
            cancelAnimationFrame(frame);
        });
    });

    return (
        <nav
            ref={nav}
            aria-label="Sections"
            class="sticky -top-5 z-20 -my-4 flex flex-wrap items-center gap-1 border-b border-neutral-800 bg-bg/95 py-2 backdrop-blur"
        >
            <For each={SECTIONS}>
                {(section) => (
                    <button
                        type="button"
                        aria-current={
                            current() === section.id ? "true" : undefined
                        }
                        class={cn(
                            "shrink-0 whitespace-nowrap rounded-md px-3 py-1 transition text-[13px]",
                            current() === section.id
                                ? "bg-white/10 text-white"
                                : "text-neutral-400 hover:bg-white/5 hover:text-neutral-200",
                        )}
                        onClick={() =>
                            sectionOf(section.id)?.scrollIntoView({
                                behavior: "smooth",
                                block: "start",
                            })
                        }
                    >
                        {section.label}
                    </button>
                )}
            </For>
            {/* Whether to queue, wherever the page is read */}
            <button
                type="button"
                title="La session"
                class="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap pl-3 pr-1 font-semibold text-[13px]"
                style={{ color: look().color }}
                onClick={() =>
                    sectionOf("duo-session")?.scrollIntoView({
                        behavior: "smooth",
                        block: "start",
                    })
                }
            >
                <span
                    class="h-2.5 w-2.5 rounded-full"
                    style={{ background: look().color }}
                />
                {look().title}
            </button>
        </nav>
    );
}

// Forecast runs are the page's heaviest work, and depend on a few numbers
// only: both copies of the view, and every unrelated change, share them
const forecasts = new Map<string, ReturnType<typeof forecastClimb>>();
function cachedForecast(options: Parameters<typeof forecastClimb>[0]) {
    const key = JSON.stringify(options);
    let forecast = forecasts.get(key);
    if (!forecast) {
        if (forecasts.size >= 16) forecasts.clear();
        forecast = forecastClimb(options);
        forecasts.set(key, forecast);
    }
    return forecast;
}

// Hero: both players, their rank and the road to Master

function mostPlayed(games: DuoGame[], side: "me" | "partner") {
    const counts = new Map<string, number>();
    for (const g of games) {
        const key = g[side].championKey;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function Hero(props: { onEdit: () => void }) {
    const duo = useDuo();
    const data = usePoolData();
    const setup = () => duo.setup()!;

    const fallbackChampion = (role: Role) => {
        const d = data();
        return d ? bestInRole(d, role, 0.03, 1)[0]?.championKey : undefined;
    };
    const myChampion = () =>
        mostPlayed(duo.games(), "me") ?? fallbackChampion(setup().myRole);
    const partnerChampion = () =>
        mostPlayed(duo.games(), "partner") ??
        fallbackChampion(setup().partnerRole);

    const wins = () => duo.games().filter((g) => g.win).length;
    const losses = () => duo.games().length - wins();
    const streak = () => streakOf(duo.games());

    return (
        <header class="relative overflow-hidden rounded-lg border border-line bg-bg">
            <div class="absolute inset-0 grid grid-cols-2">
                <Splash championKey={myChampion()} side="left" />
                <Splash championKey={partnerChampion()} side="right" />
            </div>
            <div class="absolute inset-0 bg-gradient-to-t from-bg via-bg/70 to-bg/30" />
            <div class="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-bg/80 to-transparent" />
            <div class="absolute inset-y-0 left-1/2 w-px bg-white/10" />

            <div class="relative flex flex-col gap-6 p-6 pt-5">
                <div class="flex flex-wrap items-center justify-between gap-4">
                    <div class="flex flex-wrap items-center gap-4">
                        <span class="flex items-center gap-2.5 text-neutral-300 text-[13px] font-medium">
                            <img src={duoEmblem} alt="" class="h-7 w-7" />
                            Rush Master
                        </span>
                        <Show when={duo.normalGames().length}>
                            <QueueSwitch />
                        </Show>
                    </div>
                    <div class="flex items-center gap-3 text-neutral-300 text-[13px]">
                        <Show when={duo.syncing()}>
                            <LoadingIcon class="h-4 w-4 animate-spin" />
                        </Show>
                        <Show when={duo.syncError()}>
                            <span class="text-red-400">{duo.syncError()}</span>
                        </Show>
                        <button
                            type="button"
                            class="rounded-md border border-white/20 bg-black/40 px-3 py-1 hover:bg-white/10"
                            onClick={() => void duo.sync()}
                        >
                            Actualiser
                        </button>
                        <button
                            type="button"
                            class="rounded-md border border-white/20 bg-black/40 px-3 py-1 hover:bg-white/10"
                            onClick={() => props.onEdit()}
                        >
                            Réglages
                        </button>
                    </div>
                </div>

                <div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-4 pt-16">
                    <PlayerCard
                        name="Moi"
                        role={setup().myRole}
                        ranks={duo.ranks().me}
                        color={ME_COLOR}
                    />
                    <div class="flex flex-col items-center gap-1 pb-2">
                        <span class="font-header leading-none text-[22px] font-semibold tabular-nums">
                            <span class="text-green-400">{wins()}</span>
                            <span class="text-neutral-400"> – </span>
                            <span class="text-red-400">{losses()}</span>
                        </span>
                        <span class="text-neutral-300 text-[13px]">
                            <Show
                                when={duo.games().length}
                                fallback="aucune partie ensemble"
                            >
                                {percent(wins() / duo.games().length)}{" "}
                                {duo.queue() === "ranked"
                                    ? "en classée"
                                    : "en normale"}
                            </Show>
                        </span>
                        <Show when={streak() && streak()!.count >= 2}>
                            <span
                                class={cn(
                                    "rounded-full px-3 py-0.5 font-semibold text-[12px]",
                                    streak()!.win
                                        ? "bg-green-500/20 text-green-300"
                                        : "bg-red-500/20 text-red-300",
                                )}
                            >
                                {streak()!.count}{" "}
                                {streak()!.win ? "victoires" : "défaites"} de
                                suite
                            </span>
                        </Show>
                    </div>
                    <PlayerCard
                        name={setup().partner.name.split("#")[0]}
                        role={setup().partnerRole}
                        ranks={duo.ranks().partner}
                        color={PARTNER_COLOR}
                        align="right"
                    />
                </div>
            </div>
        </header>
    );
}

/** Ranked or normals: the record, sessions, journal and weeks follow it. */
function QueueSwitch() {
    const duo = useDuo();
    const options = [
        ["ranked", "Classées", () => duo.rankedGames().length],
        ["normal", "Normales", () => duo.normalGames().length],
    ] as const;
    return (
        <div class="flex rounded-lg border border-white/15 bg-black/50 p-0.5 text-[13px]">
            <For each={options}>
                {([queue, label, games]) => (
                    <button
                        type="button"
                        aria-pressed={duo.queue() === queue}
                        class={cn(
                            "rounded-md px-3 py-0.5 tabular-nums transition-colors",
                            duo.queue() === queue
                                ? "bg-white/15 text-white"
                                : "text-neutral-400 hover:text-neutral-200",
                        )}
                        onClick={() => duo.setQueue(queue)}
                    >
                        {label} · {games()}
                    </button>
                )}
            </For>
        </div>
    );
}

function Splash(props: { championKey?: string; side: "left" | "right" }) {
    const { dataset } = useDataset();
    const id = () =>
        props.championKey
            ? dataset()?.championData[props.championKey]?.id
            : undefined;
    return (
        <div class="relative overflow-hidden">
            <Show when={id()}>
                <img
                    src={`https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${id()}_0.jpg`}
                    alt=""
                    class={cn(
                        "absolute inset-0 h-full w-full object-cover opacity-70",
                        props.side === "left"
                            ? "object-[30%_20%]"
                            : "object-[70%_20%]",
                    )}
                />
            </Show>
        </div>
    );
}

function PlayerCard(props: {
    name: string;
    role: Role;
    ranks: RankSnapshot[];
    color: string;
    align?: "right";
}) {
    const current = () => props.ranks[props.ranks.length - 1];
    const right = () => props.align === "right";

    return (
        <div
            class={cn("flex min-w-0 flex-col gap-2", {
                "items-end text-right": right(),
            })}
        >
            <div
                class={cn("flex items-center gap-2", {
                    "flex-row-reverse": right(),
                })}
            >
                <RoleIcon role={props.role} class="h-6" />
                <span
                    class="truncate font-header text-[15px] font-semibold"
                    style={{ color: props.color }}
                >
                    {props.name}
                </span>
            </div>
            <Show
                when={current()}
                fallback={
                    <span class="font-header text-neutral-400 text-[16px] font-semibold">
                        Rang inconnu
                    </span>
                }
            >
                {(rank) => (
                    <>
                        <RankTitle rank={rank()} />
                        <MasterProgress
                            ranks={props.ranks}
                            color={props.color}
                            align={props.align}
                        />
                    </>
                )}
            </Show>
        </div>
    );
}

function RankTitle(props: { rank: Rank }) {
    return (
        <span class="leading-none drop-shadow-lg text-[22px] font-semibold">
            <span style={{ color: TIER_COLORS[props.rank.tier] }}>
                {TIER_NAMES[props.rank.tier]}
            </span>
            <Show when={props.rank.division}>
                <span> {props.rank.division}</span>
            </Show>
            <span class="ml-3 text-neutral-300 text-[14px] font-normal tabular-nums">
                {props.rank.lp} LP
            </span>
        </span>
    );
}

/** The climb from the first rank seen to Master, tier by tier. */
function MasterProgress(props: {
    ranks: RankSnapshot[];
    color: string;
    align?: "right";
}) {
    const now = () => ladderPoints(props.ranks[props.ranks.length - 1]);
    // The bar starts at the bottom of the tier the duo started in
    const from = () =>
        Math.min(
            Math.floor(ladderPoints(props.ranks[0]) / 400) * 400,
            MASTER_POINTS - 400,
        );
    const share = () => (now() - from()) / (MASTER_POINTS - from());
    const tierMarks = () => {
        const marks: number[] = [];
        for (let p = from() + 400; p < MASTER_POINTS; p += 400) marks.push(p);
        return marks;
    };
    const gained = () => now() - ladderPoints(props.ranks[0]);

    return (
        <div class="flex w-full max-w-md flex-col gap-1">
            <div class="relative h-3 w-full overflow-hidden rounded-full bg-white/15">
                <div
                    class="absolute inset-y-0 left-0 rounded-full"
                    style={{
                        width: width(share()),
                        background: props.color,
                    }}
                />
                <For each={tierMarks()}>
                    {(p) => (
                        <div
                            class="absolute inset-y-0 w-0.5 bg-black/60"
                            style={{
                                left: width(
                                    (p - from()) / (MASTER_POINTS - from()),
                                ),
                            }}
                        />
                    )}
                </For>
            </div>
            <div
                class={cn(
                    "flex justify-between gap-3 text-neutral-300 text-[13px]",
                    { "flex-row-reverse": props.align === "right" },
                )}
            >
                <span>
                    <Show
                        when={now() < MASTER_POINTS}
                        fallback={
                            <span
                                class="font-semibold"
                                style={{ color: TIER_COLORS.MASTER }}
                            >
                                Master atteint
                            </span>
                        }
                    >
                        <strong class="text-white">
                            {count(MASTER_POINTS - now())} LP
                        </strong>{" "}
                        avant Master
                    </Show>
                </span>
                <Show when={props.ranks.length > 1}>
                    <span
                        class={cn({
                            "text-green-400": gained() > 0,
                            "text-red-400": gained() < 0,
                        })}
                    >
                        {gained() >= 0 ? "+" : "−"}
                        {count(Math.abs(gained()))} LP depuis le début
                    </span>
                </Show>
            </div>
        </div>
    );
}

// Session: the stop-loss, live

/** How the session's verdict looks: its colour, title and line. */
function useVerdictLook() {
    const duo = useDuo();
    const rules = () => duo.setup()!.rules;
    return () => {
        const v = duo.verdict();
        switch (v.kind) {
            case "fresh":
                return {
                    color: "#22c55e",
                    title: "Prêts à lancer",
                    text: `Session neuve : ${rules().maxGames} parties au plus, stop à ${rules().stopAfter} défaites de suite.`,
                };
            case "go":
                return v.lossStreak === 0
                    ? {
                          color: "#22c55e",
                          title: "On relance",
                          text: "Dernière partie gagnée : rien ne vous arrête.",
                      }
                    : {
                          color: "#eab308",
                          title: "On relance, prudence",
                          text:
                              v.lossStreak >= rules().pauseAfter
                                  ? `Pause faite. Encore ${rules().stopAfter - v.lossStreak} défaite et c'est fini pour aujourd'hui.`
                                  : `${v.lossStreak} défaite : à ${rules().pauseAfter} de suite, pause de ${rules().pauseMinutes} min.`,
                      };
            case "pause":
                return {
                    color: "#f97316",
                    title: `Pause jusqu'à ${formatClock(v.until)}`,
                    text: `${rules().pauseAfter} défaites de suite : on souffle ${rules().pauseMinutes} minutes avant de relancer.`,
                };
            case "stop":
                return {
                    color: "#ef4444",
                    title: "Stop pour aujourd'hui",
                    text:
                        v.reason === "losses"
                            ? `${rules().stopAfter} défaites de suite. On revient demain, frais.`
                            : `${rules().maxGames} parties jouées : c'est assez pour une session.`,
                };
        }
    };
}

function SessionPanel() {
    const duo = useDuo();
    const rules = () => duo.setup()!.rules;
    const session = () => duo.session();
    const wins = () => session().filter((g) => g.win).length;
    const lossStreak = () => {
        const streak = streakOf(session());
        return streak && !streak.win ? streak.count : 0;
    };

    const look = useVerdictLook();

    return (
        <Section anchor="duo-session" title="Session">
            <div class="flex items-center gap-5">
                <div class="relative flex h-14 w-14 shrink-0 items-center justify-center">
                    <div
                        class="relative h-14 w-14 rounded-full border-4 border-black/40"
                        style={{
                            background: look().color,
                        }}
                    />
                </div>
                <div class="flex flex-col gap-1">
                    <span
                        class="font-header leading-none text-[16px] font-semibold"
                        style={{ color: look().color }}
                    >
                        {look().title}
                    </span>
                    <span class="text-neutral-300">{look().text}</span>
                </div>
            </div>

            <div class="flex flex-col gap-2">
                <div class="flex items-center justify-between text-neutral-400 text-[13px]">
                    <span>
                        {session().length} / {rules().maxGames} parties ·{" "}
                        {wins()} V · {session().length - wins()} D
                    </span>
                    <span class="flex items-center gap-1">
                        Défaites de suite
                        <For each={Array.from({ length: rules().stopAfter })}>
                            {(_, i) => (
                                <span
                                    class={cn(
                                        "ml-1 inline-block h-3 w-3 rounded-full",
                                        i() < lossStreak()
                                            ? "bg-red-500"
                                            : "bg-neutral-700",
                                    )}
                                />
                            )}
                        </For>
                    </span>
                </div>
                <div class="flex gap-2">
                    <For
                        each={Array.from(
                            {
                                length: Math.max(
                                    rules().maxGames,
                                    session().length,
                                ),
                            },
                            (_, i) => session()[i],
                        )}
                    >
                        {(game) => (
                            <div
                                title={
                                    game
                                        ? game.win
                                            ? "Victoire"
                                            : "Défaite"
                                        : undefined
                                }
                                class={cn(
                                    "relative flex h-16 flex-1 items-center justify-center rounded-lg border-2",
                                    !game
                                        ? "border-dashed border-neutral-700"
                                        : game.win
                                          ? "border-green-500 bg-green-500/15"
                                          : "border-red-500 bg-red-500/15",
                                )}
                            >
                                <Show when={game}>
                                    <span
                                        aria-hidden="true"
                                        class={cn(
                                            "absolute left-1.5 top-0.5 font-semibold text-[12px]",
                                            game!.win
                                                ? "text-green-300"
                                                : "text-red-300",
                                        )}
                                    >
                                        {game!.win ? "V" : "D"}
                                    </span>
                                    <div class="flex -space-x-2">
                                        <Icon
                                            championKey={game!.me.championKey}
                                            size={30}
                                            class="rounded-full ring-2 ring-black"
                                        />
                                        <Icon
                                            championKey={
                                                game!.partner.championKey
                                            }
                                            size={30}
                                            class="rounded-full ring-2 ring-black"
                                        />
                                    </div>
                                </Show>
                            </div>
                        )}
                    </For>
                </div>
            </div>
        </Section>
    );
}

// LP over time, for both

function LpChart() {
    const duo = useDuo();
    const setup = () => duo.setup()!;

    const points = (ranks: RankSnapshot[]) =>
        ranks.map((r) => ({ x: r.at, y: ladderPoints(r) }));
    const all = () => [...duo.ranks().me, ...duo.ranks().partner];
    const enough = () =>
        duo.ranks().me.length > 1 || duo.ranks().partner.length > 1;

    const chart = createMemo(() => {
        const xs = all().map((r) => r.at);
        const ys = all().map((r) => ladderPoints(r));
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        // The climb fills the chart; Master shows once it is in reach
        const minY = Math.max(
            0,
            Math.floor((Math.min(...ys) - 30) / 100) * 100,
        );
        const top = Math.ceil((Math.max(...ys) + 30) / 100) * 100;
        const showMaster = MASTER_POINTS - top <= 300;
        const maxY = showMaster ? Math.max(top, MASTER_POINTS + 100) : top;
        const line = (color: string) => ({
            borderColor: color,
            backgroundColor: color,
            borderWidth: 3,
            pointRadius: 3,
            tension: 0.25,
        });
        return {
            type: "line" as const,
            data: {
                datasets: [
                    {
                        label: "Moi",
                        data: points(duo.ranks().me),
                        ...line(ME_COLOR),
                    },
                    {
                        label: setup().partner.name.split("#")[0],
                        data: points(duo.ranks().partner),
                        ...line(PARTNER_COLOR),
                    },
                    ...(showMaster
                        ? [
                              {
                                  label: "Master",
                                  data: [
                                      { x: minX, y: MASTER_POINTS },
                                      { x: maxX, y: MASTER_POINTS },
                                  ],
                                  borderColor: TIER_COLORS.MASTER,
                                  backgroundColor: TIER_COLORS.MASTER,
                                  borderDash: [6, 6],
                                  borderWidth: 2,
                                  pointRadius: 0,
                              },
                          ]
                        : []),
                ],
            },
            options: {
                animation: false as const,
                scales: {
                    x: {
                        type: "linear" as const,
                        min: minX,
                        max: maxX,
                        grid: { display: false },
                        ticks: {
                            font: { size: 12 },
                            maxTicksLimit: 6,
                            callback: (v: number | string) =>
                                new Date(Number(v)).toLocaleDateString(
                                    "fr-FR",
                                    { day: "numeric", month: "short" },
                                ),
                        },
                    },
                    y: ladderAxis(minY, maxY),
                },
                plugins: {
                    legend: {
                        labels: {
                            font: { size: 13 },
                            boxWidth: 14,
                            boxHeight: 3,
                        },
                    },
                    tooltip: {
                        callbacks: {
                            label: (item: {
                                dataset: { label?: string };
                                parsed: { y: number };
                            }) =>
                                `${item.dataset.label} : ${pointsLabel(item.parsed.y)}`,
                        },
                    },
                },
            },
        };
    });

    return (
        <Section title="Courbe des LP">
            <Show
                when={enough()}
                fallback={
                    <div class="flex h-64 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-neutral-700 text-center text-neutral-400">
                        <span class="font-header text-neutral-300 text-[15px] font-semibold">
                            La courbe arrive
                        </span>
                        Le rang est relevé à chaque retour au menu : elle se
                        trace dès qu'il bouge.
                    </div>
                }
            >
                <div class="relative h-64">
                    {/* @ts-ignore Chart.js' callback types are wider than needed */}
                    <Chart chart={chart()} />
                </div>
            </Show>
        </Section>
    );
}

/** A y axis in ranks: a line a division, or a tier on a long climb. */
function ladderAxis(minY: number, maxY: number) {
    const step = maxY - minY > 1200 ? 400 : 100;
    return {
        min: minY,
        max: maxY,
        grid: {
            color: (ctx: { tick?: { value: number } }) =>
                (ctx.tick?.value ?? 1) % 400 === 0 ? "#3f3f3f" : "#252525",
        },
        ticks: {
            stepSize: step,
            autoSkip: false,
            font: { size: 12 },
            color: (ctx: { tick?: { value: number } }) => {
                const v = ctx.tick?.value ?? 0;
                const tier =
                    v >= MASTER_POINTS ? "MASTER" : TIERS[Math.floor(v / 400)];
                return tier ? TIER_COLORS[tier] : "#a3a3a3";
            },
            // Master has no divisions: one label, at its floor
            callback: (v: number | string) =>
                Number(v) % 100 === 0 && Number(v) <= MASTER_POINTS
                    ? rankAtPoints(Number(v))
                    : "",
        },
    };
}

// Forecast: the games left to Master, played out many times

const SCENARIO_WINRATES = [0.5, 0.52, 0.55, 0.58, 0.6];
/** Games a simulated climb plays at most. */
const FORECAST_CAP = 500;

type Outlook = {
    name: string;
    color: string;
    points: number;
    rates: LpRates;
    forecast: ClimbForecast;
};

function Forecast() {
    const duo = useDuo();
    const setup = () => duo.setup()!;
    // Only ranked moves the LP: normals stay out of the forecast
    const ranked = () => duo.rankedGames();
    const wins = () => ranked().filter((g) => g.win).length;
    const winrate = () => plannedWinrate(wins(), ranked().length);

    const outlooks = createMemo(() => {
        const read = (
            ranks: RankSnapshot[],
            name: string,
            color: string,
        ): Outlook | undefined => {
            const last = ranks[ranks.length - 1];
            if (!last) return undefined;
            const rates = lpRates(ranks);
            const points = ladderPoints(last);
            // One seed for both: the two climbs play the same games
            const forecast = cachedForecast({
                points,
                rates,
                wins: wins(),
                games: ranked().length,
                cap: FORECAST_CAP,
            });
            return { name, color, points, rates, forecast };
        };
        return [
            read(duo.ranks().me, "Moi", ME_COLOR),
            read(
                duo.ranks().partner,
                setup().partner.name.split("#")[0],
                PARTNER_COLOR,
            ),
        ].filter((o): o is Outlook => o !== undefined);
    });
    const pace = () => gamesPerWeek(ranked(), duo.now(), setup().since);

    return (
        <Section
            anchor="duo-forecast"
            title="Prévision Master"
            aside={
                <span class="text-neutral-400 text-[13px]">
                    au winrate de {percent(winrate())}
                </span>
            }
        >
            <Show
                when={outlooks().length}
                fallback={
                    <div class="flex h-40 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-neutral-700 text-center text-neutral-400">
                        <span class="font-header text-neutral-300 text-[15px] font-semibold">
                            La prévision arrive
                        </span>
                        Elle part du rang relevé au prochain retour au menu.
                    </div>
                }
            >
                <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <For each={outlooks()}>
                        {(outlook) => (
                            <OutlookCard
                                outlook={outlook}
                                winrate={winrate()}
                                pace={pace()}
                                sessionGames={setup().rules.maxGames}
                            />
                        )}
                    </For>
                </div>
                <div class="grid grid-cols-1 gap-6 2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                    <ForecastChart outlooks={outlooks()} />
                    <Scenarios outlooks={outlooks()} winrate={winrate()} />
                </div>
            </Show>
            <p class="text-neutral-400 text-[12px]">
                600 suites de parties simulées au winrate du duo ({wins()}{" "}
                victoires sur {ranked().length} classées, ramené vers 50 % tant
                qu'elles sont peu nombreuses) et aux LP mesurés à chaque partie,
                d'un relevé de rang au suivant.
            </p>
        </Section>
    );
}

function OutlookCard(props: {
    outlook: Outlook;
    winrate: number;
    pace?: number;
    sessionGames: number;
}) {
    const games = () => props.outlook.forecast.games;
    const reached = () => props.outlook.points >= MASTER_POINTS;
    const inReach = () => Number.isFinite(games().median);
    const rates = () => props.outlook.rates;
    const measured = (games: number, what: string, fallback: number) =>
        games
            ? `${what} mesurées sur ${games} parties`
            : `${what} : ${fallback} LP par défaut, en attendant ${MIN_MEASURED_GAMES} parties mesurées`;

    return (
        <div
            class="flex flex-col gap-3 rounded-lg border border-neutral-800 bg-black/30 p-4"
            style={{ "border-top": `3px solid ${props.outlook.color}` }}
        >
            <div class="flex flex-wrap items-baseline justify-between gap-x-3">
                <span
                    class="font-header text-[15px] font-semibold"
                    style={{ color: props.outlook.color }}
                >
                    {props.outlook.name}
                </span>
                <span class="text-neutral-400 text-[13px]">
                    {pointsLabel(props.outlook.points)}
                    <Show when={!reached()}>
                        {" "}
                        · {count(MASTER_POINTS - props.outlook.points)} LP à
                        faire
                    </Show>
                </span>
            </div>
            <Switch>
                <Match when={reached()}>
                    <span
                        class="font-header text-[16px] font-semibold"
                        style={{ color: TIER_COLORS.MASTER }}
                    >
                        Master atteint
                    </span>
                </Match>
                <Match when={inReach()}>
                    <div class="flex items-baseline gap-3">
                        <span class="font-header leading-none text-[22px] font-semibold tabular-nums">
                            ≈ {count(games().median)}
                        </span>
                        <span class="font-header text-neutral-300 text-[15px] font-semibold">
                            parties
                        </span>
                    </div>
                    <span class="text-neutral-300 text-[13px]">
                        8 fois sur 10 entre{" "}
                        <strong class="text-white">{count(games().low)}</strong>{" "}
                        et{" "}
                        <strong class="text-white">
                            {Number.isFinite(games().high)
                                ? count(games().high)
                                : `plus de ${FORECAST_CAP}`}
                        </strong>{" "}
                        parties.
                    </span>
                    <span class="text-neutral-300 text-[13px]">
                        Soit environ{" "}
                        {count(Math.ceil(games().median / props.sessionGames))}{" "}
                        sessions de {props.sessionGames}
                        <Show when={props.pace}>
                            , ou{" "}
                            {count(Math.ceil(games().median / props.pace!))}{" "}
                            semaines au rythme actuel (
                            {count(Math.round(props.pace!))} parties par
                            semaine)
                        </Show>
                        .
                    </span>
                </Match>
                <Match when={true}>
                    <span class="font-header text-neutral-300 text-[16px] font-semibold">
                        Pas en vue
                    </span>
                    <span class="text-neutral-400 text-[13px]">
                        À ce winrate et à ces LP, moins d'une simulation sur
                        deux atteint Master en {FORECAST_CAP} parties : il faut
                        plus de victoires ou plus de LP par victoire.
                    </span>
                </Match>
            </Switch>
            <div class="flex flex-wrap gap-2 text-[13px]">
                <span class="rounded-full bg-green-500/15 px-3 py-0.5 text-green-300">
                    +{Math.round(rates().gain)} LP par victoire
                </span>
                <span class="rounded-full bg-red-500/15 px-3 py-0.5 text-red-300">
                    −{Math.round(rates().loss)} LP par défaite
                </span>
                <span class="rounded-full bg-white/10 px-3 py-0.5 text-neutral-200">
                    {signedLp(lpPerGame(rates(), props.winrate))} LP par partie
                    en moyenne
                </span>
            </div>
            <span class="text-neutral-400 text-[12px]">
                {measured(
                    rates().measuredWins,
                    "Victoires",
                    DEFAULT_LP_RATES.gain,
                )}{" "}
                ·{" "}
                {measured(
                    rates().measuredLosses,
                    "Défaites",
                    DEFAULT_LP_RATES.loss,
                )}
                .
            </span>
        </div>
    );
}

function ForecastChart(props: { outlooks: Outlook[] }) {
    const chart = createMemo(() => {
        // Past the middle run's arrival, not the slowest's: a long tail
        // would squash the climb into the chart's first fifth
        const medians = props.outlooks
            .map((o) => o.forecast.games.median)
            .filter((m) => Number.isFinite(m));
        const lastGame = Math.min(
            FORECAST_CAP,
            Math.max(20, Math.ceil((Math.max(0, ...medians) || 125) * 1.6)),
        );
        const shown = (o: Outlook) =>
            o.forecast.path.filter((p) => p.game <= lastGame);
        // A win and a loss move the LP by different steps, so a level zigzags
        // from one game to the next: a moving average reads as the trend
        const series = (o: Outlook, level: "low" | "median" | "high") => {
            const path = shown(o);
            return path.map((p, i) => {
                // As many games on both sides: the first point stays the
                // rank you have now
                const reach = Math.min(3, i, path.length - 1 - i);
                const window = path.slice(i - reach, i + reach + 1);
                const sum = window.reduce((s, q) => s + q[level], 0);
                return { x: p.game, y: sum / window.length };
            });
        };
        const lows = props.outlooks.flatMap((o) => shown(o).map((p) => p.low));
        const minY = Math.max(
            0,
            Math.floor((Math.min(...lows) - 30) / 100) * 100,
        );
        const maxY = MASTER_POINTS + 50;

        const edge = (o: Outlook) => ({
            borderColor: `${o.color}99`,
            borderWidth: 1,
            borderDash: [4, 4],
            pointRadius: 0,
            backgroundColor: `${o.color}26`,
        });
        const datasets = props.outlooks.flatMap((o) => [
            {
                label: `${o.name}, 9 fois sur 10 sous`,
                data: series(o, "high"),
                ...edge(o),
                fill: "+1",
            },
            {
                label: `${o.name}, 9 fois sur 10 au-dessus`,
                data: series(o, "low"),
                ...edge(o),
            },
            {
                label: o.name,
                data: series(o, "median"),
                borderColor: o.color,
                backgroundColor: o.color,
                borderWidth: 3,
                pointRadius: 0,
            },
        ]);
        return {
            type: "line" as const,
            data: {
                datasets: [
                    ...datasets,
                    {
                        label: "Master",
                        data: [
                            { x: 0, y: MASTER_POINTS },
                            { x: lastGame, y: MASTER_POINTS },
                        ],
                        borderColor: TIER_COLORS.MASTER,
                        backgroundColor: TIER_COLORS.MASTER,
                        borderDash: [6, 6],
                        borderWidth: 2,
                        pointRadius: 0,
                    },
                ],
            },
            options: {
                animation: false as const,
                interaction: { mode: "index" as const, intersect: false },
                scales: {
                    x: {
                        type: "linear" as const,
                        min: 0,
                        max: lastGame,
                        grid: { display: false },
                        title: {
                            display: true,
                            text: "parties à partir d'aujourd'hui",
                            font: { size: 12 },
                            color: "#a3a3a3",
                        },
                        ticks: { font: { size: 12 }, maxTicksLimit: 8 },
                    },
                    y: ladderAxis(minY, maxY),
                },
                plugins: {
                    legend: {
                        labels: {
                            font: { size: 13 },
                            boxWidth: 14,
                            boxHeight: 3,
                            // The bands read from the lines, not the legend
                            filter: (item: { text: string }) =>
                                !item.text.includes("9 fois sur 10"),
                        },
                    },
                    tooltip: {
                        callbacks: {
                            title: (items: { parsed: { x: number } }[]) =>
                                `Dans ${items[0]?.parsed.x ?? 0} parties`,
                            label: (item: {
                                dataset: { label?: string };
                                parsed: { y: number };
                            }) =>
                                `${item.dataset.label} : ${pointsLabel(Math.round(item.parsed.y))}`,
                        },
                    },
                },
            },
        };
    });

    return (
        <div class="flex flex-col gap-2">
            <div class="relative h-72">
                {/* @ts-ignore Chart.js' callback types are wider than needed */}
                <Chart chart={chart()} />
            </div>
            <p class="text-neutral-400 text-[12px]">
                Le trait suit la simulation du milieu ; la bande couvre 8
                simulations sur 10.
            </p>
        </div>
    );
}

function Scenarios(props: { outlooks: Outlook[]; winrate: number }) {
    // Yours among round winrates, unless it is one of them
    const rows = () =>
        [
            props.winrate,
            ...SCENARIO_WINRATES.filter(
                (w) => Math.abs(w - props.winrate) >= 0.005,
            ),
        ].sort((a, b) => a - b);

    return (
        <div class="flex flex-col gap-2">
            <h4 class="font-header text-neutral-300 text-[13px] font-medium">
                Selon le winrate
            </h4>
            <table class="w-full text-[13px]">
                <thead>
                    <tr class="text-left text-neutral-400">
                        <th class="py-1 font-normal">Winrate</th>
                        <For each={props.outlooks}>
                            {(o) => (
                                <th
                                    class="py-1 font-normal"
                                    style={{ color: o.color }}
                                >
                                    {o.name}
                                </th>
                            )}
                        </For>
                    </tr>
                </thead>
                <tbody>
                    <For each={rows()}>
                        {(w) => (
                            <tr
                                class={cn("border-t border-neutral-800", {
                                    "bg-white/5 font-semibold":
                                        w === props.winrate,
                                })}
                            >
                                <td class="py-2">
                                    {percent(w)}
                                    <Show when={w === props.winrate}>
                                        <span class="block font-normal text-neutral-400 text-[12px]">
                                            le vôtre
                                        </span>
                                    </Show>
                                </td>
                                <For each={props.outlooks}>
                                    {(o) => (
                                        <ScenarioCell outlook={o} winrate={w} />
                                    )}
                                </For>
                            </tr>
                        )}
                    </For>
                </tbody>
            </table>
            <p class="text-neutral-400 text-[12px]">
                Le nombre moyen de parties, sans les séries : la simulation
                donne la fourchette autour.
            </p>
        </div>
    );
}

function ScenarioCell(props: { outlook: Outlook; winrate: number }) {
    const remaining = () => MASTER_POINTS - props.outlook.points;
    const games = () =>
        averageGamesTo(remaining(), props.outlook.rates, props.winrate);
    return (
        <td class="py-2">
            <Switch fallback="jamais">
                <Match when={remaining() <= 0}>atteint</Match>
                <Match when={games() !== undefined}>
                    {count(games()!)} parties
                </Match>
            </Switch>
            <span class="block font-normal text-neutral-400 text-[12px]">
                {signedLp(lpPerGame(props.outlook.rates, props.winrate))} LP par
                partie
            </span>
        </td>
    );
}

// Journal

function Journal() {
    const duo = useDuo();
    const name = useChampionName();
    const [showAll, setShowAll] = createSignal(false);
    const shown = () =>
        showAll() ? duo.games() : duo.games().slice(0, JOURNAL_PAGE);
    // Until one is opened or closed by hand, only the last game is open, and
    // the next game played takes its place
    const [opened, setOpened] = createSignal<Set<number>>();
    const isOpen = (gameId: number) =>
        opened()?.has(gameId) ?? gameId === duo.games()[0]?.gameId;
    const toggle = (gameId: number) => {
        const next = new Set(
            duo
                .games()
                .map((g) => g.gameId)
                .filter(isOpen),
        );
        if (!next.delete(gameId)) next.add(gameId);
        setOpened(next);
    };

    return (
        <Section
            anchor="duo-journal"
            title="Journal"
            aside={
                <span class="text-neutral-400 text-[13px]">
                    {duo.games().length} parties ensemble en{" "}
                    {duo.queue() === "ranked" ? "classée" : "normale"}
                </span>
            }
        >
            <Show
                when={duo.games().length}
                fallback={
                    <p class="text-neutral-400">
                        Aucune partie ensemble depuis le début du suivi. Elles
                        arrivent toutes seules après chaque partie.
                    </p>
                }
            >
                <div class="flex flex-col gap-2">
                    <For each={shown()}>
                        {(game) => (
                            <JournalRow
                                game={game}
                                name={name}
                                open={isOpen(game.gameId)}
                                onToggle={() => toggle(game.gameId)}
                            />
                        )}
                    </For>
                </div>
                <Show when={duo.games().length > JOURNAL_PAGE}>
                    <button
                        type="button"
                        class="self-center text-neutral-400 hover:text-neutral-200 text-[13px]"
                        onClick={() => setShowAll(!showAll())}
                    >
                        {showAll()
                            ? "Moins"
                            : `Tout afficher (${duo.games().length})`}
                    </button>
                </Show>
            </Show>
        </Section>
    );
}

function JournalRow(props: {
    game: DuoGame;
    name: (key: string) => string;
    open: boolean;
    onToggle: () => void;
}) {
    const duo = useDuo();
    const note = () => duo.notes()[props.game.gameId] ?? {};
    const kda = (line: DuoGame["me"]) =>
        `${line.kills} / ${line.deaths} / ${line.assists}`;
    const { isDesktop } = useMedia();
    const { setCurrentDraftView } = useDraftView();
    const open = () => props.open;

    return (
        <div
            class={cn(
                "flex flex-col rounded-lg border-l-4 bg-black/30",
                props.game.win ? "border-green-500" : "border-red-500",
            )}
        >
            <div class="grid grid-cols-1 gap-3 p-3 lg:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)] lg:items-center">
                <div class="flex flex-col">
                    <span
                        class={cn(
                            "font-header text-[15px] font-semibold",
                            props.game.win ? "text-green-400" : "text-red-400",
                        )}
                    >
                        {props.game.win ? "Victoire" : "Défaite"}
                    </span>
                    <span class="text-neutral-400 text-[13px]">
                        {formatMoment(props.game.playedAt)} ·{" "}
                        {Math.round(props.game.duration / 60)} min
                    </span>
                </div>
                <For each={[props.game.me, props.game.partner]}>
                    {(line, i) => (
                        <div class="flex items-center gap-3">
                            <Icon
                                championKey={line.championKey}
                                size={44}
                                class={cn(
                                    "rounded-md ring-2",
                                    i() === 0 ? ME_RING : PARTNER_RING,
                                )}
                            />
                            <div class="flex min-w-0 flex-col">
                                <span class="truncate">
                                    {props.name(line.championKey)}
                                </span>
                                <span class="tabular-nums text-neutral-400 text-[13px]">
                                    {kda(line)}
                                    <Show
                                        when={
                                            duo.analyses()[props.game.gameId]?.[
                                                i() === 0 ? "me" : "partner"
                                            ].score
                                        }
                                    >
                                        {(score) => (
                                            <>
                                                {" · "}
                                                <ScoreBadge
                                                    score={score()}
                                                    win={props.game.win}
                                                />
                                            </>
                                        )}
                                    </Show>
                                </span>
                            </div>
                        </div>
                    )}
                </For>
                {/* Tagged when the game is open: closed, only what was noted */}
                <Show
                    when={open()}
                    fallback={
                        <div class="flex min-w-0 items-center gap-2 text-[13px]">
                            <Show when={note().cause}>
                                <span
                                    class={cn(
                                        "shrink-0 rounded-full px-2 py-0.5 text-[12px]",
                                        props.game.win
                                            ? "bg-green-500/20 text-green-200"
                                            : "bg-red-500/20 text-red-200",
                                    )}
                                >
                                    {note().cause}
                                </span>
                            </Show>
                            <span class="truncate text-neutral-400">
                                {note().note}
                            </span>
                        </div>
                    }
                >
                    <div class="flex flex-col gap-2">
                        <div class="flex flex-wrap gap-1">
                            <For each={CAUSES}>
                                {(cause) => (
                                    <button
                                        type="button"
                                        aria-pressed={note().cause === cause}
                                        onClick={() =>
                                            duo.setNote(props.game.gameId, {
                                                cause:
                                                    note().cause === cause
                                                        ? undefined
                                                        : (cause as Cause),
                                            })
                                        }
                                        class={cn(
                                            "rounded-full border px-2 py-0.5 transition text-[12px]",
                                            note().cause === cause
                                                ? props.game.win
                                                    ? "border-green-400 bg-green-500/25 text-green-200"
                                                    : "border-red-400 bg-red-500/25 text-red-200"
                                                : "border-neutral-700 text-neutral-400 hover:text-neutral-200",
                                        )}
                                    >
                                        {cause}
                                    </button>
                                )}
                            </For>
                        </div>
                        <TextInput
                            label="Note de la partie"
                            placeholder="À retenir…"
                            value={note().note ?? ""}
                            onSave={(text) =>
                                duo.setNote(props.game.gameId, { note: text })
                            }
                            class="w-full rounded-md border border-neutral-800 bg-black/40 px-2 py-1 placeholder:text-neutral-400 focus:border-neutral-500 focus:outline-none text-[13px]"
                        />
                    </div>
                </Show>
            </div>
            <button
                type="button"
                aria-expanded={open()}
                class="flex items-center gap-4 border-t border-neutral-800 px-3 py-2 text-left transition hover:bg-white/5"
                onClick={() => props.onToggle()}
            >
                <span class="min-w-0 flex-1">
                    <Show
                        when={!open() && duo.analyses()[props.game.gameId]}
                        fallback={
                            <span class="text-neutral-400 text-[13px]">
                                {!open() &&
                                    (isDesktop
                                        ? "Pas encore lue : ouvre l'analyse pour la lire depuis le client."
                                        : "Pas encore lue : l'analyse se lit depuis l'app sur ton PC.")}
                            </span>
                        }
                    >
                        <GameHeadline game={props.game} />
                    </Show>
                    <Show when={reviewNotes(props.game.gameId).length}>
                        {(count) => (
                            <span class="ml-2 text-[12px] text-amber-300">
                                {count()} note{count() > 1 ? "s" : ""} de review
                            </span>
                        )}
                    </Show>
                </span>
                <span
                    class={cn(
                        "flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-1 transition text-[12px]",
                        open()
                            ? "border-neutral-500 bg-white/10 text-white"
                            : "border-neutral-600 text-neutral-200",
                    )}
                >
                    {open() ? "Masquer l'analyse" : "Voir l'analyse"}
                    <svg
                        viewBox="0 0 20 20"
                        fill="currentColor"
                        class={cn("h-3.5 w-3.5 transition", {
                            "rotate-180": open(),
                        })}
                        aria-hidden="true"
                    >
                        <path d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z" />
                    </svg>
                </span>
            </button>
            <Show when={open()}>
                <div class="border-t border-neutral-800 p-4">
                    <Show when={isDesktop}>
                        <button
                            type="button"
                            class="mb-3 rounded-md border border-sky-700 bg-sky-500/10 px-3 py-1.5 text-[13px] text-sky-100 transition hover:bg-sky-500/20"
                            onClick={() => {
                                setReviewGameId(props.game.gameId);
                                setCurrentDraftView({ type: "review" });
                            }}
                        >
                            Ouvrir la Review : vidéo, frise, carte et notes
                        </button>
                    </Show>
                    <GameAnalysis game={props.game} />
                </div>
            </Show>
        </div>
    );
}

// Weeks

function Weeks() {
    const duo = useDuo();
    const weeks = createMemo(() =>
        weeklySummaries(duo.games(), (id) => duo.notes()[id]?.cause),
    );
    const thisWeek = () => weekStart(duo.now());
    const maxGames = () => Math.max(1, ...weeks().map((w) => w.games));

    return (
        <Section anchor="duo-weeks" title="Semaines">
            <Show
                when={weeks().length}
                fallback={
                    <p class="text-neutral-400">
                        Le bilan de chaque semaine s'affiche ici : parties,
                        victoires et première cause de défaite.
                    </p>
                }
            >
                <div class="flex flex-col gap-4">
                    <For each={weeks()}>
                        {(week) => (
                            <div
                                class={cn("flex flex-col gap-2", {
                                    "rounded-lg bg-white/5 p-3 -mx-3":
                                        week.start === thisWeek(),
                                })}
                            >
                                <div class="flex items-baseline justify-between gap-3">
                                    <span>
                                        {week.start === thisWeek()
                                            ? "Cette semaine"
                                            : formatWeek(week.start)}
                                    </span>
                                    <span class="text-neutral-400 text-[13px]">
                                        {week.wins} V · {week.games - week.wins}{" "}
                                        D · {percent(week.wins / week.games)}
                                    </span>
                                </div>
                                <div
                                    class="flex h-4 overflow-hidden rounded-full bg-neutral-800"
                                    style={{
                                        width: width(week.games / maxGames()),
                                    }}
                                >
                                    <div
                                        class="bg-green-500"
                                        style={{
                                            width: width(
                                                week.wins / week.games,
                                            ),
                                        }}
                                    />
                                    <div class="flex-1 bg-red-500" />
                                </div>
                                <div class="flex flex-wrap items-center gap-2 text-[13px]">
                                    <Show
                                        when={week.lossCauses[0]}
                                        fallback={
                                            <span class="text-neutral-400">
                                                {week.wins === week.games
                                                    ? "Aucune défaite"
                                                    : "Défaites sans cause notée"}
                                            </span>
                                        }
                                    >
                                        {(top) => (
                                            <span class="rounded-full bg-red-500/20 px-2 py-0.5 text-red-200">
                                                Défaites : {top()[0]} ×{" "}
                                                {top()[1]}
                                            </span>
                                        )}
                                    </Show>
                                    <Show
                                        when={week.start === thisWeek()}
                                        fallback={
                                            <Show
                                                when={duo.themes()[week.start]}
                                            >
                                                {(theme) => (
                                                    <span class="text-neutral-400">
                                                        Thème : {theme()}
                                                    </span>
                                                )}
                                            </Show>
                                        }
                                    >
                                        <TextInput
                                            label="Thème de la semaine"
                                            placeholder="Thème à travailler…"
                                            value={
                                                duo.themes()[week.start] ?? ""
                                            }
                                            onSave={(theme) =>
                                                duo.setTheme(week.start, theme)
                                            }
                                            class="min-w-40 flex-1 rounded-md border border-neutral-800 bg-black/40 px-2 py-1 placeholder:text-neutral-400 focus:border-neutral-500 focus:outline-none"
                                        />
                                    </Show>
                                </div>
                            </div>
                        )}
                    </For>
                </div>
            </Show>
        </Section>
    );
}

// Pairs you played

function PlayedPairs() {
    const duo = useDuo();
    const data = usePoolData();
    const name = useChampionName();
    const pairs = createMemo(() => playedPairs(duo.games()).slice(0, 8));

    return (
        <Section title="Vos duos de champions">
            <Show
                when={pairs().length}
                fallback={
                    <p class="text-neutral-400">
                        Vos paires de champions s'affichent ici, avec ce
                        qu'elles donnent selon les stats du patch.
                    </p>
                }
            >
                <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <For each={pairs()}>
                        {(pair) => {
                            const outlook = () => {
                                const d = data();
                                const setup = duo.setup()!;
                                return d
                                    ? pairOutlook(
                                          d,
                                          pair.mine,
                                          setup.myRole,
                                          pair.theirs,
                                          setup.partnerRole,
                                      )
                                    : undefined;
                            };
                            return (
                                <div class="flex items-center gap-3 rounded-lg bg-black/30 p-3">
                                    <PairIcons
                                        mine={pair.mine}
                                        theirs={pair.theirs}
                                    />
                                    <div class="flex min-w-0 flex-1 flex-col gap-1">
                                        <span class="truncate text-[13px]">
                                            {name(pair.mine)} +{" "}
                                            {name(pair.theirs)}
                                        </span>
                                        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                                            <span
                                                class={cn("font-semibold", {
                                                    "text-green-400":
                                                        pair.wins / pair.games >
                                                        0.5,
                                                    "text-red-400":
                                                        pair.wins / pair.games <
                                                        0.5,
                                                })}
                                            >
                                                {pair.wins} V –{" "}
                                                {pair.games - pair.wins} D
                                            </span>
                                            <Show when={outlook()}>
                                                {(o) => (
                                                    <>
                                                        <span
                                                            class="text-neutral-400 text-[12px]"
                                                            title="Ce qu'une équipe avec les deux gagne contre une équipe moyenne, selon le patch"
                                                        >
                                                            attendu{" "}
                                                            {percent(
                                                                o().winrate,
                                                                1,
                                                            )}
                                                        </span>
                                                        <Show
                                                            when={o().synergy}
                                                        >
                                                            {(s) => (
                                                                <SynergyBadge
                                                                    synergy={s()}
                                                                />
                                                            )}
                                                        </Show>
                                                    </>
                                                )}
                                            </Show>
                                        </div>
                                    </div>
                                </div>
                            );
                        }}
                    </For>
                </div>
            </Show>
        </Section>
    );
}

// Pools from the dataset

function Pools() {
    const duo = useDuo();
    const { dataset } = useDataset();
    const data = usePoolData();
    const name = useChampionName();
    const myRole = () => duo.setup()?.myRole ?? Role.Bottom;
    const partnerRole = () => duo.setup()?.partnerRole ?? Role.Jungle;

    const mine = createMemo(() =>
        data() ? bestInRole(data()!, myRole(), 0.02, 6) : [],
    );
    const theirs = createMemo(() =>
        data() ? bestInRole(data()!, partnerRole(), 0.015, 6) : [],
    );

    return (
        <Section
            anchor="duo-pools"
            title="Pools du patch"
            aside={
                <span class="text-neutral-400 text-[13px]">
                    Patch {dataset()?.version.split(".").slice(0, 2).join(".")}
                </span>
            }
        >
            <div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <PoolColumn
                    title={`Meilleurs ${displayNameByRole[myRole()]}`}
                    role={myRole()}
                    champions={mine()}
                    color={ME_COLOR}
                    name={name}
                />
                <PoolColumn
                    title={`Meilleurs ${displayNameByRole[partnerRole()]}`}
                    role={partnerRole()}
                    champions={theirs()}
                    color={PARTNER_COLOR}
                    name={name}
                />
            </div>
            <p class="text-neutral-400 text-[12px]">
                Winrates du patch pondérés comme dans Draft Analysis : un
                champion sur peu de parties reste près de son winrate des 30
                derniers jours. Un pick rare ne garde qu'une part de son avance
                (la moitié à 2 % de pickrate) : son winrate est surtout celui de
                ses spécialistes. À droite, le pickrate au poste.
            </p>
        </Section>
    );
}

function PoolColumn(props: {
    title: string;
    role: Role;
    champions: ChampionStrength[];
    color: string;
    name: (key: string) => string;
}) {
    // Bars run from 46 % to the best, so the differences show
    const floor = 0.46;
    const top = () => Math.max(0.53, ...props.champions.map((c) => c.winrate));

    return (
        <div class="flex flex-col gap-2">
            <div class="flex items-center gap-2">
                <RoleIcon role={props.role} class="h-5" />
                <h4 class="font-semibold text-neutral-400 text-[13px]">
                    {props.title}
                </h4>
            </div>
            <For each={props.champions}>
                {(c) => (
                    <div class="flex items-center gap-3">
                        <Icon championKey={c.championKey} size={36} />
                        <span class="w-24 shrink-0 truncate text-[13px]">
                            {props.name(c.championKey)}
                        </span>
                        <div
                            class="relative h-6 min-w-16 flex-1 overflow-hidden rounded bg-neutral-800/60"
                            title={`${percent(c.winrate, 1)} attendus (± ${points(1.96 * c.error)}) sur ${count(c.games)} parties ce patch, ${percent(c.wins / c.games, 1)} bruts`}
                        >
                            <div
                                class="absolute inset-y-0 left-0 rounded"
                                style={{
                                    width: width(
                                        (c.winrate - floor) / (top() - floor),
                                    ),
                                    background: `${props.color}99`,
                                }}
                            />
                            <span class="absolute inset-y-0 left-2 flex items-center whitespace-nowrap font-semibold text-[13px] tabular-nums">
                                {percent(c.winrate, 1)}
                            </span>
                        </div>
                        <span class="w-14 text-right text-neutral-400 text-[12px]">
                            {percent(c.pickrate, 1)}
                        </span>
                    </div>
                )}
            </For>
        </div>
    );
}

// The game plan

const GANK_SCALE = { from: 90, to: 300 };
const GANK_WINDOWS = [
    { label: "Si son clear est rapide", from: 115, to: 145 },
    { label: "Le plus souvent", from: 160, to: 190, main: true },
    { label: "Deuxième passage", from: 250, to: 250 },
];
const clock = (s: number) =>
    `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const at = (s: number) =>
    width((s - GANK_SCALE.from) / (GANK_SCALE.to - GANK_SCALE.from));

// The same plan, told to whichever of the two reads it
const ADC_RULES = [
    "Avant chaque fenêtre, garde la vague de notre côté ou au milieu, jamais sous leur tour.",
    "Ton jungler annonce son arrivée en vocal : « bot dans 20 s ».",
    "Un kill en bot se convertit tout de suite : plaques ou dragon.",
    "Lane perdue : il joue l'autre côté, toi tu farmes et attends tes objets.",
];
const JUNGLER_RULES = [
    "Avant chaque fenêtre, demande à ton ADC de garder la vague de votre côté ou au milieu.",
    "Annonce ton arrivée en vocal : « bot dans 20 s ».",
    "Un kill en bot se convertit tout de suite : plaques ou dragon.",
    "Lane bot perdue : joue l'autre côté, ton ADC farme et attend ses objets.",
];

function GamePlan() {
    const duo = useDuo();
    const jungler = () => duo.setup()?.myRole === Role.Jungle;
    const ticks = Array.from({ length: 8 }, (_, i) => GANK_SCALE.from + i * 30);

    return (
        <div class="grid grid-cols-1 gap-8 2xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <Section
                anchor="duo-plan"
                title={jungler() ? "Quand venir bot" : "Fenêtres de gank bot"}
            >
                <div class="flex flex-col gap-3">
                    <div class="relative ml-44 h-5 text-neutral-400 text-[12px]">
                        <For each={ticks}>
                            {(t) => (
                                <span
                                    class="absolute -translate-x-1/2"
                                    style={{ left: at(t) }}
                                >
                                    {clock(t)}
                                </span>
                            )}
                        </For>
                    </div>
                    <For each={GANK_WINDOWS}>
                        {(w) => (
                            <div class="flex items-center">
                                <span
                                    class={cn("w-44 shrink-0 text-[13px]", {
                                        "font-semibold text-white": w.main,
                                        "text-neutral-400": !w.main,
                                    })}
                                >
                                    {jungler() && w.label.startsWith("Si son")
                                        ? w.label.replace("Si son", "Si ton")
                                        : w.label}
                                </span>
                                <div class="relative h-8 flex-1 border-l border-neutral-800">
                                    <For each={ticks}>
                                        {(t) => (
                                            <div
                                                class="absolute inset-y-0 w-px bg-neutral-800"
                                                style={{ left: at(t) }}
                                            />
                                        )}
                                    </For>
                                    <Show
                                        when={w.to > w.from}
                                        fallback={
                                            <div
                                                class="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-neutral-400"
                                                style={{ left: at(w.from) }}
                                            />
                                        }
                                    >
                                        <div
                                            class={cn(
                                                "absolute inset-y-1 rounded-full",
                                                w.main
                                                    ? "bg-ink"
                                                    : "bg-neutral-600",
                                            )}
                                            style={{
                                                left: at(w.from),
                                                width: width(
                                                    (w.to - w.from) /
                                                        (GANK_SCALE.to -
                                                            GANK_SCALE.from),
                                                ),
                                            }}
                                        />
                                    </Show>
                                    <span
                                        class={cn(
                                            "absolute top-1/2 ml-4 -translate-y-1/2 whitespace-nowrap text-[12px]",
                                            w.main
                                                ? "font-semibold text-white"
                                                : "text-neutral-400",
                                        )}
                                        style={{ left: at(w.to) }}
                                    >
                                        {w.to > w.from
                                            ? `${clock(w.from)} – ${clock(w.to)}`
                                            : `vers ${clock(w.from)}`}
                                    </span>
                                </div>
                            </div>
                        )}
                    </For>
                </div>
                <ol class="flex list-decimal flex-col gap-1 pl-5 text-neutral-300">
                    <For each={jungler() ? JUNGLER_RULES : ADC_RULES}>
                        {(rule) => <li>{rule}</li>}
                    </For>
                </ol>
                <p class="text-neutral-400 text-[12px]">
                    Repères tirés des guides ADC de DraftGap : ce sont des
                    conseils de coach, pas des mesures.
                </p>
            </Section>

            <Show when={duo.setup()}>
                <RulesEditor />
            </Show>
        </div>
    );
}

function RulesEditor() {
    const duo = useDuo();
    const rules = () => duo.setup()!.rules;
    const set = (key: keyof SessionRules, value: number) =>
        duo.setRules({ ...rules(), [key]: Math.max(1, value) });

    const rows: { key: keyof SessionRules; label: string; unit: string }[] = [
        { key: "pauseAfter", label: "Pause après", unit: "défaites de suite" },
        { key: "pauseMinutes", label: "Durée de la pause", unit: "minutes" },
        { key: "stopAfter", label: "Stop après", unit: "défaites de suite" },
        { key: "maxGames", label: "Au plus", unit: "parties par session" },
    ];

    return (
        <Section title="Règles de session">
            <div class="flex flex-col gap-3">
                <For each={rows}>
                    {(row) => (
                        <div class="flex items-center gap-3">
                            <span class="w-40 text-neutral-300">
                                {row.label}
                            </span>
                            <div class="flex items-center overflow-hidden rounded-md border border-neutral-700">
                                <button
                                    type="button"
                                    aria-label={`${row.label} : moins`}
                                    class="px-3 py-1 hover:bg-white/10"
                                    onClick={() =>
                                        set(row.key, rules()[row.key] - 1)
                                    }
                                >
                                    −
                                </button>
                                <span class="w-10 text-center font-header text-[15px]">
                                    {rules()[row.key]}
                                </span>
                                <button
                                    type="button"
                                    aria-label={`${row.label} : plus`}
                                    class="px-3 py-1 hover:bg-white/10"
                                    onClick={() =>
                                        set(row.key, rules()[row.key] + 1)
                                    }
                                >
                                    +
                                </button>
                            </div>
                            <span class="text-neutral-400 text-[13px]">
                                {row.unit}
                            </span>
                        </div>
                    )}
                </For>
            </div>
            <p class="text-neutral-400 text-[13px]">
                Une session s'arrête après 3 heures sans partie. Si l'un des
                deux veut s'arrêter, on s'arrête, sans discuter.
            </p>
            <Switch>
                <Match when={duo.lastSync()}>
                    <p class="text-neutral-400 text-[12px]">
                        Dernière lecture du client à{" "}
                        {formatClock(duo.lastSync()!)}.
                    </p>
                </Match>
            </Switch>
        </Section>
    );
}
