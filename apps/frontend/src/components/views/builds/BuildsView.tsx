import { Show, createEffect } from "solid-js";
import { Team } from "@draftgap/core/src/models/Team";
import { ViewTabs } from "../../common/ViewTabs";
import { useDraft } from "../../../contexts/DraftContext";
import { overflowEllipsis } from "../../../utils/strings";
import { BuildView } from "./BuildView";
import { useBuild } from "../../../contexts/BuildContext";
import { useDataset } from "../../../contexts/DatasetContext";
import { Dialog } from "../../common/Dialog";
import { BuildAnalysisDialog } from "../../dialogs/BuildAnalysisDialog";
import { useLolClient } from "../../../contexts/LolClientContext";

export const BuildsViewTabs = (props: { team: Team }) => {
    const { allyTeam, opponentTeam } = useDraft();
    const { dataset } = useDataset();
    const { buildPick, setBuildPick } = useBuild();

    const team = () => (props.team === "ally" ? allyTeam : opponentTeam);

    return (
        <ViewTabs
            tabs={new Array(5)
                .fill(null)
                .map((_, i) => i)
                .filter((i) => team()[i].championKey !== undefined)
                .map((i) => ({
                    value: { team: props.team, index: i },
                    label: overflowEllipsis(
                        dataset()!.championData[team()[i].championKey!].name,
                        10,
                    ),
                }))}
            selected={buildPick()}
            onChange={setBuildPick}
            equals={(a, b) => a?.team === b?.team && a?.index === b?.index}
            class="w-auto! border-b-0!"
        />
    );
};

export const BuildsView = () => {
    const {
        buildPick,
        setSelectedEntity,
        showSelectedEntity,
        selectedResult,
        setBuildPick,
    } = useBuild();
    const { allyTeam } = useDraft();
    const { champSelectSession } = useLolClient();

    // Open on your own champion once you have picked it in champion select;
    // the ally slots follow the order of your team there
    createEffect(() => {
        if (buildPick()) return;
        const index = champSelectSession.myTeam.findIndex(
            (s) => s.cellId === champSelectSession.localPlayerCellId,
        );
        if (index >= 0) {
            // Not picked yet: an ally's build opened now would stay
            if (allyTeam[index]?.championKey) {
                setBuildPick({ team: "ally", index });
            }
            return;
        }
        // Outside champion select, the first ally picked rather than an
        // empty page
        const first = allyTeam.findIndex((p) => p.championKey !== undefined);
        if (first >= 0) setBuildPick({ team: "ally", index: first });
    });

    return (
        <>
            <div class="flex justify-between bg-primary xl:px-8 border-b border-neutral-700">
                <BuildsViewTabs team="ally" />
                <BuildsViewTabs team="opponent" />
            </div>
            <div class="py-5 px-4 xl:px-8 h-full overflow-y-auto">
                <Show
                    when={buildPick()}
                    fallback={
                        <div class="text-neutral-400 text-center grid place-items-center h-full text-[14px]">
                            Prends un champion dans la draft pour voir son build
                        </div>
                    }
                >
                    <BuildView />
                </Show>
            </div>
            <Show when={selectedResult()}>
                <Dialog
                    open={showSelectedEntity()}
                    onOpenChange={() => setSelectedEntity(undefined)}
                >
                    <BuildAnalysisDialog />
                </Dialog>
            </Show>
        </>
    );
};
