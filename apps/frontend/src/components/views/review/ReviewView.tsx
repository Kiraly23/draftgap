import {
    For,
    Show,
    createEffect,
    createMemo,
    createResource,
    createSignal,
    on,
    onCleanup,
} from "solid-js";
import {
    GameReview,
    buildGameReview,
    keyMoments,
} from "@draftgap/core/src/review/game-review";
import {
    LcuGame,
    MIN_GAME_SECONDS,
    RIFT_QUEUES,
} from "@draftgap/core/src/focus/lcu-games";
import {
    getCurrentSummoner,
    getMatch,
    getMatchHistory,
    getMatchTimeline,
} from "../../../api/lcu-api";
import { convertFileSrc } from "@tauri-apps/api/core";
import { useDuo } from "../../../contexts/DuoContext";
import { useUser } from "../../../contexts/UserContext";
import { useMedia } from "../../../hooks/useMedia";
import { recordedGames } from "../../../utils/obs";
import { cn } from "../../../utils/style";
import { logError } from "../../../utils/log";
import { LoadingIcon } from "../../icons/LoadingIcon";
import { useChampionName } from "../focus/FocusGameSection";
import { Icon } from "../duo/parts";
import { useRecording } from "../duo/GameClip";
import { ReviewTimeline } from "./ReviewTimeline";
import { ReviewMinimap } from "./ReviewMinimap";
import { flagText } from "./reviewText";
import {
    addReviewNote,
    clock,
    removeReviewNote,
    reviewGameId,
    reviewNotes,
    setReviewGameId,
} from "./reviewState";

/** Seconds of the video shown before a moment, to see it coming. */
const LEAD_SECONDS = 5;

/** A review given by hand, for checking the view without the client. */
const [fakeReview, setFakeReview] = createSignal<GameReview>();

const meOf = (game: LcuGame) => game.participants?.[0];

/** Your recent games on the Rift, from the client, with their review. */
export default function ReviewView() {
    const { isDesktop } = useMedia();
    const name = useChampionName();
    const duo = useDuo();
    ((window as any).DRAFTGAP_DEBUG ??= {}).review = { show: setFakeReview };

    const [history] = createResource(
        () => (isDesktop ? true : undefined),
        async () => {
            try {
                const games =
                    (await getMatchHistory(0, 19))?.games?.games ?? [];
                return games.filter(
                    (g) =>
                        RIFT_QUEUES.has(g.queueId ?? 0) &&
                        (g.gameDuration ?? 0) >= MIN_GAME_SECONDS,
                );
            } catch (e) {
                logError("review-history", e);
                return [];
            }
        },
    );

    const selected = () =>
        reviewGameId() ?? history()?.[0]?.gameId ?? undefined;

    const [review] = createResource(
        () => (isDesktop && !fakeReview() ? selected() : undefined),
        async (gameId) => {
            try {
                const [summoner, game, timeline] = await Promise.all([
                    getCurrentSummoner(),
                    getMatch(gameId),
                    getMatchTimeline(gameId).catch(() => null),
                ]);
                if (!summoner || !game) return undefined;
                return buildGameReview(
                    game,
                    timeline ?? undefined,
                    summoner.puuid,
                    duo.setup()?.partner.puuid,
                );
            } catch (e) {
                logError("review", e);
                return undefined;
            }
        },
    );
    const shown = () => fakeReview() ?? review();

    const duoGameIds = createMemo(
        () => new Set(duo.allGames().map((g) => g.gameId)),
    );

    return (
        <div class="flex flex-col gap-4 lg:flex-row">
            <Show when={!fakeReview()}>
                <aside class="flex shrink-0 flex-col gap-1.5 lg:w-60">
                    <h2 class="font-header text-[15px] font-semibold">
                        Tes dernières parties
                    </h2>
                    <Show
                        when={isDesktop}
                        fallback={
                            <p class="text-[13px] text-neutral-400">
                                La Review lit tes parties dans le client League
                                : ouvre l'app sur ton PC.
                            </p>
                        }
                    >
                        <Show
                            when={!history.loading}
                            fallback={
                                <LoadingIcon class="h-5 w-5 animate-spin" />
                            }
                        >
                            <Show
                                when={history()?.length}
                                fallback={
                                    <p class="text-[13px] text-neutral-400">
                                        Aucune partie sur la Faille : le client
                                        doit être ouvert.
                                    </p>
                                }
                            >
                                <For each={history()}>
                                    {(g) => {
                                        const p = () => meOf(g);
                                        const win = () => !!p()?.stats?.win;
                                        return (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setReviewGameId(g.gameId)
                                                }
                                                class={cn(
                                                    "flex items-center gap-2 rounded-md border-l-4 bg-black/30 px-2 py-1.5 text-left transition hover:bg-white/5",
                                                    win()
                                                        ? "border-green-500"
                                                        : "border-red-500",
                                                    selected() === g.gameId &&
                                                        "bg-white/10",
                                                )}
                                            >
                                                <Icon
                                                    championKey={String(
                                                        p()?.championId ?? "",
                                                    )}
                                                    size={32}
                                                    class="rounded-md"
                                                />
                                                <span class="flex min-w-0 flex-col text-[12px]">
                                                    <span class="tabular-nums">
                                                        {p()?.stats?.kills ?? 0}{" "}
                                                        /{" "}
                                                        {p()?.stats?.deaths ??
                                                            0}{" "}
                                                        /{" "}
                                                        {p()?.stats?.assists ??
                                                            0}
                                                    </span>
                                                    <span class="text-neutral-400">
                                                        {new Date(
                                                            g.gameCreation ?? 0,
                                                        ).toLocaleString(
                                                            "fr-FR",
                                                            {
                                                                day: "numeric",
                                                                month: "short",
                                                                hour: "2-digit",
                                                                minute: "2-digit",
                                                            },
                                                        )}
                                                    </span>
                                                </span>
                                                <span class="ml-auto flex flex-col items-end gap-0.5 text-[10px]">
                                                    <Show
                                                        when={
                                                            recordedGames()[
                                                                g.gameId ?? 0
                                                            ]
                                                        }
                                                    >
                                                        <span class="rounded bg-sky-500/20 px-1 text-sky-200">
                                                            vidéo
                                                        </span>
                                                    </Show>
                                                    <Show
                                                        when={duoGameIds().has(
                                                            g.gameId ?? 0,
                                                        )}
                                                    >
                                                        <span class="rounded bg-blue-400/20 px-1 text-blue-200">
                                                            duo
                                                        </span>
                                                    </Show>
                                                </span>
                                            </button>
                                        );
                                    }}
                                </For>
                            </Show>
                        </Show>
                    </Show>
                </aside>
            </Show>

            <main class="min-w-0 flex-1">
                <Show
                    when={shown()}
                    fallback={
                        <Show
                            when={review.loading}
                            fallback={
                                <p class="text-[13px] text-neutral-400">
                                    {isDesktop
                                        ? "Choisis une partie. Il faut le client League ouvert pour la lire."
                                        : "La Review se fait depuis l'app sur ton PC."}
                                </p>
                            }
                        >
                            <LoadingIcon class="h-6 w-6 animate-spin" />
                        </Show>
                    }
                >
                    {(r) => <ReviewPanel review={r()} name={name} />}
                </Show>
            </main>
        </div>
    );
}

function ReviewPanel(props: {
    review: GameReview;
    name: (key: string) => string;
}) {
    const r = () => props.review;
    const { config, setConfig } = useUser();
    const recording = useRecording(
        () => config.videoFolder,
        () => ({
            gameId: r().gameId,
            playedAt: r().playedAt,
            duration: r().duration,
        }),
        true,
    );

    let video: HTMLVideoElement | undefined;
    const [now, setNow] = createSignal(0);
    const [videoLength, setVideoLength] = createSignal<number>();
    const tail = () => config.videoTailSeconds ?? 0;
    /** Video time of the game's start; undefined without a whole-game video. */
    const offset = () => {
        const length = videoLength();
        if (length === undefined || length < r().duration) return undefined;
        return length - r().duration - tail();
    };

    // A new game starts from its beginning
    createEffect(
        on(
            () => r().gameId,
            () => {
                setNow(0);
                setVideoLength(undefined);
            },
        ),
    );

    function seek(at: number, lead = true) {
        const target = Math.max(0, Math.min(r().duration, at));
        setNow(target);
        const o = offset();
        if (video && o !== undefined) {
            video.currentTime = Math.max(
                0,
                target + o - (lead ? LEAD_SECONDS : 0),
            );
            void video.play().catch(() => undefined);
        }
    }

    const moments = createMemo(() => keyMoments(r()));
    const step = (direction: 1 | -1) => {
        // A little slack so "next" leaves the moment just jumped to
        const current = now() + (direction === 1 ? LEAD_SECONDS + 1 : -1);
        const list = moments();
        const target =
            direction === 1
                ? list.find((t) => t > current)
                : [...list].reverse().find((t) => t < current - LEAD_SECONDS);
        if (target !== undefined) seek(target);
    };

    // The app draws its views twice, for wide and narrow screens, and hides
    // one: only the one on screen answers the keys
    let root: HTMLDivElement | undefined;
    const onKey = (e: KeyboardEvent) => {
        if (!root?.offsetParent) return;
        if ((e.target as HTMLElement)?.tagName === "INPUT") return;
        if (e.key === "n") step(1);
        if (e.key === "p") step(-1);
    };
    window.addEventListener("keydown", onKey);
    onCleanup(() => window.removeEventListener("keydown", onKey));

    const [draft, setDraft] = createSignal("");
    const notes = () => reviewNotes(r().gameId);
    const me = () => r().players.find((p) => p.id === r().me.id) ?? r().me;

    return (
        <div ref={root} class="flex flex-col gap-3">
            <header class="flex flex-wrap items-center gap-3">
                <Icon
                    championKey={me().championKey}
                    size={36}
                    class="rounded-md"
                />
                <div class="flex flex-col">
                    <span
                        class={cn(
                            "font-header text-[15px] font-semibold",
                            r().win ? "text-green-400" : "text-red-400",
                        )}
                    >
                        {r().win ? "Victoire" : "Défaite"} ·{" "}
                        {props.name(me().championKey)}
                    </span>
                    <span class="text-[12px] text-neutral-400">
                        {Math.round(r().duration / 60)} min
                        {r().partner
                            ? ` · avec ${r().partner!.name ?? "ton duo"}`
                            : ""}
                    </span>
                </div>
                <div class="ml-auto flex items-center gap-2 text-[12px]">
                    <button
                        type="button"
                        class="rounded-md border border-neutral-700 px-2 py-1 hover:bg-white/5"
                        onClick={() => step(-1)}
                        title="Raccourci : P"
                    >
                        ◀ Moment précédent
                    </button>
                    <span class="tabular-nums text-neutral-300">
                        {clock(now())}
                    </span>
                    <button
                        type="button"
                        class="rounded-md border border-neutral-700 px-2 py-1 hover:bg-white/5"
                        onClick={() => step(1)}
                        title="Raccourci : N"
                    >
                        Moment suivant ▶
                    </button>
                </div>
            </header>

            <div class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_16rem]">
                <Show
                    when={recording()}
                    fallback={
                        <div class="flex aspect-video items-center justify-center rounded-lg border border-dashed border-neutral-700 p-4 text-center text-[13px] text-neutral-400">
                            {recording.loading
                                ? "Recherche de la vidéo…"
                                : "Pas de vidéo trouvée pour cette partie. La frise, la carte et la liste marchent quand même : clique pour te déplacer dans la partie."}
                        </div>
                    }
                >
                    {(file) => (
                        <div class="flex flex-col gap-1">
                            <video
                                ref={video}
                                class="w-full rounded-lg bg-black"
                                src={convertFileSrc(file().path)}
                                controls
                                preload="metadata"
                                onLoadedMetadata={(e) =>
                                    setVideoLength(e.currentTarget.duration)
                                }
                                onTimeUpdate={(e) => {
                                    const o = offset();
                                    if (o === undefined) return;
                                    setNow(
                                        Math.max(
                                            0,
                                            Math.min(
                                                r().duration,
                                                e.currentTarget.currentTime - o,
                                            ),
                                        ),
                                    );
                                }}
                            />
                            <div class="flex flex-wrap items-center gap-2 text-[11px] text-neutral-500">
                                <Show
                                    when={offset() !== undefined}
                                    fallback={
                                        <span>
                                            La vidéo est plus courte que la
                                            partie : elle n'est pas calée sur la
                                            frise.
                                        </span>
                                    }
                                >
                                    <span>Le calage tombe à côté ?</span>
                                    <button
                                        class="rounded border border-neutral-700 px-1.5 hover:text-neutral-200"
                                        onClick={() => {
                                            setConfig({
                                                videoTailSeconds: tail() + 5,
                                            });
                                            seek(now(), false);
                                        }}
                                    >
                                        −5 s
                                    </button>
                                    <button
                                        class="rounded border border-neutral-700 px-1.5 hover:text-neutral-200"
                                        onClick={() => {
                                            setConfig({
                                                videoTailSeconds: tail() - 5,
                                            });
                                            seek(now(), false);
                                        }}
                                    >
                                        +5 s
                                    </button>
                                    <span>réglé pour toutes les parties</span>
                                </Show>
                            </div>
                        </div>
                    )}
                </Show>
                <ReviewMinimap review={r()} now={now()} />
            </div>

            <ReviewTimeline
                review={r()}
                now={now()}
                notes={notes()}
                name={props.name}
                onSeek={seek}
            />

            <div class="grid gap-3 lg:grid-cols-2">
                <section class="flex flex-col gap-1.5 rounded-lg bg-black/30 p-3">
                    <h3 class="font-header text-[14px] font-semibold">
                        À revoir
                    </h3>
                    <Show
                        when={r().flags.length}
                        fallback={
                            <p class="text-[13px] text-neutral-400">
                                Rien de marquant : ni mort sans échange, ni
                                objectif perdu après vos morts, ni combat perdu
                                avec toi dedans.
                            </p>
                        }
                    >
                        <For each={r().flags}>
                            {(f) => (
                                <button
                                    type="button"
                                    onClick={() => seek(f.at)}
                                    class="flex items-start gap-2 rounded-md px-2 py-1 text-left text-[13px] hover:bg-white/5"
                                >
                                    <span
                                        class={cn(
                                            "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                                            f.severity === 3
                                                ? "bg-red-400"
                                                : "bg-amber-400",
                                        )}
                                    />
                                    <span class="tabular-nums text-neutral-400">
                                        {clock(f.at)}
                                    </span>
                                    <span>{flagText(f)}</span>
                                </button>
                            )}
                        </For>
                    </Show>
                    <p class="text-[11px] text-neutral-500">
                        Ces moments sont repérés dans la chronologie de Riot :
                        ils disent où regarder, pas ce qu'il fallait faire.
                    </p>
                </section>

                <section class="flex flex-col gap-1.5 rounded-lg bg-black/30 p-3">
                    <h3 class="font-header text-[14px] font-semibold">Notes</h3>
                    <form
                        class="flex gap-2"
                        onSubmit={(e) => {
                            e.preventDefault();
                            addReviewNote(r().gameId, {
                                at: now(),
                                text: draft(),
                            });
                            setDraft("");
                        }}
                    >
                        <input
                            type="text"
                            aria-label="Note à ce moment"
                            placeholder={`À ${clock(now())} : ce que tu retiens…`}
                            value={draft()}
                            onInput={(e) => setDraft(e.currentTarget.value)}
                            class="min-w-0 flex-1 rounded-md border border-neutral-800 bg-black/40 px-2 py-1 text-[13px] placeholder:text-neutral-500 focus:border-neutral-500 focus:outline-none"
                        />
                        <button
                            type="submit"
                            class="rounded-md border border-neutral-700 px-2 text-[12px] hover:bg-white/5"
                        >
                            Noter
                        </button>
                    </form>
                    <For each={notes()}>
                        {(n, i) => (
                            <div class="flex items-start gap-2 text-[13px]">
                                <button
                                    type="button"
                                    class="tabular-nums text-amber-300 hover:underline"
                                    onClick={() => seek(n.at, false)}
                                >
                                    {clock(n.at)}
                                </button>
                                <span class="flex-1">{n.text}</span>
                                <button
                                    type="button"
                                    aria-label="Supprimer la note"
                                    class="text-neutral-500 hover:text-neutral-200"
                                    onClick={() =>
                                        removeReviewNote(r().gameId, i())
                                    }
                                >
                                    ✕
                                </button>
                            </div>
                        )}
                    </For>
                </section>
            </div>
        </div>
    );
}
