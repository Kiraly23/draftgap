import { Component, Match, Switch } from "solid-js";
import { RuneTable } from "./RuneTable";
import { useBuild } from "../../../contexts/BuildContext";
import { BootsStats } from "./BootsStats";
import { ItemStats } from "./ItemStats";
import { StarterItemStats } from "./StarterItemStats";
import { SummonerSpellsStats } from "./SummonerSpellsStats";
import { SkillStats } from "./SkillStats";

export const BuildView: Component = () => {
    const { query, buildAnalysisResult } = useBuild();

    return (
        <>
            <Switch>
                <Match when={query.isLoading}>
                    <div class="text-neutral-50 text-2xl text-center grid place-items-center h-full">
                        Loading...
                    </div>
                </Match>
                <Match when={query.isError}>
                    <div class="text-red-500 text-2xl text-center grid place-items-center h-full">
                        Error while fetching build data
                    </div>
                </Match>
                <Match when={query.isSuccess && buildAnalysisResult}>
                    <div class="flex flex-col gap-20">
                        <p class="text-sm text-neutral-400 max-w-3xl mx-auto text-center -mb-12">
                            Chaque choix est comparé au plus pris de son bloc («
                            réf. ») dans cette draft, en points de winrate. En
                            gris : l'écart reste dans le bruit (moins de deux
                            fois l'incertitude, visible au survol). L'avance
                            d'un choix rare est réduite selon « Pickrate weight
                            » dans les réglages.
                        </p>
                        <div class="flex flex-col gap-8">
                            <h2 class="uppercase text-2xl font-semibold leading-none text-center">
                                Pre-game
                            </h2>
                            {/* <RecommendedBuild /> */}
                            <RuneTable />
                            <SummonerSpellsStats />
                        </div>
                        <div class="flex flex-col gap-8">
                            <h2 class="uppercase text-2xl font-semibold leading-none text-center">
                                In-game
                            </h2>
                            <StarterItemStats />
                            <SkillStats />
                            {/* <ItemSetStats /> */}
                            <BootsStats />
                            <ItemStats />
                        </div>
                    </div>
                </Match>
            </Switch>
        </>
    );
};
