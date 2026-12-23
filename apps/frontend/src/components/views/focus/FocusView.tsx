import { Show } from "solid-js";
import { displayNameByRole } from "@draftgap/core/src/models/Role";
import { useUser } from "../../../contexts/UserContext";
import { useDataset } from "../../../contexts/DatasetContext";
import { useFocus } from "../../../contexts/FocusContext";
import { championName } from "../../../utils/i18n";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { Button } from "../../common/Button";
import { UnclaimedData } from "../../UnclaimedData";
import { FocusSetup } from "./FocusSetup";
import { FocusGameSection } from "./FocusGameSection";
import { FocusMasterySection } from "./FocusMasterySection";
import { FocusPool } from "./FocusPool";
import { FocusPoolTable } from "./FocusPoolTable";
import { FocusPoolPlan } from "./FocusPoolPlan";

/**
 * The view for the one champion being learned. The draft table asks what to
 * pick; this assumes the pick is made and asks how to play it in this draft,
 * and how far along the learning is.
 */
export default function FocusView() {
    const { config } = useUser();
    const { dataset } = useDataset();
    const { stopFocus } = useFocus();

    return (
        <Show when={config.focus} fallback={
            <div class="flex flex-col gap-8">
                <UnclaimedData />
                <FocusSetup />
                <FocusPoolPlan />
            </div>
        }>
            {(focus) => (
                <div class="flex flex-col gap-8">
                    <header class="flex items-center gap-4 font-body">
                        <ChampionIcon
                            championKey={focus().championKey}
                            size={56}
                        />
                        <div class="flex flex-col">
                            <div class="flex items-center gap-2">
                                <span class="text-[16px] font-semibold">
                                    {championName(
                                        dataset()!.championData[
                                            focus().championKey
                                        ],
                                        config,
                                    )}
                                </span>
                                <span title={displayNameByRole[focus().role]}>
                                    <RoleIcon role={focus().role} class="h-7" />
                                </span>
                            </div>
                            <span class="text-neutral-400">
                                Focus depuis le{" "}
                                {new Date(focus().startedAt).toLocaleDateString(
                                    "fr-FR",
                                    { day: "numeric", month: "long" },
                                )}
                            </span>
                        </div>
                        <Button
                            variant="secondary"
                            class="ml-auto text-[13px]"
                            onClick={() => stopFocus()}
                        >
                            Changer de focus
                        </Button>
                    </header>
                    <UnclaimedData />
                    <FocusPool />
                    <div class="grid gap-10 xl:grid-cols-2">
                        <FocusGameSection />
                        <FocusMasterySection />
                    </div>
                    <FocusPoolTable />
                    <FocusPoolPlan />
                </div>
            )}
        </Show>
    );
}
