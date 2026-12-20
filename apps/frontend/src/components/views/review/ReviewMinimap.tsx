import { For, Show } from "solid-js";
import { GameReview, positionsAt } from "@draftgap/core/src/review/game-review";
import { Icon } from "../duo/parts";
import { cn } from "../../../utils/style";
import { ME_RING, PARTNER_RING } from "../duo/format";

/** Summoner's Rift spans about this much on both axes. */
const MAP_SIZE = 14900;

/**
 * Where the ten stood at the moment shown. Riot gives a position a minute,
 * so in between it is an estimate: a straight line from one to the next.
 */
export function ReviewMinimap(props: { review: GameReview; now: number }) {
    const spots = () => positionsAt(props.review, props.now);
    const playerOf = (id: number) =>
        props.review.players.find((p) => p.id === id);

    return (
        <div class="flex flex-col gap-1">
            <div class="relative aspect-square w-full overflow-hidden rounded-lg border border-neutral-800 bg-[#0f1a14]">
                <svg
                    viewBox="0 0 100 100"
                    class="absolute inset-0 h-full w-full"
                    aria-hidden
                >
                    {/* Lanes and river, roughly */}
                    <path
                        d="M8,92 L8,8 L92,8 M8,92 L92,92 L92,8 M10,90 L90,10"
                        stroke="#ffffff"
                        stroke-opacity={0.08}
                        stroke-width={3}
                        fill="none"
                    />
                    <path
                        d="M12,12 L88,88"
                        stroke="#38bdf8"
                        stroke-opacity={0.12}
                        stroke-width={5}
                        fill="none"
                    />
                </svg>
                <For each={spots()}>
                    {(spot) => {
                        const p = () => playerOf(spot.id);
                        const mine = () => p()?.teamId === props.review.myTeam;
                        const ring = () =>
                            p()?.id === props.review.me.id
                                ? ME_RING
                                : p()?.id === props.review.partner?.id
                                  ? PARTNER_RING
                                  : mine()
                                    ? "ring-green-500/70"
                                    : "ring-red-500/70";
                        return (
                            <div
                                class="absolute -translate-x-1/2 -translate-y-1/2 transition-[left,top] duration-200"
                                style={{
                                    left: `${(spot.x / MAP_SIZE) * 100}%`,
                                    top: `${(1 - spot.y / MAP_SIZE) * 100}%`,
                                }}
                            >
                                <Icon
                                    championKey={p()?.championKey}
                                    size={22}
                                    class={cn("rounded-full ring-2", ring())}
                                />
                            </div>
                        );
                    }}
                </For>
                <Show when={!spots().length}>
                    <span class="absolute inset-0 flex items-center justify-center text-[12px] text-neutral-500">
                        Pas de positions pour cette partie
                    </span>
                </Show>
            </div>
            <span class="text-[11px] text-neutral-500">
                Positions relevées par Riot une fois par minute, estimées entre
                deux.
            </span>
        </div>
    );
}
