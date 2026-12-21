import { Icon } from "solid-heroicons";
import { ellipsisVertical } from "solid-heroicons/solid";
import {
    cog_6Tooth,
    envelope,
    globeAlt,
    heart,
    questionMarkCircle,
} from "solid-heroicons/solid-mini";
import { Component } from "solid-js";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuIcon,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "./common/DropdownMenu";
import { cn } from "../utils/style";
import { buttonVariants } from "./common/Button";
import { useUser } from "../contexts/UserContext";

type Props = {
    setShowSettings: (show: boolean) => void;
    setShowFAQ: (show: boolean) => void;
    /** Which data the app runs on, e.g. "Patch 16.24.1 · il y a 30 minutes". */
    dataLabel: string;
};

export const OptionsDropdownMenu: Component<Props> = (props) => {
    const { config, setConfig } = useUser();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                class={cn(
                    buttonVariants({ variant: "transparent" }),
                    "px-1 py-2",
                )}
            >
                <Icon path={ellipsisVertical} class="w-7" />
            </DropdownMenuTrigger>
            <DropdownMenuContent class="w-56">
                <DropdownMenuLabel class="font-normal text-[12px] text-ink-3">
                    {props.dataLabel}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                    <DropdownMenuItem
                        onSelect={() => props.setShowSettings(true)}
                    >
                        <DropdownMenuIcon path={cog_6Tooth} />
                        <span>Réglages</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => props.setShowFAQ(true)}>
                        <DropdownMenuIcon path={questionMarkCircle} />
                        <span>FAQ</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                        <a
                            href="mailto:vigovlugt+draftgap@gmail.com"
                            target="_blank"
                            class="flex items-center"
                        >
                            <DropdownMenuIcon path={envelope} />
                            <span>Contact</span>
                        </a>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                        <a
                            href="https://leagueofitems.com"
                            target="_blank"
                            class="flex items-center"
                        >
                            <DropdownMenuIcon path={globeAlt} />
                            <span>LeagueOfItems</span>
                        </a>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                        <a
                            href="https://www.buymeacoffee.com/vigovlugt"
                            target="_blank"
                            class="flex items-center"
                        >
                            <DropdownMenuIcon path={heart} />
                            <span>Faire un don</span>
                        </a>
                    </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuLabel class="font-normal text-[12px] text-ink-3">
                    Noms des champions
                </DropdownMenuLabel>
                <DropdownMenuGroup>
                    <DropdownMenuItem
                        onSelect={() => setConfig({ language: "en_US" })}
                        class={cn(config.language === "en_US" && "bg-raised")}
                    >
                        <span>Anglais</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        onSelect={() => setConfig({ language: "zh_CN" })}
                        class={cn(config.language === "zh_CN" && "bg-raised")}
                    >
                        <span>Chinois simplifié</span>
                    </DropdownMenuItem>
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
};
