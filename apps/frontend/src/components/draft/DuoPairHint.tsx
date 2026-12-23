import { createMemo, Show } from "solid-js";
import { DuoGame, PairSynergy, PoolData } from "@draftgap/core/src/duo/duo";
import {
    duoRolePool,
    GameRoles,
    PairHint,
    pairHint,
} from "@draftgap/core/src/duo/pair-hint";
import { Role } from "@draftgap/core/src/models/Role";
import { useOwnDuo } from "../../hooks/useOwnDuo";
import { useDraft } from "../../contexts/DraftContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { usePoolData } from "../views/duo/parts";
import { useChampionName } from "../views/focus/FocusGameSection";
import { ChampionIcon } from "../icons/ChampionIcon";
import { tooltip } from "../../directives/tooltip";
// eslint-disable-next-line
tooltip;

const points = (value: number) =>
    `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(1).replace(".", ",")} pt`;

function synergyText(synergy: PairSynergy | undefined) {
    if (!synergy)
        return " Jamais joués ensemble sur 30 jours : la force des deux champions seule.";
    return ` Synergie ${points(synergy.delta * 100)}${synergy.significant ? ", au-delà du hasard" : ", dans le bruit"}.`;
}

/**
 * Every row of the draft table reads the same two pools: they are worked out
 * once per change of the games or their timelines, not once per row.
 */
let poolCache:
    | { games: DuoGame[]; roles: GameRoles; pools: Map<string, string[]> }
    | undefined;
function cachedPool(
    games: DuoGame[],
    roles: GameRoles,
    side: "me" | "partner",
    role: Role,
    plannedRole: Role,
) {
    if (poolCache?.games !== games || poolCache.roles !== roles) {
        poolCache = { games, roles, pools: new Map() };
    }
    const id = `${side}:${role}:${plannedRole}`;
    let pool = poolCache.pools.get(id);
    if (!pool) {
        pool = duoRolePool(games, roles, side, role, plannedRole);
        poolCache.pools.set(id, pool);
    }
    return pool;
}

/**
 * Rows are mounted again on every change of the suggestions and on every
 * scroll of the table, about 35 at a time: their answers are kept by what
 * they are computed from, for as long as the datasets stay the same. One
 * answer costs 0,04 ms on patch 16.24, so this saves a millisecond or two a
 * change; the point is that a row seen before costs nothing.
 */
const HINT_CACHE_SIZE = 2000;
let hintCache:
    | {
          patch: object;
          month: object;
          results: Map<string, PairHint | undefined>;
      }
    | undefined;
function cachedHint(
    data: PoolData,
    row: { championKey: string; role: Role },
    other: { role: Role; pool: string[] },
    rowSide: "mine" | "theirs",
    excluded: string[],
) {
    if (
        hintCache?.patch !== data.patch ||
        hintCache.month !== data.month ||
        hintCache.results.size > HINT_CACHE_SIZE
    ) {
        hintCache = {
            patch: data.patch,
            month: data.month,
            results: new Map(),
        };
    }
    const id = JSON.stringify([
        data.priors,
        row.championKey,
        row.role,
        other.role,
        other.pool,
        rowSide,
        excluded,
    ]);
    if (hintCache.results.has(id)) return hintCache.results.get(id);
    const hint = pairHint(data, {
        row,
        other,
        rowSide,
        exclude: new Set(excluded),
    });
    hintCache.results.set(id, hint);
    return hint;
}

const sameKeys = (a: string[], b: string[]) =>
    a.length === b.length && a.every((key, i) => key === b[i]);

/**
 * Under a suggestion for your duo role, the champion of your partner's pool
 * that makes the best pair with it, and the other way round, while the
 * other role is still open. Pools are what each of you played together in
 * that role.
 *
 * Shown only when that pair beats the pair with the pool's strongest
 * champion by more than two standard errors. Measured on patch 16.24 with a
 * jungle pool of Xin Zhao, Sion, Evelynn, Mundo, Darius, Kayn, Zyra, Ekko and
 * Sylas, and a bottom pool of ten ADCs: 0 of 40 ADC rows and 0 of 60 jungle
 * rows clear that bar (11 jungle rows had a different best pair, z 0 to
 * 1,6). The hint stays for the pool and the patch where a pair does stand
 * out; most drafts it says nothing, which is the honest answer.
 */
export function DuoPairHint(props: { championKey: string; role: Role }) {
    const duo = useOwnDuo();
    const data = usePoolData();
    const { allyTeam, opponentTeam, bans } = useDraft();
    const { allyTeamComp } = useDraftAnalysis();
    const name = useChampionName();

    /**
     * Which side the row is, and the other side's role and pool. Every pick
     * or hover of your team makes a new team comp: unchanged, this answer
     * leaves the hint alone.
     */
    const other = createMemo(
        () => {
            const setup = duo.setup();
            if (!setup) return undefined;
            const mine = props.role === setup.myRole;
            if (!mine && props.role !== setup.partnerRole) return undefined;
            const role = mine ? setup.partnerRole : setup.myRole;
            if (allyTeamComp().has(role)) return undefined;

            const pool = cachedPool(
                duo.allGames(),
                duo.analyses(),
                mine ? "partner" : "me",
                role,
                role,
            );
            if (!pool.length) return undefined;
            return {
                mine,
                role,
                pool,
                who: mine ? setup.partner.name.split("#")[0] : "toi",
            };
        },
        undefined,
        {
            equals: (a, b) =>
                a === b ||
                (a !== undefined &&
                    b !== undefined &&
                    a.mine === b.mine &&
                    a.role === b.role &&
                    a.pool === b.pool &&
                    a.who === b.who),
        },
    );

    /**
     * The champions of the other pool no one can pick any more, or that
     * someone is about to. A pick or a hover outside the pool, the most of
     * them, leaves the hint alone.
     */
    const excluded = createMemo(
        () => {
            const pool = other()?.pool;
            if (!pool) return [];
            const keys = new Set<string>(bans);
            for (const pick of [...allyTeam, ...opponentTeam]) {
                if (pick.championKey) keys.add(pick.championKey);
                if (pick.hoverKey) keys.add(pick.hoverKey);
            }
            return pool.filter((key) => keys.has(key));
        },
        [],
        { equals: sameKeys },
    );

    const best = createMemo(() => {
        const o = other();
        const d = data();
        if (!o || !d) return undefined;
        return cachedHint(
            d,
            { championKey: props.championKey, role: props.role },
            { role: o.role, pool: o.pool },
            o.mine ? "mine" : "theirs",
            excluded(),
        );
    });

    const pct = (value: number) => (value * 100).toFixed(1).replace(".", ",");

    return (
        <Show when={best()}>
            {(b) => (
                <div
                    class="mt-0.5 flex items-center gap-1 text-xs normal-case text-neutral-400"
                    // @ts-ignore
                    use:tooltip={{
                        content: (
                            <span>
                                La meilleure paire avec {other()!.who}, parmi{" "}
                                {other()!.mine ? "ses" : "tes"} champions joués
                                en duo à ce rôle : {name(b().championKey)},{" "}
                                {pct(b().pair.winrate)} % à deux face à une
                                équipe moyenne, contre{" "}
                                {pct(b().reference.winrate)} % avec{" "}
                                {name(
                                    other()!.mine
                                        ? b().reference.theirs.championKey
                                        : b().reference.mine.championKey,
                                )}
                                , le plus fort seul. Un écart au-delà de deux
                                erreurs-types.
                                {synergyText(b().pair.synergy)}
                            </span>
                        ),
                    }}
                >
                    <span>avec</span>
                    <ChampionIcon championKey={b().championKey} size={16} />
                    <span>{name(b().championKey)}</span>
                </div>
            )}
        </Show>
    );
}
