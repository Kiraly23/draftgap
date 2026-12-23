import { createMemo, createSignal, For, Show } from "solid-js";
import { Role } from "@draftgap/core/src/models/Role";
import {
    ChampionStrength,
    DuoGame,
    PairOutlook,
    PoolData,
    bestInRole,
    pairOutlooks,
} from "@draftgap/core/src/duo/duo";
import { useDuo } from "../../../contexts/DuoContext";
import { useChampionName } from "../focus/FocusGameSection";
import { cn } from "../../../utils/style";
import {
    ME_COLOR,
    PARTNER_COLOR,
    count,
    percent,
    signedPoints,
    width,
} from "./format";
import {
    Icon,
    PairIcons,
    Section,
    SynergyBadge,
    points,
    synergyDetails,
    synergyTone,
    usePoolData,
} from "./parts";

/** Picked often enough this patch to be worth a line. */
const COMMON_PICKRATE = 0.005;
/** Each side of the grid: what you play first, then the patch's best. */
const GRID_SIZE = 7;
/** Share of pairs two standard errors from none on luck alone. */
const CHANCE_OUTSIDE_TWO_ERRORS = 0.0455;

type Side = {
    role: Role;
    label: string;
    color: string;
    /** Champion → games played with it in duo, most played first. */
    played: Map<string, number>;
    /** Pickrate a champion needs to make the grid as one of the best. */
    poolPickrate: number;
};

function playedBy(games: DuoGame[], side: "me" | "partner") {
    const counts = new Map<string, number>();
    for (const g of games) {
        const key = g[side].championKey;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return new Map([...counts.entries()].sort((a, b) => b[1] - a[1]));
}

const pairKey = (o: PairOutlook) =>
    `${o.mine.championKey}:${o.theirs.championKey}`;

export function Synergy() {
    const duo = useDuo();
    const data = usePoolData();
    // Memos: every read of a side would count the games played again, and
    // hand out a new object that re-creates the rows below
    const me = createMemo(
        (): Side => ({
            role: duo.setup()?.myRole ?? Role.Bottom,
            label: "Toi",
            color: ME_COLOR,
            played: playedBy(duo.allGames(), "me"),
            poolPickrate: 0.02,
        }),
    );
    const partner = createMemo(
        (): Side => ({
            role: duo.setup()?.partnerRole ?? Role.Jungle,
            label: duo.setup()?.partner.name.split("#")[0] ?? "Ton duo",
            color: PARTNER_COLOR,
            played: playedBy(duo.allGames(), "partner"),
            poolPickrate: 0.015,
        }),
    );

    return (
        <Section
            anchor="duo-synergy"
            title="Synergie du duo"
            aside={
                <span class="text-neutral-400 text-[13px]">
                    paires des 30 derniers jours
                </span>
            }
        >
            <Show
                when={data()}
                fallback={
                    <p class="text-neutral-400">
                        Les statistiques du patch se chargent.
                    </p>
                }
            >
                {(data) => (
                    <>
                        <SynergyGrid
                            data={data()}
                            me={me()}
                            partner={partner()}
                        />
                        <PairFinder
                            data={data()}
                            me={me()}
                            partner={partner()}
                        />
                        <PatchSynergies
                            data={data()}
                            me={me()}
                            partner={partner()}
                        />
                        <p class="text-neutral-400 text-[12px]">
                            Comme dans Draft Analysis : la synergie d'une paire
                            est ce qu'elle gagne au-delà des winrates de ses
                            deux champions, ramenée vers zéro selon ses parties
                            ensemble. À {count(data().priors.duo)} parties
                            ensemble, la moitié de l'écart mesuré compte ; à
                            quelques centaines, presque rien. Un champion que
                            vous ne jouez pas et que peu de joueurs prennent ne
                            garde qu'une part de son avance, comme dans la Draft
                            : son winrate est surtout celui de ses spécialistes.
                        </p>
                    </>
                )}
            </Show>
        </Section>
    );
}

// The grid: every pair of your two pools

/** What each of you plays: those keep all of their edge. */
const playedOf = (me: Side, partner: Side) => ({
    mine: [...me.played.keys()],
    theirs: [...partner.played.keys()],
});

function SynergyGrid(props: { data: PoolData; me: Side; partner: Side }) {
    const name = useChampionName();
    const played = () => playedOf(props.me, props.partner);
    const [mode, setMode] = createSignal<"pair" | "synergy">("pair");

    const pool = (side: Side) =>
        [
            ...new Set([
                ...[...side.played.keys()].slice(0, 4),
                ...bestInRole(
                    props.data,
                    side.role,
                    side.poolPickrate,
                    GRID_SIZE,
                    side.played.keys(),
                ).map((c) => c.championKey),
            ]),
        ].slice(0, GRID_SIZE);
    const rows = createMemo(() => pool(props.me));
    const cols = createMemo(() => pool(props.partner));
    const outlooks = createMemo(
        () =>
            new Map(
                pairOutlooks(props.data, props.me.role, props.partner.role, {
                    minPickrate: 1,
                    among: { mine: rows(), theirs: cols() },
                    own: played(),
                }).map((o) => [pairKey(o), o]),
            ),
    );

    const value = (o: PairOutlook) =>
        mode() === "pair" ? o.winrate - 0.5 : (o.synergy?.delta ?? 0);
    const best = createMemo(() => {
        let top: PairOutlook | undefined;
        for (const o of outlooks().values()) {
            // Never seen together: nothing to call the best
            if (mode() !== "pair" && !o.synergy) continue;
            if (!top || value(o) > value(top)) top = o;
        }
        return top && pairKey(top);
    });
    const background = (o: PairOutlook) => {
        const v = value(o);
        // Full colour at 6 points for a pair, at 2 for a synergy alone
        let alpha = Math.min(
            1,
            Math.abs(v) / (mode() === "pair" ? 0.06 : 0.02),
        );
        if (mode() === "synergy" && !o.synergy?.significant) alpha *= 0.3;
        const rgb = v >= 0 ? "34, 197, 94" : "239, 68, 68";
        return `rgba(${rgb}, ${(0.08 + 0.42 * alpha).toFixed(3)})`;
    };
    const details = (o: PairOutlook) =>
        [
            `${name(o.mine.championKey)} + ${name(o.theirs.championKey)}`,
            `Paire : ${percent(o.winrate, 1)} ± ${points(o.error)}`,
            `${name(o.mine.championKey)} ${percent(o.mine.winrate, 1)} · ${name(o.theirs.championKey)} ${percent(o.theirs.winrate, 1)}`,
            o.synergy
                ? synergyDetails(o.synergy)
                : "Jamais vus ensemble en 30 jours",
        ].join("\n");

    return (
        <div class="flex flex-col gap-3">
            <div class="flex flex-wrap items-center justify-between gap-3">
                <h4 class="font-header text-neutral-300 text-[13px] font-medium">
                    Vos pools croisés
                </h4>
                <div class="flex rounded-lg bg-black/40 p-1 text-[13px]">
                    <For
                        each={
                            [
                                ["pair", "Winrate de la paire"],
                                ["synergy", "Synergie seule"],
                            ] as const
                        }
                    >
                        {([key, label]) => (
                            <button
                                type="button"
                                aria-pressed={mode() === key}
                                class={cn(
                                    "rounded-md px-3 py-1 transition-colors",
                                    mode() === key
                                        ? "bg-neutral-700 text-white"
                                        : "text-neutral-400 hover:text-neutral-200",
                                )}
                                onClick={() => setMode(key)}
                            >
                                {label}
                            </button>
                        )}
                    </For>
                </div>
            </div>
            <div class="overflow-x-auto">
                <div
                    class="grid min-w-max gap-1"
                    style={{
                        "grid-template-columns": `10rem repeat(${cols().length}, minmax(5.25rem, 1fr))`,
                    }}
                >
                    <div class="flex items-end gap-1 p-1 text-neutral-400 text-[12px]">
                        <span style={{ color: props.me.color }}>
                            {props.me.label}
                        </span>
                        ↓ ·
                        <span style={{ color: props.partner.color }}>
                            {props.partner.label}
                        </span>
                        →
                    </div>
                    <For each={cols()}>
                        {(key) => (
                            <ChampionHeader
                                championKey={key}
                                side={props.partner}
                                vertical
                            />
                        )}
                    </For>
                    <For each={rows()}>
                        {(mine) => (
                            <>
                                <ChampionHeader
                                    championKey={mine}
                                    side={props.me}
                                />
                                <For each={cols()}>
                                    {(theirs) => (
                                        <Show
                                            when={outlooks().get(
                                                `${mine}:${theirs}`,
                                            )}
                                            fallback={
                                                <div class="rounded-md bg-neutral-900" />
                                            }
                                        >
                                            {(o) => (
                                                <div
                                                    title={details(o())}
                                                    class={cn(
                                                        "flex cursor-default flex-col items-center justify-center rounded-md px-1 py-2 text-center",
                                                        {
                                                            "ring-2 ring-white/80":
                                                                best() ===
                                                                pairKey(o()),
                                                        },
                                                    )}
                                                    style={{
                                                        background:
                                                            background(o()),
                                                    }}
                                                >
                                                    <GridCell
                                                        outlook={o()}
                                                        mode={mode()}
                                                    />
                                                </div>
                                            )}
                                        </Show>
                                    )}
                                </For>
                            </>
                        )}
                    </For>
                </div>
            </div>
            <p class="text-neutral-400 text-[12px]">
                {mode() === "pair"
                    ? "Ce qu'une équipe avec les deux gagne contre une équipe moyenne : la force de chaque champion plus leur synergie. Le cadre blanc marque la meilleure case ; survole une case pour le détail."
                    : "Ce que la paire gagne au-delà de ses deux winrates. En pâle, un écart dans le bruit : rien ne dit qu'il est réel."}{" "}
                Lignes et colonnes : vos champions joués en duo, puis les
                meilleurs du patch.
            </p>
        </div>
    );
}

function ChampionHeader(props: {
    championKey: string;
    side: Side;
    vertical?: boolean;
}) {
    const name = useChampionName();
    const played = () => props.side.played.get(props.championKey);
    return (
        <div
            class={cn("flex min-w-0 items-center gap-2 p-1", {
                "flex-col justify-end text-center": props.vertical,
            })}
        >
            <Icon
                championKey={props.championKey}
                size={32}
                class="shrink-0 rounded"
            />
            <div class="flex min-w-0 flex-col leading-tight">
                <span class="truncate text-[12px]">
                    {name(props.championKey)}
                </span>
                <Show when={played()}>
                    <span
                        class="text-[11px]"
                        style={{ color: props.side.color }}
                    >
                        joué ×{played()}
                    </span>
                </Show>
            </div>
        </div>
    );
}

function GridCell(props: { outlook: PairOutlook; mode: "pair" | "synergy" }) {
    const synergy = () => props.outlook.synergy;
    const toneClass = () =>
        ({
            good: "text-green-300",
            bad: "text-red-300",
            neutral: "text-neutral-200",
        })[synergyTone(synergy())];
    return (
        <Show
            when={props.mode === "synergy"}
            fallback={
                <>
                    <span class="font-semibold text-[13px]">
                        {percent(props.outlook.winrate, 1)}
                    </span>
                    <span class={cn("text-[11px]", toneClass())}>
                        {synergy()
                            ? `syn. ${signedPoints(synergy()!.delta)}`
                            : "jamais ensemble"}
                    </span>
                </>
            }
        >
            <Show
                when={synergy()}
                fallback={
                    <span class="text-neutral-400 text-[12px]">
                        jamais ensemble
                    </span>
                }
            >
                {(s) => (
                    <>
                        <span
                            class={cn("font-semibold text-[13px]", toneClass())}
                        >
                            {signedPoints(s().delta)}
                        </span>
                        <span class="text-[11px] text-neutral-400">
                            ± {points(s().error)} ·{" "}
                            {count(Math.round(s().games))} p.
                        </span>
                    </>
                )}
            </Show>
        </Show>
    );
}

// The finder: one champion locked, the best answers to it

function PairFinder(props: { data: PoolData; me: Side; partner: Side }) {
    const name = useChampionName();
    const played = () => playedOf(props.me, props.partner);
    // Whose champion is locked: the other picks
    const [locked, setLocked] = createSignal<"partner" | "me">("partner");
    const [choice, setChoice] = createSignal<string>();
    const anchor = () => (locked() === "partner" ? props.partner : props.me);
    const picker = () => (locked() === "partner" ? props.me : props.partner);

    const options = createMemo(() => {
        const keys = new Set([
            ...anchor().played.keys(),
            ...bestInRole(props.data, anchor().role, COMMON_PICKRATE, 999).map(
                (c) => c.championKey,
            ),
        ]);
        return [...keys].sort((a, b) => name(a).localeCompare(name(b), "fr"));
    });
    const selected = () => {
        const c = choice();
        if (c && options().includes(c)) return c;
        return (
            [...anchor().played.keys()][0] ??
            bestInRole(props.data, anchor().role, anchor().poolPickrate, 1)[0]
                ?.championKey
        );
    };

    const ranked = createMemo(() => {
        const key = selected();
        if (!key) return [];
        // The common picks, and what the picker plays even if rare
        const answers = [
            ...bestInRole(props.data, picker().role, COMMON_PICKRATE, 999).map(
                (c) => c.championKey,
            ),
            ...picker().played.keys(),
        ];
        const among =
            locked() === "partner"
                ? { mine: answers, theirs: [key] }
                : { mine: [key], theirs: answers };
        return pairOutlooks(props.data, props.me.role, props.partner.role, {
            minPickrate: COMMON_PICKRATE,
            among,
            own: played(),
        }).map((outlook, i) => ({
            outlook,
            rank: i + 1,
            champion: locked() === "partner" ? outlook.mine : outlook.theirs,
        }));
    });
    // The best answers, then the champions the picker plays further down
    const shown = createMemo(() => {
        const top = ranked().slice(0, 8);
        const played = ranked()
            .slice(8)
            .filter((r) => picker().played.has(r.champion.championKey));
        return { top, played };
    });
    const scale = createMemo(() => {
        const rates = ranked()
            .slice(0, 8)
            .map((r) => r.outlook.winrate);
        return {
            floor: Math.min(0.47, ...rates.map((r) => r - 0.01)),
            top: Math.max(0.52, ...rates),
        };
    });

    return (
        <div class="flex flex-col gap-3">
            <h4 class="font-header text-neutral-300 text-[13px] font-medium">
                Qui prendre avec…
            </h4>
            <div class="flex flex-wrap items-center gap-2 text-[13px]">
                <div class="flex rounded-lg bg-black/40 p-1">
                    <For each={["partner", "me"] as const}>
                        {(who) => (
                            <button
                                type="button"
                                aria-pressed={locked() === who}
                                class={cn(
                                    "rounded-md px-3 py-1 transition-colors",
                                    locked() === who
                                        ? "bg-neutral-700 text-white"
                                        : "text-neutral-400 hover:text-neutral-200",
                                )}
                                onClick={() => {
                                    setLocked(who);
                                    setChoice(undefined);
                                }}
                            >
                                {who === "partner"
                                    ? `${props.partner.label} a pris`
                                    : "Tu as pris"}
                            </button>
                        )}
                    </For>
                </div>
                <select
                    aria-label="Champion verrouillé"
                    class="rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-[13px]"
                    value={selected() ?? ""}
                    onChange={(e) => setChoice(e.currentTarget.value)}
                >
                    <For each={options()}>
                        {(key) => (
                            <option value={key}>
                                {name(key)}
                                {anchor().played.has(key)
                                    ? ` · joué ×${anchor().played.get(key)}`
                                    : ""}
                            </option>
                        )}
                    </For>
                </select>
            </div>
            <Show
                when={ranked().length}
                fallback={
                    <p class="text-neutral-400 text-[13px]">
                        Aucune donnée pour ce champion à ce poste.
                    </p>
                }
            >
                <div class="flex max-w-4xl flex-col gap-1.5">
                    <For each={shown().top}>
                        {(row) => (
                            <FinderRow
                                row={row}
                                picker={picker()}
                                scale={scale()}
                            />
                        )}
                    </For>
                    <Show when={shown().played.length}>
                        <span class="mt-2 text-neutral-400 text-[12px]">
                            Plus bas, ce que{" "}
                            {locked() === "partner"
                                ? "tu joues"
                                : `${props.partner.label} joue`}
                        </span>
                        <For each={shown().played}>
                            {(row) => (
                                <FinderRow
                                    row={row}
                                    picker={picker()}
                                    scale={scale()}
                                />
                            )}
                        </For>
                    </Show>
                </div>
                <p class="text-neutral-400 text-[12px]">
                    Classé par winrate de la paire : la force du champion et la
                    synergie, ensemble. Parmi les champions joués à plus de{" "}
                    {percent(COMMON_PICKRATE, 1)} au poste ce patch. « Seul » :
                    un pick rare que tu ne joues pas n'y garde qu'une part de
                    son avance, celle qui vaut pour un joueur qui n'en est pas
                    le spécialiste.
                </p>
            </Show>
        </div>
    );
}

function FinderRow(props: {
    row: { outlook: PairOutlook; rank: number; champion: ChampionStrength };
    picker: Side;
    scale: { floor: number; top: number };
}) {
    const name = useChampionName();
    const played = () =>
        props.picker.played.get(props.row.champion.championKey);
    const wr = () => props.row.outlook.winrate;
    return (
        <div class="flex items-center gap-3">
            <span class="w-6 text-right text-neutral-400 text-[12px]">
                {props.row.rank}
            </span>
            <Icon
                championKey={props.row.champion.championKey}
                size={32}
                class="rounded"
            />
            <div class="flex w-28 min-w-0 flex-col leading-tight">
                <span class="truncate text-[13px]">
                    {name(props.row.champion.championKey)}
                </span>
                <span class="text-[11px] text-neutral-400">
                    seul {percent(props.row.champion.winrate, 1)}
                    <Show when={played()}>
                        {" · "}
                        <span style={{ color: props.picker.color }}>
                            joué ×{played()}
                        </span>
                    </Show>
                </span>
            </div>
            <div
                class="relative h-6 flex-1 overflow-hidden rounded bg-neutral-800/60"
                title={`Paire : ${percent(wr(), 1)} ± ${points(props.row.outlook.error)}`}
            >
                <div
                    class="absolute inset-y-0 left-0 rounded"
                    style={{
                        width: width(
                            (wr() - props.scale.floor) /
                                (props.scale.top - props.scale.floor),
                        ),
                        background: `${props.picker.color}99`,
                    }}
                />
                <span class="absolute inset-y-0 left-2 flex items-center font-semibold text-[13px]">
                    {percent(wr(), 1)}
                </span>
            </div>
            <div class="w-32 text-right">
                <Show
                    when={props.row.outlook.synergy}
                    fallback={
                        <span class="text-neutral-400 text-[12px]">
                            jamais ensemble
                        </span>
                    }
                >
                    {(s) => <SynergyBadge synergy={s()} />}
                </Show>
            </div>
        </div>
    );
}

// The patch's real synergies, and the pairs that hurt each other

function PatchSynergies(props: { data: PoolData; me: Side; partner: Side }) {
    const measured = createMemo(() =>
        pairOutlooks(props.data, props.me.role, props.partner.role, {
            minPickrate: COMMON_PICKRATE,
        }).filter((o) => o.synergy),
    );
    const real = createMemo(() =>
        measured().filter((o) => o.synergy!.significant),
    );
    const delta = (o: PairOutlook) => o.synergy!.delta;
    const best = () =>
        real()
            .filter((o) => delta(o) > 0)
            .sort((a, b) => delta(b) - delta(a))
            .slice(0, 6);
    const worst = () =>
        real()
            .filter((o) => delta(o) < 0)
            .sort((a, b) => delta(a) - delta(b))
            .slice(0, 6);
    const range = () => {
        const deltas = measured().map(delta);
        if (!deltas.length) return { min: 0, max: 0 };
        return { min: Math.min(...deltas), max: Math.max(...deltas) };
    };

    return (
        <div class="flex flex-col gap-3">
            <h4 class="font-header text-neutral-300 text-[13px] font-medium">
                Les synergies du patch
            </h4>
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <SynergyList
                    title="Se renforcent"
                    tone="text-green-300"
                    pairs={best()}
                />
                <SynergyList
                    title="À éviter ensemble"
                    tone="text-red-300"
                    pairs={worst()}
                />
            </div>
            <p class="text-neutral-400 text-[12px]">
                {count(real().length)} paires sur {count(measured().length)}{" "}
                sortent du bruit à deux écarts-types ; le hasard seul en ferait
                sortir environ{" "}
                {count(
                    Math.round(measured().length * CHANCE_OUTSIDE_TWO_ERRORS),
                )}
                , d'où des pistes plutôt que des certitudes. Une fois pondérée,
                la synergie va de {signedPoints(range().min)} à{" "}
                {signedPoints(range().max)} : elle départage deux choix proches,
                la force de chaque champion pèse en général davantage.
            </p>
        </div>
    );
}

function SynergyList(props: {
    title: string;
    tone: string;
    pairs: PairOutlook[];
}) {
    const name = useChampionName();
    return (
        <div class="flex flex-col gap-2">
            <span class={cn("font-semibold text-[13px]", props.tone)}>
                {props.title}
            </span>
            <Show
                when={props.pairs.length}
                fallback={
                    <span class="text-neutral-400 text-[13px]">
                        Aucune paire hors du bruit.
                    </span>
                }
            >
                <For each={props.pairs}>
                    {(o) => (
                        <div
                            class="flex items-center gap-3 rounded-lg bg-black/30 p-2"
                            title={synergyDetails(o.synergy!)}
                        >
                            <PairIcons
                                mine={o.mine.championKey}
                                theirs={o.theirs.championKey}
                                size={32}
                            />
                            <div class="flex min-w-0 flex-1 flex-col leading-tight">
                                <span class="truncate text-[12px]">
                                    {name(o.mine.championKey)} +{" "}
                                    {name(o.theirs.championKey)}
                                </span>
                                <span class="text-[11px] text-neutral-400">
                                    {count(Math.round(o.synergy!.games))}{" "}
                                    parties ensemble
                                </span>
                            </div>
                            <div class="flex flex-col items-end leading-tight">
                                <span
                                    class={cn(
                                        "font-semibold text-[13px]",
                                        props.tone,
                                    )}
                                >
                                    {signedPoints(o.synergy!.delta)}
                                </span>
                                <span class="text-[11px] text-neutral-400">
                                    ± {points(o.synergy!.error)}
                                </span>
                            </div>
                        </div>
                    )}
                </For>
            </Show>
        </div>
    );
}
