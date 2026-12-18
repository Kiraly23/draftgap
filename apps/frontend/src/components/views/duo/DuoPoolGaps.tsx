import { createMemo, For, Show } from "solid-js";
import { Role, displayNameByRole } from "@draftgap/core/src/models/Role";
import {
    PoolAddition,
    PoolGaps,
    PoolHole,
    poolGaps,
} from "@draftgap/core/src/duo/pool-gaps";
import { PoolData } from "@draftgap/core/src/duo/duo";
import { ratingToWinrate } from "@draftgap/core/src/rating/ratings";
import { useDuo } from "../../../contexts/DuoContext";
import { useUser } from "../../../contexts/UserContext";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { useChampionName } from "../focus/FocusGameSection";
import { cn } from "../../../utils/style";
import { Icon, Section, usePoolData } from "./parts";
import { ME_COLOR, PARTNER_COLOR, percent } from "./format";

/** Points with their sign, to a hundredth: the gains are that small. */
const fine = (share: number) =>
    `${share >= 0 ? "+" : "−"}${Math.abs(share * 100).toLocaleString("fr-FR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })} pt`;

/** A rating near 0 as a share of winrate: 7 rating is about 0.01. */
const ratingPoints = (rating: number) => ratingToWinrate(rating) - 0.5;

/** The champions each of you played in your games together, most first. */
function playedBy(keys: string[]) {
    const counts = new Map<string, number>();
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).map(([key]) => key);
}

const sameKeys = (a: string[], b: string[]) =>
    a.length === b.length && a.every((key, i) => key === b[i]);

/**
 * The gaps are the costliest thing the Duo tab works out: 68 ms for a bottom
 * pool of nine (two lanes faced), 5 ms for a jungle pool of nine, measured on
 * patch 16.24. The tab is mounted afresh each time it is opened, so they are
 * kept here, by what they are computed from, for as long as the datasets
 * stay the same.
 */
let gapsCache:
    | {
          patch: object;
          month: object;
          results: Map<string, PoolGaps | undefined>;
      }
    | undefined;
function cachedGaps(
    data: PoolData,
    role: Role,
    pool: string[],
    pickrateHalf: number | undefined,
) {
    if (gapsCache?.patch !== data.patch || gapsCache.month !== data.month) {
        gapsCache = {
            patch: data.patch,
            month: data.month,
            results: new Map(),
        };
    }
    const id = JSON.stringify([data.priors, role, pool, pickrateHalf]);
    if (gapsCache.results.has(id)) return gapsCache.results.get(id);
    const gaps = poolGaps(data, role, pool, { pickrateHalf });
    gapsCache.results.set(id, gaps);
    return gaps;
}

/**
 * The opponents your pools answer badly, and the champions that would fill
 * them, for you and for your jungler.
 */
export function PoolGapsSection() {
    const duo = useDuo();
    const { config } = useUser();
    const data = usePoolData();
    const partner = () =>
        duo.setup()?.partner.name.split("#")[0] ?? "Ton jungle";
    const myRole = () => duo.setup()?.myRole ?? Role.Bottom;
    const partnerRole = () => duo.setup()?.partnerRole ?? Role.Jungle;

    // A game synced that leaves a pool as it was leaves its gaps alone
    const myPool = createMemo(
        () => playedBy(duo.allGames().map((g) => g.me.championKey)),
        [],
        { equals: sameKeys },
    );
    const partnerPool = createMemo(
        () => playedBy(duo.allGames().map((g) => g.partner.championKey)),
        [],
        { equals: sameKeys },
    );
    const gapsOf = (role: Role, pool: string[]) => {
        const d = data();
        if (!d || !pool.length) return undefined;
        return cachedGaps(d, role, pool, config.pickrateHalf);
    };
    const mine = createMemo(() => gapsOf(myRole(), myPool()));
    const theirs = createMemo(() => gapsOf(partnerRole(), partnerPool()));

    return (
        <Section
            anchor="duo-gaps"
            title="Trous dans vos pools"
            aside={
                <span class="text-sm text-neutral-400">
                    champions joués ensemble
                </span>
            }
        >
            <Show
                when={myPool().length || partnerPool().length}
                fallback={
                    <p class="text-neutral-400">
                        Les pools se lisent dans vos parties ensemble : aucune
                        pour l'instant.
                    </p>
                }
            >
                <div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    <GapsColumn
                        who="Toi"
                        role={myRole()}
                        gaps={mine()}
                        color={ME_COLOR}
                    />
                    <GapsColumn
                        who={partner()}
                        role={partnerRole()}
                        gaps={theirs()}
                        color={PARTNER_COLOR}
                    />
                </div>
                <p class="text-xs text-neutral-400">
                    Chaque réponse vaut la force du champion et ses matchups
                    contre la lane d'en face (Bottom : l'ADC et le support
                    ennemis), comme dans Draft Analysis, la force propre de
                    l'adversaire mise à part. On suppose que vous choisissez
                    toujours la meilleure réponse de votre pool en voyant la
                    lane, ce qui la flatte. Un ajout se compte en points de
                    winrate par partie, toutes lanes confondues selon leur
                    pickrate. Mesuré au patch 16.24 sur vos pools : aucun ajout
                    ne dépasse un demi-point par partie, et choisir le meilleur
                    parmi une quarantaine de candidats le gonfle encore de 30 à
                    45 %.
                </p>
            </Show>
        </Section>
    );
}

function GapsColumn(props: {
    who: string;
    role: Role;
    gaps: PoolGaps | undefined;
    color: string;
}) {
    const name = useChampionName();

    return (
        <div class="flex flex-col gap-3">
            <div class="flex items-center gap-2">
                <RoleIcon role={props.role} class="h-5" />
                <h4 class="text-sm font-semibold uppercase tracking-wide text-neutral-400">
                    {props.who} · {displayNameByRole[props.role]}
                </h4>
            </div>
            <Show
                when={props.gaps}
                fallback={
                    <p class="text-sm text-neutral-400">
                        Aucun champion de ce pool n'est connu au poste ce patch.
                    </p>
                }
            >
                {(gaps) => (
                    <>
                        <div class="flex flex-wrap items-center gap-1">
                            <For each={gaps().pool}>
                                {(key) => (
                                    <span title={name(key)}>
                                        <Icon
                                            championKey={key}
                                            size={28}
                                            class="rounded-full"
                                        />
                                    </span>
                                )}
                            </For>
                            <span
                                class="ml-2 text-sm tabular-nums text-neutral-300"
                                title="Contre une lane moyenne, en prenant à chaque fois la meilleure réponse du pool"
                            >
                                {percent(gaps().poolWinrate, 1)} attendus
                            </span>
                        </div>

                        <Show
                            when={gaps().holes.length}
                            fallback={
                                <div class="flex flex-col gap-2">
                                    <p class="text-sm text-green-300">
                                        Aucun trou : contre chaque adversaire
                                        fréquent, votre meilleure réponse fait
                                        au moins aussi bien qu'un pick moyen.
                                    </p>
                                    <span class="text-xs uppercase tracking-wide text-neutral-400">
                                        Vos réponses les plus justes
                                    </span>
                                    <For each={gaps().weakest}>
                                        {(hole) => <HoleRow hole={hole} />}
                                    </For>
                                </div>
                            }
                        >
                            <span class="text-xs uppercase tracking-wide text-neutral-400">
                                Votre meilleure réponse y perd
                            </span>
                            <For each={gaps().holes.slice(0, 5)}>
                                {(hole) => <HoleRow hole={hole} />}
                            </For>
                        </Show>

                        <Show when={gaps().additions.length}>
                            <span class="mt-2 text-xs uppercase tracking-wide text-neutral-400">
                                À ajouter
                            </span>
                            <For each={gaps().additions}>
                                {(addition, i) => (
                                    <AdditionRow
                                        addition={addition}
                                        rank={i()}
                                        color={props.color}
                                    />
                                )}
                            </For>
                        </Show>
                    </>
                )}
            </Show>
        </div>
    );
}

function HoleRow(props: { hole: PoolHole }) {
    const name = useChampionName();
    const delta = () => props.hole.winrate - 0.5;
    const error = () => ratingPoints(props.hole.best.ratingError);
    const noise = () => Math.abs(delta()) < 2 * error();

    return (
        <div class="flex items-center gap-3 text-sm">
            <Icon championKey={props.hole.championKey} size={28} />
            <span class="w-40 truncate">
                {name(props.hole.championKey)}
                <span class="ml-1 text-xs text-neutral-400">
                    {displayNameByRole[props.hole.role]} ·{" "}
                    {percent(props.hole.pickShare, 1)}
                </span>
            </span>
            <span class="text-neutral-400">→</span>
            <Icon championKey={props.hole.best.championKey} size={28} />
            <span
                class={cn("tabular-nums", {
                    "text-green-300": !noise() && delta() > 0,
                    "text-red-300": !noise() && delta() < 0,
                    "text-neutral-300": noise(),
                })}
                title={`${name(props.hole.best.championKey)} : force et matchup, ± ${fine(error()).slice(1)} d'erreur`}
            >
                {fine(delta())}
                <span class="ml-1 text-xs text-neutral-400">
                    ± {fine(error()).slice(1)}
                </span>
            </span>
            <Show when={noise()}>
                <span class="text-xs text-neutral-400">dans le bruit</span>
            </Show>
        </div>
    );
}

function AdditionRow(props: {
    addition: PoolAddition;
    rank: number;
    color: string;
}) {
    const name = useChampionName();
    const a = () => props.addition;
    const verdict = () =>
        !a().significant
            ? "dans le bruit"
            : !a().noticeable
              ? "négligeable"
              : undefined;

    return (
        <div
            class="flex items-center gap-3 rounded-lg bg-black/30 p-2 text-sm"
            title={
                `${name(a().championKey)} : ${percent(a().strength.winrate, 1)} attendus au poste, ` +
                `meilleure réponse dans ${percent(a().usage)} des parties` +
                (a().fills.length
                    ? `, comble ${a().fills.map(name).join(", ")}`
                    : "") +
                (props.rank ? ", en plus des ajouts au-dessus" : "")
            }
        >
            <Icon
                championKey={a().championKey}
                size={32}
                class="rounded-full"
            />
            <span class="w-28 truncate uppercase">{name(a().championKey)}</span>
            <span
                class="font-semibold tabular-nums"
                style={{ color: verdict() ? undefined : props.color }}
            >
                {fine(a().gain)}
                <span class="ml-1 font-normal text-neutral-400">
                    ± {fine(a().gainError).slice(1)} / partie
                </span>
            </span>
            <span class="text-xs text-neutral-400">
                {percent(a().usage)} des parties
            </span>
            <Show when={verdict()}>
                <span class="ml-auto whitespace-nowrap rounded-full bg-neutral-700/60 px-2 py-0.5 text-xs text-neutral-300">
                    {verdict()}
                </span>
            </Show>
        </div>
    );
}
