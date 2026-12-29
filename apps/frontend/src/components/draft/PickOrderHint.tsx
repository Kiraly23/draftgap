import { createMemo, Show } from "solid-js";
import {
    BLIND_EXPOSURE,
    counterRisk,
    EXPOSURE_TIE,
    pickOrder,
} from "@draftgap/core/src/draft/pick-order";
import { displayNameByRole, Role, ROLES } from "@draftgap/core/src/models/Role";
import { pickTiming } from "@draftgap/core/src/draft/pick-timing";
import { ratingToWinrate } from "@draftgap/core/src/rating/ratings";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraft } from "../../contexts/DraftContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { useDraftSuggestions } from "../../contexts/DraftSuggestionsContext";
import { useAdvice } from "../../hooks/useAdvice";
import { step } from "../../utils/timings";
import { useOwnDuo } from "../../hooks/useOwnDuo";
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
 * duo set up it compares the duo's two roles, and says nothing once one of
 * them is locked: the rest is the solo teammates' business. Once your own
 * role is locked or hovered, it names the enemy picks still to come that
 * counter it.
 */
export function PickOrderHint(props: { personal: boolean }) {
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const { bans } = useDraft();
    const { allyWeightedComps, opponentWeightedComps, draftAnalysisConfig } =
        useDraftAnalysis();
    const { myRole: roleInDraft } = useDraftFilters();
    const { config } = useUser();
    const duo = useOwnDuo();
    const { allySuggestions } = useDraftSuggestions();
    const { adviceInputs } = useAdvice();

    const allyComp = () => allyWeightedComps().at(0)?.comp ?? new Map();
    const enemyComp = () => opponentWeightedComps().at(0)?.comp ?? new Map();

    const advice = createMemo(() => {
        const open = ROLES.filter((role) => !allyComp().has(role));
        const setup = duo.setup();
        const duoRoles = setup ? [setup.myRole, setup.partnerRole] : [];
        const duoOpen = duoRoles.filter((role) => open.includes(role));
        // With a duo, the order is yours to settle only while both its roles
        // are open: past that, it would be advice for the solo teammates
        if (setup && duoOpen.length < 2) return undefined;
        const roles = setup ? duoOpen : open;
        const result = pickOrder(roles, [...enemyComp().keys()]);
        if (result.roles.length < 2) return undefined;
        // Nothing left to punish anyone: every opponent has picked
        if (result.roles.every((r) => r.points === 0)) return undefined;
        return { ...result, isDuo: duoOpen.length === 2 };
    });

    // Your position in champion select first: autofilled, you play that role
    // this game whatever the duo's usual split is
    const myRole = () => roleInDraft(duo.setup()?.myRole);

    const timing = createMemo(() => {
        const month = dataset30Days();
        if (
            !props.personal ||
            !isLoaded() ||
            !month ||
            allyComp().has(myRole())
        )
            return;
        const partner = duo.setup()?.partnerRole;
        if (partner !== undefined && allyComp().has(partner)) return;
        return step("ordre du pick", () =>
            pickTiming(
                month,
                allyWeightedComps(),
                opponentWeightedComps(),
                draftAnalysisConfig(),
                adviceInputs(config.adviceMode, allySuggestions()),
            ),
        );
    });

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
        <>
            <Show when={timing()}>
                {(hint) => (
                    <div
                        class="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 px-1 text-[13px] text-ink-2"
                        data-pick-timing={hint().action}
                    >
                        <span class="font-medium text-ink-3">
                            Échange de tour après les bans
                        </span>
                        <span class="font-medium text-ink">
                            {hint().action === "early"
                                ? `Prends ${name(hint().championKey)} tôt`
                                : hint().action === "wait"
                                  ? "Tu peux attendre un pick adverse dans ta voie"
                                  : hint().action === "only"
                                    ? `Garde la priorité sur ${name(hint().championKey)}`
                                    : `Pas d’avantage net à attendre pour ${name(hint().championKey)}`}
                        </span>
                        <Show when={hint().action === "only"}>
                            <span>
                                Seul choix disponible dans ta sélection.
                            </span>
                        </Show>
                        <Show when={hint().action === "wait" && hint().example}>
                            {(example) => (
                                <span>
                                    Si {name(example().opponent)} sort en face,
                                    pense à {name(example().instead)}.
                                </span>
                            )}
                        </Show>
                        <Show
                            when={
                                hint().action === "early" && hint().replacement
                            }
                        >
                            <span>Tu risques de perdre ton premier choix.</span>
                        </Show>
                        <span
                            class="ml-auto cursor-help"
                            // @ts-ignore
                            use:tooltip={{
                                content: (
                                    <span>
                                        Si tu peux échanger ton tour après les
                                        bans. On simule un seul choix adverse
                                        dans ta voie, y compris le support en
                                        botlane. Attendre permet d’adapter le
                                        pick, mais l’adversaire peut te le
                                        prendre. Les rôles incertains sont
                                        pondérés. Ce conseil ne change pas ton
                                        classement.
                                    </span>
                                ),
                            }}
                        >
                            ⓘ
                        </span>
                    </div>
                )}
            </Show>
            <Show
                when={
                    isLoaded() &&
                    (!timing() || timing()?.action === "even") &&
                    (advice() || risk())
                }
            >
                <div class="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[12px] text-ink-2">
                    <span class="font-medium text-ink-3">Ordre de pick</span>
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
                                        : à égalité, peu importe qui blind
                                        (écart {pts(a().gap)})
                                    </span>
                                }
                            >
                                <span>
                                    Blind d'abord{" "}
                                    <span class="font-medium text-ink">
                                        {roleName(a().blindFirst!)}
                                    </span>{" "}
                                    ({exposureText(a().blindFirst!)} exposé),
                                    garde{" "}
                                    <span class="font-medium text-ink">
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
                                Contres encore possibles de{" "}
                                {name(r().championKey)} :{" "}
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
                                    Exposition d'un rôle : coût moyen d'être
                                    contré quand on pick en premier, mesuré sur
                                    les données du patch. C'est l'écart entre
                                    ses matchups moyens (pondérés par pickrate)
                                    et ses trois pires parmi les picks à 1 % ou
                                    plus, moyenné sur les champions du rôle.
                                    Comptés : l'adversaire de lane et, en bot,
                                    les deux moitiés de la lane. Top{" "}
                                    {pts(BLIND_EXPOSURE[0][0]!)}, Mid{" "}
                                    {pts(BLIND_EXPOSURE[2][2]!)}, Bot{" "}
                                    {pts(BLIND_EXPOSURE[3][3]!)} + support{" "}
                                    {pts(BLIND_EXPOSURE[3][4]!)}, Jungle{" "}
                                    {pts(BLIND_EXPOSURE[1][1]!)}, Support{" "}
                                    {pts(BLIND_EXPOSURE[4][4]!)} + ADC{" "}
                                    {pts(BLIND_EXPOSURE[4][3]!)}. Sous{" "}
                                    {pts(EXPOSURE_TIE)} d'écart, les rôles sont
                                    à égalité. C'est un plafond : il suppose un
                                    adversaire qui joue le contre, et le gain du
                                    dernier pick suppose que ton pool l'a.
                                    {risk()
                                        ? " Les contres nommés sont des matchups estimés, à ± leur erreur : l'ordre de grandeur compte plus que la décimale."
                                        : ""}
                                </span>
                            ),
                        }}
                    >
                        ⓘ
                    </span>
                </div>
            </Show>
        </>
    );
}
