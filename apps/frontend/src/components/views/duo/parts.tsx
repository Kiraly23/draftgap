import { createMemo, JSXElement, Show } from "solid-js";
import { PairSynergy, PoolData } from "@draftgap/core/src/duo/duo";
import {
    getPriorGames,
    resolvePublishedPriorGames,
} from "@draftgap/core/src/risk/risk-level";
import { useDataset } from "../../../contexts/DatasetContext";
import { useUser } from "../../../contexts/UserContext";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { cn } from "../../../utils/style";
import { count, signedPoints, ME_RING, PARTNER_RING } from "./format";

export function Section(props: {
    title: string;
    aside?: JSXElement;
    class?: string;
    /**
     * Where the section bar of the Duo tab scrolls to. Not an id: the view is
     * mounted twice, once per layout, and an id would not be unique.
     */
    anchor?: string;
    children: JSXElement;
}) {
    return (
        <section
            data-anchor={props.anchor}
            class={cn(
                "flex scroll-mt-28 flex-col gap-4 rounded-lg border border-line bg-surface p-5",
                props.class,
            )}
        >
            <div class="flex items-baseline justify-between gap-4">
                <h3 class="font-header text-[15px] font-semibold">
                    {props.title}
                </h3>
                {props.aside}
            </div>
            {props.children}
        </section>
    );
}

/** A champion's icon, or nothing for one the dataset does not know yet. */
export function Icon(props: {
    championKey?: string;
    size: number;
    class?: string;
}) {
    const { dataset } = useDataset();
    return (
        <Show
            when={
                props.championKey && dataset()?.championData[props.championKey]
            }
            fallback={
                <div
                    class={cn("rounded-sm bg-neutral-800", props.class)}
                    style={{
                        width: `${props.size}px`,
                        height: `${props.size}px`,
                    }}
                />
            }
        >
            <ChampionIcon
                championKey={props.championKey!}
                size={props.size}
                class={props.class}
            />
        </Show>
    );
}

export function PairIcons(props: {
    mine: string;
    theirs: string;
    size?: number;
}) {
    const size = () => props.size ?? 44;
    return (
        <div class="flex shrink-0 -space-x-3">
            <Icon
                championKey={props.mine}
                size={size()}
                class={cn("rounded-full ring-2", ME_RING)}
            />
            <Icon
                championKey={props.theirs}
                size={size()}
                class={cn("rounded-full ring-2", PARTNER_RING)}
            />
        </div>
    );
}

/**
 * The patch and 30-day datasets with the draft analysis' priors, at the risk
 * level set for it, so both tabs rate a champion and a pair the same way.
 */
export function usePoolData() {
    const { dataset, dataset30Days } = useDataset();
    const { config } = useUser();
    const data = createMemo((): PoolData | undefined => {
        const patch = dataset();
        const month = dataset30Days();
        if (!patch || !month) return undefined;
        return {
            patch,
            month,
            priors: getPriorGames(
                config.riskLevel,
                resolvePublishedPriorGames(month.priorGames),
            ),
            // As the draft table: a rare pick keeps part of its edge
            pickrateHalf: config.pickrateHalf,
        };
    });
    return data;
}

/** Green or red only when the synergy is more than the luck of the games. */
export function synergyTone(synergy: PairSynergy | undefined) {
    if (!synergy?.significant) return "neutral";
    return synergy.delta > 0 ? "good" : "bad";
}

export function synergyDetails(synergy: PairSynergy) {
    return (
        `Synergie ${signedPoints(synergy.delta)} ± ${points(synergy.error)}, ` +
        `sur ${count(Math.round(synergy.games))} parties ensemble en 30 jours ` +
        `(${signedPoints(synergy.rawDelta)} mesurés avant la pondération)` +
        (synergy.significant ? "" : ". Dans le bruit : rien de sûr")
    );
}

/** A share in points, to a tenth, without its sign. */
export const points = (share: number) =>
    `${(Math.abs(share) * 100).toLocaleString("fr-FR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
    })}`;

export function SynergyBadge(props: { synergy: PairSynergy }) {
    return (
        <span
            title={synergyDetails(props.synergy)}
            class={cn(
                "whitespace-nowrap rounded-full px-2 py-0.5 font-semibold text-[12px]",
                {
                    good: "bg-green-500/20 text-green-300",
                    bad: "bg-red-500/20 text-red-300",
                    neutral: "bg-neutral-700/60 text-neutral-300",
                }[synergyTone(props.synergy)],
            )}
        >
            synergie {signedPoints(props.synergy.delta)}
        </span>
    );
}
