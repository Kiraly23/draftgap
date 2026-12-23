import { Icon } from "solid-heroicons";
import { openUrl } from "@tauri-apps/plugin-opener";
import { For, onCleanup, Show } from "solid-js";
import { useDraft } from "../../contexts/DraftContext";
import { RoleIcon } from "../icons/roles/RoleIcon";
import { PickOptions } from "./PickOptions";
import { lockOpen, lockClosed } from "solid-heroicons/solid-mini";
import { Role } from "@draftgap/core/src/models/Role";
import { formatPercentage } from "../../utils/rating";
import { tooltip } from "../../directives/tooltip";
import { useTooltip } from "../../contexts/TooltipContext";
import { linkByStatsSite } from "../../utils/sites";
import { useUser } from "../../contexts/UserContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { championName } from "../../utils/i18n";
import { useMedia } from "../../hooks/useMedia";
import { isTyping } from "../../utils/keys";
// eslint-disable-next-line
tooltip;

type Props = {
    team: "ally" | "opponent";
    index: number;
};

export function Pick(props: Props) {
    const { config } = useUser();
    const {
        allyTeam,
        opponentTeam,
        selection,
        select,
        pickChampion,
        hoverChampion,
    } = useDraft();

    const { isDesktop } = useMedia();

    const {
        allyTeamComp,
        opponentTeamComp,
        allyTeamData,
        opponentTeamData,
        setAnalysisPick,
        analyzeHovers,
    } = useDraftAnalysis();

    const { setPopoverVisible } = useTooltip();
    const picks = () => (props.team === "ally" ? allyTeam : opponentTeam);
    const championData = () =>
        props.team === "ally" ? allyTeamData() : opponentTeamData();
    const teamComp = () =>
        props.team === "ally" ? allyTeamComp() : opponentTeamComp();

    const pick = () => picks()[props.index];
    /** The champion the slot shows: locked, or a teammate's pre-lock. */
    const shownKey = () =>
        pick().championKey ?? (analyzeHovers() ? pick().hoverKey : undefined);
    const teamCompRole = () =>
        [...(teamComp()?.entries() ?? [])].find(
            (e) => e[1] === shownKey(),
        )?.[0];

    const isSelected = () =>
        selection.team === props.team && selection.index === props.index;

    const champion = () => {
        const key = shownKey();
        return key ? championData().get(key) : undefined;
    };

    function setRole(role: Role | undefined) {
        const { championKey, hoverKey } = pick();
        if (!championKey && hoverKey) {
            hoverChampion(props.team, props.index, hoverKey, role);
            return;
        }
        pickChampion(props.team, props.index, championKey, role);
    }

    const keyDownListener = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.altKey || e.metaKey) {
            return;
        }

        if (isTyping(e)) {
            return;
        }

        if (e.key === "b") {
            const role = teamCompRole();
            if (!champion() || role === undefined) {
                return;
            }
            e.preventDefault();

            const link = linkByStatsSite(
                config.defaultStatsSite,
                champion()!.id,
                role,
            );
            if (isDesktop) {
                openUrl(link);
            } else {
                window.open(link, "_blank");
            }
        } else if (
            e.key === "r" ||
            e.key === "Backspace" ||
            e.key === "Delete"
        ) {
            e.preventDefault();
            pickChampion(props.team, props.index, undefined, undefined);
        } else if (e.key === "f") {
            const championKey = shownKey();
            if (championKey) {
                setAnalysisPick({ team: props.team, championKey });
            }
        }
    };

    function onMouseOver() {
        document.addEventListener("keydown", keyDownListener);
    }

    function onMouseOut() {
        document.removeEventListener("keydown", keyDownListener);
    }
    onCleanup(onMouseOut);

    return (
        <div
            class="group/pick flex-1 relative border-t border-line hover:bg-raised transition-colors duration-150 ease-in-out"
            classList={{
                "bg-raised! shadow-[inset_2px_0_0_var(--color-ink)]":
                    isSelected(),
            }}
            onClick={() => select(props.team, props.index)}
            onMouseOver={onMouseOver}
            onMouseOut={onMouseOut}
        >
            <Show when={!champion()}>
                <span class="absolute top-2 left-2.5 text-[12px] leading-none text-ink-3">
                    Pick {props.index + 1}
                </span>
            </Show>

            <Show when={champion()}>
                <>
                    <div
                        class="absolute top-0 bottom-0 left-0 h-full w-full"
                        style={{
                            "background-image": `linear-gradient(to bottom, rgba(13, 14, 16, 0.85) 0%, rgba(13, 14, 16, 0) 50%, rgba(13, 14, 16, 0.85) 100%),
                                url(https://ddragon.leagueoflegends.com/cdn/img/champion/centered/${
                                    champion()!.id === "Fiddlesticks"
                                        ? "FiddleSticks"
                                        : champion()!.id
                                }_0.jpg)`,
                            "background-position": "center 20%",
                            "background-size": "cover",
                            filter: pick().hoverKey
                                ? "grayscale(1)"
                                : undefined,
                        }}
                    />

                    <span class="absolute top-2 left-2.5 text-[13px] font-semibold leading-none text-ink [text-shadow:0_1px_2px_rgb(0_0_0/0.8)]">
                        {championName(champion()!, config)}
                    </span>
                    <Show when={!pick().championKey && pick().hoverKey}>
                        {/* A teammate's pre-lock: counted, not locked yet */}
                        <span class="absolute top-7 left-2.5 text-[11px] leading-none px-1 py-0.5 rounded-sm bg-bg/80 text-ink-2">
                            Pré-lock
                        </span>
                    </Show>

                    <div
                        class="absolute bottom-0 left-0 right-0 flex justify-end overflow-x-auto pt-1 overflow-y-hidden"
                        classList={{
                            "bottom-1": pick().role !== undefined,
                        }}
                    >
                        <For
                            each={[
                                ...(champion()?.probabilityByRole.entries() ??
                                    []),
                            ]
                                .filter(([, prob]) => prob > 0.05)
                                .sort(([, probA], [, probB]) => probB - probA)}
                        >
                            {([role, probability]) => (
                                <div
                                    class="flex flex-col items-center relative group mx-[0.4rem]"
                                    onClick={() => {
                                        setPopoverVisible(false);
                                        setRole(
                                            pick().role === undefined
                                                ? role
                                                : undefined,
                                        );
                                    }}
                                    // @ts-ignore
                                    use:tooltip={{
                                        content: (
                                            <>
                                                {pick().role !== undefined
                                                    ? "The champion is locked in this position, to choose an other position, click to unlock"
                                                    : "Click to lock the champion in this position, the current estimated position is highlighted"}
                                            </>
                                        ),
                                    }}
                                >
                                    <div class="text-md">
                                        <RoleIcon
                                            role={role}
                                            class="h-8 lg:h-10"
                                            classList={{
                                                "opacity-50":
                                                    teamCompRole() !== role,
                                            }}
                                        />
                                    </div>
                                    <Show when={pick().role === undefined}>
                                        <div
                                            class="text-md"
                                            classList={{
                                                "opacity-75":
                                                    teamCompRole() !== role,
                                            }}
                                            // @ts-ignore
                                            use:tooltip={{
                                                content: (
                                                    <>
                                                        The probability of this
                                                        champion being played in
                                                        this position
                                                    </>
                                                ),
                                            }}
                                        >
                                            {formatPercentage(probability, 1)}
                                        </div>
                                    </Show>
                                    <Icon
                                        path={
                                            pick().role === undefined
                                                ? lockOpen
                                                : lockClosed
                                        }
                                        class="absolute -top-1 -right-1 w-[20px]"
                                        classList={{
                                            "opacity-0 group-hover:opacity-100 group-hover:text-neutral-300":
                                                pick().role === undefined,
                                        }}
                                        style={{
                                            filter:
                                                pick().role !== undefined
                                                    ? "drop-shadow(2px 0 0 #191919) drop-shadow(-2px 0 0 #191919) drop-shadow(0 2px 0 #191919) drop-shadow(0 -2px 0 #191919)"
                                                    : undefined,
                                        }}
                                    />
                                </div>
                            )}
                        </For>
                    </div>
                </>
            </Show>

            <PickOptions team={props.team} index={props.index} />
        </div>
    );
}
