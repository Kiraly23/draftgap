import { Component, JSX } from "solid-js";
import { useBuild } from "../../../contexts/BuildContext";
import { SummaryCard } from "../analysis/SummaryCards";
import {
    arrowsRightLeft,
    presentationChartLine,
    user,
} from "solid-heroicons/solid";
import { capitalize } from "../../../utils/strings";
import { useDataset } from "../../../contexts/DatasetContext";
import { cn } from "../../../utils/style";

export const BuildSummaryCards: Component<
    JSX.HTMLAttributes<HTMLDivElement>
> = (props) => {
    const { dataset } = useDataset();
    const { selectedEntity, selectedResult } = useBuild();

    const title = () =>
        ({
            rune: "Rune",
            item: "Item",
            summonerSpells: "Summoner Spell",
            skills: "Skills",
        })[selectedEntity()!.type];
    const name = () => {
        const selected = selectedEntity()!;
        switch (selected.type) {
            case "rune":
                if (selected.runeType.startsWith("shard-")) {
                    return dataset()!.statShardData[selected.id].name;
                }
                return dataset()!.runeData[selected.id].name;
            case "item":
                switch (selected.itemType) {
                    case "startingSets":
                        return "Starting Items";
                    case "sets":
                        return "Build";
                    default:
                        return dataset()!.itemData[selected.id].name;
                }
            case "summonerSpells": {
                const spells = selected.id.split("_");
                return spells
                    .map((id) => dataset()!.summonerSpellData[+id].name)
                    .join(" + ");
            }
            case "skills": {
                switch (selected.skillsType) {
                    case "order":
                        return "Skill Priority";
                    case "level":
                        return "Skills";
                }
            }
        }
    };

    const baseRating = () => {
        return selectedResult()!.baseResult.rating;
    };

    const matchupRating = () => {
        return selectedResult()!.matchupResult.totalRating;
    };

    const totalRating = () => {
        return selectedResult()!.totalRating;
    };

    return (
        <div
            {...props}
            class={cn(
                "grid overflow-hidden rounded-lg bg-primary grid-cols-2 sm:grid-cols-3",
                props.class,
            )}
        >
            <SummaryCard
                class="py-2!"
                icon={user}
                title={title()}
                rating={baseRating()}
                tooltip={
                    <>
                        If above 50%, {name()} has a positive impact on the
                        winrate of this champion. If below 50%, {name()} is
                        worse than average on this champion
                    </>
                }
            />
            <SummaryCard
                class="py-2!"
                icon={arrowsRightLeft}
                title="Matchups"
                rating={matchupRating()}
                tooltip={
                    <>
                        If above 50%, {name()} performs better against opponents
                        than what is expected of {name()}. If below 50%,{" "}
                        {name()} is worse against opponents than in the average
                        game
                    </>
                }
            />
            <SummaryCard
                class="py-2!"
                icon={presentationChartLine}
                title="Total"
                rating={totalRating()}
                tooltip={
                    <>
                        {capitalize(name())} contribution to winrate of
                        champion, taking into account base winrate, and matchups
                        against opponents
                    </>
                }
            />
        </div>
    );
};
