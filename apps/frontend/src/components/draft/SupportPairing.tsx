import { createMemo, For, Show } from "solid-js";
import {
    PairingCandidate,
    rangeThreshold,
    supportPairing,
    tiedWithBest,
} from "@draftgap/core/src/draft/support-pairing";
import { botLanePlan } from "@draftgap/core/src/focus/bot-lane-plan";
import { displayNameByRole, Role } from "@draftgap/core/src/models/Role";
import { ratingToWinrate } from "@draftgap/core/src/rating/ratings";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraft } from "../../contexts/DraftContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { useOwnDuo } from "../../hooks/useOwnDuo";
import { useUser } from "../../contexts/UserContext";
import { championName } from "../../utils/i18n";
import { ChampionIcon } from "../icons/ChampionIcon";
import {
    ARCHETYPE_NAME,
    EDGE_ADVICE,
    ENEMY_SUPPORT_THREAT,
} from "../views/focus/FocusGameSection";
import { tooltip } from "../../directives/tooltip";
// eslint-disable-next-line
tooltip;

const SHOWN = 3;

const sameKeys = (a: string[], b: string[]) =>
    a.length === b.length && a.every((key, i) => key === b[i]);

/** Winrate points from a rating, signed, with a French decimal comma. */
const points = (rating: number) => {
    const value = (ratingToWinrate(rating) - 0.5) * 100;
    return `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(1).replace(".", ",")} pt`;
};

const STYLE_NAME = {
    engage: "engage",
    enchanter: "enchanteur",
    poke: "poke",
} as const;

/**
 * One line above the draft table for the bottom lane. Once the other half of
 * your lane is locked or hovered while you are not locked, the three
 * champions of your pool that pair best with it; once you are, and it is
 * not, the three it would best pick with you, to propose in the chat. The
 * enemy's bottom lane counts as soon as either of its picks is known.
 */
export function SupportPairing() {
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const { allyTeam, opponentTeam, bans } = useDraft();
    const { allyWeightedComps, opponentWeightedComps, draftAnalysisConfig } =
        useDraftAnalysis();
    const { myRole: roleInDraft } = useDraftFilters();
    const { config, favouritePicks } = useUser();
    const duo = useOwnDuo();

    const allyComp = () => allyWeightedComps().at(0)?.comp ?? new Map();
    const enemyComp = () => opponentWeightedComps().at(0)?.comp ?? new Map();

    const myRole = () => roleInDraft(duo.setup()?.myRole);
    // The marksman pairs with the support; the support and the jungler
    // with the marksman
    const partnerRole = () =>
        myRole() === Role.Bottom ? Role.Support : Role.Bottom;
    const inBotLane = () =>
        myRole() === Role.Bottom ||
        myRole() === Role.Support ||
        myRole() === Role.Jungle;
    const jungler = () => myRole() === Role.Jungle;
    const locked = (championKey: string) =>
        allyTeam.some((p) => p.championKey === championKey);

    /**
     * The champions you played in your role, the most played first. A game
     * read or a favourite set that leaves it as it was leaves the pairing
     * alone.
     */
    const pool = createMemo(
        (): string[] => {
            const role = myRole();
            const weights = new Map<string, number>();
            const add = (championKey: string, pickRole: Role | undefined) => {
                if (pickRole !== role) return;
                if (!dataset()?.championData[championKey]) return;
                weights.set(championKey, (weights.get(championKey) ?? 0) + 1);
            };
            for (const game of duo.allGames()) {
                add(
                    game.me.championKey,
                    duo.analyses()[game.gameId]?.me.role ?? duo.setup()?.myRole,
                );
            }
            for (const focus of [
                ...Object.values(config.focusHistory ?? {}),
                ...(config.focus ? [config.focus] : []),
            ]) {
                add(focus.championKey, focus.role);
            }
            for (const favourite of favouritePicks()) {
                const [championKey, pickRole] = favourite.split(":");
                add(championKey, Number(pickRole) as Role);
            }
            return [...weights]
                .sort((a, b) => b[1] - a[1])
                .map(([championKey]) => championKey);
        },
        [],
        { equals: sameKeys },
    );

    const pairing = createMemo(() => {
        if (!isLoaded() || !inBotLane()) return undefined;
        const mine = allyComp().get(myRole());
        const partner = allyComp().get(partnerRole());
        const mineLocked = mine !== undefined && locked(mine);

        // Your half is open: what of yours goes with theirs
        const forMe = partner !== undefined && !mineLocked;
        // Theirs is open: what of theirs goes with yours
        const forPartner = mine !== undefined && partner === undefined;
        if (!forMe && !forPartner) return undefined;

        const unavailable = [
            ...bans,
            ...[...allyTeam, ...opponentTeam].flatMap((p) =>
                [p.championKey, p.hoverKey].filter(
                    (key): key is string => !!key && key !== mine,
                ),
            ),
        ];
        const among = (fromPool: boolean) =>
            supportPairing(
                dataset()!,
                dataset30Days()!,
                forMe ? partner! : mine!,
                forMe ? partnerRole() : myRole(),
                enemyComp(),
                draftAnalysisConfig(),
                {
                    among: fromPool ? pool() : undefined,
                    unavailable,
                    role: forMe ? myRole() : partnerRole(),
                },
            );
        // Your pool first; all of it taken, the plausible picks
        const fromPool = forMe && pool().length > 0;
        const ofPool = fromPool ? among(true) : undefined;
        const result = ofPool ?? among(false);
        if (!result) return undefined;
        return { ...result, forMe, fromPool: ofPool !== undefined };
    });

    const name = (championKey: string) =>
        championName(dataset()!.championData[championKey], config);

    const shown = () => pairing()!.candidates.slice(0, SHOWN);

    /** Your most played champion still available, or the best shown. */
    const yourBest = () => {
        const p = pairing()!;
        const keys = new Set(p.candidates.map((c) => c.championKey));
        return pool().find((k) => keys.has(k)) ?? p.candidates[0].championKey;
    };

    const tiedTop = () =>
        shown()
            .slice(1)
            .every((c) => tiedWithBest(pairing()!, c));

    /** The plan of the lane, in one sentence, for the marksman given. */
    const planFor = (adc: string) => {
        const data = dataset30Days()!.championData;
        const team = allyComp();
        const support =
            pairing()!.role === Role.Support
                ? pairing()!.candidates[0].championKey
                : team.get(Role.Support);
        const enemy = enemyComp();
        const plan = botLanePlan(
            data[adc],
            data[enemy.get(Role.Bottom) ?? ""],
            support ? data[support] : undefined,
            data[enemy.get(Role.Support) ?? ""],
        );
        if (!plan.you) return undefined;
        const kind = `${name(adc)} ${ARCHETYPE_NAME[plan.you]}${plan.partner ? ` avec un support ${STYLE_NAME[plan.partner]}` : ""}`;
        if (plan.edge) return `${kind}. ${EDGE_ADVICE[plan.edge]}`;
        if (plan.enemySupport) {
            return `${kind}. ${ENEMY_SUPPORT_THREAT[plan.enemySupport]}`;
        }
        return `${kind}.`;
    };

    // Read twice by the render, the condition and the text
    const plan = createMemo(() => {
        const p = pairing();
        // The lane plan is the marksman's, from the ADC guides
        if (!p || jungler()) return undefined;
        const adc =
            p.role === Role.Bottom
                ? p.matters
                    ? p.candidates[0].championKey
                    : yourBest()
                : allyComp().get(Role.Bottom);
        return adc ? planFor(adc) : undefined;
    });

    const title = () => {
        const p = pairing()!;
        return p.forMe
            ? `Avec ton ${ROLE_WORD[p.partnerRole]} (${name(p.partnerKey)})`
            : `${ROLE_TITLE[p.role]} à proposer pour ${name(p.partnerKey)}`;
    };

    return (
        <Show when={pairing()}>
            {(p) => (
                <div class="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[12px] text-ink-2">
                    <span class="font-medium text-ink-3">{title()}</span>
                    <Show
                        when={p().matters || p().candidates.length < 2}
                        fallback={
                            <span>
                                Peu importe, joue ton meilleur (
                                <span class="font-medium text-ink">
                                    {name(yourBest())}
                                </span>
                                ) : écart de {points(p().spread)} dans le bruit
                            </span>
                        }
                    >
                        <For each={shown()}>
                            {(c) => (
                                <PairChip
                                    candidate={c}
                                    name={name}
                                    versus={
                                        p().role === Role.Jungle
                                            ? "leur jungler"
                                            : "leur bot lane"
                                    }
                                />
                            )}
                        </For>
                        <Show when={shown().length > 1 && tiedTop()}>
                            <span>à égalité</span>
                        </Show>
                    </Show>
                    <Show when={plan()}>
                        <span class="text-ink-2">{plan()}</span>
                    </Show>
                    <span
                        class="ml-auto cursor-help"
                        // @ts-ignore
                        use:tooltip={{
                            content: (
                                <span>
                                    Classés par force propre + synergie avec{" "}
                                    {name(p().partnerKey)} : le winrate du
                                    champion au poste (patch ramené vers ses 30
                                    jours, entière pour ton pool, réduite selon
                                    le pickrate sinon), plus celui de la paire
                                    au-delà de ce que prévoient leurs deux
                                    winrates, sur 30 jours, ramené vers zéro
                                    quand elle a peu joué ensemble.
                                    {p().versusLane
                                        ? p().role === Role.Jungle
                                            ? " S'y ajoute le matchup de chacun contre leur jungler déjà connu."
                                            : " S'y ajoutent les matchups de chacun contre la bot lane adverse déjà connue."
                                        : ""}{" "}
                                    {p().fromPool
                                        ? `Parmi ton pool ${displayNameByRole[p().role]} (parties en duo, focus, favoris).`
                                        : `Parmi les ${displayNameByRole[p().role]} joués dans 1 % des parties ou plus.`}{" "}
                                    L'écart entre le meilleur et le pire des{" "}
                                    {p().candidates.length} compte s'il dépasse{" "}
                                    {rangeThreshold(p().candidates.length)
                                        .toFixed(1)
                                        .replace(".", ",")}{" "}
                                    erreurs-types : le meilleur de plusieurs
                                    paires bruitées paraît toujours meilleur
                                    qu'il n'est.{" "}
                                    {jungler()
                                        ? "Le jungler et l'ADC ne partagent pas de lane : la synergie compte moins que la force de chacun."
                                        : "Mesuré sur le patch 16.24 : la force propre varie deux fois plus d'un ADC à l'autre que la synergie (1,4 pt contre 0,8 pt d'écart-type) ; la synergie seule désignait un autre n°1 pour 26 supports sur 31, 1,3 pt moins bon en moyenne. Le plan de lane vient des guides ADC, pas des données."}
                                </span>
                            ),
                        }}
                    >
                        ⓘ
                    </span>
                </div>
            )}
        </Show>
    );
}

const ROLE_WORD: Partial<Record<Role, string>> = {
    [Role.Jungle]: "jungler",
    [Role.Bottom]: "ADC",
    [Role.Support]: "support",
};
const ROLE_TITLE: Partial<Record<Role, string>> = {
    [Role.Jungle]: "Jungler",
    [Role.Bottom]: "ADC",
    [Role.Support]: "Support",
};

function PairChip(props: {
    candidate: PairingCandidate;
    name: (championKey: string) => string;
    /** What the lane matchup was against. */
    versus: string;
}) {
    const c = () => props.candidate;
    return (
        <div
            class="flex items-center gap-2"
            // @ts-ignore
            use:tooltip={{
                content: (
                    <span>
                        Force {points(c().strength)}, synergie{" "}
                        {points(c().synergy)} sur{" "}
                        {Math.round(c().games).toLocaleString("fr-FR")} parties
                        ensemble
                        {c().lane !== undefined
                            ? `, ${points(c().lane!)} contre ${props.versus}`
                            : ""}
                        , à ±{points(c().ratingStdError).slice(1)} près.
                    </span>
                ),
            }}
        >
            <ChampionIcon championKey={c().championKey} size={24} />
            <span class="font-medium text-ink">
                {props.name(c().championKey)}
            </span>
            <span class="tabular-nums">{points(c().rating)}</span>
        </div>
    );
}
