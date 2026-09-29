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
        laneBenchmark,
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

    const levelPending = () => {
        if (!isDesktop) return "Disponible dans l'app desktop.";
        if (benchmarkLoading()) return "Chargement des moyennes dpm.lol…";
        if (!laneBenchmark()) return "Moyennes dpm.lol indisponibles pour l'instant.";
        return "Il faut une partie où le client a gardé la lane à 15 minutes.";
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
                                detail={`${m().coverage.faced} adversaires sur ${m().coverage.total}, pondérés par leur fréquence`}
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
                                        detail={`Parties où ton avance d'XP à 15 min égale la moyenne ${config.eloBracket === "master_plus" ? "Master+" : "Émeraude+"} (${level().games} parties, écart moyen ${signed(level().averageXpMargin, 0)} XP)`}
                                    />
                                )}
                            </Show>
                        </div>

                        <FocusBlock title="Matchups à rencontrer">
                            <Show
                                when={m().coverage.missing.length}
                                fallback={
                                    <Muted>
                                        Tous les matchups courants rencontrés.
                                    </Muted>
                                }
                            >
                                <div class="flex flex-wrap gap-3">
                                    <For each={m().coverage.missing.slice(0, 10)}>
                                        {(missing) => (
                                            <div
                                                class="flex flex-col items-center gap-1"
                                                title={name(missing.championKey)}
                                            >
                                                <ChampionIcon
                                                    championKey={
                                                        missing.championKey
                                                    }
                                                    size={36}
                                                />
                                                <span class="text-xs text-neutral-500">
                                                    {percent(missing.share)}
                                                </span>
                                            </div>
                                        )}
                                    </For>
                                </div>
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
                                    <Show when={game.at15}>
                                        {(at15) => (
                                            <span
                                                class={`ml-auto text-sm ${directionClass(at15().xp, 50)}`}
                                            >
                                                {signed(at15().xp, 0)} XP à 15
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
