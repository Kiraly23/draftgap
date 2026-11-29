import { For, Show } from "solid-js";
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
import { LaneMetric } from "@draftgap/core/src/focus/mastery";

const METRIC_UNIT: Record<LaneMetric, string> = { xp: "XP", cs: "sbires" };

/** A swing smaller than this at 15 minutes is noise, not a lead. */
const METRIC_NOISE: Record<LaneMetric, number> = { xp: 50, cs: 3 };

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
                        <span class="text-xs text-neutral-500">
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
}) {
    return (
        <div class="flex flex-col gap-1">
            <div class="flex justify-between items-baseline">
                <span class="uppercase text-sm text-neutral-300">
                    {props.label}
                </span>
                <span class="text-lg">
                    {props.share === undefined ? "—" : percent(props.share)}
                </span>
            </div>
            <div class="h-1.5 bg-neutral-800 rounded-full overflow-hidden">
                <div
                    class="h-full bg-neutral-300 rounded-full"
                    style={{ width: `${(props.share ?? 0) * 100}%` }}
                />
            </div>
            <span class="text-sm text-neutral-500">{props.detail}</span>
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

    const levelDetail = (level: {
        metric: LaneMetric;
        reference: "benchmark" | "opponent";
        games: number;
        averageMargin: number;
    }) => {
        const unit = METRIC_UNIT[level.metric];
        const margin = `écart moyen ${signed(level.averageMargin, level.metric === "cs" ? 1 : 0)} ${unit}`;
        const against =
            level.reference === "benchmark"
                ? `égale la moyenne ${config.eloBracket === "master_plus" ? "Master+" : "Émeraude+"} du matchup`
                : "dépasse ton adversaire direct";
        return `Parties où ton avance de ${unit} à 15 min ${against} (${level.games} parties, ${margin})`;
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
            <h2 class="text-xl uppercase font-semibold">Ta maîtrise</h2>
            <Show when={mastery()}>
                {(m) => (
                    <>
                        <div class="flex items-baseline gap-3">
                            <span class="text-6xl font-semibold">
                                {percent(m().rate)}
                            </span>
                            <span class="text-neutral-500">
                                moyenne de{" "}
                                {m().level ? "trois" : "deux"} composantes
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
                                    />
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
                                        <span class="text-sm text-neutral-500">
                                            ADC
                                        </span>
                                    </Show>
                                    <MissingList
                                        missing={m().coverage.missing}
                                        name={name}
                                    />
                                </Show>
                                <Show
                                    when={m().coverage.laneMates?.missing.length}
                                >
                                    <span class="text-sm text-neutral-500">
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
                            {isDesktop ? "." : " : la synchro se fait dans l'app desktop, client League ouvert."}
                        </Muted>
                    }
                >
                    <div class="flex flex-col gap-1">
                        <For each={focusGames().slice(0, 10)}>
                            {(game) => (
                                <div class="flex items-center gap-3">
                                    <span class="text-sm text-neutral-500 w-12">
                                        {new Date(game.playedAt).toLocaleDateString(
                                            "fr-FR",
                                            { day: "2-digit", month: "2-digit" },
                                        )}
                                    </span>
                                    <span
                                        class={`w-5 font-semibold ${game.win ? "text-winrate-good" : "text-winrate-shiggo"}`}
                                    >
                                        {game.win ? "V" : "D"}
                                    </span>
                                    <Show
                                        when={game.opponentKey}
                                        fallback={
                                            <span class="text-neutral-600">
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
                                                <span class="uppercase text-sm">
                                                    {name(opponent())}
                                                </span>
                                            </>
                                        )}
                                    </Show>
                                    <Show when={game.laneMateKey}>
                                        {(support) => (
                                            <span
                                                class="flex items-center gap-1 text-neutral-500"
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
                                    <Show when={game.at15}>
                                        {(at15) => (
                                            <span
                                                class={`ml-auto text-sm ${directionClass(at15()[metric()], METRIC_NOISE[metric()])}`}
                                            >
                                                {signed(at15()[metric()], 0)}{" "}
                                                {METRIC_UNIT[metric()]} à 15
                                            </span>
                                        )}
                                    </Show>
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
                    <span class="text-sm text-neutral-500">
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
                        <p class="text-sm text-yellow-500">{error()}</p>
                    )}
                </Show>
            </Show>
        </section>
    );
}
