import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { createStore } from "solid-js/store";
import {
    knownChampions,
    PlanPick,
    planPool,
    PoolComparison,
    UNAVAILABLE,
} from "@draftgap/core/src/focus/pool-plan";
import { displayNameByRole, Role, ROLES } from "@draftgap/core/src/models/Role";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useDraftFilters } from "../../../contexts/DraftFiltersContext";
import { useDuo } from "../../../contexts/DuoContext";
import { useFocus } from "../../../contexts/FocusContext";
import { usePersonal } from "../../../contexts/PersonalContext";
import { useUser } from "../../../contexts/UserContext";
import { asRecord, readStored, writeStored } from "../../../utils/storage";
import { cn } from "../../../utils/style";
import { Button } from "../../common/Button";
import { ButtonGroup } from "../../common/ButtonGroup";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { usePoolData } from "../duo/parts";
import { percent, signedPoints } from "../duo/format";
import { ChampionPools } from "./ChampionPools";
import { FocusBlock, Muted, useChampionName } from "./FocusGameSection";

const POOL_PLAN_KEY = "draftgap-pool-plan";
const SIZES = [3, 4, 5].map((value) => ({ value, label: String(value) }));

type Wishes = { size: number; keep: string[]; exclude: string[] };
const NO_WISHES: Wishes = { size: 3, keep: [], exclude: [] };

function readWishes() {
    return readStored<Record<string, Wishes>>(
        POOL_PLAN_KEY,
        (value) =>
            Object.fromEntries(
                Object.entries(asRecord<Partial<Wishes>>(value)).map(
                    ([role, { size, keep, exclude }]) => [
                        role,
                        {
                            size: SIZES.some((s) => s.value === size)
                                ? size!
                                : NO_WISHES.size,
                            keep: Array.isArray(keep) ? keep : [],
                            exclude: Array.isArray(exclude) ? exclude : [],
                        },
                    ],
                ),
            ),
        () => ({}),
    );
}

/**
 * The champions you chose to play in a role, and which three to five the
 * statistics would have you practise. The second never changes the first.
 */
export function FocusPoolPlan() {
    const { config } = useUser();
    const { myRole } = useDraftFilters();
    const duo = useDuo();
    const [open, setOpen] = createSignal(false);
    const [chosenRole, setChosenRole] = createSignal<Role>();
    const role = () =>
        chosenRole() ?? config.focus?.role ?? myRole(duo.setup()?.myRole);

    return (
        <>
            <FocusBlock title="Mes pools">
                <div class="flex max-w-3xl flex-col gap-4 font-body">
                    <div class="flex gap-1" role="group" aria-label="Rôle">
                        <For each={ROLES}>
                            {(r) => (
                                <button
                                    type="button"
                                    title={displayNameByRole[r]}
                                    aria-label={displayNameByRole[r]}
                                    aria-pressed={role() === r}
                                    onClick={() => setChosenRole(r)}
                                    class={cn(
                                        "rounded-md border p-1.5 transition",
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
                    <ChampionPools role={role()} />
                </div>
            </FocusBlock>
            <FocusBlock title="Pool conseillé">
                <Show
                    when={open()}
                    fallback={
                        <div class="flex flex-wrap items-center gap-4 font-body">
                            <Button
                                variant="secondary"
                                onClick={() => setOpen(true)}
                            >
                                Choisir mes champions à travailler
                            </Button>
                            <Muted>
                                3 à 5 champions qui se complètent, et quoi jouer
                                quand l'un d'eux est banni.
                            </Muted>
                        </div>
                    }
                >
                    <Planner role={role()} />
                </Show>
            </FocusBlock>
        </>
    );
}

function Planner(props: { role: Role }) {
    const { dataset } = useDataset();
    const { config } = useUser();
    const personal = usePersonal();
    const { ownedChampions } = useDraft();
    const { gameLog } = useFocus();
    const duo = useDuo();
    const data = usePoolData();
    const name = useChampionName();

    const role = () => props.role;

    const [saved, setSaved] = createStore(readWishes());
    createEffect(() => void writeStored(POOL_PLAN_KEY, saved));
    const wishes = () => saved[role()] ?? NO_WISHES;
    const change = (next: Partial<Wishes>) =>
        setSaved(String(role()), { ...wishes(), ...next });

    const without = (keys: string[], key: string) =>
        keys.filter((k) => k !== key);
    const keep = (key: string) => {
        const { size } = wishes();
        change({
            // One more than the pool holds takes the place of the oldest
            keep: [...without(wishes().keep, key), key].slice(-size),
            exclude: without(wishes().exclude, key),
        });
    };
    const release = (key: string) =>
        change({ keep: without(wishes().keep, key) });
    const exclude = (key: string) =>
        change({
            keep: without(wishes().keep, key),
            exclude: [...without(wishes().exclude, key), key],
        });

    const known = createMemo(() => {
        const inRole = [
            ...Object.values(gameLog()).filter((g) => g.role === role()),
            ...personal.history().games.filter((g) => g.role === role()),
            // Games of the duo are played in the duo's roles
            ...(duo.setup()?.myRole === role()
                ? duo.allGames().map((g) => ({
                      gameId: g.gameId,
                      championKey: g.me.championKey,
                  }))
                : []),
        ];
        return knownChampions(inRole, {}, personal.history().mastery);
    });

    const plan = createMemo(() => {
        const d = data();
        if (!d) return undefined;
        const { size, keep, exclude } = wishes();
        // The client only lists your champions once it is connected
        const owned = ownedChampions();
        const unowned = owned.size
            ? Object.keys(d.patch.championData).filter(
                  (key) => !owned.has(key) && !keep.includes(key),
              )
            : [];
        return planPool(d, role(), {
            size,
            keep: [...keep],
            exclude: [...exclude, ...unowned],
            known: known(),
            pickrateHalf: config.pickrateHalf,
        });
    });

    /** Kept, but without a game in the role this patch to value it by. */
    const unvalued = () => {
        const picks = plan()?.picks.map((p) => p.championKey) ?? [];
        return data() ? wishes().keep.filter((k) => !picks.includes(k)) : [];
    };

    const champions = createMemo(() =>
        Object.keys(dataset()?.championData ?? {})
            // One without a game in the role could not be valued
            .filter(
                (key) =>
                    dataset()?.championData[key]?.statsByRole[role()]?.games,
            )
            .map((key) => ({ key, name: name(key) }))
            .sort((a, b) => a.name.localeCompare(b.name)),
    );
    const add = (input: HTMLInputElement) => {
        const query = input.value.trim().toLowerCase();
        const champion = champions().find(
            (c) => c.name.toLowerCase() === query,
        );
        if (!champion) return;
        keep(champion.key);
        input.value = "";
    };

    return (
        <div class="flex max-w-3xl flex-col gap-4 font-body">
            <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
                <div class="flex items-center gap-2">
                    <span class="text-[13px] text-neutral-400">Champions</span>
                    <ButtonGroup
                        size="sm"
                        options={SIZES}
                        selected={wishes().size}
                        onChange={(size) =>
                            change({ size, keep: wishes().keep.slice(-size) })
                        }
                    />
                </div>
                <input
                    list="pool-plan-champions"
                    aria-label="Garder un champion dans le pool"
                    placeholder="Garder un champion…"
                    onChange={(e) => add(e.currentTarget)}
                    class="w-48 rounded-md border border-neutral-700 bg-primary px-3 py-1.5 text-[13px]"
                />
                <datalist id="pool-plan-champions">
                    <For each={champions()}>
                        {(c) => <option value={c.name} />}
                    </For>
                </datalist>
            </div>

            <Show
                when={plan()}
                fallback={
                    <Muted>
                        {data()
                            ? "Aucun champion à proposer à ce poste avec ces choix."
                            : "Statistiques en cours de chargement…"}
                    </Muted>
                }
            >
                {(plan) => (
                    <>
                        <ul class="flex flex-col gap-2">
                            <For each={plan().picks}>
                                {(pick) => (
                                    <PickRow
                                        pick={pick}
                                        onKeep={() => keep(pick.championKey)}
                                        onRelease={() =>
                                            release(pick.championKey)
                                        }
                                        onExclude={() =>
                                            exclude(pick.championKey)
                                        }
                                    />
                                )}
                            </For>
                        </ul>
                        <AcceptPlan
                            role={role()}
                            champions={plan().picks.map((p) => p.championKey)}
                        />
                        <Show when={spare(plan().picks).length}>
                            <p class="text-[13px] text-neutral-300">
                                {spare(plan().picks).map(name).join(" et ")}{" "}
                                {spare(plan().picks).length > 1
                                    ? "n'apportent"
                                    : "n'apporte"}{" "}
                                presque rien : un pool plus petit suffit.
                            </p>
                        </Show>
                        <Show
                            when={plan().current}
                            fallback={
                                <Muted>
                                    Aucun champion déjà joué trouvé à ce poste :
                                    ce pool part de zéro.
                                </Muted>
                            }
                        >
                            {(current) => (
                                <p class="text-[13px] text-neutral-300">
                                    {verdict(
                                        plan().picks.map((p) => p.championKey),
                                        current(),
                                        name,
                                    )}
                                </p>
                            )}
                        </Show>
                    </>
                )}
            </Show>

            <Chips
                label="Gardés, mais sans partie à ce poste sur ce patch"
                keys={unvalued()}
                action="Ne plus garder"
                onClick={release}
            />
            <Chips
                label="Écartés"
                keys={wishes().exclude}
                action="Reproposer"
                onClick={(key) =>
                    change({ exclude: without(wishes().exclude, key) })
                }
            />

            <p class="text-[12px] text-neutral-400">
                On suppose que tu vois la lane d'en face et que tu joues ta
                meilleure réponse encore libre, chaque champion étant banni ou
                pris {percent(UNAVAILABLE).replace(" ", "\u00a0")} du temps. À gain proche, un champion
                que tu joues déjà passe devant. Les écarts restent des
                estimations : le temps d'apprentissage n'est pas compté, et le
                gain affiché est plutôt flatteur.
            </p>
        </div>
    );
}

/** Makes the proposal yours, on your word only. */
function AcceptPlan(props: { role: Role; champions: string[] }) {
    const personal = usePersonal();
    const [confirming, setConfirming] = createSignal(false);
    const current = () => personal.poolIn(props.role);
    const saved = () =>
        personal
            .poolsIn(props.role)
            .find(
                (pool) =>
                    pool.champions.length === props.champions.length &&
                    props.champions.every((key) =>
                        pool.champions.includes(key),
                    ),
            );

    return (
        <Show
            when={!saved()}
            fallback={
                <Muted>C'est déjà ton pool « {saved()?.name} ».</Muted>
            }
        >
            <div class="flex flex-wrap items-center gap-2">
                <Button
                    variant="secondary"
                    onClick={() =>
                        personal.createPool(
                            props.role,
                            `Pool ${personal.poolsIn(props.role).length + 1}`,
                            props.champions,
                        )
                    }
                >
                    Enregistrer comme nouveau pool
                </Button>
                <Show when={current()}>
                    {(pool) => (
                        <Button
                            variant="secondary"
                            onBlur={() => setConfirming(false)}
                            onClick={() => {
                                if (confirming()) {
                                    personal.changePool(pool().id, {
                                        champions: props.champions,
                                    });
                                }
                                setConfirming(!confirming());
                            }}
                        >
                            {confirming()
                                ? "Confirmer le remplacement"
                                : `Remplacer « ${pool().name} »`}
                        </Button>
                    )}
                </Show>
            </div>
        </Show>
    );
}

/** Champions set apart, each one click from its way back. */
function Chips(props: {
    label: string;
    keys: string[];
    action: string;
    onClick: (key: string) => void;
}) {
    const name = useChampionName();
    return (
        <Show when={props.keys.length}>
            <div class="flex flex-wrap items-center gap-2 text-[13px]">
                <span class="text-neutral-400">{props.label}</span>
                <For each={props.keys}>
                    {(key) => (
                        <button
                            type="button"
                            title={`${props.action} ${name(key)}`}
                            aria-label={`${props.action} ${name(key)}`}
                            class="flex items-center gap-1.5 rounded-full border border-neutral-700 py-0.5 pl-1 pr-2 text-neutral-300 transition hover:bg-neutral-800"
                            onClick={() => props.onClick(key)}
                        >
                            <ChampionIcon championKey={key} size={20} />
                            {name(key)} ×
                        </button>
                    )}
                </For>
            </div>
        </Show>
    );
}

/** Below this share of games, a champion is not worth keeping up. */
const SPARE_USAGE = 0.05;

/** The champions that would hardly be played, the ones you keep aside. */
const spare = (picks: PlanPick[]) =>
    picks
        .filter((p) => p.usage < SPARE_USAGE && p.reason !== "kept")
        .map((p) => p.championKey);

function verdict(
    picks: string[],
    current: { pool: string[] } & PoolComparison,
    name: (key: string) => string,
) {
    const names = current.pool.map(name).join(", ");
    if (
        current.pool.length === picks.length &&
        current.pool.every((key) => picks.includes(key))
    )
        return "Ce sont déjà les champions que tu joues le plus : rien à changer.";
    const gap = `${signedPoints(current.gain).replace(" pt", "")} ± ${signedPoints(current.gainError).slice(1)} par partie`;
    const against = `Face à ce que tu joues le plus (${names}) : ${gap}`;
    if (!current.significant) return `${against}, trop peu pour trancher.`;
    if (!current.noticeable) return `${against}, un écart négligeable.`;
    return `${against}.`;
}

function PickRow(props: {
    pick: PlanPick;
    onKeep: () => void;
    onRelease: () => void;
    onExclude: () => void;
}) {
    const championName = useChampionName();
    const pick = () => props.pick;
    const name = () => championName(pick().championKey);
    const known = () => {
        const { games, points } = pick().known;
        if (games) return `${games} partie${games > 1 ? "s" : ""}`;
        if (points) return `${points.toLocaleString("fr-FR")} points de maîtrise`;
        return "jamais joué";
    };
    const status = () =>
        pick().reason === "kept"
            ? "Gardé"
            : pick().reason === "started"
              ? "Déjà joué"
              : "À apprendre";

    return (
        <li class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-black/30 p-2.5 text-[13px]">
            <ChampionIcon championKey={pick().championKey} size={40} />
            <div class="flex w-40 flex-col">
                <span class="truncate text-[14px] font-semibold">{name()}</span>
                <span class="text-[12px] text-neutral-400">
                    {status()} · {known()}
                </span>
            </div>
            <span
                class="w-28 whitespace-nowrap tabular-nums text-neutral-300"
                title="Part des parties où c'est ta meilleure réponse encore libre"
            >
                {percent(pick().usage)} des parties
            </span>
            <Show when={pick().ifBanned}>
                {(plan) => (
                    <span
                        class="flex items-center gap-1.5 text-neutral-400"
                        title={`Quand ${name()} est banni ou pris, ta meilleure réponse est le plus souvent ${championName(plan().championKey)}`}
                    >
                        Banni :
                        <ChampionIcon
                            championKey={plan().championKey}
                            size={24}
                        />
                        <span class="text-neutral-200">
                            {championName(plan().championKey)}
                        </span>
                        <span class="tabular-nums">
                            {plan().loss < 0.0005
                                ? "sans perte"
                                : signedPoints(-plan().loss)}
                        </span>
                    </span>
                )}
            </Show>
            <div class="ml-auto flex gap-1">
                <Button
                    variant="transparent"
                    aria-pressed={pick().reason === "kept"}
                    aria-label={
                        pick().reason === "kept"
                            ? `Ne plus garder ${name()}`
                            : `Garder ${name()}`
                    }
                    onClick={() =>
                        pick().reason === "kept"
                            ? props.onRelease()
                            : props.onKeep()
                    }
                >
                    {pick().reason === "kept" ? "Libérer" : "Garder"}
                </Button>
                <Button
                    variant="transparent"
                    aria-label={`Écarter ${name()}`}
                    onClick={() => props.onExclude()}
                >
                    Écarter
                </Button>
            </div>
        </li>
    );
}
