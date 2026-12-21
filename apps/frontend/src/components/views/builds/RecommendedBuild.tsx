import { Component, For, JSX, Show } from "solid-js";
import { shardIconUrl } from "../../../utils/shardIcon";
import {
    BuildChange,
    RecommendedChoice,
    buildChanges,
} from "@draftgap/core/src/builds/recommend";
import { BuildEntity } from "@draftgap/core/src/models/build/BuildEntity";
import { Panel } from "../../common/Panel";
import { useBuild } from "../../../contexts/BuildContext";
import { useDataset } from "../../../contexts/DatasetContext";
import { tooltip } from "../../../directives/tooltip";
import { ratingPoints } from "./ChoiceDelta";
import { ImportBuildButton } from "./ImportBuildButton";
// eslint-disable-next-line @typescript-eslint/no-unused-expressions
tooltip;

const CDRAGON =
    "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1";

const BLOCK_LABELS: Record<BuildChange["block"], string> = {
    keystone: "Rune clé",
    primary: "Rune",
    secondary: "Rune secondaire",
    shard: "Éclat",
    summonerSpells: "Sorts",
    startingSet: "Départ",
    skillOrder: "Compétences",
    boots: "Bottes",
    item: "Objet",
};

const SHARD_ROWS = ["Éclat offensif", "Éclat flexible", "Éclat défensif"];

function changeLabel(change: BuildChange) {
    if (change.block === "shard") return SHARD_ROWS[change.index ?? 0];
    if (change.block === "item") return `Objet ${(change.index ?? 0) + 1}`;
    return BLOCK_LABELS[change.block];
}

function points(delta: number) {
    return `+${ratingPoints(delta).toFixed(1).replace(".", ",")} pt`;
}

/** Spells in display order: Flash first, as in the client. */
function spellIds(setId: string) {
    return setId
        .split("_")
        .map(Number)
        .sort((a, b) => (a === 4 ? -1 : b === 4 ? 1 : a - b));
}

export const RecommendedBuild: Component = () => {
    const { dataset } = useDataset();
    const { recommendedBuild } = useBuild();

    const version = () => dataset()!.version;
    const runeImg = (id: string) =>
        `${CDRAGON}/${dataset()!.runeData[Number(id)]?.icon.toLowerCase()}`;
    const shardImg = (id: string) =>
        shardIconUrl(dataset()!.statShardData[Number(id)]?.key ?? "");
    const itemImg = (id: string | number) =>
        `https://ddragon.leagueoflegends.com/cdn/${version()}/img/item/${id}.png`;
    const spellImg = (id: number) =>
        `https://ddragon.leagueoflegends.com/cdn/${version()}/img/spell/${
            dataset()!.summonerSpellData[id]?.id
        }.png`;

    const runeName = (id: string) => dataset()!.runeData[Number(id)]?.name;
    const shardName = (id: string) =>
        dataset()!.statShardData[Number(id)]?.name;
    const itemName = (id: string | number) =>
        dataset()!.itemData[Number(id)]?.name ?? String(id);
    const spellsName = (setId: string) =>
        spellIds(setId)
            .map((id) => dataset()!.summonerSpellData[id]?.name)
            .join(" + ");
    const startingName = (setId: string) => {
        const counts = new Map<string, number>();
        for (const id of setId.split("_")) {
            counts.set(id, (counts.get(id) ?? 0) + 1);
        }
        return [...counts]
            .map(([id, n]) => (n > 1 ? `${n}× ${itemName(id)}` : itemName(id)))
            .join(" + ");
    };

    /** Name of a choice by its block, for the change lines. */
    const nameOf = (block: BuildChange["block"], id: string) => {
        switch (block) {
            case "keystone":
            case "primary":
            case "secondary":
                return runeName(id);
            case "shard":
                return shardName(id);
            case "summonerSpells":
                return spellsName(id);
            case "startingSet":
                return startingName(id);
            case "skillOrder":
                return id.split("").join(" > ");
            case "boots":
            case "item":
                return itemName(id);
        }
    };

    return (
        <Show when={recommendedBuild()}>
            {(build) => (
                <Panel class="flex flex-col gap-5">
                    <div class="flex items-baseline justify-between gap-4">
                        <h2 class="text-[15px] font-semibold leading-none text-ink">
                            À jouer
                        </h2>
                        <span
                            class="cursor-help text-[12px] text-ink-3"
                            // @ts-ignore
                            use:tooltip={{
                                content: (
                                    <span>
                                        Pour chaque bloc, le choix le plus pris
                                        dans cette draft, sauf si un autre fait
                                        nettement mieux : un écart au-delà de
                                        deux fois l'incertitude, et au moins 1 %
                                        des parties. L'avance d'un choix rare
                                        est réduite selon « Pickrate weight »
                                        dans les réglages. Clique un choix pour
                                        voir ses chiffres par adversaire.
                                    </span>
                                ),
                            }}
                        >
                            Comment c'est choisi ⓘ
                        </span>
                    </div>

                    <div class="grid gap-x-8 gap-y-5 sm:grid-cols-[auto_1fr]">
                        <Show when={build().runes}>
                            {(runes) => (
                                <Row label="Runes">
                                    <div class="flex flex-wrap items-center gap-5">
                                        <div class="flex items-center gap-2">
                                            <Choice
                                                choice={runes().keystone}
                                                src={runeImg(
                                                    runes().keystone.id,
                                                )}
                                                name={runeName(
                                                    runes().keystone.id,
                                                )}
                                                size="lg"
                                                entity={{
                                                    type: "rune",
                                                    runeType: "primary",
                                                    id: Number(
                                                        runes().keystone.id,
                                                    ),
                                                }}
                                            />
                                            <For each={runes().primary}>
                                                {(c) => (
                                                    <Choice
                                                        choice={c}
                                                        src={runeImg(c.id)}
                                                        name={runeName(c.id)}
                                                        entity={{
                                                            type: "rune",
                                                            runeType: "primary",
                                                            id: Number(c.id),
                                                        }}
                                                    />
                                                )}
                                            </For>
                                        </div>
                                        <Show when={runes().secondary.length}>
                                            <div class="flex items-center gap-2 border-l border-line pl-5">
                                                <For each={runes().secondary}>
                                                    {(c) => (
                                                        <Choice
                                                            choice={c}
                                                            src={runeImg(c.id)}
                                                            name={runeName(
                                                                c.id,
                                                            )}
                                                            entity={{
                                                                type: "rune",
                                                                runeType:
                                                                    "secondary",
                                                                id: Number(
                                                                    c.id,
                                                                ),
                                                            }}
                                                        />
                                                    )}
                                                </For>
                                            </div>
                                        </Show>
                                        <div class="flex items-center gap-2 border-l border-line pl-5">
                                            <For
                                                each={
                                                    [
                                                        "offense",
                                                        "flex",
                                                        "defense",
                                                    ] as const
                                                }
                                            >
                                                {(type) => (
                                                    <Show
                                                        when={
                                                            runes().shards[type]
                                                        }
                                                    >
                                                        {(c) => (
                                                            <Choice
                                                                choice={c()}
                                                                src={shardImg(
                                                                    c().id,
                                                                )}
                                                                name={shardName(
                                                                    c().id,
                                                                )}
                                                                size="sm"
                                                                entity={{
                                                                    type: "rune",
                                                                    runeType: `shard-${type}`,
                                                                    id: Number(
                                                                        c().id,
                                                                    ),
                                                                }}
                                                            />
                                                        )}
                                                    </Show>
                                                )}
                                            </For>
                                        </div>
                                    </div>
                                </Row>
                            )}
                        </Show>

                        <Show when={build().summonerSpells}>
                            {(c) => (
                                <Row label="Sorts">
                                    <ChoiceGroup
                                        choice={c()}
                                        name={spellsName(c().id)}
                                        entity={{
                                            type: "summonerSpells",
                                            id: c().id,
                                        }}
                                    >
                                        <For each={spellIds(c().id)}>
                                            {(id) => (
                                                <Icon src={spellImg(id)} />
                                            )}
                                        </For>
                                    </ChoiceGroup>
                                </Row>
                            )}
                        </Show>

                        <Show when={build().startingSet}>
                            {(c) => (
                                <Row label="Départ">
                                    <ChoiceGroup
                                        choice={c()}
                                        name={startingName(c().id)}
                                        entity={{
                                            type: "item",
                                            itemType: "startingSets",
                                            id: c().id,
                                        }}
                                    >
                                        <For each={c().id.split("_")}>
                                            {(id) => <Icon src={itemImg(id)} />}
                                        </For>
                                    </ChoiceGroup>
                                </Row>
                            )}
                        </Show>

                        <Show when={build().skillOrder}>
                            {(c) => (
                                <Row label="Compétences">
                                    <ChoiceGroup
                                        choice={c()}
                                        name={`Monter ${c().id.split("").join(" puis ")} en priorité`}
                                        entity={{
                                            type: "skills",
                                            skillsType: "order",
                                            id: c().id as never,
                                        }}
                                    >
                                        <For each={c().id.split("")}>
                                            {(skill, i) => (
                                                <>
                                                    <Show when={i() > 0}>
                                                        <span class="text-ink-3">
                                                            ›
                                                        </span>
                                                    </Show>
                                                    <span class="grid h-8 w-8 place-items-center rounded-sm border border-line bg-raised text-[14px] font-semibold text-ink">
                                                        {skill}
                                                    </span>
                                                </>
                                            )}
                                        </For>
                                    </ChoiceGroup>
                                </Row>
                            )}
                        </Show>

                        <Show when={build().boots || build().items.length}>
                            <Row label="Objets">
                                <div class="flex flex-wrap items-center gap-2">
                                    <Show when={build().boots}>
                                        {(c) => (
                                            <Choice
                                                choice={c()}
                                                src={itemImg(c().id)}
                                                name={`Bottes : ${itemName(c().id)}`}
                                                entity={{
                                                    type: "item",
                                                    itemType: "boots",
                                                    id: Number(c().id),
                                                }}
                                            />
                                        )}
                                    </Show>
                                    <For each={build().items}>
                                        {(c, i) => (
                                            <>
                                                <span class="text-ink-3">
                                                    ›
                                                </span>
                                                <Choice
                                                    choice={c}
                                                    src={itemImg(c.id)}
                                                    name={`Objet ${i() + 1} : ${itemName(c.id)}`}
                                                    entity={{
                                                        type: "item",
                                                        itemType: i(),
                                                        id: Number(c.id),
                                                    }}
                                                />
                                            </>
                                        )}
                                    </For>
                                </div>
                            </Row>
                        </Show>
                    </div>

                    <div class="border-t border-line pt-4 text-[13px]">
                        <span class="font-medium text-ink-2">
                            Contre cette draft
                        </span>
                        <Show
                            when={buildChanges(build()).length}
                            fallback={
                                <p class="mt-1 text-ink-3">
                                    Rien ne sort du lot : joue le build
                                    standard.
                                </p>
                            }
                        >
                            <ul class="mt-1 flex flex-col gap-1">
                                <For each={buildChanges(build())}>
                                    {(change) => (
                                        <li class="text-ink-2">
                                            {changeLabel(change)} :{" "}
                                            <span class="text-ink-3">
                                                {nameOf(
                                                    change.block,
                                                    change.choice.referenceId,
                                                )}
                                            </span>{" "}
                                            →{" "}
                                            <span class="text-ink">
                                                {nameOf(
                                                    change.block,
                                                    change.choice.id,
                                                )}
                                            </span>{" "}
                                            <span class="text-positive">
                                                {points(change.choice.delta)}
                                            </span>
                                        </li>
                                    )}
                                </For>
                            </ul>
                        </Show>
                    </div>

                    <ImportBuildButton />
                </Panel>
            )}
        </Show>
    );
};

function Row(props: { label: string; children: JSX.Element }) {
    return (
        <>
            <div class="pt-2 text-[12px] font-medium text-ink-3">
                {props.label}
            </div>
            <div>{props.children}</div>
        </>
    );
}

function Icon(props: { src: string; size?: "sm" | "md" | "lg" }) {
    return (
        <img
            src={props.src}
            alt=""
            class="rounded-sm"
            classList={{
                "h-6 w-6": props.size === "sm",
                "h-9 w-9": !props.size || props.size === "md",
                "h-11 w-11": props.size === "lg",
            }}
        />
    );
}

/** One choice, with its gain when it differs from the most played. */
function Choice(props: {
    choice: RecommendedChoice;
    src: string;
    name: string | undefined;
    size?: "sm" | "md" | "lg";
    entity: BuildEntity;
}) {
    const { setSelectedEntity } = useBuild();
    return (
        <button
            class="relative flex flex-col items-center gap-0.5 rounded-sm transition-opacity hover:opacity-80"
            title={props.name}
            onClick={() => setSelectedEntity(props.entity)}
        >
            <Icon src={props.src} size={props.size} />
            <Show when={!props.choice.isReference}>
                <span class="text-[11px] leading-none text-positive">
                    {points(props.choice.delta)}
                </span>
            </Show>
        </button>
    );
}

/** A choice drawn as several icons (spells, starting items, skills). */
function ChoiceGroup(props: {
    choice: RecommendedChoice;
    name: string;
    entity: BuildEntity;
    children: JSX.Element;
}) {
    const { setSelectedEntity } = useBuild();
    return (
        <button
            class="flex items-center gap-2 rounded-sm text-left transition-opacity hover:opacity-80"
            title={props.name}
            onClick={() => setSelectedEntity(props.entity)}
        >
            <span class="flex items-center gap-1">{props.children}</span>
            <span class="text-[13px] text-ink-2">{props.name}</span>
            <Show when={!props.choice.isReference}>
                <span class="text-[11px] text-positive">
                    {points(props.choice.delta)}
                </span>
            </Show>
        </button>
    );
}
