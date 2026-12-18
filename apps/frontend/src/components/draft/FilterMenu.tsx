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
                <Icon path={funnel} class="w-5 text-ink-2" />
            </PopoverTrigger>
            <PopoverContent>
                <span class="text-[14px] font-semibold text-ink block mb-1 leading-none">
                    Filters
                </span>
                <span class="text-[12px] font-medium text-ink-3 block">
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
                <span class="text-[12px] font-medium text-ink-3 block mt-3">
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
                <p class="text-[12px] text-ink-3 mt-1 max-w-xs">
                    Hides the picks almost nobody makes in that role: their
                    winrate is that of the few who chose them on purpose.
                </p>
            </PopoverContent>
        </Popover>
    );
}
