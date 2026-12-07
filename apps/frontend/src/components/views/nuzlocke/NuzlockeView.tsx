import { createMemo, createSignal, For, Match, Show, Switch } from "solid-js";
import { Role, displayNameByRole } from "@draftgap/core/src/models/Role";
import {
    BoxChampion,
    JournalEntry,
    MissedCapture,
    NuzlockeGame,
    WINS_PER_ARENA,
    chanceToReach,
} from "@draftgap/core/src/nuzlocke/nuzlocke";
import { useNuzlocke } from "../../../contexts/NuzlockeContext";
import { useDataset } from "../../../contexts/DatasetContext";
import { useUser } from "../../../contexts/UserContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useMedia } from "../../../hooks/useMedia";
import { championName } from "../../../utils/i18n";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { Button } from "../../common/Button";
import { Switch as Toggle } from "../../common/Switch";
import { cn } from "../../../utils/style";
import { NuzlockeSetup } from "./NuzlockeSetup";
import { formatDay, formatMoment } from "./format";

const ORIGIN_LABEL: Record<BoxChampion["origin"], string> = {
    starter: "Starter",
    capture: "Capture",
    shiny: "Capture libre",
    manual: "Ajouté à la main",
};

const MISSED_LABEL: Record<MissedCapture, string> = {
    unknown: "adversaire de lane illisible",
    dupe: "déjà dans ta box ou mort",
    offrole: "ne se joue pas dans ton rôle",
};

/**
 * A box champion in a game: a chance of growing the box at a winrate shrunk
 * towards 50% by 10 games each way, so three lucky wins do not promise much.
 */
function shrunkWinrate(wins: number, losses: number) {
    return (wins + 10) / (wins + losses + 20);
}

const plural = (count: number, word: string) =>
    `${count} ${word}${count > 1 ? "s" : ""}`;

export default function NuzlockeView() {
    const { run } = useNuzlocke();
    return (
        <Show when={run()} fallback={<NuzlockeSetup />}>
            <NuzlockeRun />
        </Show>
    );
}

function NuzlockeRun() {
    const { dataset } = useDataset();
    const { config } = useUser();
    const { ownedChampions } = useDraft();
    const { isDesktop } = useMedia();
    const nuzlocke = useNuzlocke();
    const run = () => nuzlocke.run()!;
    const state = () => nuzlocke.state()!;

    const [correcting, setCorrecting] = createSignal(false);
    const [confirmEnd, setConfirmEnd] = createSignal(false);

    const known = (key: string | undefined): key is string =>
        !!key && !!dataset()?.championData[key];
    const name = (key: string | undefined) =>
        known(key) ? championName(dataset()!.championData[key], config) : "?";
    /** The nickname when there is one. */
    const label = (key: string) => run().nicknames[key] ?? name(key);

    const owns = (key: string) =>
        ownedChampions().size === 0 || ownedChampions().has(key);

    const odds = createMemo(() =>
        chanceToReach(
            state().box.length,
            Math.max(10, state().box.length + 5),
            shrunkWinrate(state().wins, state().losses),
        ),
    );

    return (
        <div class="flex flex-col gap-8 font-body">
            <header class="flex flex-wrap items-center gap-4">
                <RoleIcon role={run().role} class="h-10" />
                <div class="flex flex-col">
                    <span class="text-3xl uppercase font-semibold">
                        Nuzlocke {displayNameByRole[run().role]}
                    </span>
                    <span class="text-neutral-500">
                        Depuis le {formatDay(run().startedAt)}
                    </span>
                </div>
                <div class="ml-auto flex items-center gap-2">
                    <Show
                        when={confirmEnd()}
                        fallback={
                            <Button
                                variant="secondary"
                                class="text-base"
                                onClick={() => setConfirmEnd(true)}
                            >
                                {state().wiped ? "Nouvelle run" : "Abandonner"}
                            </Button>
                        }
                    >
                        <span class="text-neutral-400">
                            {state().wiped
                                ? "Archiver cette run ?"
                                : "Abandonner la run ?"}
                        </span>
                        <Button
                            class="text-base"
                            onClick={() => nuzlocke.endRun()}
                        >
                            Oui
                        </Button>
                        <Button
                            variant="secondary"
                            class="text-base"
                            onClick={() => setConfirmEnd(false)}
                        >
                            Non
                        </Button>
                    </Show>
                </div>
            </header>

            <Show when={state().wiped}>
                <div class="rounded-md border border-red-500/50 bg-red-500/10 p-4">
                    <div class="text-3xl uppercase font-semibold text-red-400">
                        Wipe
                    </div>
                    <p class="text-neutral-300 mt-1">
                        Plus aucun champion vivant et plus de rappel.{" "}
                        {plural(state().wins, "victoire")},{" "}
                        {plural(state().losses, "défaite")}, une box qui est
                        montée jusqu'à {plural(state().peak, "champion")}.
                    </p>
                </div>
            </Show>

            <section class="flex flex-wrap gap-x-8 gap-y-3 items-end">
                <Stat label="Vivants" value={state().box.length} />
                <Stat label="Morts" value={state().graveyard.length} />
                <Stat
                    label="Bilan"
                    value={`${state().wins}V ${state().losses}D`}
                />
                <Stat
                    label="Arènes"
                    value={state().arenas}
                    hint={`prochaine dans ${
                        WINS_PER_ARENA - (state().wins % WINS_PER_ARENA)
                    } victoire${
                        WINS_PER_ARENA - (state().wins % WINS_PER_ARENA) > 1
                            ? "s"
                            : ""
                    }`}
                />
                <Stat
                    label="Rappels"
                    value={state().revives}
                    highlight={state().revives > 0}
                />
                <Stat
                    label="Captures libres"
                    value={state().freeCaptures}
                    highlight={state().freeCaptures > 0}
                />
                <Stat label="Box max" value={state().peak} />
            </section>

            <Show when={!state().wiped}>
                <p class="text-neutral-500 text-sm -mt-4">
                    {Math.round(odds() * 100)} % de chances d'atteindre{" "}
                    {Math.max(10, state().box.length + 5)} champions avant le
                    wipe, à ton winrate de run ramené vers 50 %, sans compter
                    les rappels.
                </p>
            </Show>

            <section class="flex flex-wrap items-center gap-x-6 gap-y-3">
                <label class="flex items-center gap-3">
                    <Toggle
                        checked={run().onlyBox}
                        onChange={(checked: boolean) =>
                            nuzlocke.setOnlyBox(checked)
                        }
                    />
                    <span>Ne me suggérer que ma box dans la draft</span>
                </label>
                <Show
                    when={isDesktop}
                    fallback={
                        <span class="text-neutral-500 text-sm">
                            La box se met à jour depuis l'historique du client
                            LoL : seulement dans l'app desktop.
                        </span>
                    }
                >
                    <div class="flex items-center gap-3">
                        <Button
                            variant="secondary"
                            class="text-base"
                            disabled={nuzlocke.syncing()}
                            onClick={() => void nuzlocke.syncGames()}
                        >
                            {nuzlocke.syncing()
                                ? "Lecture…"
                                : "Lire mes parties"}
                        </Button>
                        <Show when={nuzlocke.syncError()}>
                            <span class="text-red-400 text-sm">
                                {nuzlocke.syncError()}
                            </span>
                        </Show>
                        <Show
                            when={!nuzlocke.syncError() && nuzlocke.lastSync()}
                        >
                            <span class="text-neutral-500 text-sm">
                                Lu à{" "}
                                {new Date(
                                    nuzlocke.lastSync()!,
                                ).toLocaleTimeString("fr-FR", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                })}
                            </span>
                        </Show>
                    </div>
                </Show>
                <label class="flex items-center gap-3 ml-auto">
                    <Toggle
                        checked={correcting()}
                        onChange={(checked: boolean) => setCorrecting(checked)}
                    />
                    <span class="text-neutral-400">Corrections</span>
                </label>
            </section>

            <Show when={state().freeCaptures > 0 || correcting()}>
                <CapturePicker
                    free={state().freeCaptures > 0}
                    exclude={
                        new Set([
                            ...state().box.map((c) => c.championKey),
                            ...state().graveyard.map((c) => c.championKey),
                        ])
                    }
                    onCapture={(key) => nuzlocke.capture(key)}
                />
            </Show>
            <Show when={correcting() && run().actions.length > 0}>
                <div>
                    <Button
                        variant="secondary"
                        class="text-base"
                        onClick={() => nuzlocke.undoLastAction()}
                    >
                        Annuler la dernière action manuelle
                    </Button>
                </div>
            </Show>

            <section class="flex flex-col gap-3">
                <h3 class="uppercase text-lg font-semibold">
                    Box · {state().box.length}
                </h3>
                <Show
                    when={state().box.length}
                    fallback={<span class="text-neutral-500">Box vide.</span>}
                >
                    <div class="grid gap-3 grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
                        <For each={state().box}>
                            {(champion) => (
                                <ChampionCard
                                    champion={champion}
                                    known={known(champion.championKey)}
                                    name={name(champion.championKey)}
                                    nickname={
                                        run().nicknames[champion.championKey]
                                    }
                                    unowned={!owns(champion.championKey)}
                                    onRename={(nick) =>
                                        nuzlocke.setNickname(
                                            champion.championKey,
                                            nick,
                                        )
                                    }
                                    action={
                                        correcting()
                                            ? {
                                                  label: "Tuer",
                                                  onClick: () =>
                                                      nuzlocke.kill(
                                                          champion.championKey,
                                                      ),
                                              }
                                            : undefined
                                    }
                                />
                            )}
                        </For>
                    </div>
                </Show>
            </section>

            <Show when={state().graveyard.length}>
                <section class="flex flex-col gap-3">
                    <h3 class="uppercase text-lg font-semibold">
                        Cimetière · {state().graveyard.length}
                    </h3>
                    <div class="grid gap-3 grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
                        <For each={state().graveyard}>
                            {(champion) => (
                                <ChampionCard
                                    champion={champion}
                                    dead
                                    known={known(champion.championKey)}
                                    name={name(champion.championKey)}
                                    nickname={
                                        run().nicknames[champion.championKey]
                                    }
                                    killedBy={
                                        champion.killedBy
                                            ? name(champion.killedBy)
                                            : undefined
                                    }
                                    action={
                                        state().revives > 0 || correcting()
                                            ? {
                                                  label:
                                                      state().revives > 0
                                                          ? "Rappel"
                                                          : "Ressusciter",
                                                  primary: state().revives > 0,
                                                  onClick: () =>
                                                      nuzlocke.revive(
                                                          champion.championKey,
                                                      ),
                                              }
                                            : undefined
                                    }
                                />
                            )}
                        </For>
                    </div>
                </section>
            </Show>

            <section class="flex flex-col gap-2">
                <h3 class="uppercase text-lg font-semibold">Journal</h3>
                <Show
                    when={state().journal.length}
                    fallback={
                        <span class="text-neutral-500">
                            Aucune partie depuis le début de la run. Elles
                            apparaissent ici quand tu reviens au menu du client.
                        </span>
                    }
                >
                    <For each={state().journal}>
                        {(entry) => (
                            <JournalLine
                                entry={entry}
                                name={name}
                                label={label}
                                role={run().role}
                                onToggleIgnored={nuzlocke.toggleIgnored}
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
            <span class="text-xs uppercase text-neutral-500">
                {props.label}
            </span>
            <span
                class={cn(
                    "text-2xl font-semibold",
                    props.highlight && "text-sky-400",
                )}
            >
                {props.value}
            </span>
            <Show when={props.hint}>
                <span class="text-xs text-neutral-500">{props.hint}</span>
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
                <Show
                    when={editing()}
                    fallback={
                        <button
                            class="uppercase text-left truncate hover:text-sky-300 disabled:hover:text-inherit"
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
                        class="bg-neutral-900 border border-neutral-700 rounded-sm px-1 text-sm"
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
                <span class="text-xs text-neutral-500 truncate">
                    <Show when={props.nickname}>{props.name} · </Show>
                    {props.champion.wins}V {props.champion.losses}D ·{" "}
                    {ORIGIN_LABEL[props.champion.origin]}
                </span>
                <Show when={props.dead}>
                    <span class="text-xs text-red-400/80 truncate">
                        Mort
                        {props.killedBy ? ` contre ${props.killedBy}` : ""}
                        {props.champion.diedAt
                            ? ` le ${formatDay(props.champion.diedAt)}`
                            : ""}
                    </span>
                </Show>
                <Show when={props.unowned}>
                    <span class="text-xs text-yellow-500">Pas possédé</span>
                </Show>
            </div>
            <Show when={props.action}>
                {(action) => (
                    <Button
                        variant={action().primary ? "primary" : "secondary"}
                        class="text-sm px-2"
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
    free: boolean;
    exclude: Set<string>;
    onCapture: (championKey: string) => void;
}) {
    const { dataset } = useDataset();
    const { config } = useUser();
    const nuzlocke = useNuzlocke();
    const [query, setQuery] = createSignal("");

    const champions = createMemo(() =>
        Object.values(dataset()!.championData)
            .filter(
                (c) => !props.exclude.has(c.key) && nuzlocke.canPlay()(c.key),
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
            class="flex items-end gap-3"
            onSubmit={(e) => {
                e.preventDefault();
                const champion = selected();
                if (!champion) return;
                props.onCapture(champion.key);
                setQuery("");
            }}
        >
            <label class="flex flex-col gap-1">
                <span class="text-sm uppercase text-neutral-400">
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
            <Button
                type="submit"
                variant={props.free ? "primary" : "secondary"}
                class="text-base"
                disabled={!selected()}
            >
                Capturer
            </Button>
        </form>
    );
}

function JournalLine(props: {
    entry: JournalEntry;
    name: (key: string | undefined) => string;
    label: (key: string) => string;
    /** The run's role, for a game where your own position was not read. */
    role: Role;
    onToggleIgnored: (gameId: number) => void;
}) {
    const game = (): NuzlockeGame | undefined =>
        "game" in props.entry ? props.entry.game : undefined;
    const opponent = () => {
        const g = game();
        if (!g) return undefined;
        const key = g.enemies[g.role ?? props.role];
        return key ? props.name(key) : undefined;
    };
    const vs = () => (opponent() ? ` contre ${opponent()}` : "");

    return (
        <div class="flex items-baseline gap-3 py-1 border-b border-neutral-800">
            <span class="text-neutral-500 text-sm w-32 shrink-0">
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
                                    avec {props.label(entry.game.championKey)}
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
                                        <span class="text-sky-400">
                                            capture {props.name(entry.capture)}
                                        </span>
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
                                    avec {props.label(entry.game.championKey)}
                                    {vs()}
                                    {" → "}
                                    <span class="text-red-400">
                                        {props.label(entry.game.championKey)}{" "}
                                        meurt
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
                    <Match when={props.entry.kind === "outside" && game()}>
                        {(g) => (
                            <span class="text-neutral-500">
                                {g().win ? "Victoire" : "Défaite"} avec{" "}
                                {props.name(g().championKey)}, hors box : ne
                                compte pas
                            </span>
                        )}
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
                            const who = props.label(entry.championKey);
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
            <Show when={game() && props.entry.kind !== "outside"}>
                <button
                    class="text-xs uppercase text-neutral-500 hover:text-neutral-200"
                    title={
                        props.entry.kind === "ignored"
                            ? "Compter cette partie dans la run"
                            : "Partie mal lue ou autofill : la retirer de la run"
                    }
                    onClick={() => props.onToggleIgnored(game()!.gameId)}
                >
                    {props.entry.kind === "ignored" ? "Compter" : "Ignorer"}
                </button>
            </Show>
        </div>
    );
}
