import { For } from "solid-js";
import { GameReview, ReviewEvent } from "@draftgap/core/src/review/game-review";
import { ME_COLOR, PARTNER_COLOR } from "../duo/format";
import { ReviewNote, clock } from "./reviewState";
import { eventText } from "./reviewText";

const WIDTH = 1000;
const GOLD_HEIGHT = 36;
const ROW = 18;

const GOOD = "#4ec98a";
const BAD = "#e5646a";

type Row = {
    label: string;
    color: string;
    events: ReviewEvent[];
    tone: (e: ReviewEvent) => string;
};

const involvementTone = (who: "mine" | "partner") => (e: ReviewEvent) =>
    e[who] === "death" ? BAD : e[who] === "kill" ? GOOD : `${GOOD}80`;

/**
 * The whole game on one axis, under the video: the team's gold lead, the
 * fights as bands, and a row of marks for you, your duo and the objectives.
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

    const rows = (): Row[] => [
        {
            label: "Toi",
            color: ME_COLOR,
            events: r().events.filter((e) => e.mine !== undefined),
            tone: involvementTone("mine"),
        },
        ...(r().partner
            ? [
                  {
                      label: "Duo",
                      color: PARTNER_COLOR,
                      events: r().events.filter((e) => e.partner !== undefined),
                      tone: involvementTone("partner"),
                  },
              ]
            : []),
        {
            label: "Objectifs",
            color: "var(--color-ink-3)",
            events: r().events.filter((e) => e.kind !== "kill"),
            tone: (e) => (e.ours ? GOOD : BAD),
        },
    ];

    const height = () => GOLD_HEIGHT + rows().length * ROW;

    const goldPath = () => {
        const diff = r().goldDiff;
        if (diff.length < 2) return "";
        const max = Math.max(1000, ...diff.map(Math.abs));
        const mid = GOLD_HEIGHT / 2;
        const step = (i: number) =>
            Math.min(WIDTH, ((i * 60) / Math.max(1, r().duration)) * WIDTH);
        const points = diff.map(
            (d, i) => `${step(i)},${mid - (d / max) * (mid - 2)}`,
        );
        return `M0,${mid} L${points.join(" L")} L${step(diff.length - 1)},${mid} Z`;
    };

    function seekFrom(e: MouseEvent) {
        const box = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
        const share = (e.clientX - box.left) / box.width;
        props.onSeek(Math.max(0, share * r().duration), false);
    }

    return (
        <div class="flex gap-3">
            <div
                class="flex w-14 shrink-0 flex-col text-right text-[11px]"
                style={{ "padding-top": `${GOLD_HEIGHT}px` }}
            >
                <For each={rows()}>
                    {(row) => (
                        <span
                            class="truncate"
                            style={{
                                color: row.color,
                                "line-height": `${ROW}px`,
                            }}
                        >
                            {row.label}
                        </span>
                    )}
                </For>
            </div>
            <div class="min-w-0 flex-1">
                <svg
                    viewBox={`0 0 ${WIDTH} ${height()}`}
                    preserveAspectRatio="none"
                    class="block w-full cursor-pointer select-none"
                    style={{ height: `${height()}px` }}
                    onClick={seekFrom}
                >
                    <defs>
                        <clipPath id="review-ahead">
                            <rect width={WIDTH} height={GOLD_HEIGHT / 2} />
                        </clipPath>
                        <clipPath id="review-behind">
                            <rect
                                y={GOLD_HEIGHT / 2}
                                width={WIDTH}
                                height={GOLD_HEIGHT / 2}
                            />
                        </clipPath>
                    </defs>
                    <For each={r().fights}>
                        {(f) => (
                            <rect
                                x={x(f.start) - 2}
                                width={Math.max(4, x(f.end) - x(f.start) + 4)}
                                height={height()}
                                fill="#ffffff"
                                opacity={0.05}
                            >
                                <title>
                                    {`${clock(f.start)} · combat, ${f.ours} kill(s) pour vous, ${f.theirs} pour eux`}
                                </title>
                            </rect>
                        )}
                    </For>
                    <path
                        d={goldPath()}
                        fill={GOOD}
                        opacity={0.35}
                        clip-path="url(#review-ahead)"
                    >
                        <title>Avance en or de ton équipe</title>
                    </path>
                    <path
                        d={goldPath()}
                        fill={BAD}
                        opacity={0.35}
                        clip-path="url(#review-behind)"
                    >
                        <title>Retard en or de ton équipe</title>
                    </path>
                    <For each={rows()}>
                        {(row, i) => (
                            <>
                                <line
                                    x1={0}
                                    x2={WIDTH}
                                    y1={GOLD_HEIGHT + i() * ROW + ROW / 2}
                                    y2={GOLD_HEIGHT + i() * ROW + ROW / 2}
                                    stroke="#ffffff"
                                    opacity={0.05}
                                />
                                <For each={row.events}>
                                    {(e) => (
                                        <g
                                            class="cursor-pointer"
                                            onClick={(ev) => {
                                                ev.stopPropagation();
                                                props.onSeek(e.at, true);
                                            }}
                                        >
                                            {/* A wider target than the mark, to hit it easily */}
                                            <rect
                                                x={x(e.at) - 7}
                                                width={14}
                                                y={GOLD_HEIGHT + i() * ROW}
                                                height={ROW}
                                                fill="transparent"
                                            />
                                            <rect
                                                x={x(e.at) - 2}
                                                width={4}
                                                y={GOLD_HEIGHT + i() * ROW + 4}
                                                height={ROW - 8}
                                                rx={1}
                                                fill={row.tone(e)}
                                            />
                                            <title>
                                                {`${clock(e.at)} · ${eventText(e, r(), props.name)}`}
                                            </title>
                                        </g>
                                    )}
                                </For>
                            </>
                        )}
                    </For>
                    <For each={props.notes}>
                        {(n) => (
                            <rect
                                x={x(n.at) - 3}
                                width={6}
                                height={6}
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
                        stroke-width={1.5}
                        vector-effect="non-scaling-stroke"
                    />
                </svg>
                <div class="mt-1 flex justify-between text-[10px] text-ink-3 tabular-nums">
                    <span>0:00</span>
                    <span>{clock(r().duration)}</span>
                </div>
            </div>
        </div>
    );
}
