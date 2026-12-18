import { createMemo, Show } from "solid-js";
import {
    BLIND_EXPOSURE,
    counterRisk,
    EXPOSURE_TIE,
    pickOrder,
} from "@draftgap/core/src/draft/pick-order";
import { displayNameByRole, Role, ROLES } from "@draftgap/core/src/models/Role";
import { ratingToWinrate } from "@draftgap/core/src/rating/ratings";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraft } from "../../contexts/DraftContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { useDuo } from "../../contexts/DuoContext";
import { useUser } from "../../contexts/UserContext";
import { championName } from "../../utils/i18n";
import { tooltip } from "../../directives/tooltip";
// eslint-disable-next-line
tooltip;

/** Winrate points, unsigned, with a French decimal comma. */
const pts = (value: number) => `${value.toFixed(1).replace(".", ",")} pt`;
/** Winrate points from a rating, signed. */
const ratingPoints = (rating: number) => {
    const value = (ratingToWinrate(rating) - 0.5) * 100;
    return `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(1).replace(".", ",")} pt`;
};

const roleName = (role: Role) => displayNameByRole[role];

/**
 * One line above the draft table: which of your open roles to lock first and
 * which to keep for last, by how much the enemy can still punish each. With a
 * duo set up and both its roles open, it compares those two. Once your own
 * role is locked or hovered, it names the enemy picks still to come that
 * counter it.
 */
export function PickOrderHint() {
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const { bans } = useDraft();
    const { allyWeightedComps, opponentWeightedComps, draftAnalysisConfig } =
        useDraftAnalysis();
    const { defaultRole } = useDraftFilters();
    const { config } = useUser();
    const duo = useDuo();

    const allyComp = () => allyWeightedComps().at(0)?.comp ?? new Map();
    const enemyComp = () => opponentWeightedComps().at(0)?.comp ?? new Map();

    const advice = createMemo(() => {
        const open = ROLES.filter((role) => !allyComp().has(role));
        const setup = duo.setup();
        const duoRoles = setup ? [setup.myRole, setup.partnerRole] : [];
        const duoOpen = duoRoles.filter((role) => open.includes(role));
        const roles = duoOpen.length === 2 ? duoOpen : open;
        const result = pickOrder(roles, [...enemyComp().keys()]);
        if (result.roles.length < 2) return undefined;
        // Nothing left to punish anyone: every opponent has picked
        if (result.roles.every((r) => r.points === 0)) return undefined;
        return { ...result, isDuo: duoOpen.length === 2 };
    });

    const myRole = () => duo.setup()?.myRole ?? defaultRole();

    const risk = createMemo(() => {
        if (!isLoaded()) return undefined;
        const championKey = allyComp().get(myRole());
        if (!championKey) return undefined;
        const unavailable = [
            ...bans,
            ...allyComp().values(),
            ...enemyComp().values(),
        ];
        const result = counterRisk(
            dataset30Days()!,
            championKey,
            myRole(),
            [...enemyComp().keys()],
            draftAnalysisConfig(),
            unavailable,
        );
        return result.counters.length ? { championKey, ...result } : undefined;
    });

    const name = (championKey: string) =>
        championName(dataset()!.championData[championKey], config);

    const exposureText = (role: Role) =>
        pts(advice()!.roles.find((r) => r.role === role)!.points);

    return (
        <Show when={isLoaded() && (advice() || risk())}>
            <div class="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-neutral-400">
                <span class="font-semibold uppercase tracking-wide text-neutral-300">
                    Ordre de pick
                </span>
                <Show when={advice()}>
                    {(a) => (
                        <Show
                            when={!a().tied}
                            fallback={
                                <span>
                                    {a().isDuo ? "Duo " : ""}
                                    {a()
                                        .roles.map((r) => roleName(r.role))
                                        .join(" / ")}{" "}
                                    : à égalité, peu importe qui blind (écart{" "}
                                    {pts(a().gap)})
                                </span>
                            }
                        >
                            <span>
                                Blind d'abord{" "}
                                <span class="text-neutral-100">
                                    {roleName(a().blindFirst!)}
                                </span>{" "}
                                ({exposureText(a().blindFirst!)} exposé), garde{" "}
                                <span class="text-neutral-100">
                                    {roleName(a().keepLast!)}
                                </span>{" "}
                                pour la fin ({exposureText(a().keepLast!)})
                            </span>
                        </Show>
                    )}
                </Show>
                <Show when={risk()}>
                    {(r) => (
                        <span>
                            Contres encore possibles de {name(r().championKey)}{" "}
                            :{" "}
                            {r()
                                .counters.map(
                                    (c) =>
                                        `${name(c.championKey)} ${ratingPoints(c.rating)}`,
                                )
                                .join(", ")}
                        </span>
                    )}
                </Show>
                <span
                    class="ml-auto cursor-help"
                    // @ts-ignore
                    use:tooltip={{
                        content: (
                            <span>
                                Exposition d'un rôle : ce que coûte de le lock
                                pendant que l'adversaire peut encore picker
                                dedans, soit l'écart entre ses matchups moyens
                                (pondérés par pickrate) et ses trois pires parmi
                                les picks à 1 % ou plus, moyenné sur les
                                champions du rôle et corrigé du bruit (le pire
                                de cinquante matchups bruités est trop
                                pessimiste de 0,8 à 1,4 pt). Comptés :
                                l'adversaire de lane et, en bot, les deux
                                moitiés de la lane. Mesuré sur 30 jours (patch
                                16.24) : Top {pts(BLIND_EXPOSURE[0][0]!)}, Mid{" "}
                                {pts(BLIND_EXPOSURE[2][2]!)}, Bot{" "}
                                {pts(BLIND_EXPOSURE[3][3]!)} + support{" "}
                                {pts(BLIND_EXPOSURE[3][4]!)}, Jungle{" "}
                                {pts(BLIND_EXPOSURE[1][1]!)}, Support{" "}
                                {pts(BLIND_EXPOSURE[4][4]!)} + ADC{" "}
                                {pts(BLIND_EXPOSURE[4][3]!)}, à ±0,2 pt près.
                                Sous {pts(EXPOSURE_TIE)} d'écart, les rôles sont
                                à égalité : sur leur seule lane, Jungle et Bot
                                le sont. C'est un plafond : il suppose un
                                adversaire qui joue le contre, et le gain du
                                dernier pick suppose que ton pool l'a.
                                {risk()
                                    ? " Les contres nommés sont des matchups estimés, à ± leur erreur : lis-les comme un classement, pas comme une perte attendue."
                                    : ""}
                            </span>
                        ),
                    }}
                >
                    ⓘ
                </span>
            </div>
        </Show>
    );
}
