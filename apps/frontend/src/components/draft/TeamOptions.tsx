import { Icon } from "solid-heroicons";
import { ellipsisVertical } from "solid-heroicons/outline";
import { trash } from "solid-heroicons/solid-mini";
import { useDraft } from "../../contexts/DraftContext";
import { Team } from "@draftgap/core/src/models/Team";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuIcon,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "../common/DropdownMenu";
import { cn } from "../../utils/style";
import { buttonVariants } from "../common/Button";

type Props = {
    team: Team;
};
export function TeamOptions(props: Props) {
    const { resetTeam } = useDraft();

    return (
        <div class="absolute right-1 top-0">
            <DropdownMenu>
                <DropdownMenuTrigger
                    class={cn(
                        buttonVariants({ variant: "transparent" }),
                        "px-1 py-2 opacity-0 group-hover/team:opacity-100 focus-visible:opacity-100 data-expanded:opacity-100 transition-opacity",
                    )}
                >
                    <Icon path={ellipsisVertical} class="h-7" />
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                    <DropdownMenuLabel>
                        {props.team === "ally" ? "Alliés" : "Adversaires"}
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                        <DropdownMenuItem
                            onSelect={() => resetTeam(props.team)}
                        >
                            <DropdownMenuIcon path={trash} />
                            <span>Vider l'équipe</span>
                        </DropdownMenuItem>
                    </DropdownMenuGroup>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}
