import { Icon } from "solid-heroicons";
import { funnel } from "solid-heroicons/solid";
import { ButtonGroup, ButtonGroupOption } from "../common/ButtonGroup";
import { Popover, PopoverContent, PopoverTrigger } from "../common/Popover";
import { useUser } from "../../contexts/UserContext";
import { buttonVariants } from "../common/Button";
import { cn } from "../../utils/style";

export function FilterMenu() {
    const { config, setConfig } = useUser();

    const minPickrateOptions: ButtonGroupOption<number>[] = [
        0, 0.01, 0.02, 0.04,
    ].map((n) => ({
        value: n,
        label: n === 0 ? "Off" : `${n * 100}%`,
    }));

    const minGameCountOptions: ButtonGroupOption<number>[] = [
        500, 1000, 2500, 5000,
    ].map((n) => ({
        value: n,
        label: n.toString(),
    }));

    return (
        <Popover>
            <PopoverTrigger
                class={cn(buttonVariants({ variant: "transparent" }), "px-1")}
            >
                <Icon path={funnel} class="w-6 text-neutral-300" />
            </PopoverTrigger>
            <PopoverContent>
                <span class="text-2xl uppercase block mb-1 leading-none">
                    Filters
                </span>
                <span class="text-lg uppercase block">
                    Minimum game count (7d)
                </span>
                <ButtonGroup
                    options={minGameCountOptions}
                    selected={config.minGames}
                    onChange={(value: number) =>
                        setConfig({
                            minGames: value,
                        })
                    }
                />
                <span class="text-lg uppercase block mt-3">
                    Minimum pickrate (role)
                </span>
                <ButtonGroup
                    options={minPickrateOptions}
                    selected={config.minPickrate}
                    onChange={(value: number) =>
                        setConfig({
                            minPickrate: value,
                        })
                    }
                />
                <p class="text-sm text-neutral-500 font-body mt-1 max-w-xs">
                    Hides the picks almost nobody makes in that role: their
                    winrate is that of the few who chose them on purpose.
                </p>
            </PopoverContent>
        </Popover>
    );
}
