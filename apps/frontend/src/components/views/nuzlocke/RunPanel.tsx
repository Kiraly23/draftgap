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
    BoxChampion,
    BoxSlot,
    JournalEntry,
    MissedCapture,
    NuzlockeRun,
    NuzlockeState,
    WINS_PER_ARENA,
    chanceToReach,
    slotKey,
} from "@draftgap/core/src/nuzlocke/nuzlocke";
import { useNuzlocke } from "../../../contexts/NuzlockeContext";
import { useDataset } from "../../../contexts/DatasetContext";
import { useUser } from "../../../contexts/UserContext";
import { useDraft } from "../../../contexts/DraftContext";
import { championName } from "../../../utils/i18n";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { Button } from "../../common/Button";
import { cn } from "../../../utils/style";
import { formatDay, formatMoment } from "./format";

const ORIGIN_LABEL: Record<BoxChampion["origin"], string> = {
    starter: "Starter",
    capture: "Capture",
    shiny: "Capture libre",
    manual: "Ajouté à la main",
};

const MISSED_LABEL: Record<MissedCapture, string> = {
    unknown: "adversaire illisible",
    dupe: "déjà dans la box ou mort",
    offrole: "ne se joue pas dans ce rôle",
};

/** The box size the odds line aims at, the same from setup to wipe. */
export const boxGoal = (size: number) => Math.max(10, size + 5);

export const plural = (count: number, word: string) =>
    `${count} ${word}${count > 1 ? "s" : ""}`;

/**
 * A run's winrate shrunk towards 50% by 10 games each way, so three lucky
 * wins do not promise much.
 */
function shrunkWinrate(wins: number, losses: number) {
    return (wins + 10) / (wins + losses + 20);
}

/** What only the run's owner can do; absent on a premade's run. */
export type RunControls = {
    revive: (slot: BoxSlot) => void;
    capture: (slot: BoxSlot) => void;
    kill: (slot: BoxSlot) => void;
    undoLastAction: () => void;
    toggleIgnored: (gameId: number) => void;
    setNickname: (slot: BoxSlot, nickname: string) => void;
};

export function RunPanel(props: {
    run: NuzlockeRun;
    state: NuzlockeState;
    /** Above the stats: sync, sharing, the table filter. */
    toolbar?: JSXElement;
    controls?: RunControls;
}) {
    const { dataset } = useDataset();
    const { config } = useUser();
    const { ownedChampions } = useDraft();

    const [correcting, setCorrecting] = createSignal(false);
    const controls = () => props.controls;
    const byRole = () =>
        props.run.mode === "lane" && props.run.roles.length > 1;

    const known = (key: string | undefined): key is string =>
        !!key && !!dataset()?.championData[key];
    const name = (key: string | undefined) =>
        known(key) ? championName(dataset()!.championData[key], config) : "?";
    /** The nickname when there is one. */
    const label = (slot: BoxSlot) =>
        props.run.nicknames[slotKey(slot)] ?? name(slot.championKey);
    /** "Ahri Mid" in a run over several roles, "Ahri" otherwise. */
    const slotName = (slot: BoxSlot) =>
        byRole() && slot.role !== undefined
            ? `${label(slot)} ${displayNameByRole[slot.role]}`
            : label(slot);

    const owns = (key: string) =>
        ownedChampions().size === 0 || ownedChampions().has(key);

    const target = () => boxGoal(props.state.box.length);
    const odds = createMemo(() =>
        chanceToReach(
            props.state.box.length,
            target(),
            shrunkWinrate(props.state.wins, props.state.losses),
        ),
    );
    const toNextArena = () =>
        WINS_PER_ARENA - (props.state.wins % WINS_PER_ARENA);

    const groups = () =>
        byRole()
            ? props.run.roles.map((role) => ({
                  role: role as Role | undefined,
                  champions: props.state.box.filter((c) => c.role === role),
              }))
            : [{ role: undefined, champions: props.state.box }];

    const card = (champion: BoxChampion, dead: boolean) => {
        const c = controls();
        // Read by the card, so it follows the "Corrections" box
        const action = () =>
            !c
            ? undefined
            : dead
              ? props.state.revives > 0 || correcting()
                  ? {
                        label:
                            props.state.revives > 0 ? "Rappel" : "Ressusciter",
                        primary: props.state.revives > 0,
                        onClick: () => c.revive(champion),
                    }
                  : undefined
              : correcting()
                ? { label: "Tuer", onClick: () => c.kill(champion) }
                : undefined;

        return (
            <ChampionCard
                champion={champion}
                dead={dead}
                known={known(champion.championKey)}
                name={name(champion.championKey)}
                nickname={props.run.nicknames[champion.key]}
                showRole={byRole() && dead}
                unowned={!dead && !!c && !owns(champion.championKey)}
                killedBy={
                    champion.killedBy ? name(champion.killedBy) : undefined
                }
                onRename={
                    c ? (nick) => c.setNickname(champion, nick) : undefined
                }
                action={action()}
            />
        );
    };

    return (
        <div class="flex flex-col gap-8 font-body">
            <Show when={props.state.wiped}>
                <div class="rounded-md border border-red-500/50 bg-red-500/10 p-4">
                    <div class="text-red-400 text-[16px] font-semibold">
                        Wipe
                    </div>
                    <p class="text-neutral-300 mt-1">
                        Plus aucun champion vivant et plus de rappel.{" "}
                        {plural(props.state.wins, "victoire")},{" "}
                        {plural(props.state.losses, "défaite")}, une box qui est
                        montée jusqu'à {plural(props.state.peak, "champion")}.
                    </p>
                </div>
            </Show>

            <section class="flex flex-wrap gap-x-8 gap-y-3 items-end">
                <Stat label="Vivants" value={props.state.box.length} />
                <Stat label="Morts" value={props.state.graveyard.length} />
                <Stat
                    label="Bilan"
                    value={`${props.state.wins}V ${props.state.losses}D`}
                />
                <Stat
                    label="Arènes"
                    value={props.state.arenas}
                    hint={`prochaine dans ${plural(toNextArena(), "victoire")}`}
                />
                <Stat
                    label="Rappels"
                    value={props.state.revives}
                    highlight={props.state.revives > 0}
                />
                <Stat
                    label="Captures libres"
                    value={props.state.freeCaptures}
                    highlight={props.state.freeCaptures > 0}
                />
                <Stat label="Box max" value={props.state.peak} />
            </section>

            <Show when={!props.state.wiped}>
                <p class="text-neutral-500 -mt-4 text-[13px]">
                    {Math.round(odds() * 100)} % de chances d'atteindre{" "}
                    {target()} champions avant le wipe, au winrate de la run
                    ramené vers 50 %, sans compter les rappels.
                </p>
            </Show>

            <Show when={props.toolbar || controls()}>
                <section class="flex flex-wrap items-center gap-x-6 gap-y-3">
                    {props.toolbar}
                    <Show when={controls()}>
                        <label class="flex items-center gap-2 ml-auto text-neutral-400">
                            <input
                                type="checkbox"
                                checked={correcting()}
                                onChange={(e) =>
                                    setCorrecting(e.currentTarget.checked)
                                }
                            />
                            Corrections
                        </label>
                    </Show>
                </section>
            </Show>

            <Show when={controls()}>
                {(c) => (
                    <>
                        <Show
                            when={props.state.freeCaptures > 0 || correcting()}
                        >
                            <CapturePicker
                                run={props.run}
                                free={props.state.freeCaptures > 0}
                                seen={
                                    new Set([
                                        ...props.state.box.map((b) => b.key),
                                        ...props.state.graveyard.map(
                                            (b) => b.key,
                                        ),
                                    ])
                                }
                                onCapture={(slot) => c().capture(slot)}
                            />
                        </Show>
                        <Show
                            when={correcting() && props.run.actions.length > 0}
                        >
                            <div>
                                <Button
                                    variant="secondary"
                                    class="text-[13px]"
                                    onClick={() => c().undoLastAction()}
                                >
                                    Annuler la dernière action manuelle
                                </Button>
                            </div>
                        </Show>
                    </>
                )}
            </Show>

            <section class="flex flex-col gap-3">
                <h3 class="font-semibold text-[14px]">
                    Box · {props.state.box.length}
                </h3>
                <Show
                    when={props.state.box.length}
                    fallback={<span class="text-neutral-500">Box vide.</span>}
                >
                    <For each={groups()}>
                        {(group) => (
                            <div class="flex flex-col gap-2">
                                <Show when={group.role !== undefined}>
                                    <div class="flex items-center gap-2 text-neutral-400 text-[13px]">
                                        <RoleIcon
                                            role={group.role!}
                                            class="h-5"
                                        />
                                        {displayNameByRole[group.role!]} ·{" "}
                                        {group.champions.length}
                                    </div>
                                </Show>
                                <div class="grid gap-3 grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
                                    <For each={group.champions}>
                                        {(champion) => card(champion, false)}
                                    </For>
                                </div>
                            </div>
                        )}
                    </For>
                </Show>
            </section>

            <Show when={props.state.graveyard.length}>
                <section class="flex flex-col gap-3">
                    <h3 class="font-semibold text-[14px]">
                        Cimetière · {props.state.graveyard.length}
                    </h3>
                    <div class="grid gap-3 grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
                        <For each={props.state.graveyard}>
                            {(champion) => card(champion, true)}
                        </For>
                    </div>
                </section>
            </Show>

            <section class="flex flex-col gap-2">
                <h3 class="font-semibold text-[14px]">Journal</h3>
                <Show
                    when={props.state.journal.length}
                    fallback={
                        <span class="text-neutral-500">
                            Aucune partie depuis le début de la run. Elles
                            apparaissent ici au retour au menu du client.
                        </span>
                    }
                >
                    <For each={props.state.journal}>
                        {(entry) => (
                            <JournalLine
                                entry={entry}
                                hardcore={props.run.mode === "hardcore"}
                                name={name}
                                slotName={slotName}
                                onToggleIgnored={controls()?.toggleIgnored}
                            />
                        )}
                    </For>
                </Show>
            </section>
        </div>
    );
}

function Stat(props: {
    label: string;
    value: string | number;
    hint?: string;
    highlight?: boolean;
}) {
    return (
        <div class="flex flex-col">
            <span class="text-neutral-500 text-[12px]">{props.label}</span>
            <span
                class={cn(
                    "text-[20px] font-semibold tabular-nums",
                    props.highlight && "text-sky-400",
                )}
            >
                {props.value}
            </span>
            <Show when={props.hint}>
                <span class="text-neutral-500 text-[12px]">{props.hint}</span>
            </Show>
        </div>
    );
}

function ChampionCard(props: {
    champion: BoxChampion;
    known: boolean;
    name: string;
    nickname?: string;
    dead?: boolean;
    showRole?: boolean;
    unowned?: boolean;
    killedBy?: string;
    onRename?: (nickname: string) => void;
    action?: { label: string; onClick: () => void; primary?: boolean };
}) {
    const [editing, setEditing] = createSignal(false);

    return (
        <div
            class={cn(
                "flex gap-3 items-center rounded-md bg-primary p-2",
                props.dead && "opacity-60",
            )}
        >
            <Show
                when={props.known}
                fallback={<div class="w-12 h-12 bg-neutral-800 rounded-sm" />}
            >
                <ChampionIcon
                    championKey={props.champion.championKey}
                    size={48}
                    class={props.dead ? "grayscale" : undefined}
                />
            </Show>
            <div class="flex flex-col min-w-0 flex-1">
                <div class="flex items-center gap-1 min-w-0">
                    <Show
                        when={
                            props.showRole && props.champion.role !== undefined
                        }
                    >
                        <RoleIcon
                            role={props.champion.role!}
                            class="h-4 shrink-0"
                        />
                    </Show>
                    <Show
                        when={editing()}
                        fallback={
                            <button
                                class="text-left truncate hover:text-sky-300 disabled:hover:text-inherit"
                                title={
                                    props.onRename
                                        ? "Cliquer pour donner un surnom"
                                        : undefined
                                }
                                disabled={!props.onRename}
                                onClick={() => setEditing(true)}
                            >
                                {props.nickname ?? props.name}
                            </button>
                        }
                    >
                        <input
                            ref={(el) => setTimeout(() => el.focus())}
                            value={props.nickname ?? ""}
                            placeholder={props.name}
                            class="bg-neutral-900 border border-neutral-700 rounded-sm px-1 min-w-0 text-[13px]"
                            onKeyDown={(e) => {
                                if (e.key === "Enter") e.currentTarget.blur();
                                if (e.key === "Escape") setEditing(false);
                            }}
                            onBlur={(e) => {
                                props.onRename?.(e.currentTarget.value);
                                setEditing(false);
                            }}
                        />
                    </Show>
                </div>
                <span class="text-neutral-500 truncate text-[12px]">
                    <Show when={props.nickname}>{props.name} · </Show>
                    {props.champion.wins}V {props.champion.losses}D ·{" "}
                    {ORIGIN_LABEL[props.champion.origin]}
                </span>
                <Show when={props.dead}>
                    <span class="text-red-400/80 truncate text-[12px]">
                        Mort
                        {props.killedBy ? ` contre ${props.killedBy}` : ""}
                        {props.champion.diedAt
                            ? ` le ${formatDay(props.champion.diedAt)}`
                            : ""}
                    </span>
                </Show>
                <Show when={props.unowned}>
                    <span class="text-yellow-500 text-[12px]">Pas possédé</span>
                </Show>
            </div>
            <Show when={props.action}>
                {(action) => (
                    <Button
                        variant={action().primary ? "primary" : "secondary"}
                        class="px-2 text-[13px]"
                        onClick={() => action().onClick()}
                    >
                        {action().label}
                    </Button>
                )}
            </Show>
        </div>
    );
}

function CapturePicker(props: {
    run: NuzlockeRun;
    free: boolean;
    /** Slot keys already in the box or the graveyard. */
    seen: Set<string>;
    onCapture: (slot: BoxSlot) => void;
}) {
    const { dataset } = useDataset();
    const { config } = useUser();
    const nuzlocke = useNuzlocke();
    const [query, setQuery] = createSignal("");
    // The roles of a run never change once it started
    // eslint-disable-next-line solid/reactivity
    const [role, setRole] = createSignal<Role | undefined>(props.run.roles[0]);

    const hardcore = () => props.run.mode === "hardcore";
    const slotFor = (championKey: string): BoxSlot =>
        hardcore() ? { championKey } : { championKey, role: role() };

    const champions = createMemo(() =>
        Object.values(dataset()!.championData)
            .filter(
                (c) =>
                    !props.seen.has(slotKey(slotFor(c.key))) &&
                    (hardcore() || nuzlocke.canPlay()(c.key, role()!)),
            )
            .map((c) => ({ key: c.key, name: championName(c, config) }))
            .sort((a, b) => a.name.localeCompare(b.name)),
    );
    const selected = () =>
        champions().find(
            (c) => c.name.toLowerCase() === query().trim().toLowerCase(),
        );

    return (
        <form
            class="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
                e.preventDefault();
                const champion = selected();
                if (!champion) return;
                props.onCapture(slotFor(champion.key));
                setQuery("");
            }}
        >
            <label class="flex flex-col gap-1">
                <span class="text-neutral-400 text-[13px]">
                    {props.free
                        ? "Capture libre : le champion de ton choix"
                        : "Ajouter un champion à la main"}
                </span>
                <input
                    list="nuzlocke-champions"
                    value={query()}
                    onInput={(e) => setQuery(e.currentTarget.value)}
                    placeholder="Jinx"
                    class="bg-primary border border-neutral-700 rounded-md px-3 py-1"
                />
                <datalist id="nuzlocke-champions">
                    <For each={champions()}>
                        {(c) => <option value={c.name} />}
                    </For>
                </datalist>
            </label>
            <Show when={props.run.roles.length > 1}>
                <div class="flex gap-1">
                    <For each={props.run.roles}>
                        {(r) => (
                            <button
                                type="button"
                                title={displayNameByRole[r]}
                                onClick={() => setRole(r)}
                                class={cn(
                                    "p-1 rounded-md border transition",
                                    role() === r
                                        ? "border-neutral-300 bg-neutral-800"
                                        : "border-neutral-700 opacity-60 hover:opacity-100",
                                )}
                            >
                                <RoleIcon role={r} class="h-6" />
                            </button>
                        )}
                    </For>
                </div>
            </Show>
            <Button
                type="submit"
                variant={props.free ? "primary" : "secondary"}
                class="text-[13px]"
                disabled={!selected()}
            >
                Capturer
            </Button>
        </form>
    );
}

function JournalLine(props: {
    entry: JournalEntry;
    hardcore: boolean;
    name: (key: string | undefined) => string;
    slotName: (slot: BoxSlot) => string;
    onToggleIgnored?: (gameId: number) => void;
}) {
    const game = () => ("game" in props.entry ? props.entry.game : undefined);
    const opponent = () => {
        const e = props.entry;
        const g = game();
        if (!g) return undefined;
        const role =
            g.role ??
            (e.kind === "win" || e.kind === "loss" ? e.slot.role : undefined);
        const key = role !== undefined ? g.enemies[role] : undefined;
        return key ? props.name(key) : undefined;
    };
    const vs = () => (opponent() ? ` contre ${opponent()}` : "");
    const playedRole = () => {
        const g = game();
        return g?.role !== undefined ? ` en ${displayNameByRole[g.role]}` : "";
    };

    return (
        <div class="flex items-baseline gap-3 py-1 border-b border-neutral-800">
            <span class="text-neutral-500 w-32 shrink-0 text-[13px]">
                {formatMoment(props.entry.at)}
            </span>
            <span class="flex-1">
                <Switch>
                    <Match when={props.entry.kind === "win" && props.entry}>
                        {(e) => {
                            const entry = e() as Extract<
                                JournalEntry,
                                { kind: "win" }
                            >;
                            return (
                                <>
                                    <span class="text-winrate-good">
                                        Victoire
                                    </span>{" "}
                                    avec {props.slotName(entry.slot)}
                                    {vs()}
                                    {" → "}
                                    <Show
                                        when={entry.capture}
                                        fallback={
                                            <span class="text-neutral-500">
                                                pas de capture (
                                                {MISSED_LABEL[entry.missed!]})
                                            </span>
                                        }
                                    >
                                        {(capture) => (
                                            <span class="text-sky-400">
                                                capture{" "}
                                                {props.slotName(capture())}
                                                {props.hardcore
                                                    ? " (rencontre au hasard)"
                                                    : ""}
                                            </span>
                                        )}
                                    </Show>
                                    <Show when={entry.arena}>
                                        <span class="text-yellow-400">
                                            {" "}
                                            · Arène {entry.arena} : +1 rappel
                                        </span>
                                    </Show>
                                    <Show when={entry.game.pentaKill}>
                                        <span class="text-yellow-400">
                                            {" "}
                                            · Pentakill : capture libre
                                        </span>
                                    </Show>
                                </>
                            );
                        }}
                    </Match>
                    <Match when={props.entry.kind === "loss" && props.entry}>
                        {(e) => {
                            const entry = e() as Extract<
                                JournalEntry,
                                { kind: "loss" }
                            >;
                            return (
                                <>
                                    <span class="text-winrate-shiggo">
                                        Défaite
                                    </span>{" "}
                                    avec {props.slotName(entry.slot)}
                                    {vs()}
                                    {" → "}
                                    <span class="text-red-400">
                                        {props.slotName(entry.slot)} meurt
                                    </span>
                                    <Show when={entry.game.pentaKill}>
                                        <span class="text-yellow-400">
                                            {" "}
                                            · Pentakill : capture libre
                                        </span>
                                    </Show>
                                </>
                            );
                        }}
                    </Match>
                    <Match when={props.entry.kind === "outside" && props.entry}>
                        {(e) => {
                            const entry = e() as Extract<
                                JournalEntry,
                                { kind: "outside" }
                            >;
                            return (
                                <span class="text-neutral-500">
                                    {entry.game.win ? "Victoire" : "Défaite"}{" "}
                                    avec {props.name(entry.game.championKey)}
                                    {playedRole()},{" "}
                                    {entry.reason === "offrole"
                                        ? "pas dans la box pour ce rôle"
                                        : "hors box"}{" "}
                                    : ne compte pas
                                </span>
                            );
                        }}
                    </Match>
                    <Match when={props.entry.kind === "ignored" && game()}>
                        {(g) => (
                            <span class="text-neutral-500 line-through">
                                {g().win ? "Victoire" : "Défaite"} avec{" "}
                                {props.name(g().championKey)}
                            </span>
                        )}
                    </Match>
                    <Match
                        when={
                            (props.entry.kind === "revive" ||
                                props.entry.kind === "capture" ||
                                props.entry.kind === "kill") &&
                            props.entry
                        }
                    >
                        {(e) => {
                            const entry = e() as Extract<
                                JournalEntry,
                                { kind: "revive" | "capture" | "kill" }
                            >;
                            const who = props.slotName(entry.slot);
                            if (entry.kind === "kill") {
                                return (
                                    <span class="text-neutral-400">
                                        {who} retiré de la box à la main
                                    </span>
                                );
                            }
                            if (entry.kind === "revive") {
                                return entry.spent ? (
                                    <span class="text-yellow-400">
                                        Rappel : {who} revient dans la box
                                    </span>
                                ) : (
                                    <span class="text-neutral-400">
                                        {who} ressuscité à la main
                                    </span>
                                );
                            }
                            return entry.spent ? (
                                <span class="text-sky-400">
                                    Capture libre : {who}
                                </span>
                            ) : (
                                <span class="text-neutral-400">
                                    {who} ajouté à la main
                                </span>
                            );
                        }}
                    </Match>
                </Switch>
            </span>
            <Show
                when={
                    props.onToggleIgnored &&
                    game() &&
                    props.entry.kind !== "outside"
                }
            >
                <button
                    class="text-neutral-500 hover:text-neutral-200 text-[12px]"
                    title={
                        props.entry.kind === "ignored"
                            ? "Compter cette partie dans la run"
                            : "Partie mal lue ou autofill : la retirer de la run"
                    }
                    onClick={() => props.onToggleIgnored!(game()!.gameId)}
                >
                    {props.entry.kind === "ignored" ? "Compter" : "Ignorer"}
                </button>
            </Show>
        </div>
    );
}
