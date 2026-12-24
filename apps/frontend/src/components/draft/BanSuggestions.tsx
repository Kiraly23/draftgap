import { createMemo, For, Show } from "solid-js";
import {
    BanSuggestion,
    PoolPick,
    suggestBans,
} from "@draftgap/core/src/draft/bans";
import { protectiveBans } from "@draftgap/core/src/draft/protect";
import { displayNameByRole, Role } from "@draftgap/core/src/models/Role";
import { ratingToWinrate } from "@draftgap/core/src/rating/ratings";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraft } from "../../contexts/DraftContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import {
    ClientState,
    roleFromPosition,
    useLolClient,
} from "../../contexts/LolClientContext";
import { useOwnDuo } from "../../hooks/useOwnDuo";
import { useUser } from "../../contexts/UserContext";
import { championName } from "../../utils/i18n";
import { ChampionIcon } from "../icons/ChampionIcon";
import { LolChampSelectChampSelectPlayerSelection } from "../../types/Lcu";
import { tooltip } from "../../directives/tooltip";
// eslint-disable-next-line
tooltip;

const SHOWN = 5;

/** Winrate points from a rating, signed, with a French decimal comma. */
const points = (rating: number) => {
    const value = (ratingToWinrate(rating) - 0.5) * 100;
    const text = Math.abs(value).toFixed(2).replace(".", ",");
    return `${value < 0 ? "−" : "+"}${text} pt`;
};
const percent = (share: number) =>
    `${(share * 100).toFixed(share < 0.1 ? 1 : 0).replace(".", ",")} %`;

/**
 * The bans worth the most while bans are open: in champion select until the
 * last one is made, and outside it on an empty draft.
 */
export function BanSuggestions(props: {
    /** The pick advised to you: what to protect until you state one. */
    planned?: string;
}) {
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const { allyTeam, opponentTeam, bans } = useDraft();
    const { allyWeightedComps, opponentWeightedComps, draftAnalysisConfig } =
        useDraftAnalysis();
    const { myRole: roleInDraft } = useDraftFilters();
    const { clientState, champSelectSession } = useLolClient();
    const { config, favouritePicks } = useUser();
    const duo = useOwnDuo();
    /** The role you play in this draft: your position, the duo's, else yours. */
    const myRole = () => roleInDraft(duo.setup()?.myRole);

    const inChampSelect = () => clientState() === ClientState.InChampSelect;
    // The session is replaced on every poll of the client: these memos keep
    // only what the bans depend on, so nothing is weighed again until it moves
    const banPhase = createMemo(() =>
        inChampSelect()
            ? (champSelectSession.actions ?? [])
                  .flat()
                  .some((a) => a.type === "ban" && !a.completed)
            : [...allyTeam, ...opponentTeam].every((p) => !p.championKey),
    );

    const samePick = (a?: PoolPick, b?: PoolPick) =>
        a?.championKey === b?.championKey && a?.role === b?.role;
    /** A player's lock or stated pick in champion select, never in the draft. */
    const statedPick = (
        find: (
            s: LolChampSelectChampSelectPlayerSelection,
        ) => boolean | undefined,
    ) => {
        if (!inChampSelect()) return undefined;
        const player = champSelectSession.myTeam?.find(find);
        const champion = player?.championId || player?.championPickIntent;
        const role = player?.assignedPosition
            ? roleFromPosition(player.assignedPosition)
            : undefined;
        if (!champion || role === undefined) return undefined;
        return { championKey: String(champion), role, weight: 1 };
    };
    const ownPick = createMemo(
        (): PoolPick | undefined =>
            statedPick(
                (s) => s.cellId === champSelectSession.localPlayerCellId,
            ),
        undefined,
        { equals: samePick },
    );

    /**
     * Whether your duo partner plays this draft with you: in champion select
     * when they are in your team, and always when planning outside it.
     */
    const partnerHere = createMemo(() => {
        const partner = duo.setup()?.partner.puuid;
        if (!partner) return false;
        if (!inChampSelect()) return true;
        return (champSelectSession.myTeam ?? []).some(
            (s) => s.puuid === partner,
        );
    });
    /** Their role: the one assigned in champion select, else the duo's. */
    const partnerRole = createMemo(() => {
        if (!partnerHere()) return undefined;
        const assigned = inChampSelect()
            ? champSelectSession.myTeam?.find(
                  (s) => s.puuid === duo.setup()?.partner.puuid,
              )?.assignedPosition
            : undefined;
        return assigned ? roleFromPosition(assigned) : duo.setup()?.partnerRole;
    });
    const partnerPick = createMemo(
        (): PoolPick | undefined =>
            partnerHere()
                ? statedPick((s) => s.puuid === duo.setup()?.partner.puuid)
                : undefined,
        undefined,
        { equals: samePick },
    );

    /**
     * What you may play in your role: your stated pick when there is one,
     * else the champions played in duo, focused and marked as favourites.
     */
    const pool = createMemo((): PoolPick[] => {
        const own = ownPick();
        if (own) return [own];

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
        return [...weights].map(([championKey, weight]) => ({
            championKey,
            role,
            weight,
        }));
    });

    /**
     * What your duo partner may play in their role: their stated pick, else
     * the champions they played there in your games together.
     */
    const partnerPool = createMemo((): PoolPick[] => {
        const role = partnerRole();
        if (role === undefined || role === myRole()) return [];
        const stated = partnerPick();
        if (stated) return stated.role === role ? [stated] : [];

        const weights = new Map<string, number>();
        for (const game of duo.allGames()) {
            const played =
                duo.analyses()[game.gameId]?.partner.role ??
                duo.setup()?.partnerRole;
            const championKey = game.partner.championKey;
            if (played !== role || !dataset()?.championData[championKey]) {
                continue;
            }
            weights.set(championKey, (weights.get(championKey) ?? 0) + 1);
        }
        return [...weights].map(([championKey, weight]) => ({
            championKey,
            role,
            weight,
        }));
    });

    const suggestions = createMemo(() => {
        if (!isLoaded() || !banPhase()) return [];
        const unavailable = [
            ...bans,
            ...[...allyTeam, ...opponentTeam].flatMap((p) =>
                p.hoverKey ? [p.hoverKey] : [],
            ),
            // Never the pick advised right above
            ...(props.planned ? [props.planned] : []),
        ];
        const held = [ownPick()?.role ?? myRole()];
        const partner = partnerRole();
        if (partner !== undefined) held.push(partner);
        return suggestBans(
            dataset()!,
            dataset30Days()!,
            allyWeightedComps().at(0)?.comp ?? new Map(),
            opponentWeightedComps().at(0)?.comp ?? new Map(),
            draftAnalysisConfig(),
            {
                pool: [...pool(), ...partnerPool()],
                unavailable,
                heldRoles: held,
            },
        ).slice(0, SHOWN);
    });

    /** The pick to protect, and the bans that do it best. */
    const protection = createMemo(() => {
        if (!isLoaded() || !banPhase()) return;
        const own = ownPick();
        const championKey = own?.championKey ?? props.planned;
        if (!championKey || bans.includes(championKey)) return;
        const found = protectiveBans(
            dataset30Days()!,
            championKey,
            own?.role ?? myRole(),
            allyWeightedComps(),
            opponentWeightedComps(),
            draftAnalysisConfig(),
            bans,
            new Set(
                [...pool(), ...partnerPool()]
                    .map((p) => p.championKey)
                    .concat(
                        allyTeam.flatMap((p) => (p.hoverKey ? [p.hoverKey] : [])),
                    ),
            ),
        );
        return found.length ? { championKey, bans: found } : undefined;
    });

    const name = (championKey: string) =>
        championName(dataset()!.championData[championKey], config);

    /** Shown ones as good as the first, given how sure each one is. */
    const tied = () => {
        const [first, ...rest] = suggestions();
        return (
            rest.length > 0 &&
            rest.every(
                (b) =>
                    first.value - b.value <
                    2 * Math.hypot(first.valueStdError, b.valueStdError),
            )
        );
    };

    const topNames = (picks: PoolPick[]) =>
        [...picks]
            .sort((a, b) => b.weight - a.weight)
            .slice(0, 3)
            .map((p) => name(p.championKey))
            .join(", ") + (picks.length > 3 ? "…" : "");

    const against = () => {
        const own = ownPick();
        const mine = own
            ? `contre ${name(own.championKey)}, ton pick`
            : pool().length
              ? `contre ton pool ${displayNameByRole[myRole()]} : ${topNames(pool())}`
              : `sur la force des champions en ${displayNameByRole[myRole()]}`;
        const partner = partnerPool();
        const role = partnerRole();
        if (!partner.length || role === undefined) return mine;
        return `${mine} · ${displayNameByRole[role]} du duo : ${topNames(partner)}`;
    };

    return (
        <Show when={suggestions().length}>
            <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border border-line bg-surface px-3 py-2">
                <span class="text-[12px] font-medium text-ink-3">
                    Bans utiles à l'équipe
                </span>
                <For each={suggestions()}>
                    {(ban) => <BanChip ban={ban} name={name} />}
                </For>
                <span
                    class="ml-auto cursor-help text-[12px] text-ink-3"
                    // @ts-ignore
                    use:tooltip={{
                        content: (
                            <span>
                                Un ban ne compte que si l'adversaire aurait pris
                                le champion : chacun vaut sa nuisance une fois
                                en face, par rapport à ce qu'il prendrait à la
                                place, fois ses chances d'être pris. Sa force
                                propre ne compte que dans les rôles que ton camp
                                tient déjà (le tien, celui du duo, un champion
                                annoncé) : ailleurs, un coéquipier a autant de
                                chances que l'adversaire de le prendre, et le
                                ban n'y gagne rien en moyenne. Le meilleur ne
                                vaut ici que{" "}
                                {points(suggestions()[0]?.value ?? 0)} de
                                winrate.
                                {tied()
                                    ? ` Les ${suggestions().length} se valent à l'incertitude près : prends celui que tu détestes affronter.`
                                    : ""}{" "}
                                Les pickrates comptent les parties où il était
                                banni, ce qui sous-estime les champions les plus
                                bannis.
                            </span>
                        ),
                    }}
                >
                    {against()}
                    {tied() ? " · à égalité" : ""} ⓘ
                </span>
                <Show when={protection()}>
                    {(found) => (
                        <div class="flex w-full flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-2">
                            <span class="text-[12px] font-medium text-ink-3">
                                Pour protéger {name(found().championKey)}
                            </span>
                            <For each={found().bans}>
                                {(ban) => (
                                    <div class="flex items-center gap-2">
                                        <ChampionIcon
                                            championKey={ban.championKey}
                                            size={28}
                                        />
                                        <div class="flex flex-col leading-tight">
                                            <span class="text-[13px] font-medium text-ink">
                                                {name(ban.championKey)}
                                            </span>
                                            <span class="text-[12px] tabular-nums text-ink-2">
                                                {points(ban.saved)}
                                            </span>
                                        </div>
                                    </div>
                                )}
                            </For>
                            <span
                                class="ml-auto cursor-help text-[12px] text-ink-3"
                                // @ts-ignore
                                use:tooltip={{
                                    content: (
                                        <span>
                                            Ce que ton pick gagne en moyenne sur
                                            sa voie si ce contre est banni, selon
                                            ses chances d'être choisi. Le reste de
                                            l'équipe ne compte pas ici.
                                        </span>
                                    ),
                                }}
                            >
                                gain moyen ⓘ
                            </span>
                        </div>
                    )}
                </Show>
            </div>
        </Show>
    );
}

function BanChip(props: {
    ban: BanSuggestion;
    name: (championKey: string) => string;
}) {
    const main = () => props.ban.roles[0];
    return (
        <div
            class="flex items-center gap-2"
            // @ts-ignore
            use:tooltip={{
                content: (
                    <span>
                        {displayNameByRole[main().role]} : pris dans{" "}
                        {percent(main().pickShare)} des parties encore
                        possibles. S'il est pris en face :{" "}
                        {points(-main().harm)} pour vous face à un pick moyen
                        {main().worstFor
                            ? `, surtout contre ${props.name(main().worstFor!.championKey)} (${points(main().worstFor!.rating)} en matchup)`
                            : ""}
                        . Le bannir vaut {points(props.ban.value)} en moyenne.
                    </span>
                ),
            }}
        >
            <ChampionIcon championKey={props.ban.championKey} size={28} />
            <div class="flex flex-col leading-tight">
                <span class="text-[13px] font-medium text-ink">
                    {props.name(props.ban.championKey)}
                </span>
                <span class="text-[12px] tabular-nums text-ink-2">
                    {points(props.ban.value)}
                </span>
            </div>
        </div>
    );
}
