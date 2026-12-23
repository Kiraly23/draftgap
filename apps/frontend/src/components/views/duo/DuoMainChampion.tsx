import { createMemo, createSignal, For, Show } from "solid-js";
import { Role, displayNameByRole } from "@draftgap/core/src/models/Role";
import {
    MainChampionScore,
    mainChampion,
} from "@draftgap/core/src/draft/main-champion";
import { GAME_LENGTHS } from "@draftgap/core/src/draft/game-plan";
import { ratingToWinrate } from "@draftgap/core/src/rating/ratings";
import { useDuo } from "../../../contexts/DuoContext";
import { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { Switch } from "../../common/Switch";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { useChampionName } from "../focus/FocusGameSection";
import { cn } from "../../../utils/style";
import { Icon, Section, points } from "./parts";
import { ME_COLOR, percent, signedPoints, width } from "./format";

/** A rating near 0 as a share of winrate: 7 rating is about 0.01. */
const share = (rating: number) => ratingToWinrate(rating) - 0.5;

/** The bars of the components run from −3 to +3 points. */
const BAR_SCALE = 0.03;

/** The champions shown in the ranking; the first five open their detail. */
const SHOWN = 10;
const DETAILED = 5;

/**
 * The one champion to play every game: the bottom laners ranked by the
 * winrate they would give over a season of drafts with a random support,
 * your jungler on his own champions and opponents as they come.
 */
const cached = {
    patch: undefined as Dataset | undefined,
    month: undefined as Dataset | undefined,
    results: new Map<string, ReturnType<typeof mainChampion>>(),
};

export function MainChampionSection() {
    const duo = useDuo();
    const { dataset, dataset30Days } = useDataset();
    const { draftAnalysisConfig } = useDraftAnalysis();
    const [marksmen, setMarksmen] = createSignal(false);

    const myRole = () => duo.setup()?.myRole ?? Role.Bottom;
    const partnerRole = () => duo.setup()?.partnerRole ?? Role.Jungle;
    const partner = () =>
        duo.setup()?.partner.name.split("#")[0] ?? "ton jungler";

    const partnerPool = createMemo(() => {
        const counts = new Map<string, number>();
        for (const game of duo.allGames()) {
            const key = game.partner.championKey;
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        return [...counts].map(([championKey, weight]) => ({
            championKey,
            weight,
        }));
    });

    const ranking = createMemo(() => {
        const patch = dataset();
        const month = dataset30Days();
        if (!patch || !month) return undefined;
        const config = draftAnalysisConfig();
        const options = {
            role: myRole(),
            partnerRole: partnerRole(),
            partnerPool: partnerPool(),
            tag:
                marksmen() && myRole() === Role.Bottom ? "Marksman" : undefined,
        };
        // The ranking takes ~130 ms and the Duo tab remounts on every visit:
        // kept per inputs until the datasets change
        if (cached.patch !== patch || cached.month !== month) {
            cached.patch = patch;
            cached.month = month;
            cached.results.clear();
        }
        const key = JSON.stringify([options, config]);
        let result = cached.results.get(key);
        if (!result) {
            result = mainChampion(patch, month, config, options);
            cached.results.set(key, result);
        }
        return result;
    });

    const shown = () => ranking()?.champions.slice(0, SHOWN) ?? [];
    // What "wide" means for a support synergy: the middle of the ranking.
    const typicalSpread = createMemo(() => {
        const spreads = (ranking()?.champions ?? [])
            .map((c) => c.support.spread)
            .sort((a, b) => a - b);
        return spreads[Math.floor(spreads.length / 2)] ?? 0;
    });
    // One scale for every interval, so they can be compared by eye.
    const domain = createMemo(() => {
        const list = shown();
        if (!list.length) return { low: 0.45, high: 0.55 };
        return {
            low: Math.min(0.5, ...list.map((c) => c.season.low)) - 0.002,
            high: Math.max(0.5, ...list.map((c) => c.season.high)) + 0.002,
        };
    });

    return (
        <Section
            anchor="duo-main"
            title="Ton champion"
            aside={
                <label class="flex items-center gap-2 text-neutral-400 text-[13px]">
                    <Show
                        when={myRole() === Role.Bottom && ranking()?.hasClasses}
                        fallback={
                            <>
                                <RoleIcon role={myRole()} class="h-5" />
                                {displayNameByRole[myRole()]}
                            </>
                        }
                    >
                        Tireurs seulement
                        <Switch
                            checked={marksmen()}
                            onChange={(checked) => setMarksmen(checked)}
                        />
                    </Show>
                </label>
            }
        >
            <Show
                when={ranking()?.champions.length}
                fallback={
                    <p class="text-neutral-400">
                        Aucun champion assez joué à ce poste dans les données.
                    </p>
                }
            >
                <Verdict champions={ranking()!.champions} />
                <div class="flex flex-col gap-2">
                    <For each={shown()}>
                        {(score, i) => (
                            <ChampionRow
                                score={score}
                                rank={i() + 1}
                                domain={domain()}
                                detailed={i() < DETAILED}
                                counterChance={ranking()!.counterChance}
                                partner={partner()}
                                pooled={partnerPool().length > 0}
                                typicalSpread={typicalSpread()}
                            />
                        )}
                    </For>
                </div>
                <p class="text-neutral-400 text-[12px]">
                    Saison simulée : 4 000 drafts par champion, un support au
                    hasard selon les pickrates, {partner()} sur ses champions
                    joués avec toi et des adversaires au hasard
                    <Show when={ranking()!.counterChance > 0}>
                        {" "}
                        et, dans {percent(ranking()!.counterChance)} des
                        parties, une lane ennemie qui pick après toi et prend
                        l'un de tes trois pires matchups
                    </Show>
                    . Les autres champions sont comptés moyens, sauf la force
                    propre des supports. Le winrate d'un champion contient déjà
                    les supports, junglers et adversaires qu'il a rencontrés :
                    seules les différences avec ceux tirés ici s'y ajoutent.
                    Mesuré au patch 16.24, les adversaires réels d'un tireur ne
                    sont pas plus durs que des adversaires au hasard : le
                    contre-pick n'y pèse rien (−0,006 ± 0,009 partie sur une),
                    la saison n'en compte donc pas ; le coût d'être contré en
                    blind est donné à part. Intervalles à 90 %. Le jeu de
                    données ne contient ni banrate ni l'effet de la maîtrise
                    d'un one-trick : un pick rare peut devoir son winrate à ses
                    spécialistes, ce que la pondération par pickrate des
                    réglages atténue.
                </p>
            </Show>
        </Section>
    );
}

function Verdict(props: { champions: MainChampionScore[] }) {
    const name = useChampionName();
    const first = () => props.champions[0];
    const tied = () => props.champions.filter((c) => c.tiedWithFirst);
    const runnerUp = () => props.champions[1];
    const edge = () => first().season.winrate - 0.5;
    const wins = () => Math.round(edge() * 100);

    return (
        <div class="flex flex-col gap-1 rounded-lg bg-black/30 p-4">
            <Show
                when={tied().length > 1}
                fallback={
                    <p class="text-[14px]">
                        <span class="font-semibold" style={{ color: ME_COLOR }}>
                            {name(first().championKey)}
                        </span>{" "}
                        se détache : {percent(first().season.winrate, 1)}{" "}
                        attendus sur une saison
                        <Show when={runnerUp()}>
                            {(second) => (
                                <>
                                    ,{" "}
                                    {signedPoints(
                                        first().season.winrate -
                                            second().season.winrate,
                                    )}{" "}
                                    devant {name(second().championKey)}
                                </>
                            )}
                        </Show>
                        .
                    </p>
                }
            >
                <p class="text-[14px]">
                    <span class="font-semibold" style={{ color: ME_COLOR }}>
                        {tied()
                            .map((c) => name(c.championKey))
                            .join(", ")}
                    </span>{" "}
                    sont à égalité en tête : de{" "}
                    {percent(tied()[tied().length - 1].season.winrate, 1)} à{" "}
                    {percent(first().season.winrate, 1)} attendus, un écart plus
                    petit que l'incertitude. Prends celui que tu joues le mieux.
                </p>
            </Show>
            <Show when={wins() > 0}>
                <p class="text-neutral-400 text-[13px]">
                    Même le premier ne vaut que {signedPoints(edge())} sur une
                    partie moyenne, environ {wins()} victoire
                    {wins() > 1 ? "s" : ""} de plus sur 100 parties : le
                    champion aide, il ne gagne pas la game seul.
                </p>
            </Show>
        </div>
    );
}

function ChampionRow(props: {
    score: MainChampionScore;
    rank: number;
    domain: { low: number; high: number };
    detailed: boolean;
    counterChance: number;
    partner: string;
    pooled: boolean;
    typicalSpread: number;
}) {
    const name = useChampionName();
    const s = () => props.score;
    const at = (winrate: number) =>
        (winrate - props.domain.low) / (props.domain.high - props.domain.low);

    return (
        <div
            class={cn("flex flex-col gap-3 rounded-lg p-3", {
                "bg-black/30": props.detailed,
            })}
        >
            <div class="flex items-center gap-3">
                <span class="w-5 text-right tabular-nums text-neutral-400 text-[13px]">
                    {props.rank}
                </span>
                <Icon
                    championKey={s().championKey}
                    size={props.detailed ? 40 : 28}
                    class="rounded-full"
                />
                <span class="w-28 truncate">{name(s().championKey)}</span>
                <span
                    class="w-16 text-right font-semibold tabular-nums"
                    style={{
                        color: s().tiedWithFirst ? ME_COLOR : undefined,
                    }}
                >
                    {percent(s().season.winrate, 1)}
                </span>
                <div
                    class="relative h-3 flex-1 rounded bg-neutral-800"
                    title={
                        `Intervalle à 90 % : ${percent(s().season.low, 1)} à ${percent(s().season.high, 1)}. ` +
                        `Selon la draft, une partie va de ${percent(s().season.draftLow, 1)} à ${percent(s().season.draftHigh, 1)} (1 sur 10 de chaque côté).`
                    }
                >
                    <div
                        class="absolute inset-y-0 w-px bg-neutral-500"
                        style={{ left: width(at(0.5)) }}
                    />
                    <div
                        class="absolute inset-y-0.5 rounded bg-neutral-500/60"
                        style={{
                            left: width(at(s().season.low)),
                            width: width(
                                at(s().season.high) - at(s().season.low),
                            ),
                        }}
                    />
                    <div
                        class="absolute inset-y-0 w-1 -translate-x-1/2 rounded"
                        style={{
                            left: width(at(s().season.winrate)),
                            background: ME_COLOR,
                        }}
                    />
                </div>
                {/* Its room is kept, so the bars of all rows line up */}
                <span class="w-[4.75rem] shrink-0">
                    <Show when={s().tiedWithFirst}>
                        <span class="whitespace-nowrap rounded-full bg-neutral-700/60 px-2 py-0.5 text-neutral-300 text-[12px]">
                            {props.rank === 1 ? "en tête" : "à égalité"}
                        </span>
                    </Show>
                </span>
                <span
                    class="w-20 text-right tabular-nums text-neutral-400 text-[12px]"
                    title="Part des parties du poste, 30 jours. Le banrate n'est pas dans les données."
                >
                    pick {percent(s().pickrate, 1)}
                </span>
            </div>
            <Show when={props.detailed}>
                <Details
                    score={s()}
                    counterChance={props.counterChance}
                    partner={props.partner}
                    pooled={props.pooled}
                    typicalSpread={props.typicalSpread}
                />
            </Show>
        </div>
    );
}

function Details(props: {
    score: MainChampionScore;
    counterChance: number;
    partner: string;
    pooled: boolean;
    typicalSpread: number;
}) {
    const name = useChampionName();
    const s = () => props.score;
    const counters = () =>
        s()
            .blind.counters.map(
                (c) =>
                    `${name(c.championKey)} (${displayNameByRole[c.role]}, ${signedPoints(share(c.rating))})`,
            )
            .join(", ");
    // Supports played in 2 % of the games or more: the rest is too thin.
    const supports = () =>
        [...s().support.supports]
            .filter((c) => c.weight >= 0.02)
            .sort((a, b) => b.rating - a.rating);
    const scaling = () => s().scaling;
    const lost = (rating: number) => signedPoints(share(rating)).slice(1);

    return (
        <div class="grid grid-cols-1 gap-x-8 gap-y-3 pl-8 lg:grid-cols-2">
            <div class="flex flex-col gap-1.5">
                <ComponentBar
                    label="Force"
                    rating={s().strength.rating}
                    error={s().strength.ratingStdError}
                    hint={`Son winrate du patch, ramené vers ses 30 jours, sur ${s().games.toLocaleString("fr-FR")} parties en 30 jours.`}
                />
                <ComponentBar
                    label="Supports au hasard"
                    rating={s().support.rating}
                    error={s().support.ratingStdError}
                    hint={`Les supports tirés selon leur pickrate, contre ceux avec qui il a vraiment été joué, synergie et force propre des supports (dont ${signedPoints(share(s().support.strength))} de force) : négatif quand son winrate profite de supports choisis pour lui.`}
                />
                <ComponentBar
                    label={
                        props.pooled
                            ? `Avec ${props.partner}`
                            : "Jungler au hasard"
                    }
                    rating={s().jungle.rating}
                    error={s().jungle.ratingStdError}
                    hint={
                        props.pooled
                            ? `Les champions de ${props.partner} joués avec toi, contre les junglers qu'il a rencontrés : ` +
                              s()
                                  .jungle.partners.map(
                                      (p) =>
                                          `${name(p.championKey)} ${signedPoints(share(p.rating))}`,
                                  )
                                  .join(", ")
                            : "Les junglers selon leur pickrate, contre ceux qu'il a rencontrés."
                    }
                />
                <ComponentBar
                    label="Adversaires au hasard"
                    rating={s().matchups.rating}
                    error={s().matchups.ratingStdError}
                    hint="La lane ennemie tirée selon les pickrates, contre celle qu'il a vraiment affrontée."
                />
                <Show when={props.counterChance > 0}>
                    <ComponentBar
                        label="Contre-picks"
                        rating={-props.counterChance * s().blind.rating}
                        error={props.counterChance * s().blind.ratingStdError}
                        hint={`Contré dans ${percent(props.counterChance)} des parties, il perd ${lost(s().blind.rating)} ce jour-là, lus sur ses trois pires matchups.`}
                    />
                </Show>
                <Show when={s().personal}>
                    {(personal) => (
                        <ComponentBar
                            label="Ton historique"
                            rating={personal().rating}
                            error={personal().ratingStdError}
                            hint="Ton winrate dessus par rapport au tien, selon les réglages des stats personnelles."
                        />
                    )}
                </Show>
            </div>
            <div class="flex flex-col gap-1.5 text-neutral-300 text-[13px]">
                <p>
                    <span class="text-neutral-400">
                        En blind, ses contres :{" "}
                    </span>
                    {counters() || "aucun net"}
                    <Show when={s().blind.counters.length}>
                        {" "}
                        : {lost(s().blind.rating)} de moins contre l'un d'eux
                        que contre un adversaire au hasard (±{" "}
                        {lost(s().blind.ratingStdError)})
                    </Show>
                    .
                </p>
                <p>
                    <span class="text-neutral-400">Supports : </span>
                    {points(share(s().support.spread))} pt d'écart d'un support
                    à l'autre,{" "}
                    {s().support.spread <= props.typicalSpread
                        ? "va avec tout le monde"
                        : "plus difficile que la moyenne"}{" "}
                    (médiane : {points(share(props.typicalSpread))} pt)
                    <Show when={supports().length > 1}>
                        {" "}
                        · mieux avec {name(supports()[0]?.championKey)}, moins
                        bien avec{" "}
                        {name(supports()[supports().length - 1]?.championKey)}
                    </Show>
                    .
                </p>
                <p title="Winrate selon la durée de la partie, 30 jours. Déjà compté dans la force : seulement pour savoir comment le jouer.">
                    <span class="text-neutral-400">Durée : </span>
                    <For each={scaling().buckets}>
                        {(bucket, i) => (
                            <span class="mr-2 tabular-nums">
                                <span class="text-neutral-500 text-[12px]">
                                    {GAME_LENGTHS[i()]}
                                </span>{" "}
                                {percent(bucket.winrate)}
                            </span>
                        )}
                    </For>
                    <span class="text-neutral-400">
                        ({scaling().shift >= 0 ? "monte" : "baisse"} de{" "}
                        {points(scaling().shift)} pt en fin de partie)
                    </span>
                </p>
            </div>
        </div>
    );
}

function ComponentBar(props: {
    label: string;
    rating: number;
    error: number;
    hint: string;
}) {
    const value = () => share(props.rating);
    const error = () => share(props.error);
    const size = () => Math.min(Math.abs(value()) / BAR_SCALE, 1) / 2;
    // Two errors either side: smaller than that, it is the luck of the games.
    const noise = () => Math.abs(value()) < 2 * error();

    return (
        <div
            class="grid grid-cols-[10rem_1fr_6.5rem] items-center gap-2 text-[13px]"
            title={props.hint}
        >
            <span class="truncate text-neutral-300">{props.label}</span>
            <div class="relative h-2.5 rounded bg-neutral-800">
                <div class="absolute inset-y-0 left-1/2 w-px bg-neutral-500" />
                <div
                    class={cn("absolute inset-y-0 rounded", {
                        "bg-green-500/80": !noise() && value() > 0,
                        "bg-red-500/80": !noise() && value() < 0,
                        "bg-neutral-500/70": noise(),
                    })}
                    style={{
                        left: width(value() >= 0 ? 0.5 : 0.5 - size()),
                        width: width(size()),
                    }}
                />
            </div>
            <span class="text-right tabular-nums">
                {signedPoints(value())}
                <span class="ml-1 text-neutral-400 text-[12px]">
                    ± {points(error())}
                </span>
            </span>
        </div>
    );
}
