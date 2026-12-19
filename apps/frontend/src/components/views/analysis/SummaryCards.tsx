import { Icon } from "solid-heroicons";
import {
    arrowsRightLeft,
    users,
    user,
    presentationChartLine,
} from "solid-heroicons/solid";
import { JSX } from "solid-js/jsx-runtime";
import { Team } from "@draftgap/core/src/models/Team";
import { tooltip } from "../../../directives/tooltip";
import { RatingText } from "../../common/RatingText";
import { Component, For, Show } from "solid-js";
import { capitalize } from "../../../utils/strings";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { useDataset } from "../../../contexts/DatasetContext";
import { cn } from "../../../utils/style";
import { ratingToWinrate } from "@draftgap/core/src/rating/ratings";
// eslint-disable-next-line
tooltip;

export const SummaryCard = (
    props: {
        team?: Team;
        title: string;
        icon: {
            path: JSX.Element;
            outline: boolean;
            mini: boolean;
        };
        rating?: number;
        number?: number;
        href?: string;
        tooltip: JSX.Element;
    } & JSX.HTMLAttributes<HTMLDivElement>,
) => {
    return (
        <a
            {...props}
            class={cn(
                "px-4 py-5 flex gap-4 items-center text-left",
                props.class,
            )}
            // @ts-ignore
            use:tooltip={{
                content: props.tooltip,
            }}
        >
            <div>
                <div class="flex items-center gap-1.5 text-neutral-400 text-[13px] font-medium">
                    <Icon
                        path={props.icon}
                        class={cn(
                            "w-3.5",
                            props.team === "ally" && "text-ally",
                            props.team === "opponent" && "text-opponent",
                        )}
                    />
                    {props.title}
                </div>
                <div class="flex items-baseline justify-between md:block lg:flex -mt-1">
                    <div class="flex items-baseline text-[22px] font-semibold tabular-nums">
                        <Show
                            when={props.rating !== undefined}
                            fallback={props.number}
                        >
                            <RatingText rating={props.rating!} />
                        </Show>
                    </div>
                </div>
            </div>
        </a>
    );
};

/** A winrate as a French percentage, one decimal. */
const percent = (rating: number) =>
    `${(ratingToWinrate(rating) * 100).toFixed(1).replace(".", ",")} %`;

/**
 * The top of the analysis: the two teams' winrates in large type, and under
 * each the three parts it is built from, in one quiet line.
 */
export const DraftVerdict = () => {
    const { allyDraftAnalysis, opponentDraftAnalysis } = useDraftAnalysis();

    const side = (team: Team) => {
        const result =
            team === "ally" ? allyDraftAnalysis() : opponentDraftAnalysis();
        if (!result) return null;
        const parts = [
            ["Champions", result.allyChampionRating.totalRating],
            ["Matchups", result.matchupRating.totalRating],
            ["Duos", result.allyDuoRating.totalRating],
        ] as const;
        return (
            <div class={team === "opponent" ? "text-right" : ""}>
                <div class="text-[12px] text-ink-3">
                    {team === "ally" ? "Alliés" : "Adversaires"}
                </div>
                <div
                    class="text-[34px] leading-tight font-semibold tabular-nums"
                    classList={{
                        "text-ally": team === "ally",
                        "text-opponent": team === "opponent",
                    }}
                >
                    {percent(result.totalRating)}
                </div>
                <div
                    class="flex flex-wrap gap-x-2 text-[12px] text-ink-3 tabular-nums"
                    classList={{ "justify-end": team === "opponent" }}
                >
                    <For each={parts}>
                        {([label, rating]) => (
                            <span class="whitespace-nowrap">
                                {label} {percent(rating)}
                            </span>
                        )}
                    </For>
                </div>
            </div>
        );
    };

    return (
        <div class="mb-6 flex items-end justify-between gap-6 px-1">
            {side("ally")}
            {side("opponent")}
        </div>
    );
};

type ChampionSummaryCardProps = {
    championKey: string;
    team: Team;
} & JSX.HTMLAttributes<HTMLDivElement>;

export const ChampionSummaryCards: Component<ChampionSummaryCardProps> = (
    props,
) => {
    const { dataset } = useDataset();
    const { allyDraftAnalysis, opponentDraftAnalysis } = useDraftAnalysis();

    const draftResult = () =>
        props.team === "ally" ? allyDraftAnalysis()! : opponentDraftAnalysis()!;

    const name = () => dataset()!.championData[props.championKey].name;

    const baseChampionRating = () =>
        draftResult().allyChampionRating.championResults.find(
            (r) => r.championKey === props.championKey,
        )?.rating ?? 0;

    const duoRating = () =>
        draftResult()
            .allyDuoRating.duoResults.filter(
                (r) =>
                    r.championKeyA === props.championKey ||
                    r.championKeyB === props.championKey,
            )
            .reduce((acc, r) => acc + r.rating / 2, 0);

    const matchupRating = () =>
        draftResult()
            .matchupRating.matchupResults.filter(
                (r) =>
                    r.championKeyA === props.championKey ||
                    r.championKeyB === props.championKey,
            )
            .reduce((acc, r) => acc + r.rating, 0);

    const totalRating = () =>
        baseChampionRating() + duoRating() + matchupRating();

    return (
        <div
            {...props}
            class={cn(
                "grid overflow-hidden rounded-lg bg-primary grid-cols-2 sm:grid-cols-4",
                props.class,
            )}
        >
            <SummaryCard
                class="py-2!"
                icon={user}
                title="Champion"
                rating={baseChampionRating()}
                tooltip={<>{capitalize(name())} base winrate</>}
            />
            <SummaryCard
                class="py-2!"
                icon={arrowsRightLeft}
                title="Matchups"
                rating={matchupRating()}
                href="#matchup-champion-result"
                tooltip={
                    <>
                        {capitalize(name())} estimated winrate when taking into
                        account all {name()} matchups with opponent champions
                    </>
                }
            />
            <SummaryCard
                class="py-2!"
                icon={users}
                title="Duos"
                rating={duoRating()}
                href="#duo-champion-result"
                tooltip={
                    <>
                        {capitalize(name())} estimated winrate when taking into
                        account all {name()} duos with ally champions
                    </>
                }
            />
            <SummaryCard
                class="py-2!"
                icon={presentationChartLine}
                title="Winrate"
                rating={totalRating()}
                tooltip={
                    <>
                        {capitalize(name())} contribution to winrate in draft,
                        taking into account: {name()} base winrate, {name()}{" "}
                        duos, and {name()} matchups
                    </>
                }
            />
        </div>
    );
};
