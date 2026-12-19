import { createEffect, createSignal, Show } from "solid-js";
import { ButtonGroup } from "../../common/ButtonGroup";
import { DuoResultTable } from "./DuoResultTable";
import { IndividualChampionsResultTable } from "./IndividualChampionsResultTable";
import { MatchupResultTable } from "./MatchupResultTable";
import { DraftVerdict } from "./SummaryCards";
import { TotalChampionContributionTable } from "./TotalChampionContributionTable";
import { tooltip } from "../../../directives/tooltip";
import { Team } from "@draftgap/core/src/models/Team";
import { useUser } from "../../../contexts/UserContext";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { ScalingChart } from "./ScalingChart";
import { GamePlan } from "./GamePlan";
import { PowerWindows } from "./PowerWindows";
import { DraftCalibration } from "./DraftCalibration";
// eslint-disable-next-line
tooltip;

export default function AnalysisView() {
    const { config } = useUser();
    const { setAnalysisPick } = useDraftAnalysis();
    const [showAllMatchups, setShowAllMatchups] = createSignal(false);
    // The tables are for digging in: closed until asked for, and remembered
    const [detailsOpen, setDetailsOpen] = createSignal(
        localStorage.getItem("draftgap-analysis-details") === "1",
    );
    createEffect(() =>
        localStorage.setItem(
            "draftgap-analysis-details",
            detailsOpen() ? "1" : "0",
        ),
    );

    const openChampionDraftAnalysisModal = (
        team: Team,
        championKey: string,
    ) => {
        setAnalysisPick({ team, championKey });
    };

    return (
        <div>
            <DraftVerdict />
            <GamePlan />
            <PowerWindows />
            <DraftCalibration />
            <details
                class="group mt-6"
                open={detailsOpen()}
                onToggle={(e) => setDetailsOpen(e.currentTarget.open)}
            >
                <summary class="cursor-pointer select-none list-none mb-6 flex items-center gap-2 text-[13px] text-ink-3 hover:text-ink transition-colors">
                    <span class="inline-block transition-transform group-open:rotate-90">
                        ›
                    </span>
                    Détail par champion, matchup et duo
                </summary>
                <div
                    class="flex-col md:flex-row flex gap-4 mb-8 overflow-hidden"
                    id="total-result"
                >
                    <div class="md:w-1/2">
                        <h3
                            class="mb-1 ml-4 text-[16px] font-semibold"
                            // @ts-ignore
                            use:tooltip={{
                                content: (
                                    <>
                                        Ce que chaque champion apporte à la
                                        draft.
                                        <br />
                                        <br />
                                        <strong>Base</strong> : son winrate
                                        propre
                                        <br />
                                        <strong>Matchup</strong> : ses matchups
                                        réunis
                                        <br />
                                        <strong>Duo</strong> : ses duos réunis
                                        <br />
                                        <strong>Total</strong> : les trois
                                        ensemble
                                    </>
                                ),
                            }}
                        >
                            Alliés, champion par champion
                        </h3>
                        <TotalChampionContributionTable
                            team="ally"
                            onClickChampion={(key) =>
                                openChampionDraftAnalysisModal("ally", key)
                            }
                        />
                    </div>
                    <div class="md:w-1/2">
                        <h3
                            class="mb-1 ml-4 text-[16px] font-semibold"
                            // @ts-ignore
                            use:tooltip={{
                                content: (
                                    <>
                                        Ce que chaque champion apporte à la
                                        draft.
                                        <br />
                                        <br />
                                        <strong>Base</strong> : son winrate
                                        propre
                                        <br />
                                        <strong>Matchup</strong> : ses matchups
                                        réunis
                                        <br />
                                        <strong>Duo</strong> : ses duos réunis
                                        <br />
                                        <strong>Total</strong> : les trois
                                        ensemble
                                    </>
                                ),
                            }}
                        >
                            Adversaires, champion par champion
                        </h3>
                        <TotalChampionContributionTable
                            team="opponent"
                            onClickChampion={(key) =>
                                openChampionDraftAnalysisModal("opponent", key)
                            }
                        />
                    </div>
                </div>

                <Show when={!config.ignoreChampionWinrates}>
                    <div
                        class="flex-col flex sm:flex-row gap-4 mb-8"
                        id="champions-result"
                    >
                        <div class="sm:w-1/2">
                            <h3
                                class="mb-1 ml-4 text-[16px] font-semibold"
                                // @ts-ignore
                                use:tooltip={{
                                    content: (
                                        <>Winrate de base de chaque champion</>
                                    ),
                                }}
                            >
                                Champions alliés
                            </h3>
                            <IndividualChampionsResultTable
                                team="ally"
                                onClickChampion={(championKey) =>
                                    openChampionDraftAnalysisModal(
                                        "ally",
                                        championKey,
                                    )
                                }
                            />
                        </div>
                        <div class="sm:w-1/2">
                            <h3
                                class="mb-1 ml-4 text-[16px] font-semibold"
                                // @ts-ignore
                                use:tooltip={{
                                    content: (
                                        <>Winrate de base de chaque champion</>
                                    ),
                                }}
                            >
                                Champions adverses
                            </h3>
                            <IndividualChampionsResultTable
                                team="opponent"
                                onClickChampion={(championKey) =>
                                    openChampionDraftAnalysisModal(
                                        "opponent",
                                        championKey,
                                    )
                                }
                            />
                        </div>
                    </div>
                </Show>

                <div
                    class="flex-col flex md:flex-row justify-between gap-2 md:items-end mb-2 items-end"
                    id="matchup-result"
                >
                    <div>
                        <h3
                            class="ml-4 text-[16px] font-semibold"
                            // @ts-ignore
                            use:tooltip={{
                                content: (
                                    <>
                                        Winrate de chaque matchup entre
                                        champions alliés et adverses
                                    </>
                                ),
                            }}
                        >
                            Matchups
                        </h3>
                        <p
                            class="text-neutral-500 ml-4"
                            // @ts-ignore
                            use:tooltip={{
                                content: (
                                    <>
                                        Le winrate propre de chaque champion est
                                        retiré avant de calculer les matchups,
                                        pour ne pas compter la méta deux fois.
                                    </>
                                ),
                            }}
                        >
                            Winrates des champions neutralisés
                        </p>
                    </div>
                    <ButtonGroup
                        options={[
                            { label: "Face à face", value: false },
                            { label: "Tous", value: true },
                        ]}
                        size="sm"
                        selected={showAllMatchups()}
                        onChange={setShowAllMatchups}
                    />
                </div>
                <MatchupResultTable
                    class="w-full mb-8"
                    showAll={showAllMatchups()}
                    onClickChampion={(team, championKey) =>
                        openChampionDraftAnalysisModal(team, championKey)
                    }
                />

                <div
                    class="flex-col md:flex-row flex gap-4 mb-8"
                    id="duo-result"
                >
                    <div class="md:w-1/2">
                        <h3
                            class="ml-4 text-[16px] font-semibold"
                            // @ts-ignore
                            use:tooltip={{
                                content: (
                                    <>Winrates of all duos in the ally draft</>
                                ),
                            }}
                        >
                            Duos alliés
                        </h3>
                        <p
                            class="text-neutral-500 ml-4 mb-2"
                            // @ts-ignore
                            use:tooltip={{
                                content: (
                                    <>
                                        Le winrate propre de chaque champion est
                                        retiré avant de calculer les duos.
                                    </>
                                ),
                            }}
                        >
                            Winrates des champions neutralisés
                        </p>
                        <DuoResultTable
                            team="ally"
                            onClickChampion={(key) =>
                                openChampionDraftAnalysisModal("ally", key)
                            }
                        />
                    </div>
                    <div class="md:w-1/2">
                        <h3
                            class="ml-4 text-[16px] font-semibold"
                            // @ts-ignore
                            use:tooltip={{
                                content: (
                                    <>
                                        Winrates of all duos in the opponent
                                        draft
                                    </>
                                ),
                            }}
                        >
                            Duos adverses
                        </h3>
                        <p
                            class="text-neutral-500 ml-4 mb-2"
                            // @ts-ignore
                            use:tooltip={{
                                content: (
                                    <>
                                        Le winrate propre de chaque champion est
                                        retiré avant de calculer les duos.
                                    </>
                                ),
                            }}
                        >
                            Winrates des champions neutralisés
                        </p>
                        <DuoResultTable
                            team="opponent"
                            onClickChampion={(key) =>
                                openChampionDraftAnalysisModal("opponent", key)
                            }
                        />
                    </div>
                </div>

                {/* <div class="mb-2 mt-16 flex justify-center items-center gap-2">
                <div class="h-[3px] bg-neutral-700 w-24" />

                <h2 class="text-neutral-500 text-center text-[16px] font-semibold">
                    Misc
                </h2>

                <div class="h-[3px] bg-neutral-700 w-24" />
            </div> */}

                <div>
                    <h3 class="ml-4 text-[16px] font-semibold">
                        Selon la durée
                    </h3>
                    <span
                        class="text-neutral-500 ml-4 mb-2"
                        // @ts-ignore
                        use:tooltip={{
                            content: (
                                <>
                                    Le winrate global de chaque équipe est
                                    retiré avant de suivre son évolution dans la
                                    partie.
                                </>
                            ),
                        }}
                    >
                        Winrate d'équipe neutralisé
                    </span>
                    <div class="p-4 rounded-md bg-primary w-1/2 max-w-2xl h-64">
                        <ScalingChart />
                    </div>
                </div>
            </details>
        </div>
    );
}
