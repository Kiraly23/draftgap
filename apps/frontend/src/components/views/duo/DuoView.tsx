import {
    createMemo,
    createSignal,
    For,
    JSXElement,
    Match,
    Show,
    Switch,
} from "solid-js";
import { Role, displayNameByRole } from "@draftgap/core/src/models/Role";
import {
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
    bestPairs,
    forecastClimb,
    gamesPerWeek,
    ladderPoints,
    lpPerGame,
    lpRates,
    pairSynergy,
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
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { LoadingIcon } from "../../icons/LoadingIcon";
import { Chart } from "../../common/Chart";
import { useChampionName } from "../focus/FocusGameSection";
import { formatMoment } from "../nuzlocke/format";
import { cn } from "../../../utils/style";
import { DuoSetup } from "./DuoSetup";
import {
    ME_COLOR,
    PARTNER_COLOR,
    TIER_COLORS,
    count,
    formatClock,
    formatWeek,
    percent,
    signedLp,
    signedPoints,
    width,
} from "./format";

/** Below that, a pair's synergy in the dataset is noise. */
const MIN_PAIR_GAMES = 1000;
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
                <Hero onEdit={() => setEditing(true)} />
                <div class="grid grid-cols-1 gap-8 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <SessionPanel />
                    <LpChart />
                </div>
                <Forecast />
                <Journal />
                <div class="grid grid-cols-1 gap-8 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <Weeks />
                    <PlayedPairs />
                </div>
            </Show>
            <Pools />
            <GamePlan />
        </div>
    );
}

function Section(props: {
    title: string;
    aside?: JSXElement;
    class?: string;
    children: JSXElement;
}) {
    return (
        <section
            class={cn(
                "flex flex-col gap-4 rounded-xl border border-neutral-800 bg-[#151515] p-5",
                props.class,
            )}
        >
            <div class="flex items-baseline justify-between gap-4">
                <h3 class="font-header text-2xl uppercase">{props.title}</h3>
                {props.aside}
            </div>
            {props.children}
        </section>
    );
}

/** A champion's icon, or nothing for one the dataset does not know yet. */
function Icon(props: { championKey?: string; size: number; class?: string }) {
    const { dataset } = useDataset();
    return (
        <Show
            when={
                props.championKey && dataset()?.championData[props.championKey]
            }
            fallback={
                <div
                    class={cn("rounded-sm bg-neutral-800", props.class)}
                    style={{
                        width: `${props.size}px`,
                        height: `${props.size}px`,
                    }}
                />
            }
        >
            <ChampionIcon
                championKey={props.championKey!}
                size={props.size}
                class={props.class}
            />
        </Show>
    );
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
    const { dataset } = useDataset();
    const setup = () => duo.setup()!;

    const fallbackChampion = (role: Role) => {
        const data = dataset();
        return data
            ? bestInRole(data, role, 0.03, 1)[0]?.championKey
            : undefined;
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
        <header class="relative overflow-hidden rounded-xl border border-neutral-800 bg-black">
            <div class="absolute inset-0 grid grid-cols-2">
                <Splash championKey={myChampion()} side="left" />
                <Splash championKey={partnerChampion()} side="right" />
            </div>
            <div class="absolute inset-0 bg-gradient-to-t from-black via-black/60 to-black/20" />
            <div class="absolute inset-y-0 left-1/2 w-px bg-gradient-to-b from-transparent via-white/30 to-transparent" />

            <div class="relative flex flex-col gap-6 p-6 pt-5">
                <div class="flex items-center justify-between gap-4">
                    <span class="font-header text-lg uppercase tracking-[0.2em] text-neutral-300">
                        Rush Master
                    </span>
                    <div class="flex items-center gap-3 text-sm text-neutral-300">
                        <Show when={duo.syncing()}>
                            <LoadingIcon class="h-4 w-4 animate-spin" />
                        </Show>
                        <Show when={duo.syncError()}>
                            <span class="text-red-400">{duo.syncError()}</span>
                        </Show>
                        <button
                            type="button"
                            class="rounded-md border border-white/20 bg-black/40 px-3 py-1 uppercase hover:bg-white/10"
                            onClick={() => void duo.sync()}
                        >
                            Actualiser
                        </button>
                        <button
                            type="button"
                            class="rounded-md border border-white/20 bg-black/40 px-3 py-1 uppercase hover:bg-white/10"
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
                        <span class="font-header text-5xl leading-none">
                            <span class="text-green-400">{wins()}</span>
                            <span class="text-neutral-500"> – </span>
                            <span class="text-red-400">{losses()}</span>
                        </span>
                        <span class="text-sm uppercase tracking-wide text-neutral-300">
                            <Show
                                when={duo.games().length}
                                fallback="aucune partie ensemble"
                            >
                                {percent(wins() / duo.games().length)} en duo
                            </Show>
                        </span>
                        <Show when={streak() && streak()!.count >= 2}>
                            <span
                                class={cn(
                                    "rounded-full px-3 py-0.5 text-xs font-semibold uppercase",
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
                    class="truncate font-header text-2xl uppercase"
                    style={{ color: props.color }}
                >
                    {props.name}
                </span>
            </div>
            <Show
                when={current()}
                fallback={
                    <span class="font-header text-3xl uppercase text-neutral-400">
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
        <span class="font-header text-4xl uppercase leading-none drop-shadow-lg sm:text-5xl">
            <span style={{ color: TIER_COLORS[props.rank.tier] }}>
                {TIER_NAMES[props.rank.tier]}
            </span>
            <Show when={props.rank.division}>
                <span> {props.rank.division}</span>
            </Show>
            <span class="ml-3 text-2xl text-neutral-200">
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
                        background: `linear-gradient(90deg, ${props.color}88, ${props.color})`,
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
                    "flex justify-between gap-3 text-sm text-neutral-300",
                    { "flex-row-reverse": props.align === "right" },
                )}
            >
                <span>
                    <Show
                        when={now() < MASTER_POINTS}
                        fallback={
                            <span class="font-semibold text-[#c06be6]">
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

function SessionPanel() {
    const duo = useDuo();
    const rules = () => duo.setup()!.rules;
    const session = () => duo.session();
    const wins = () => session().filter((g) => g.win).length;
    const lossStreak = () => {
        const streak = streakOf(session());
        return streak && !streak.win ? streak.count : 0;
    };

    const look = () => {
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

    return (
        <Section title="Session">
            <div class="flex items-center gap-5">
                <div class="relative flex h-20 w-20 shrink-0 items-center justify-center">
                    <div
                        class="absolute inset-0 rounded-full opacity-25 blur-md"
                        style={{ background: look().color }}
                    />
                    <div
                        class="relative h-14 w-14 rounded-full border-4 border-black/40"
                        style={{
                            background: look().color,
                            "box-shadow": `0 0 24px ${look().color}`,
                        }}
                    />
                </div>
                <div class="flex flex-col gap-1">
                    <span
                        class="font-header text-3xl uppercase leading-none"
                        style={{ color: look().color }}
                    >
                        {look().title}
                    </span>
                    <span class="text-neutral-300">{look().text}</span>
                </div>
            </div>

            <div class="flex flex-col gap-2">
                <div class="flex items-center justify-between text-sm uppercase text-neutral-400">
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
                                class={cn(
                                    "flex h-16 flex-1 items-center justify-center rounded-lg border-2",
                                    !game
                                        ? "border-dashed border-neutral-700"
                                        : game.win
                                          ? "border-green-500 bg-green-500/15"
                                          : "border-red-500 bg-red-500/15",
                                )}
                            >
                                <Show when={game}>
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
                        <span class="font-header text-xl uppercase text-neutral-300">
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
    const wins = () => duo.games().filter((g) => g.win).length;
    const winrate = () => plannedWinrate(wins(), duo.games().length);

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
            const forecast = forecastClimb({
                points,
                rates,
                wins: wins(),
                games: duo.games().length,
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
    const pace = () => gamesPerWeek(duo.games(), duo.now(), setup().since);

    return (
        <Section
            title="Prévision Master"
            aside={
                <span class="text-sm text-neutral-400">
                    au winrate de {percent(winrate())}
                </span>
            }
        >
            <p class="text-sm text-neutral-400">
                600 suites de parties simulées au winrate du duo ({wins()}{" "}
                victoires sur {duo.games().length} parties, ramené vers 50 %
                tant qu'elles sont peu nombreuses) et aux LP mesurés à chaque
                partie, d'un relevé de rang au suivant.
            </p>
            <Show
                when={outlooks().length}
                fallback={
                    <div class="flex h-40 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-neutral-700 text-center text-neutral-400">
                        <span class="font-header text-xl uppercase text-neutral-300">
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
                    class="font-header text-xl uppercase"
                    style={{ color: props.outlook.color }}
                >
                    {props.outlook.name}
                </span>
                <span class="text-sm text-neutral-400">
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
                        class="font-header text-4xl uppercase"
                        style={{ color: TIER_COLORS.MASTER }}
                    >
                        Master atteint
                    </span>
                </Match>
                <Match when={inReach()}>
                    <div class="flex items-baseline gap-3">
                        <span class="font-header text-5xl leading-none">
                            ≈ {count(games().median)}
                        </span>
                        <span class="font-header text-xl uppercase text-neutral-300">
                            parties
                        </span>
                    </div>
                    <span class="text-sm text-neutral-300">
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
                    <span class="text-sm text-neutral-300">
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
                    <span class="font-header text-3xl uppercase text-neutral-300">
                        Pas en vue
                    </span>
                    <span class="text-sm text-neutral-400">
                        À ce winrate et à ces LP, moins d'une simulation sur
                        deux atteint Master en {FORECAST_CAP} parties : il faut
                        plus de victoires ou plus de LP par victoire.
                    </span>
                </Match>
            </Switch>
            <div class="flex flex-wrap gap-2 text-sm">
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
            <span class="text-xs text-neutral-500">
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
                const window = path.slice(Math.max(0, i - 3), i + 4);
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
            <p class="text-xs text-neutral-500">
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
            <h4 class="font-header text-lg uppercase text-neutral-300">
                Selon le winrate
            </h4>
            <table class="w-full text-sm">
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
                                        <span class="block text-xs font-normal text-neutral-400">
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
            <p class="text-xs text-neutral-500">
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
            <span class="block text-xs font-normal text-neutral-500">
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

    return (
        <Section
            title="Journal"
            aside={
                <span class="text-sm text-neutral-400">
                    {duo.games().length} parties ensemble en classée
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
                        {(game) => <JournalRow game={game} name={name} />}
                    </For>
                </div>
                <Show when={duo.games().length > JOURNAL_PAGE}>
                    <button
                        type="button"
                        class="self-center text-sm uppercase text-neutral-400 hover:text-neutral-200"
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

function JournalRow(props: { game: DuoGame; name: (key: string) => string }) {
    const duo = useDuo();
    const note = () => duo.notes()[props.game.gameId] ?? {};
    const kda = (line: DuoGame["me"]) =>
        `${line.kills} / ${line.deaths} / ${line.assists}`;

    return (
        <div
            class={cn(
                "grid grid-cols-1 gap-3 rounded-lg border-l-4 bg-black/30 p-3 lg:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)] lg:items-center",
                props.game.win ? "border-green-500" : "border-red-500",
            )}
        >
            <div class="flex flex-col">
                <span
                    class={cn(
                        "font-header text-xl uppercase",
                        props.game.win ? "text-green-400" : "text-red-400",
                    )}
                >
                    {props.game.win ? "Victoire" : "Défaite"}
                </span>
                <span class="text-sm text-neutral-400">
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
                            class={cn("rounded-md ring-2", {
                                "ring-[#d6b598]": i() === 0,
                                "ring-[#60a5fa]": i() === 1,
                            })}
                        />
                        <div class="flex min-w-0 flex-col">
                            <span class="truncate uppercase">
                                {props.name(line.championKey)}
                            </span>
                            <span class="text-sm text-neutral-400">
                                {kda(line)}
                            </span>
                        </div>
                    </div>
                )}
            </For>
            <div class="flex flex-col gap-2">
                <div class="flex flex-wrap gap-1">
                    <For each={CAUSES}>
                        {(cause) => (
                            <button
                                type="button"
                                onClick={() =>
                                    duo.setNote(props.game.gameId, {
                                        cause:
                                            note().cause === cause
                                                ? undefined
                                                : (cause as Cause),
                                    })
                                }
                                class={cn(
                                    "rounded-full border px-2 py-0.5 text-xs transition",
                                    note().cause === cause
                                        ? props.game.win
                                            ? "border-green-400 bg-green-500/25 text-green-200"
                                            : "border-red-400 bg-red-500/25 text-red-200"
                                        : "border-neutral-700 text-neutral-500 hover:text-neutral-300",
                                )}
                            >
                                {cause}
                            </button>
                        )}
                    </For>
                </div>
                <input
                    type="text"
                    placeholder="À retenir…"
                    value={note().note ?? ""}
                    onChange={(e) =>
                        duo.setNote(props.game.gameId, {
                            note: e.currentTarget.value,
                        })
                    }
                    class="w-full rounded-md border border-neutral-800 bg-black/40 px-2 py-1 text-sm placeholder:text-neutral-600 focus:border-neutral-500 focus:outline-none"
                />
            </div>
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
        <Section title="Semaines">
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
                                    <span class="uppercase">
                                        {week.start === thisWeek()
                                            ? "Cette semaine"
                                            : formatWeek(week.start)}
                                    </span>
                                    <span class="text-sm text-neutral-400">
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
                                <div class="flex flex-wrap items-center gap-2 text-sm">
                                    <Show
                                        when={week.lossCauses[0]}
                                        fallback={
                                            <span class="text-neutral-500">
                                                Défaites sans cause notée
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
                                    <input
                                        type="text"
                                        placeholder="Thème à travailler…"
                                        value={duo.themes()[week.start] ?? ""}
                                        onChange={(e) =>
                                            duo.setTheme(
                                                week.start,
                                                e.currentTarget.value,
                                            )
                                        }
                                        class="min-w-40 flex-1 rounded-md border border-neutral-800 bg-black/40 px-2 py-1 placeholder:text-neutral-600 focus:border-neutral-500 focus:outline-none"
                                    />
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
    const { dataset30Days } = useDataset();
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
                            const synergy = () => {
                                const data = dataset30Days();
                                const setup = duo.setup()!;
                                const s = data
                                    ? pairSynergy(
                                          data,
                                          pair.mine,
                                          setup.myRole,
                                          pair.theirs,
                                          setup.partnerRole,
                                      )
                                    : undefined;
                                return s && s.games >= 300 ? s : undefined;
                            };
                            return (
                                <div class="flex items-center gap-3 rounded-lg bg-black/30 p-3">
                                    <PairIcons
                                        mine={pair.mine}
                                        theirs={pair.theirs}
                                    />
                                    <div class="flex min-w-0 flex-1 flex-col gap-1">
                                        <span class="truncate text-sm uppercase">
                                            {name(pair.mine)} +{" "}
                                            {name(pair.theirs)}
                                        </span>
                                        <div class="flex items-center gap-2 text-sm">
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
                                            <Show when={synergy()}>
                                                {(s) => (
                                                    <SynergyBadge
                                                        delta={s().delta}
                                                    />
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

function PairIcons(props: { mine: string; theirs: string; size?: number }) {
    const size = () => props.size ?? 44;
    return (
        <div class="flex shrink-0 -space-x-3">
            <Icon
                championKey={props.mine}
                size={size()}
                class="rounded-full ring-2 ring-[#d6b598]"
            />
            <Icon
                championKey={props.theirs}
                size={size()}
                class="rounded-full ring-2 ring-[#60a5fa]"
            />
        </div>
    );
}

function SynergyBadge(props: { delta: number }) {
    return (
        <span
            title="Victoires de la paire au-delà de ce que ses deux winrates promettent, 30 derniers jours"
            class={cn(
                "rounded-full px-2 py-0.5 text-xs font-semibold",
                props.delta >= 0.01
                    ? "bg-green-500/20 text-green-300"
                    : props.delta <= -0.01
                      ? "bg-red-500/20 text-red-300"
                      : "bg-neutral-700/60 text-neutral-300",
            )}
        >
            synergie {signedPoints(props.delta)}
        </span>
    );
}

// Pools from the dataset

function Pools() {
    const duo = useDuo();
    const { dataset, dataset30Days } = useDataset();
    const name = useChampionName();
    const myRole = () => duo.setup()?.myRole ?? Role.Bottom;
    const partnerRole = () => duo.setup()?.partnerRole ?? Role.Jungle;

    const mine = createMemo(() =>
        dataset() ? bestInRole(dataset()!, myRole(), 0.02, 6) : [],
    );
    const theirs = createMemo(() =>
        dataset() ? bestInRole(dataset()!, partnerRole(), 0.015, 6) : [],
    );
    // Pairs among the two pools and what you two actually play
    const played = (side: "me" | "partner") =>
        [...new Set(duo.games().map((g) => g[side].championKey))].slice(0, 6);
    const pairs = createMemo(() =>
        dataset30Days()
            ? bestPairs(dataset30Days()!, myRole(), partnerRole(), {
                  minGames: MIN_PAIR_GAMES,
                  minPickrate: 0.005,
                  limit: 8,
                  among: {
                      mine: [
                          ...mine().map((c) => c.championKey),
                          ...played("me"),
                      ],
                      theirs: [
                          ...theirs().map((c) => c.championKey),
                          ...played("partner"),
                      ],
                  },
              })
            : [],
    );

    return (
        <Section
            title="Pools du patch"
            aside={
                <span class="text-sm text-neutral-400">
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
            <Show when={pairs().length}>
                <div class="flex flex-col gap-3">
                    <h4 class="text-sm font-semibold uppercase tracking-wide text-neutral-400">
                        Les duos qui se renforcent dans vos pools · 30 derniers
                        jours
                    </h4>
                    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        <For each={pairs()}>
                            {(pair) => (
                                <div class="flex flex-col items-center gap-2 rounded-lg bg-gradient-to-b from-white/5 to-transparent p-4 text-center">
                                    <PairIcons
                                        mine={pair.mine}
                                        theirs={pair.theirs}
                                        size={52}
                                    />
                                    <span class="text-sm uppercase">
                                        {name(pair.mine)} + {name(pair.theirs)}
                                    </span>
                                    <span class="font-header text-2xl text-green-400">
                                        {percent(pair.wins / pair.games, 1)}
                                    </span>
                                    <SynergyBadge delta={pair.delta} />
                                    <span class="text-xs text-neutral-500">
                                        {count(pair.games)} parties ensemble
                                    </span>
                                </div>
                            )}
                        </For>
                    </div>
                    <p class="text-xs text-neutral-500">
                        La synergie compare le winrate de la paire à ce que ses
                        deux champions gagnent chacun de leur côté. Les écarts
                        de 1 à 2 points départagent deux choix proches, ils ne
                        justifient pas d'apprendre un champion.
                    </p>
                </div>
            </Show>
        </Section>
    );
}

function PoolColumn(props: {
    title: string;
    role: Role;
    champions: ReturnType<typeof bestInRole>;
    color: string;
    name: (key: string) => string;
}) {
    const winrates = () => props.champions.map((c) => c.wins / c.games);
    // Bars run from 46 % to the best, so the differences show
    const floor = 0.46;
    const top = () => Math.max(0.53, ...winrates());

    return (
        <div class="flex flex-col gap-2">
            <div class="flex items-center gap-2">
                <RoleIcon role={props.role} class="h-5" />
                <h4 class="text-sm font-semibold uppercase tracking-wide text-neutral-400">
                    {props.title}
                </h4>
            </div>
            <For each={props.champions}>
                {(c) => {
                    const wr = () => c.wins / c.games;
                    const margin = () =>
                        1.96 * Math.sqrt((wr() * (1 - wr())) / c.games);
                    return (
                        <div class="flex items-center gap-3">
                            <Icon championKey={c.championKey} size={36} />
                            <span class="w-28 truncate text-sm uppercase">
                                {props.name(c.championKey)}
                            </span>
                            <div class="relative h-6 flex-1 overflow-hidden rounded bg-neutral-800/60">
                                <div
                                    class="absolute inset-y-0 left-0 rounded"
                                    style={{
                                        width: width(
                                            (wr() - floor) / (top() - floor),
                                        ),
                                        background: `linear-gradient(90deg, ${props.color}33, ${props.color}cc)`,
                                    }}
                                />
                                <span class="absolute inset-y-0 left-2 flex items-center text-sm font-semibold">
                                    {percent(wr(), 1)}
                                    <span class="ml-1 font-normal text-neutral-300">
                                        ±
                                        {(margin() * 100).toLocaleString(
                                            "fr-FR",
                                            {
                                                minimumFractionDigits: 1,
                                                maximumFractionDigits: 1,
                                            },
                                        )}
                                    </span>
                                </span>
                            </div>
                            <span class="w-14 text-right text-xs text-neutral-500">
                                {percent(c.pickrate, 1)}
                            </span>
                        </div>
                    );
                }}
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

function GamePlan() {
    const duo = useDuo();
    const ticks = Array.from({ length: 8 }, (_, i) => GANK_SCALE.from + i * 30);

    return (
        <div class="grid grid-cols-1 gap-8 2xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <Section title="Fenêtres de gank bot">
                <div class="flex flex-col gap-3">
                    <div class="relative ml-44 h-5 text-xs text-neutral-500">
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
                                    class={cn("w-44 shrink-0 text-sm", {
                                        "font-semibold text-white": w.main,
                                        "text-neutral-400": !w.main,
                                    })}
                                >
                                    {w.label}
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
                                                    ? "bg-[#c06be6] shadow-[0_0_16px_#c06be6]"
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
                                            "absolute top-1/2 ml-4 -translate-y-1/2 whitespace-nowrap text-xs",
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
                    <li>
                        Avant chaque fenêtre, la vague reste de notre côté ou au
                        milieu, jamais sous la tour adverse.
                    </li>
                    <li>
                        Le jungler annonce son arrivée en vocal : « bot dans 20
                        s ».
                    </li>
                    <li>
                        Un kill en bot se convertit tout de suite : plaques ou
                        dragon.
                    </li>
                    <li>
                        Lane perdue : il joue l'autre côté, l'ADC farme et
                        attend ses objets.
                    </li>
                </ol>
                <p class="text-xs text-neutral-500">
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
                                    class="px-3 py-1 hover:bg-white/10"
                                    onClick={() =>
                                        set(row.key, rules()[row.key] - 1)
                                    }
                                >
                                    −
                                </button>
                                <span class="w-10 text-center font-header text-xl">
                                    {rules()[row.key]}
                                </span>
                                <button
                                    type="button"
                                    class="px-3 py-1 hover:bg-white/10"
                                    onClick={() =>
                                        set(row.key, rules()[row.key] + 1)
                                    }
                                >
                                    +
                                </button>
                            </div>
                            <span class="text-sm text-neutral-500">
                                {row.unit}
                            </span>
                        </div>
                    )}
                </For>
            </div>
            <p class="text-sm text-neutral-400">
                Une session s'arrête après 3 heures sans partie. Si l'un des
                deux veut s'arrêter, on s'arrête, sans discuter.
            </p>
            <Switch>
                <Match when={duo.lastSync()}>
                    <p class="text-xs text-neutral-500">
                        Dernière lecture du client à{" "}
                        {formatClock(duo.lastSync()!)}.
                    </p>
                </Match>
            </Switch>
        </Section>
    );
}
