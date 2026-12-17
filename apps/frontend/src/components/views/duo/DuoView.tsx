import { For, Show, createMemo, createSignal } from "solid-js";
import { Icon } from "solid-heroicons";
import { arrowsRightLeft, xMark } from "solid-heroicons/solid";
import { ROLES, displayNameByRole } from "@draftgap/core/src/models/Role";
import { DuoPairSuggestion } from "@draftgap/core/src/draft/duo";
import { ratingToWinrate } from "@draftgap/core/src/rating/ratings";
import { DuoSlot, useDuo } from "../../../contexts/DuoContext";
import { useDataset } from "../../../contexts/DatasetContext";
import { useUser } from "../../../contexts/UserContext";
import { useLolClient } from "../../../contexts/LolClientContext";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { CountUp } from "../../CountUp";
import { championName } from "../../../utils/i18n";
import { getRatingClass } from "../../../utils/rating";
import { winrateToRating } from "@draftgap/core/src/rating/ratings";
import { cn } from "../../../utils/style";

const SLOT_STYLE = {
    me: {
        label: "You",
        text: "text-sky-400",
        border: "border-sky-500/60",
        glow: "from-sky-500/25",
        ring: "ring-sky-400",
    },
    duo: {
        label: "Duo",
        text: "text-amber-300",
        border: "border-amber-400/60",
        glow: "from-amber-400/25",
        ring: "ring-amber-300",
    },
} as const;

/** Rating points -> winrate delta in percentage points, e.g. +2.4 */
const ratingDelta = (rating: number) => (ratingToWinrate(rating) - 0.5) * 100;

/** Grey for "no effect", otherwise the usual winrate colours. */
const deltaClass = (rating: number) =>
    Math.abs(ratingDelta(rating)) < 0.05
        ? "text-neutral-500"
        : getRatingClass(rating, true);

const formatDelta = (rating: number) => {
    const d = ratingDelta(rating);
    return `${d >= 0 ? "+" : ""}${d.toFixed(1)}%`;
};

export function DuoView() {
    const { result } = useDuo();
    const { champSelectSession } = useLolClient();
    const inChampSelect = () => champSelectSession.myTeam.length > 0;

    const best = () => result()?.pairs[0];
    const rest = () => result()?.pairs.slice(1) ?? [];

    return (
        <div class="flex flex-col gap-6 max-w-6xl mx-auto w-full">
            <div class="flex items-end justify-between gap-4 flex-wrap">
                <div>
                    <h2 class="font-header text-4xl uppercase tracking-wide leading-none">
                        Duo <span class="text-secondary">Queue</span>
                    </h2>
                    <p class="text-neutral-400 mt-1 text-sm">
                        The best champion pair for the two of you, against the
                        current draft.
                    </p>
                </div>
                <Show when={inChampSelect()}>
                    <span class="flex items-center gap-2 text-sm uppercase font-semibold text-emerald-400">
                        <span class="relative flex h-2.5 w-2.5">
                            <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                            <span class="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
                        </span>
                        Live champ select
                    </span>
                </Show>
            </div>

            <PlayersSetup />

            <Show
                when={best()}
                fallback={
                    <div class="rounded-xl border border-dashed border-neutral-700 p-10 text-center text-neutral-400">
                        No pair available. Check that your pools contain
                        champions that are not picked or banned, and that the
                        minimum games setting is not too strict.
                    </div>
                }
            >
                {(pair) => <BestPair pair={pair()} />}
            </Show>

            <Show when={rest().length > 0}>
                <div>
                    <h3 class="uppercase text-neutral-400 font-semibold text-sm mb-2 tracking-wider">
                        Other pairs
                    </h3>
                    <div class="flex flex-col gap-1.5">
                        <For each={rest()}>
                            {(pair, i) => (
                                <PairRow pair={pair} rank={i() + 2} />
                            )}
                        </For>
                    </div>
                </div>
            </Show>
        </div>
    );
}

function PlayersSetup() {
    const { swapPlayers } = useDuo();
    return (
        <div class="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-stretch">
            <PlayerCard slot="me" />
            <button
                class="self-center mx-auto rounded-full border border-neutral-700 p-2 text-neutral-400 hover:text-neutral-50 hover:border-neutral-500 transition-colors"
                onClick={() => swapPlayers()}
                title="Swap players"
            >
                <Icon path={arrowsRightLeft} class="w-5 h-5" />
            </button>
            <PlayerCard slot="duo" />
        </div>
    );
}

function PlayerCard(props: { slot: DuoSlot }) {
    const {
        settings,
        myRole,
        clientRole,
        setRole,
        togglePoolChampion,
        clearPool,
    } = useDuo();
    const { dataset } = useDataset();
    const { config } = useUser();
    const style = () => SLOT_STYLE[props.slot];
    const role = () =>
        props.slot === "me" ? myRole() : settings[props.slot].role;
    const pool = () => settings[props.slot].pool;
    const roleFromClient = () =>
        props.slot === "me" &&
        clientRole() !== undefined &&
        clientRole() === myRole();

    const [query, setQuery] = createSignal("");
    const matches = createMemo(() => {
        const q = query().trim().toLowerCase();
        if (!q) return [];
        const r = role();
        return Object.values(dataset()!.championData)
            .filter(
                (c) =>
                    !pool().includes(c.key) &&
                    championName(c, config).toLowerCase().includes(q),
            )
            .sort(
                (a, b) =>
                    (b.statsByRole[r]?.games ?? 0) -
                    (a.statsByRole[r]?.games ?? 0),
            )
            .slice(0, 8);
    });

    const addFirstMatch = () => {
        const first = matches()[0];
        if (!first) return;
        togglePoolChampion(props.slot, first.key);
        setQuery("");
    };

    return (
        <div
            class={cn(
                "rounded-xl border bg-gradient-to-b to-transparent p-4 flex flex-col gap-3",
                style().border,
                style().glow,
            )}
        >
            <div class="flex items-center justify-between">
                <span
                    class={cn(
                        "font-header uppercase text-2xl tracking-wide",
                        style().text,
                    )}
                >
                    {style().label}
                </span>
                <div class="flex gap-1">
                    <For each={ROLES}>
                        {(r) => (
                            <button
                                class={cn(
                                    "p-1.5 rounded-md transition-colors",
                                    role() === r
                                        ? cn(
                                              "bg-neutral-700 ring-1",
                                              style().ring,
                                          )
                                        : "opacity-40 hover:opacity-80",
                                )}
                                title={displayNameByRole[r]}
                                onClick={() => setRole(props.slot, r)}
                            >
                                <RoleIcon role={r} class="w-5 h-5" />
                            </button>
                        )}
                    </For>
                </div>
            </div>
            <Show when={roleFromClient()}>
                <span class="text-xs text-emerald-400 -mt-2">
                    Role synced from the League client
                </span>
            </Show>

            <div class="flex flex-wrap gap-1.5 min-h-[40px]">
                <Show
                    when={pool().length > 0}
                    fallback={
                        <span class="text-sm text-neutral-500 self-center">
                            Empty pool: the best {displayNameByRole[role()]}{" "}
                            champions will be used.
                        </span>
                    }
                >
                    <For each={pool()}>
                        {(key) => (
                            <Show when={dataset()!.championData[key]}>
                                <button
                                    class="group relative"
                                    title={`Remove ${championName(dataset()!.championData[key]!, config)}`}
                                    onClick={() =>
                                        togglePoolChampion(props.slot, key)
                                    }
                                >
                                    <ChampionIcon championKey={key} size={40} />
                                    <span class="absolute inset-0 hidden group-hover:flex items-center justify-center bg-black/60 rounded-sm">
                                        <Icon path={xMark} class="w-5 h-5" />
                                    </span>
                                </button>
                            </Show>
                        )}
                    </For>
                </Show>
            </div>

            <div class="relative">
                <div class="flex gap-2">
                    <input
                        class="flex-1 bg-neutral-900 border border-neutral-700 rounded-md px-3 py-1.5 text-sm outline-none focus:border-neutral-500"
                        placeholder="Add a champion to the pool…"
                        value={query()}
                        onInput={(e) => setQuery(e.currentTarget.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") addFirstMatch();
                            if (e.key === "Escape") setQuery("");
                        }}
                    />
                    <Show when={pool().length > 0}>
                        <button
                            class="text-xs uppercase text-neutral-500 hover:text-neutral-300"
                            onClick={() => clearPool(props.slot)}
                        >
                            Clear
                        </button>
                    </Show>
                </div>
                <Show when={matches().length > 0}>
                    <div class="absolute z-20 mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 shadow-xl p-1 flex flex-col">
                        <For each={matches()}>
                            {(c) => (
                                <button
                                    class="flex items-center gap-2 px-2 py-1 rounded hover:bg-neutral-800 text-left text-sm"
                                    onClick={() => {
                                        togglePoolChampion(props.slot, c.key);
                                        setQuery("");
                                    }}
                                >
                                    <ChampionIcon
                                        championKey={c.key}
                                        size={24}
                                    />
                                    {championName(c, config)}
                                </button>
                            )}
                        </For>
                    </div>
                </Show>
            </div>
        </div>
    );
}

function BestPair(props: { pair: DuoPairSuggestion }) {
    const winrateClass = () =>
        getRatingClass(winrateToRating(props.pair.winrate));

    return (
        <div class="relative overflow-hidden rounded-2xl border border-neutral-700 bg-neutral-950">
            <div class="grid grid-cols-[1fr_auto_1fr] items-stretch min-h-[300px]">
                <ChampionArt pick={props.pair.me} slot="me" />
                <div class="flex flex-col items-center justify-center px-4 sm:px-8 z-10 gap-1">
                    <span class="uppercase text-xs tracking-[0.3em] text-neutral-400">
                        Best pair
                    </span>
                    <CountUp
                        value={props.pair.winrate}
                        formatFn={(v) => `${(v * 100).toFixed(1)}%`}
                        class={cn(
                            "font-header text-6xl sm:text-7xl leading-none drop-shadow-[0_0_25px_rgba(0,0,0,0.8)]",
                            winrateClass(),
                        )}
                    />
                    <span class="uppercase text-xs tracking-widest text-neutral-400">
                        predicted winrate
                    </span>
                    <div class="mt-4 grid grid-cols-2 gap-2 text-center">
                        <Stat
                            label="Duo synergy"
                            rating={props.pair.synergyRating}
                        />
                        <Stat
                            label="Vs enemies"
                            rating={props.pair.matchupRating}
                        />
                        <Stat
                            label="Team synergy"
                            rating={props.pair.teamSynergyRating}
                        />
                        <Stat
                            label="Champ strength"
                            rating={
                                props.pair.me.championRating +
                                props.pair.duo.championRating
                            }
                        />
                    </div>
                </div>
                <ChampionArt pick={props.pair.duo} slot="duo" />
            </div>
        </div>
    );
}

function ChampionArt(props: { pick: DuoPairSuggestion["me"]; slot: DuoSlot }) {
    const { dataset } = useDataset();
    const { config } = useUser();
    const champion = () => dataset()!.championData[props.pick.championKey]!;
    const style = () => SLOT_STYLE[props.slot];

    return (
        <div class="relative min-w-0">
            <img
                src={`https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${champion().id}_0.jpg`}
                alt={champion().name}
                class="absolute inset-0 w-full h-full object-cover object-top opacity-80"
            />
            <div
                class={cn(
                    "absolute inset-0 bg-gradient-to-t from-neutral-950 via-neutral-950/40 to-transparent",
                )}
            />
            <div
                class={cn(
                    "absolute inset-0",
                    props.slot === "me"
                        ? "bg-gradient-to-r from-transparent to-neutral-950"
                        : "bg-gradient-to-l from-transparent to-neutral-950",
                )}
            />
            <div
                class={cn(
                    "absolute bottom-0 p-4 flex flex-col gap-1",
                    props.slot === "me"
                        ? "left-0"
                        : "right-0 items-end text-right",
                )}
            >
                <span
                    class={cn(
                        "uppercase text-xs font-semibold tracking-widest flex items-center gap-1.5",
                        style().text,
                    )}
                >
                    <RoleIcon role={props.pick.role} class="w-4 h-4" />
                    {style().label}
                </span>
                <span class="font-header uppercase text-3xl leading-none">
                    {championName(champion(), config)}
                </span>
            </div>
        </div>
    );
}

function Stat(props: { label: string; rating: number }) {
    return (
        <div class="rounded-md bg-black/40 border border-neutral-800 px-3 py-1.5 min-w-[110px]">
            <div
                class={cn(
                    "font-semibold text-lg leading-tight",
                    deltaClass(props.rating),
                )}
            >
                {formatDelta(props.rating)}
            </div>
            <div class="text-[10px] uppercase tracking-wider text-neutral-500">
                {props.label}
            </div>
        </div>
    );
}

function PairRow(props: { pair: DuoPairSuggestion; rank: number }) {
    const { dataset } = useDataset();
    const { config } = useUser();
    const name = (key: string) =>
        championName(dataset()!.championData[key]!, config);

    return (
        <div class="grid grid-cols-[2rem_auto_1fr_auto] sm:grid-cols-[2rem_auto_1fr_repeat(3,5.5rem)_5rem] items-center gap-3 rounded-lg bg-primary/80 hover:bg-neutral-800 transition-colors px-3 py-2">
            <span class="text-neutral-500 font-header text-lg">
                {props.rank}
            </span>
            <div class="flex -space-x-2">
                <ChampionIcon
                    championKey={props.pair.me.championKey}
                    size={36}
                    class="ring-2 ring-sky-500 rounded-full"
                />
                <ChampionIcon
                    championKey={props.pair.duo.championKey}
                    size={36}
                    class="ring-2 ring-amber-400 rounded-full"
                />
            </div>
            <div class="truncate">
                <span class="text-sky-300">
                    {name(props.pair.me.championKey)}
                </span>
                <span class="text-neutral-500"> + </span>
                <span class="text-amber-200">
                    {name(props.pair.duo.championKey)}
                </span>
            </div>
            <MiniStat label="Synergy" rating={props.pair.synergyRating} />
            <MiniStat label="Vs enemy" rating={props.pair.matchupRating} />
            <MiniStat
                label="Strength"
                rating={
                    props.pair.me.championRating + props.pair.duo.championRating
                }
            />
            <span
                class={cn(
                    "font-header text-2xl text-right",
                    getRatingClass(winrateToRating(props.pair.winrate)),
                )}
            >
                {(props.pair.winrate * 100).toFixed(1)}%
            </span>
        </div>
    );
}

function MiniStat(props: { label: string; rating: number }) {
    return (
        <div class="hidden sm:flex flex-col items-end leading-tight">
            <span class={cn("text-sm font-semibold", deltaClass(props.rating))}>
                {formatDelta(props.rating)}
            </span>
            <span class="text-[10px] uppercase text-neutral-500">
                {props.label}
            </span>
        </div>
    );
}
