import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js";
import { Icon } from "solid-heroicons";
import { star as starOutline } from "solid-heroicons/outline";
import { star } from "solid-heroicons/solid";
import type { Role } from "@draftgap/core/src/models/Role";
import { useDataset } from "../../../contexts/DatasetContext";
import { usePersonal } from "../../../contexts/PersonalContext";
import { cn } from "../../../utils/style";
import { Button } from "../../common/Button";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { Muted, useChampionName } from "./FocusGameSection";

/** The pools you made for a role: the one in use feeds "Mon pool" in draft. */
export function ChampionPools(props: { role: Role }) {
    const personal = usePersonal();
    const { dataset } = useDataset();
    const name = useChampionName();
    const pools = () => personal.poolsIn(props.role);
    const current = () => personal.poolIn(props.role);
    const [confirming, setConfirming] = createSignal(false);
    const [unknown, setUnknown] = createSignal<string>();
    // Another pool on screen, not the same one changed
    const shown = createMemo(() => `${props.role}:${current()?.id}`);
    createEffect(
        on(shown, () => {
            setConfirming(false);
            setUnknown(undefined);
        }),
    );

    // Any champion: a pool is your choice, not the statistics'
    const champions = createMemo(() =>
        Object.keys(dataset()?.championData ?? {})
            .map((key) => ({ key, name: name(key) }))
            .sort((a, b) => a.name.localeCompare(b.name)),
    );
    const add = (input: HTMLInputElement) => {
        const query = input.value.trim();
        const champion = champions().find(
            (c) => c.name.toLowerCase() === query.toLowerCase(),
        );
        setUnknown(query && !champion ? query : undefined);
        const pool = current();
        if (!champion || !pool) return;
        personal.changePool(pool.id, {
            champions: [...pool.champions, champion.key],
        });
        input.value = "";
    };
    const create = () =>
        personal.createPool(props.role, `Pool ${pools().length + 1}`, []);

    return (
        <div class="flex flex-col gap-3 text-[13px]">
            <div class="flex flex-wrap items-center gap-2">
                <For each={pools()}>
                    {(pool) => (
                        <button
                            type="button"
                            aria-pressed={current()?.id === pool.id}
                            onClick={() =>
                                personal.selectPool(props.role, pool.id)
                            }
                            class={cn(
                                "rounded-md border px-3 py-1.5 transition",
                                current()?.id === pool.id
                                    ? "border-neutral-300 bg-neutral-800"
                                    : "border-neutral-700 text-neutral-400 hover:text-neutral-100",
                            )}
                        >
                            {pool.name}
                        </button>
                    )}
                </For>
                <Button variant="secondary" onClick={create}>
                    Nouveau pool
                </Button>
            </div>

            <Show
                when={current()}
                fallback={
                    <Muted>
                        Aucun pool à ce rôle. Crées-en un, ou pars du pool
                        conseillé plus bas.
                    </Muted>
                }
            >
                {(pool) => (
                    <>
                        <div class="flex flex-wrap items-center gap-2">
                            <input
                                aria-label="Nom du pool"
                                value={pool().name}
                                maxLength={40}
                                onChange={(e) => {
                                    const next = e.currentTarget.value.trim();
                                    if (next)
                                        personal.changePool(pool().id, {
                                            name: next,
                                        });
                                    else e.currentTarget.value = pool().name;
                                }}
                                class="w-44 rounded-md border border-neutral-700 bg-primary px-3 py-1.5"
                            />
                            <input
                                list="champion-pool-names"
                                aria-label="Ajouter un champion au pool"
                                placeholder="Ajouter un champion…"
                                onChange={(e) => add(e.currentTarget)}
                                class="w-48 rounded-md border border-neutral-700 bg-primary px-3 py-1.5"
                            />
                            <datalist id="champion-pool-names">
                                <For each={champions()}>
                                    {(c) => <option value={c.name} />}
                                </For>
                            </datalist>
                            <Button
                                variant="transparent"
                                onBlur={() => setConfirming(false)}
                                onClick={() => {
                                    if (confirming())
                                        personal.removePool(pool().id);
                                    setConfirming(!confirming());
                                }}
                            >
                                {confirming()
                                    ? "Confirmer la suppression"
                                    : "Supprimer ce pool"}
                            </Button>
                        </div>
                        <Show when={unknown()}>
                            <p role="alert" class="text-red-400">
                                « {unknown()} » : champion introuvable.
                            </p>
                        </Show>
                        <Show
                            when={pool().champions.length}
                            fallback={
                                <Muted>Ce pool est vide pour l'instant.</Muted>
                            }
                        >
                            <ul class="flex flex-wrap gap-2">
                                <For each={pool().champions}>
                                    {(key) => {
                                        const first = () =>
                                            pool().priority.includes(key);
                                        return (
                                            <li class="flex items-center gap-1.5 rounded-lg bg-black/30 p-1.5 pr-2.5">
                                                <ChampionIcon
                                                    championKey={key}
                                                    size={28}
                                                />
                                                {name(key)}
                                                <button
                                                    type="button"
                                                    aria-pressed={first()}
                                                    title="Prioritaire : passe devant quand les choix sont proches"
                                                    aria-label={`${name(key)} prioritaire`}
                                                    class={
                                                        first()
                                                            ? "text-yellow-400"
                                                            : "text-neutral-500 hover:text-neutral-200"
                                                    }
                                                    onClick={() =>
                                                        personal.changePool(
                                                            pool().id,
                                                            {
                                                                priority:
                                                                    first()
                                                                        ? pool().priority.filter(
                                                                              (
                                                                                  k,
                                                                              ) =>
                                                                                  k !==
                                                                                  key,
                                                                          )
                                                                        : [
                                                                              ...pool()
                                                                                  .priority,
                                                                              key,
                                                                          ],
                                                            },
                                                        )
                                                    }
                                                >
                                                    <Icon
                                                        path={
                                                            first()
                                                                ? star
                                                                : starOutline
                                                        }
                                                        class="w-4"
                                                    />
                                                </button>
                                                <button
                                                    type="button"
                                                    aria-label={`Retirer ${name(key)} du pool`}
                                                    class="text-neutral-500 hover:text-neutral-200"
                                                    onClick={() =>
                                                        personal.changePool(
                                                            pool().id,
                                                            {
                                                                champions:
                                                                    pool().champions.filter(
                                                                        (k) =>
                                                                            k !==
                                                                            key,
                                                                    ),
                                                            },
                                                        )
                                                    }
                                                >
                                                    ×
                                                </button>
                                            </li>
                                        );
                                    }}
                                </For>
                            </ul>
                        </Show>
                    </>
                )}
            </Show>
        </div>
    );
}
