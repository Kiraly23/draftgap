import { For, Show } from "solid-js";
import { GameReview, ReviewEvent } from "@draftgap/core/src/review/game-review";
import { ME_COLOR, PARTNER_COLOR } from "../duo/format";
import { ReviewNote, clock } from "./reviewState";
import { eventText } from "./reviewText";

const WIDTH = 1000;
const GOLD_HEIGHT = 56;
const ROW = 22;

type Row = {
    label: string;
    color?: string;
    events: ReviewEvent[];
    /** The colour of one mark in this row. */
    tone: (e: ReviewEvent) => string;
};

const GOOD = "#4ade80";
const BAD = "#f87171";
const SOFT_GOOD = "#86efac99";

/**
 * The whole game on one axis, under the video: the team's gold lead, the
 * fights, and a row of marks for you, your duo, the teams and the objectives.
 * A click anywhere moves the video there.
 */
export function ReviewTimeline(props: {
    review: GameReview;
    now: number;
    notes: ReviewNote[];
    name: (key: string) => string;
    onSeek: (at: number, lead?: boolean) => void;
}) {
    const r = () => props.review;
    const x = (at: number) => (at / Math.max(1, r().duration)) * WIDTH;

    const rows = (): Row[] => {
        const list: Row[] = [
            {
                label: "Toi",
                color: ME_COLOR,
                events: r().events.filter((e) => e.mine !== undefined),
                tone: (e) =>
                    e.mine === "death"
                        ? BAD
                        : e.mine === "kill"
                          ? GOOD
                          : SOFT_GOOD,
            },
        ];
        if (r().partner) {
            list.push({
                label: r().partner!.name ?? "Duo",
                color: PARTNER_COLOR,
                events: r().events.filter((e) => e.partner !== undefined),
                tone: (e) =>
                    e.partner === "death"
                        ? BAD
                        : e.partner === "kill"
                          ? GOOD
                          : SOFT_GOOD,
            });
        }
        list.push(
            {
                label: "Kills",
                events: r().events.filter((e) => e.kind === "kill"),
                tone: (e) => (e.ours ? GOOD : BAD),
            },
            {
                label: "Objectifs",
                events: r().events.filter((e) => e.kind !== "kill"),
                tone: (e) =>
                    e.kind === "objective"
                        ? e.ours
                            ? "#fbbf24"
                            : "#c084fc"
                        : e.ours
                          ? "#e5e7eb"
                          : "#9ca3af",
            },
        );
        return list;
    };

    const height = () => GOLD_HEIGHT + rows().length * ROW + 8;

    const goldPath = () => {
        const diff = r().goldDiff;
        if (diff.length < 2) return "";
        const max = Math.max(1000, ...diff.map(Math.abs));
        const mid = GOLD_HEIGHT / 2;
        const step = (i: number) =>
            Math.min(WIDTH, ((i * 60) / Math.max(1, r().duration)) * WIDTH);
        const points = diff.map(
            (d, i) => `${step(i)},${mid - (d / max) * (mid - 4)}`,
        );
        return `M0,${mid} L${points.join(" L")} L${step(diff.length - 1)},${mid} Z`;
    };

    function seekFrom(e: MouseEvent) {
        const svg = e.currentTarget as SVGSVGElement;
        const box = svg.getBoundingClientRect();
        const share = (e.clientX - box.left) / box.width;
        props.onSeek(Math.max(0, share * r().duration), false);
    }

    const ticks = () => {
        const out: number[] = [];
        for (let m = 5; m * 60 < r().duration; m += 5) out.push(m * 60);
        return out;
    };

    return (
        <div class="flex gap-2">
            <div
                class="flex w-20 shrink-0 flex-col text-right text-[11px] text-neutral-400"
                style={{ "padding-top": `${GOLD_HEIGHT}px` }}
            >
                <For each={rows()}>
                    {(row) => (
                        <span
                            class="truncate leading-[22px]"
                            style={{ color: row.color }}
                        >
                            {row.label}
                        </span>
                    )}
                </For>
            </div>
            <div class="relative min-w-0 flex-1">
                <span class="pointer-events-none absolute left-1 top-0 text-[10px] text-neutral-500">
                    Or de l'équipe
                </span>
                <svg
                    viewBox={`0 0 ${WIDTH} ${height()}`}
                    preserveAspectRatio="none"
                    class="w-full cursor-pointer select-none"
                    style={{ height: `${height()}px` }}
                    onClick={seekFrom}
                >
                    <For each={r().fights}>
                        {(f) => (
                            <rect
                                x={x(f.start) - 2}
                                width={Math.max(4, x(f.end) - x(f.start) + 4)}
                                y={0}
                                height={height()}
                                fill={f.ours >= f.theirs ? GOOD : BAD}
                                opacity={0.12}
                            >
                                <title>
                                    {`${clock(f.start)} · combat : ${f.ours} kill(s) pour ton équipe, ${f.theirs} pour eux`}
                                </title>
                            </rect>
                        )}
                    </For>
                    <For each={ticks()}>
                        {(t) => (
                            <line
                                x1={x(t)}
                                x2={x(t)}
                                y1={0}
                                y2={height()}
                                stroke="#ffffff"
                                opacity={0.06}
                            />
                        )}
                    </For>
                    <line
                        x1={0}
                        x2={WIDTH}
                        y1={GOLD_HEIGHT / 2}
                        y2={GOLD_HEIGHT / 2}
                        stroke="#ffffff"
                        opacity={0.15}
                    />
                    <defs>
                        <clipPath id="review-ahead">
                            <rect
                                x={0}
                                y={0}
                                width={WIDTH}
                                height={GOLD_HEIGHT / 2}
                            />
                        </clipPath>
                        <clipPath id="review-behind">
                            <rect
                                x={0}
                                y={GOLD_HEIGHT / 2}
                                width={WIDTH}
                                height={GOLD_HEIGHT / 2}
                            />
                        </clipPath>
                    </defs>
                    <path
                        d={goldPath()}
                        fill={GOOD}
                        opacity={0.3}
                        clip-path="url(#review-ahead)"
                    />
                    <path
                        d={goldPath()}
                        fill={BAD}
                        opacity={0.3}
                        clip-path="url(#review-behind)"
                    />
                    <For each={rows()}>
                        {(row, i) => (
                            <For each={row.events}>
                                {(e) => (
                                    <rect
                                        x={x(e.at) - 2}
                                        width={4}
                                        y={GOLD_HEIGHT + i() * ROW + 4}
                                        height={ROW - 8}
                                        rx={1}
                                        fill={row.tone(e)}
                                        onClick={(ev) => {
                                            ev.stopPropagation();
                                            props.onSeek(e.at, true);
                                        }}
                                    >
                                        <title>
                                            {`${clock(e.at)} · ${eventText(e, r(), props.name)}`}
                                        </title>
                                    </rect>
                                )}
                            </For>
                        )}
                    </For>
                    <For each={props.notes}>
                        {(n) => (
                            <rect
                                x={x(n.at) - 3}
                                width={6}
                                y={0}
                                height={8}
                                fill="#facc15"
                                onClick={(ev) => {
                                    ev.stopPropagation();
                                    props.onSeek(n.at, false);
                                }}
                            >
                                <title>{`${clock(n.at)} · ${n.text}`}</title>
                            </rect>
                        )}
                    </For>
                    <line
                        x1={x(props.now)}
                        x2={x(props.now)}
                        y1={0}
                        y2={height()}
                        stroke="#ffffff"
                        stroke-width={2}
                        vector-effect="non-scaling-stroke"
                    />
                </svg>
                <div class="flex justify-between text-[10px] text-neutral-500">
                    <span>0:00</span>
                    <Show when={r().duration > 0}>
                        <span>{clock(r().duration)}</span>
                    </Show>
                </div>
            </div>
        </div>
    );
}
