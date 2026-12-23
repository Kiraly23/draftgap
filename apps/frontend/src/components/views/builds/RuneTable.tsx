import { Component, For, Show, createMemo, createSignal } from "solid-js";
import { shardIconUrl } from "../../../utils/shardIcon";
import { Panel, PanelHeader } from "../../common/Panel";
import {
    RuneData,
    StatShardData,
} from "@draftgap/core/src/models/dataset/RuneData";
import { formatPercentage } from "../../../utils/rating";
import { ChoiceComparison } from "@draftgap/core/src/builds/compare";
import { ChoiceDelta } from "./ChoiceDelta";
import { useBuild } from "../../../contexts/BuildContext";
import { useDataset } from "../../../contexts/DatasetContext";

export const RuneTable: Component = () => {
    const { dataset } = useDataset();

    const { recommendedBuild } = useBuild();
    const [showAll, setShowAll] = createSignal(false);

    // The two trees of the build to copy first; the others on demand
    const played = () => {
        const runes = recommendedBuild()?.runes;
        return runes
            ? [runes.primaryPath, runes.secondaryPath].filter(
                  (id): id is number => id !== undefined,
              )
            : [];
    };
    const paths = () => {
        const all = Object.keys(dataset()!.runePathData).map((str) =>
            parseInt(str),
        );
        return showAll() || played().length === 0
            ? all
            : played().filter((id) => all.includes(id));
    };

    return (
        <Panel>
            <div class="mb-3 flex items-center justify-between gap-4">
                <PanelHeader>Runes</PanelHeader>
                <Show when={played().length}>
                    <button
                        class="-mt-3 text-[12px] text-ink-3 transition-colors hover:text-ink"
                        onClick={() => setShowAll((v) => !v)}
                    >
                        {showAll()
                            ? "Arbres joués seulement"
                            : "Tous les arbres"}
                    </button>
                </Show>
            </div>
            <div class="flex gap-4 justify-between flex-wrap max-w-7xl">
                <For each={paths()}>
                    {(pathId) => (
                        <div class="flex flex-col gap-4">
                            <PathTable pathId={pathId} type="primary" />
                            <PathTable pathId={pathId} type="secondary" />
                        </div>
                    )}
                </For>
                <ShardTable />
            </div>
        </Panel>
    );
};

type PathTableProps = {
    pathId: number;
    type: "primary" | "secondary";
};

export const PathTable: Component<PathTableProps> = (props) => {
    const { dataset } = useDataset();

    const { buildComparison, partialBuildDataset } = useBuild();

    const runes = () =>
        Object.values(dataset()!.runeData).filter(
            (r) => r.pathId === props.pathId,
        );
    const runesBySlot = createMemo(() => {
        const result = new Map<number, RuneData[]>();

        for (const rune of runes()) {
            if (!result.has(rune.slot)) {
                result.set(rune.slot, []);
            }
            result.get(rune.slot)!.push(rune);
        }

        for (const slot of result.keys()) {
            result.set(
                slot,
                result.get(slot)!.sort((a, b) => a.index - b.index),
            );
        }

        return result;
    });

    const runeComparison = (runeId: number) =>
        buildComparison()?.runes[props.type][runeId];
    const runeStats = (runeId: number) =>
        partialBuildDataset()!.runes[props.type][runeId];

    return (
        <div>
            <Show when={props.type === "primary"}>
                <h3 class="mb-2 min-w-[184px] relative">
                    {dataset()!.runePathData[props.pathId].name}
                </h3>
            </Show>
            <div class="bg-surface p-2 rounded-md flex flex-col gap-2 relative">
                <Show when={props.type === "primary"}>
                    <div class="flex gap-2 justify-between mb-2 min-w-[184px]">
                        <For each={runesBySlot().get(0)}>
                            {(rune) => (
                                <Rune
                                    runeId={rune.id}
                                    comparison={runeComparison(rune.id)}
                                    games={runeStats(rune.id)?.games ?? 0}
                                    totalGames={partialBuildDataset()!.games}
                                    type={props.type}
                                />
                            )}
                        </For>
                    </div>
                </Show>
                <For
                    each={[...runesBySlot().keys()]
                        .filter((i) => i !== 0)
                        .sort()}
                >
                    {(slot) => (
                        <div class="flex gap-2 justify-between min-w-[184px]">
                            <For each={runesBySlot().get(slot)}>
                                {(rune) => (
                                    <Rune
                                        runeId={rune.id}
                                        comparison={runeComparison(rune.id)}
                                        games={runeStats(rune.id)?.games ?? 0}
                                        totalGames={
                                            partialBuildDataset()!.games
                                        }
                                        type={props.type}
                                    />
                                )}
                            </For>
                        </div>
                    )}
                </For>
            </div>
        </div>
    );
};

export const ShardTable: Component = () => {
    const { dataset } = useDataset();
    const { buildComparison, partialBuildDataset } = useBuild();

    const shards = () => Object.values(dataset()!.statShardData);

    const shardsByPosition = createMemo(() => {
        const result = new Map<number, Map<number, StatShardData>>();

        for (const shard of shards()) {
            for (const position of shard.positions) {
                if (!result.has(position.slot)) {
                    result.set(position.slot, new Map());
                }

                result.get(position.slot)!.set(position.index, shard);
            }
        }

        return result;
    });

    return (
        <div>
            <h3 class="mb-2 min-w-[184px]">Éclats</h3>
            <div class="bg-surface p-2 rounded-md flex flex-col gap-2 relative">
                <For
                    each={
                        [
                            [0, "offense"],
                            [1, "flex"],
                            [2, "defense"],
                        ] as const
                    }
                >
                    {([slot, shardType]) => {
                        const shards = shardsByPosition().get(slot)!;
                        return (
                            <div class="flex gap-2 justify-between min-w-[184px]">
                                <For each={[0, 1, 2]}>
                                    {(index) => {
                                        const shard = shards.get(index);
                                        if (!shard) return null;
                                        const comparison = () =>
                                            buildComparison()?.runes.shards[
                                                shardType
                                            ][shard.id];
                                        const stats = () =>
                                            partialBuildDataset()!.runes.shards[
                                                shardType
                                            ][shard.id];
                                        return (
                                            <Rune
                                                runeId={shard.id}
                                                comparison={comparison()}
                                                games={stats()?.games ?? 0}
                                                totalGames={
                                                    partialBuildDataset()!.games
                                                }
                                                type={`shard-${shardType}`}
                                            />
                                        );
                                    }}
                                </For>
                            </div>
                        );
                    }}
                </For>
            </div>
        </div>
    );
};

type RuneProps = {
    runeId: number;
    type:
        | "primary"
        | "secondary"
        | "shard-offense"
        | "shard-flex"
        | "shard-defense";
    comparison: ChoiceComparison | undefined;
    games: number;
    totalGames: number;
};

export const Rune: Component<RuneProps> = (props) => {
    const { dataset } = useDataset();
    const { setSelectedEntity } = useBuild();

    const isRune = () => props.type.startsWith("shard-") === false;
    const rune = () => dataset()!.runeData[props.runeId];
    const shard = () => dataset()!.statShardData[props.runeId];

    const imgUrl = () =>
        isRune()
            ? `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/${rune().icon.toLowerCase()}`
            : shardIconUrl(shard().key);

    return (
        <button
            class="flex flex-col items-center justify-center gap-1 text-[12px]"
            classList={{
                "opacity-20": props.games / props.totalGames < 0.01,
            }}
            disabled={!props.games}
            onClick={() =>
                setSelectedEntity({
                    type: "rune",
                    runeType: props.type,
                    id: props.runeId,
                })
            }
        >
            <img
                src={imgUrl()}
                alt={isRune() ? rune().name : shard().name}
                classList={{
                    "w-7 h-7": !isRune() || rune().slot !== 0,
                    "w-10 h-10 -mb-1": isRune() && rune().slot === 0,
                }}
            />
            <ChoiceDelta comparison={props.comparison} />
            <span class="text-neutral-500">
                {formatPercentage(props.games / props.totalGames)}
            </span>
        </button>
    );
};
