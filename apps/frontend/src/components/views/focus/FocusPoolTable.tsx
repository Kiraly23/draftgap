import { For, Show } from "solid-js";
import { displayNameByRole } from "@draftgap/core/src/models/Role";
import { laneMetricFor } from "@draftgap/core/src/focus/mastery";
import { useFocus } from "../../../contexts/FocusContext";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { FocusBlock, useChampionName } from "./FocusGameSection";
import { chanceClass, METRIC_DIGITS, METRIC_UNIT } from "./FocusMasterySection";
import { percent, signed } from "./format";

/**
 * Every champion played in the focus role side by side, the best mastered
 * first, to see the pool at once rather than one champion at a time. A row
 * makes that champion the focus.
 */
export function FocusPoolTable() {
    const { poolMastery, switchFocus } = useFocus();
    const name = useChampionName();

    const role = () => poolMastery()[0]?.focus.role;
    const metric = () => {
        const current = role();
        return current !== undefined ? laneMetricFor(current) : "cs";
    };

    return (
        <Show when={poolMastery().length > 1}>
            <FocusBlock
                title={`Ton pool ${role() !== undefined ? displayNameByRole[role()!] : ""} · ${poolMastery().length} champions`}
            >
                <div class="overflow-x-auto font-body">
                    <table class="w-full text-left">
                        <thead class="text-xs uppercase text-neutral-400">
                            <tr>
                                <th class="py-2 pr-4 font-normal">Champion</th>
                                <th class="py-2 pr-4 font-normal text-right">
                                    Parties
                                </th>
                                <th
                                    class="py-2 pr-4 font-normal text-right"
                                    title="Écart estimé à 15 min avec ton adversaire direct, et sa marge d'erreur"
                                >
                                    Lane ({METRIC_UNIT[metric()]} à 15)
                                </th>
                                <th class="py-2 pr-4 font-normal text-right">
                                    Morts avant 15
                                </th>
                                <th class="py-2 pr-4 font-normal text-right">
                                    Matchups vus
                                </th>
                                <th class="py-2 font-normal text-right">
                                    Maîtrise
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            <For each={poolMastery()}>
                                {(row) => (
                                    <tr
                                        class="border-t border-neutral-800 cursor-pointer transition hover:bg-neutral-800/60"
                                        classList={{
                                            "bg-neutral-800": row.isCurrent,
                                        }}
                                        onClick={() =>
                                            switchFocus(
                                                row.focus.championKey,
                                                row.focus.role,
                                            )
                                        }
                                    >
                                        <td class="py-1.5 pr-4">
                                            {/* The row is clicked with the
                                                mouse; this reaches it with
                                                the keyboard */}
                                            <button
                                                type="button"
                                                aria-current={
                                                    row.isCurrent
                                                        ? "true"
                                                        : undefined
                                                }
                                                class="flex items-center gap-2 rounded focus-visible:outline-2 focus-visible:outline-white"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    switchFocus(
                                                        row.focus.championKey,
                                                        row.focus.role,
                                                    );
                                                }}
                                            >
                                                <ChampionIcon
                                                    championKey={
                                                        row.focus.championKey
                                                    }
                                                    size={28}
                                                />
                                                <span class="uppercase">
                                                    {name(
                                                        row.focus.championKey,
                                                    )}
                                                </span>
                                            </button>
                                        </td>
                                        <td class="py-1.5 pr-4 text-right whitespace-nowrap">
                                            {row.mastery.volume.games}
                                            <span class="text-neutral-400">
                                                {" "}
                                                · {row.wins}V{" "}
                                                {row.mastery.volume.games -
                                                    row.wins}
                                                D
                                            </span>
                                        </td>
                                        <td class="py-1.5 pr-4 text-right whitespace-nowrap">
                                            <Show
                                                when={row.mastery.level}
                                                fallback={
                                                    <span class="text-neutral-400">
                                                        —
                                                    </span>
                                                }
                                            >
                                                {(level) => (
                                                    <span
                                                        title={`${percent(level().share)} de chances d'être devant · sur ce champion seul : ${signed(level().rawMargin, METRIC_DIGITS[level().metric])}`}
                                                    >
                                                        <span
                                                            class={chanceClass(
                                                                level().share,
                                                            )}
                                                        >
                                                            {signed(
                                                                level().margin,
                                                                METRIC_DIGITS[
                                                                    level()
                                                                        .metric
                                                                ],
                                                            )}
                                                        </span>
                                                        <span class="text-neutral-400">
                                                            {" "}
                                                            ±
                                                            {level().spread.toFixed(
                                                                METRIC_DIGITS[
                                                                    level()
                                                                        .metric
                                                                ],
                                                            )}
                                                        </span>
                                                    </span>
                                                )}
                                            </Show>
                                        </td>
                                        <td class="py-1.5 pr-4 text-right">
                                            {row.mastery.deaths?.perGame.toFixed(
                                                1,
                                            ) ?? "—"}
                                        </td>
                                        <td class="py-1.5 pr-4 text-right">
                                            {percent(
                                                row.mastery.coverage.share,
                                            )}
                                        </td>
                                        <td class="py-1.5">
                                            <div class="flex items-center justify-end gap-2">
                                                <div class="h-1.5 w-16 overflow-hidden rounded-full bg-neutral-800">
                                                    <div
                                                        class="h-full rounded-full bg-neutral-300"
                                                        style={{
                                                            width: `${row.mastery.rate * 100}%`,
                                                        }}
                                                    />
                                                </div>
                                                <span class="w-10 text-right">
                                                    {percent(row.mastery.rate)}
                                                </span>
                                            </div>
                                        </td>
                                    </tr>
                                )}
                            </For>
                        </tbody>
                    </table>
                </div>
                <span class="text-xs text-neutral-400">
                    Avec peu de parties, un champion est estimé d'après tes
                    autres champions du rôle, puis ses propres parties prennent
                    le dessus. Clique une ligne pour en faire ton focus.
                </span>
            </FocusBlock>
        </Show>
    );
}
