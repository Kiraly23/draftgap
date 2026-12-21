import { For, JSXElement, Show } from "solid-js";
import { formatDistance } from "date-fns";
import { fr } from "date-fns/locale";
import { useFocus } from "../../../contexts/FocusContext";
import { useDataset } from "../../../contexts/DatasetContext";
import { useUser } from "../../../contexts/UserContext";
import { useMedia } from "../../../hooks/useMedia";
import { championName } from "../../../utils/i18n";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { Button } from "../../common/Button";
import { FocusBlock, Muted } from "./FocusGameSection";
import { directionClass, percent, signed } from "./format";
import {
    FocusMastery,
    LaneMetric,
    PRIOR_GAMES,
} from "@draftgap/core/src/focus/mastery";

export const METRIC_UNIT: Record<LaneMetric, string> = {
    xp: "XP",
    cs: "sbires",
};

/** Decimals worth showing for a margin on each metric. */
export const METRIC_DIGITS: Record<LaneMetric, number> = { xp: 0, cs: 1 };

/** A swing smaller than this at 15 minutes is noise, not a lead. */
const METRIC_NOISE: Record<LaneMetric, number> = { xp: 50, cs: 3 };

/** Text colour for a chance of being ahead: only a clear one is coloured. */
export function chanceClass(share: number) {
    if (share >= 0.7) return "text-winrate-good";
    if (share <= 0.3) return "text-winrate-shiggo";
    return "text-neutral-300";
}

/**
 * The lane estimate on an axis centred on the reference: the dot is the
 * estimate, the band one margin of error either side.
 */
function EstimateBar(props: { margin: number; spread: number }) {
    // Wide enough for the band, and never so narrow that noise looks large
    // Never 0: identical games give no spread, and the dot would be lost
    const scale = () =>
        Math.max(
            Math.abs(props.margin) + 2 * props.spread,
            4 * props.spread,
            1e-9,
        );
    const at = (value: number) =>
        50 + 50 * Math.max(-1, Math.min(1, value / scale()));
    const tone = () =>
        props.margin - props.spread > 0
            ? "bg-green-400"
            : props.margin + props.spread < 0
              ? "bg-red-400"
              : "bg-neutral-300";

    return (
        <div class="flex flex-col gap-0.5">
            <div class="relative h-4">
                <div class="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-neutral-800" />
                <div class="absolute left-1/2 top-0 h-full w-px bg-neutral-400" />
                <div
                    class={`absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full opacity-50 ${tone()}`}
                    style={{
                        left: `${at(props.margin - props.spread)}%`,
                        width: `${at(props.margin + props.spread) - at(props.margin - props.spread)}%`,
                    }}
                />
                <div
                    class={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ${tone()}`}
                    style={{ left: `${at(props.margin)}%` }}
                />
            </div>
            <div class="flex justify-between text-neutral-400 text-[12px]">
                <span>derrière</span>
                <span>égalité</span>
                <span>devant</span>
            </div>
        </div>
    );
}

function MissingList(props: {
    missing: { championKey: string; share: number }[];
    name: (key: string) => string;
}) {
    return (
        <div class="flex flex-wrap gap-3">
            <For each={props.missing.slice(0, 10)}>
                {(missing) => (
                    <div
                        class="flex flex-col items-center gap-1"
                        title={props.name(missing.championKey)}
                    >
                        <ChampionIcon
                            championKey={missing.championKey}
                            size={36}
                        />
                        <span class="text-neutral-400 text-[12px]">
                            {percent(missing.share)}
                        </span>
                    </div>
                )}
            </For>
        </div>
    );
}

function Component(props: {
    label: string;
    share?: number;
    detail: string;
    children?: JSXElement;
}) {
    return (
        <div class="flex flex-col gap-1">
            <div class="flex justify-between items-baseline">
                <span class="text-neutral-300 text-[13px]">{props.label}</span>
                <span class="text-[14px]">
                    {props.share === undefined ? "—" : percent(props.share)}
                </span>
            </div>
            <div class="h-1.5 bg-neutral-800 rounded-full overflow-hidden">
                <div
                    class="h-full bg-neutral-300 rounded-full"
                    style={{ width: `${(props.share ?? 0) * 100}%` }}
                />
            </div>
            <span class="text-neutral-400 text-[13px]">{props.detail}</span>
            {props.children}
        </div>
    );
}

export function FocusMasterySection() {
    const {
        mastery,
        focusGames,
        benchmarkLoading,
        syncGames,
        syncing,
        syncError,
        lastSync,
    } = useFocus();
    const { dataset } = useDataset();
    const { config } = useUser();
    const { isDesktop } = useMedia();

    const name = (key: string) => {
        const champion = dataset()?.championData[key];
        return champion ? championName(champion, config) : key;
    };

    const metric = () => mastery()?.level?.metric ?? "xp";

    const levelPending = () => {
        if (!isDesktop) return "Disponible dans l'app desktop.";
        if (benchmarkLoading()) return "Chargement des moyennes dpm.lol…";
        return "Il faut une partie où le client a gardé la lane à 15 minutes.";
    };

    const levelDetail = (level: NonNullable<FocusMastery["level"]>) => {
        const unit = METRIC_UNIT[level.metric];
        const against =
            level.reference === "benchmark"
                ? `la moyenne ${config.eloBracket === "master_plus" ? "Master+" : "Émeraude+"} du matchup`
                : "ton adversaire direct";
        return `Chances d'être devant ${against} en ${unit} à 15 min`;
    };

    const focusName = () => {
        const focus = config.focus;
        return focus ? name(focus.championKey) : "";
    };

    /** Where the estimate comes from: this champion, and the role's others. */
    const levelSources = (level: NonNullable<FocusMastery["level"]>) => {
        const digits = METRIC_DIGITS[level.metric];
        const own = `${focusName()} : ${signed(level.rawMargin, digits)} sur ${level.games} partie${level.games > 1 ? "s" : ""}`;
        if (level.prior.games === 0) {
            return `${own}. Tant qu'il y a peu de parties, l'estimation reste près de l'égalité.`;
        }
        return `${own} · tes autres champions : ${signed(level.prior.margin, digits)} sur ${level.prior.games} parties, qui comptent pour ${PRIOR_GAMES} dans l'estimation`;
    };

    const coverageDetail = () => {
        const coverage = mastery()?.coverage;
        if (!coverage) return "";
        if (!coverage.laneMates) {
            return `${coverage.faced} adversaires sur ${coverage.total}, pondérés par leur fréquence`;
        }
        return `${coverage.faced} ADC sur ${coverage.total} et ${coverage.laneMates.faced} supports sur ${coverage.laneMates.total}, pondérés par leur fréquence`;
    };

    return (
        <section class="flex flex-col gap-6 font-body">
            <h2 class="text-[15px] font-semibold">Ta maîtrise</h2>
            <Show when={mastery()}>
                {(m) => (
                    <>
                        <div class="flex items-baseline gap-3">
                            <span class="text-[22px] font-semibold tabular-nums">
                                {percent(m().rate)}
                            </span>
                            <span class="text-neutral-400">
                                moyenne de {m().level ? "trois" : "deux"}{" "}
                                composantes
                            </span>
                        </div>

                        <div class="flex flex-col gap-4">
                            <Component
                                label="Parties"
                                share={m().volume.share}
                                detail={`${m().volume.games} / ${m().volume.target} parties depuis le début du focus`}
                            />
                            <Component
                                label="Matchups rencontrés"
                                share={m().coverage.share}
                                detail={coverageDetail()}
                            />
                            <Show
                                when={m().level}
                                fallback={
                                    <Component
                                        label="Niveau en lane"
                                        detail={levelPending()}
                                    />
                                }
                            >
                                {(level) => (
                                    <Component
                                        label="Niveau en lane"
                                        share={level().share}
                                        detail={levelDetail(level())}
                                    >
                                        <div class="mt-1 flex items-center gap-3">
                                            <div class="flex-1">
                                                <EstimateBar
                                                    margin={level().margin}
                                                    spread={level().spread}
                                                />
                                            </div>
                                            <span class="whitespace-nowrap text-[13px]">
                                                {signed(
                                                    level().margin,
                                                    METRIC_DIGITS[
                                                        level().metric
                                                    ],
                                                )}{" "}
                                                <span class="text-neutral-400">
                                                    ±
                                                    {level().spread.toFixed(
                                                        METRIC_DIGITS[
                                                            level().metric
                                                        ],
                                                    )}{" "}
                                                    {
                                                        METRIC_UNIT[
                                                            level().metric
                                                        ]
                                                    }
                                                </span>
                                            </span>
                                        </div>
                                        <span class="text-neutral-400 text-[12px]">
                                            {levelSources(level())}
                                        </span>
                                    </Component>
                                )}
                            </Show>
                            <Show when={m().deaths}>
                                {(deaths) => (
                                    <div class="flex flex-col gap-1">
                                        <div class="flex justify-between items-baseline">
                                            <span class="text-neutral-300 text-[13px]">
                                                Morts avant 15 min
                                            </span>
                                            <span class="text-[14px]">
                                                {deaths().perGame.toFixed(1)}
                                                <span class="text-neutral-400 text-[13px]">
                                                    {" "}
                                                    par partie
                                                </span>
                                            </span>
                                        </div>
                                        <span class="text-neutral-400 text-[12px]">
                                            {`${focusName()} : ${deaths().rawPerGame.toFixed(1)} sur ${deaths().games} partie${deaths().games > 1 ? "s" : ""}`}
                                            <Show when={deaths().prior}>
                                                {(prior) =>
                                                    ` · tes autres champions : ${prior().perGame.toFixed(1)} sur ${prior().games} parties`
                                                }
                                            </Show>
                                            . Hors du score : un indicateur à
                                            suivre.
                                        </span>
                                    </div>
                                )}
                            </Show>
                        </div>

                        <FocusBlock title="Matchups à rencontrer">
                            <Show
                                when={
                                    m().coverage.missing.length ||
                                    m().coverage.laneMates?.missing.length
                                }
                                fallback={
                                    <Muted>
                                        Tous les matchups courants rencontrés.
                                    </Muted>
                                }
                            >
                                <Show when={m().coverage.missing.length}>
                                    <Show when={m().coverage.laneMates}>
                                        <span class="text-neutral-400 text-[13px]">
                                            ADC
                                        </span>
                                    </Show>
                                    <MissingList
                                        missing={m().coverage.missing}
                                        name={name}
                                    />
                                </Show>
                                <Show
                                    when={
                                        m().coverage.laneMates?.missing.length
                                    }
                                >
                                    <span class="text-neutral-400 text-[13px]">
                                        Supports
                                    </span>
                                    <MissingList
                                        missing={
                                            m().coverage.laneMates!.missing
                                        }
                                        name={name}
                                    />
                                </Show>
                            </Show>
                        </FocusBlock>
                    </>
                )}
            </Show>

            <FocusBlock title="Tes parties">
                <Show
                    when={focusGames().length}
                    fallback={
                        <Muted>
                            Aucune partie depuis le début du focus
                            {isDesktop
                                ? "."
                                : " : la synchro se fait dans l'app desktop, client League ouvert."}
                        </Muted>
                    }
                >
                    <div class="flex flex-col gap-1">
                        <For each={focusGames().slice(0, 10)}>
                            {(game) => (
                                <div class="flex items-center gap-3">
                                    <span class="text-neutral-400 w-12 text-[13px]">
                                        {new Date(
                                            game.playedAt,
                                        ).toLocaleDateString("fr-FR", {
                                            day: "2-digit",
                                            month: "2-digit",
                                        })}
                                    </span>
                                    <span
                                        class={`w-5 font-semibold ${game.win ? "text-winrate-good" : "text-winrate-shiggo"}`}
                                    >
                                        {game.win ? "V" : "D"}
                                    </span>
                                    <Show
                                        when={game.opponentKey}
                                        fallback={
                                            <span class="text-neutral-400">
                                                adversaire inconnu
                                            </span>
                                        }
                                    >
                                        {(opponent) => (
                                            <>
                                                <ChampionIcon
                                                    championKey={opponent()}
                                                    size={24}
                                                />
                                                <span class="text-[13px]">
                                                    {name(opponent())}
                                                </span>
                                            </>
                                        )}
                                    </Show>
                                    <Show when={game.laneMateKey}>
                                        {(support) => (
                                            <span
                                                class="flex items-center gap-1 text-neutral-400"
                                                title={name(support())}
                                            >
                                                +
                                                <ChampionIcon
                                                    championKey={support()}
                                                    size={20}
                                                />
                                            </span>
                                        )}
                                    </Show>
                                    <span class="ml-auto flex items-center gap-3 text-[13px]">
                                        <Show when={game.early}>
                                            {(early) => (
                                                <span
                                                    class="text-neutral-400"
                                                    title="Morts avant 15 minutes"
                                                >
                                                    {early().deaths} mort
                                                    {early().deaths > 1
                                                        ? "s"
                                                        : ""}
                                                </span>
                                            )}
                                        </Show>
                                        <Show when={game.at15}>
                                            {(at15) => (
                                                <span
                                                    class={directionClass(
                                                        at15()[metric()],
                                                        METRIC_NOISE[metric()],
                                                    )}
                                                >
                                                    {signed(
                                                        at15()[metric()],
                                                        0,
                                                    )}{" "}
                                                    {METRIC_UNIT[metric()]} à 15
                                                </span>
                                            )}
                                        </Show>
                                    </span>
                                </div>
                            )}
                        </For>
                    </div>
                </Show>
            </FocusBlock>

            <Show when={isDesktop}>
                <div class="flex items-center gap-4">
                    <Button
                        variant="secondary"
                        disabled={syncing()}
                        onClick={() => void syncGames()}
                    >
                        {syncing() ? "Synchro…" : "Synchroniser"}
                    </Button>
                    <span class="text-neutral-400 text-[13px]">
                        <Show
                            when={lastSync()}
                            fallback="Se synchronise seul en champion select."
                        >
                            {(time) =>
                                `Dernière synchro ${formatDistance(time(), new Date(), { addSuffix: true, locale: fr })}`
                            }
                        </Show>
                    </span>
                </div>
                <Show when={syncError()}>
                    {(error) => (
                        <p class="text-yellow-500 text-[13px]">{error()}</p>
                    )}
                </Show>
            </Show>
        </section>
    );
}
