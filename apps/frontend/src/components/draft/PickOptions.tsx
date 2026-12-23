import { Icon } from "solid-heroicons";
import { ellipsisVertical } from "solid-heroicons/outline";
import { presentationChartLine, trash, user } from "solid-heroicons/solid-mini";
import { useDraft } from "../../contexts/DraftContext";
import { Team } from "@draftgap/core/src/models/Team";
import { ROLES, Role } from "@draftgap/core/src/models/Role";
import { linkByStatsSite } from "../../utils/sites";
import { useUser } from "../../contexts/UserContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDataset } from "../../contexts/DatasetContext";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuIcon,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from "../common/DropdownMenu";
import { cn } from "../../utils/style";
import { buttonVariants } from "../common/Button";
import { For, Show } from "solid-js";
import { RoleIcon } from "../icons/roles/RoleIcon";
import { championName } from "../../utils/i18n";

export function PickOptions(props: { team: Team; index: number }) {
    const { config } = useUser();
    const { dataset } = useDataset();
    const { pickChampion, hoverChampion, allyTeam, opponentTeam } = useDraft();

    const { allyTeamComp, opponentTeamComp, setAnalysisPick, analyzeHovers } =
        useDraftAnalysis();

    const teamPicks = () => (props.team === "ally" ? allyTeam : opponentTeam);
    const teamComp = () =>
        props.team === "ally" ? allyTeamComp() : opponentTeamComp();

    /** The champion the slot shows: locked, or a teammate's pre-lock. */
    const shownKey = () => {
        const pick = teamPicks()[props.index];
        return pick.championKey ?? (analyzeHovers() ? pick.hoverKey : undefined);
    };
    const champion = () => {
        const key = shownKey();
        return key ? dataset()?.championData[key] : undefined;
    };
    const role = () =>
        [...teamComp().entries()].find(([, value]) => value === shownKey())?.[0];

    function setRole(role: Role) {
        const { championKey, hoverKey } = teamPicks()[props.index];
        if (!championKey && hoverKey) {
            hoverChampion(props.team, props.index, hoverKey, role);
            return;
        }
        pickChampion(props.team, props.index, championKey, role);
    }

    return (
        <div class="absolute right-0 top-0">
            <DropdownMenu>
                <DropdownMenuTrigger
                    class={cn(
                        buttonVariants({ variant: "transparent" }),
                        "px-1 py-2 opacity-0 group-hover/pick:opacity-100 focus-visible:opacity-100 data-expanded:opacity-100 transition-opacity",
                    )}
                >
                    <Icon path={ellipsisVertical} class="h-7" />
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                    <DropdownMenuLabel>
                        {champion()
                            ? championName(champion()!, config)
                            : `Pick ${props.index + 1}`}
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                        <DropdownMenuItem
                            disabled={!champion()}
                            onSelect={() =>
                                pickChampion(
                                    props.team,
                                    props.index,
                                    undefined,
                                    undefined,
                                )
                            }
                        >
                            <DropdownMenuIcon path={trash} />
                            <span>Retirer</span>
                            <DropdownMenuShortcut>R</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={!champion()} asChild>
                            <a
                                target="_blank"
                                class="flex items-center w-full"
                                href={
                                    champion() && role() !== undefined
                                        ? linkByStatsSite(
                                              config.defaultStatsSite,
                                              champion()!.id,
                                              role()!,
                                          )
                                        : "#"
                                }
                            >
                                <DropdownMenuIcon path={user} />
                                <span>{config.defaultStatsSite}</span>
                                <DropdownMenuShortcut>B</DropdownMenuShortcut>
                            </a>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            disabled={!champion()}
                            onSelect={() =>
                                setAnalysisPick({
                                    team: props.team,
                                    championKey: shownKey()!,
                                })
                            }
                        >
                            <DropdownMenuIcon path={presentationChartLine} />
                            <span>Analyse</span>
                            <DropdownMenuShortcut>F</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <div class="flex px-1.5 justify-around">
                            <For each={ROLES}>
                                {(role) => (
                                    <button
                                        class={cn(
                                            buttonVariants({
                                                variant: "transparent",
                                            }),
                                            "px-1.5 relative",
                                        )}
                                        onClick={() => setRole(role)}
                                    >
                                        <RoleIcon
                                            role={role}
                                            class={cn(
                                                "h-6 w-6 text-neutral-500",
                                                {
                                                    "text-white":
                                                        teamPicks()[props.index]
                                                            .role === role,
                                                },
                                            )}
                                        />
                                        <Show
                                            when={
                                                teamPicks()[props.index]
                                                    .role === role
                                            }
                                        >
                                            <div class="h-[3px] w-full bg-neutral-50 -bottom-1.5 absolute left-0 rounded-t-full" />
                                        </Show>
                                    </button>
                                )}
                            </For>
                        </div>
                    </DropdownMenuGroup>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}
