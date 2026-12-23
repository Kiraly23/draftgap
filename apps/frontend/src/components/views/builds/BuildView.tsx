import { Component, Match, Show, Switch, createSignal } from "solid-js";
import { RuneTable } from "./RuneTable";
import { useBuild } from "../../../contexts/BuildContext";
import { BootsStats } from "./BootsStats";
import { ItemStats } from "./ItemStats";
import { StarterItemStats } from "./StarterItemStats";
import { SummonerSpellsStats } from "./SummonerSpellsStats";
import { SkillStats } from "./SkillStats";
import { RecommendedBuild } from "./RecommendedBuild";

export const BuildView: Component = () => {
    const { query, buildAnalysisResult } = useBuild();
    const [showDetail, setShowDetail] = createSignal(false);

    return (
        <>
            <Switch
                fallback={
                    <div class="text-neutral-400 text-center grid place-items-center h-full text-[14px]">
                        Pas de build à montrer pour cette draft.
                    </div>
                }
            >
                <Match when={query.isLoading}>
                    <div class="text-neutral-400 text-center grid place-items-center h-full text-[14px]">
                        Loading...
                    </div>
                </Match>
                <Match when={query.isError}>
                    <div class="text-red-500 text-center grid place-items-center h-full text-[14px]">
                        Error while fetching build data
                    </div>
                </Match>
                <Match when={query.isSuccess && buildAnalysisResult()}>
                    <div class="mx-auto flex max-w-7xl flex-col gap-6">
                        <RecommendedBuild />
                        <button
                            class="self-start rounded-md border border-line px-3 py-1.5 text-[13px] text-ink-2 transition-colors hover:bg-raised hover:text-ink"
                            aria-expanded={showDetail()}
                            onClick={() => setShowDetail((v) => !v)}
                        >
                            {showDetail() ? "▾" : "▸"} Détail par bloc
                        </button>
                        <Show when={showDetail()}>
                            <p class="max-w-3xl text-[13px] text-ink-3">
                                Chaque choix est comparé au plus pris de son
                                bloc (« réf. »), en points de winrate. En gris :
                                l'écart reste dans le bruit (incertitude au
                                survol). Clique un choix pour ses chiffres par
                                adversaire.
                            </p>
                            <div class="flex flex-col gap-8">
                                <h2 class="text-[15px] font-semibold leading-none">
                                    Avant la partie
                                </h2>
                                <RuneTable />
                                <SummonerSpellsStats />
                            </div>
                            <div class="flex flex-col gap-8">
                                <h2 class="text-[15px] font-semibold leading-none">
                                    En partie
                                </h2>
                                <StarterItemStats />
                                <SkillStats />
                                <BootsStats />
                                <ItemStats />
                            </div>
                        </Show>
                    </div>
                </Match>
            </Switch>
        </>
    );
};
