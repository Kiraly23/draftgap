import {
    For,
    JSX,
    Show,
    createEffect,
    createMemo,
    createResource,
    createSignal,
    on,
    onCleanup,
} from "solid-js";
import {
    DUO_SECONDS,
    DeathRead,
    GameReview,
    buildGameReview,
    keyMoments,
} from "@draftgap/core/src/review/game-review";
import {
    LcuGame,
    MIN_GAME_SECONDS,
    RIFT_QUEUES,
    awaitsTimeline,
} from "@draftgap/core/src/focus/lcu-games";
import {
    getCurrentSummoner,
    getMatch,
    getMatchHistory,
    getMatchTimeline,
} from "../../../api/lcu-api";
import { convertFileSrc } from "@tauri-apps/api/core";
import { useDuo } from "../../../contexts/DuoContext";
import { useLolClient } from "../../../contexts/LolClientContext";
import { useUser } from "../../../contexts/UserContext";
import { useMedia } from "../../../hooks/useMedia";
import { recordedGames } from "../../../utils/obs";
import { cn } from "../../../utils/style";
import { isTyping } from "../../../utils/keys";
import { logError } from "../../../utils/log";
import { LoadingIcon } from "../../icons/LoadingIcon";
import { useChampionName } from "../focus/FocusGameSection";
import { Icon } from "../duo/parts";
import { useRecording } from "../duo/GameClip";
import { ReviewTimeline } from "./ReviewTimeline";
import { ReviewMinimap } from "./ReviewMinimap";
import {
    DeathStrip,
    MinimapLoupe,
    createSight,
    createSnapshotter,
    sightText,
} from "./VideoMinimap";
import { DeathText, deathText, momentsOf } from "./reviewText";
import { ME_COLOR, PARTNER_COLOR } from "../duo/format";
import {
    addReviewNote,
    clock,
    followReviewAccount,
    minimapSize,
    removeReviewNote,
    setMinimapSize,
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
    const { currentSummoner, playedGame, awaitGame } = useLolClient();
    ((window as any).DRAFTGAP_DEBUG ??= {}).review = { show: setFakeReview };

    // Another account, or the client opened after this page: read again
    const account = createMemo(() => currentSummoner.puuid);
    const partner = createMemo(() => duo.setup()?.partner.puuid);
    createEffect(() => followReviewAccount(account()));

    const [historyRead] = createResource(
        () =>
            isDesktop
                ? { source: `account:${account()}`, played: playedGame() }
                : undefined,
        async ({ source }) => {
            try {
                const games =
                    (await getMatchHistory(0, 19))?.games?.games ?? [];
                return {
                    source,
                    games: games.filter(
                        (g) =>
                            RIFT_QUEUES.has(g.queueId ?? 0) &&
                            (g.gameDuration ?? 0) >= MIN_GAME_SECONDS,
                    ),
                };
            } catch (e) {
                logError("review-history", e);
                return { source, games: [] };
            }
        },
    );
    // While another account's games load, the last account's are still there
    const history = () => {
        const read = historyRead();
        return read?.source === `account:${account()}` ? read.games : undefined;
    };

    const selected = () =>
        reviewGameId() ?? history()?.[0]?.gameId ?? undefined;

    const [review] = createResource(
        () => {
            const gameId = selected();
            return isDesktop && !fakeReview() && gameId !== undefined
                ? {
                      gameId,
                      account: account(),
                      partner: partner(),
                      // Read before its timeline came: read again
                      complete: playedGame() === gameId,
                  }
                : undefined;
        },
        async ({ gameId, partner }) => {
            try {
                const [summoner, game, timeline] = await Promise.all([
                    getCurrentSummoner(),
                    getMatch(gameId),
                    getMatchTimeline(gameId).catch(() => null),
                ]);
                if (!summoner || !game) return undefined;
                if (awaitsTimeline(game, timeline)) awaitGame(gameId);
                return buildGameReview(
                    game,
                    timeline ?? undefined,
                    summoner.puuid,
                    partner,
                );
            } catch (e) {
                logError("review", e);
                return undefined;
            }
        },
    );
    // While the next game loads, the last one's review is still there: a note
    // written then would go to the wrong game
    const shown = () => {
        const read = review();
        return (
            fakeReview() ?? (read?.gameId === selected() ? read : undefined)
        );
    };

    const duoGameIds = createMemo(
        () => new Set(duo.allGames().map((g) => g.gameId)),
    );

    return (
        <div class="mx-auto flex w-full max-w-[1400px] flex-col gap-4">
            <Show
                when={isDesktop || fakeReview()}
                fallback={
                    <p class="text-ink-2">
                        La Review lit tes parties dans le client League : ouvre
                        l'app sur ton PC.
                    </p>
                }
            >
                {/* The games, as a strip of champions */}
                <Show when={!fakeReview()}>
                    <Show
                        when={!historyRead.loading || history()}
                        fallback={<LoadingIcon class="h-5 w-5 animate-spin" />}
                    >
                        <Show
                            when={history()?.length}
                            fallback={
                                <p class="text-ink-2">
                                    Aucune partie sur la Faille : le client
                                    League doit être ouvert.
                                </p>
                            }
                        >
                            <nav
                                aria-label="Tes dernières parties"
                                class="flex gap-1.5 overflow-x-auto pb-1"
                            >
                                <For each={history()}>
                                    {(g) => (
                                        <GameChip
                                            game={g}
                                            selected={selected() === g.gameId}
                                            duo={duoGameIds().has(
                                                g.gameId ?? 0,
                                            )}
                                            name={name}
                                        />
                                    )}
                                </For>
                            </nav>
                        </Show>
                    </Show>
                </Show>

                <Show
                    when={shown()}
                    fallback={
                        <Show when={review.loading}>
                            <LoadingIcon class="h-6 w-6 animate-spin" />
                        </Show>
                    }
                >
                    {(r) => <ReviewPanel review={r()} name={name} />}
                </Show>
            </Show>
        </div>
    );
}

function GameChip(props: {
    game: LcuGame;
    selected: boolean;
    duo: boolean;
    name: (key: string) => string;
}) {
    const p = () => meOf(props.game);
    const key = () => String(p()?.championId ?? "");
    const win = () => !!p()?.stats?.win;
    const when = () =>
        new Date(props.game.gameCreation ?? 0).toLocaleString("fr-FR", {
            weekday: "short",
            hour: "2-digit",
            minute: "2-digit",
        });
    return (
        <button
            type="button"
            onClick={() => setReviewGameId(props.game.gameId)}
            aria-pressed={props.selected}
            title={`${props.name(key())} · ${win() ? "victoire" : "défaite"} · ${p()?.stats?.kills ?? 0}/${p()?.stats?.deaths ?? 0}/${p()?.stats?.assists ?? 0} · ${when()}${props.duo ? " · en duo" : ""}${recordedGames()[props.game.gameId ?? 0] ? " · vidéo" : ""}`}
            class={cn(
                "relative shrink-0 rounded-md p-0.5 transition",
                props.selected
                    ? "bg-raised ring-1 ring-ink-3"
                    : "opacity-60 hover:opacity-100",
            )}
        >
            <Icon championKey={key()} size={36} class="rounded" />
            <span
                class={cn(
                    "absolute inset-x-1 bottom-0 h-0.5 rounded-full",
                    win() ? "bg-positive" : "bg-negative",
                )}
            />
            <Show when={props.duo}>
                <span class="absolute right-0 top-0 h-1.5 w-1.5 rounded-full bg-[#60a5fa]" />
            </Show>
        </button>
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
    const [videoEl, setVideoEl] = createSignal<HTMLVideoElement>();
    const snap = createSnapshotter(() => {
        const file = recording();
        return file ? convertFileSrc(file.path) : undefined;
    });
    const [now, setNow] = createSignal(0);
    const [videoLength, setVideoLength] = createSignal<number>();
    const [showMap, setShowMap] = createSignal(true);
    const [calibrating, setCalibrating] = createSignal(false);
    const [tab, setTab] = createSignal<"moments" | "deaths" | "notes">(
        "moments",
    );
    /** The moments already jumped to, so the list shows what is left. */
    const [seen, setSeen] = createSignal<ReadonlySet<number>>(new Set());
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
                setSeen(new Set<number>());
                setDraft("");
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
        if (target === undefined) return;
        if (flags().some((m) => m.at === target)) {
            setSeen(new Set([...seen(), target]));
        }
        seek(target);
    };

    // The app draws its views twice, for wide and narrow screens, and hides
    // one: only the one on screen answers the keys
    let root: HTMLDivElement | undefined;
    const onKey = (e: KeyboardEvent) => {
        if (!root?.offsetParent) return;
        if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === "n") step(1);
        if (e.key === "p") step(-1);
    };
    window.addEventListener("keydown", onKey);
    onCleanup(() => window.removeEventListener("keydown", onKey));

    const [draft, setDraft] = createSignal("");
    const notes = () => reviewNotes(r().gameId);
    const flags = createMemo(() => momentsOf(r().flags));
    const me = () => r().players.find((p) => p.id === r().me.id) ?? r().me;

    const nudge = (seconds: number) => {
        setConfig({ videoTailSeconds: tail() + seconds });
        seek(now(), false);
    };

    const watch = (at: number) => {
        setSeen(new Set([...seen(), at]));
        seek(at);
    };
    /** The moment the video is in, from a little before it to just after. */
    const current = () =>
        flags().find((m) => now() >= m.at - LEAD_SECONDS && now() <= m.at + 20)
            ?.at;

    const tally = createMemo(() => {
        const mine = r().events.filter((e) => e.mine !== undefined);
        const count = (kind: string) =>
            mine.filter((e) => e.mine === kind).length;
        return {
            kills: count("kill"),
            deaths: count("death"),
            assists: count("assist"),
            untraded: r().flags.filter((f) => f.kind === "untraded-death")
                .length,
        };
    });
    const unseen = () => flags().filter((m) => !seen().has(m.at)).length;
    const explained = (d: DeathRead) => deathText(d, r(), props.name);
    const sight = createSight(
        () => r().deaths,
        () => recording()?.path,
        offset,
    );
    /** What the minimap showed before a death, or that it is being read. */
    const sightOf = (d: DeathRead) => {
        if (!recording() || offset() === undefined || !d.spot) return undefined;
        if (sight.loading) return "Mini-carte : lecture en cours…";
        const text = sightText(sight()?.get(d), d.who);
        return text && `Mini-carte : ${text}`;
    };
    /** Your deaths, or your duo's, that make a moment of the list. */
    const deathsAt = (from: number, to: number) =>
        r().deaths.filter((d) => d.at >= from && d.at <= to + DUO_SECONDS);
    const goldNow = () => r().goldDiff[Math.round(now() / 60)] ?? 0;

    return (
        <div ref={root} class="flex flex-col gap-4">
            <header class="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span
                    class={cn(
                        "font-header text-[17px] font-semibold",
                        r().win ? "text-positive" : "text-negative",
                    )}
                >
                    {r().win ? "Victoire" : "Défaite"}
                </span>
                <span class="text-ink-2">
                    {props.name(me().championKey)} ·{" "}
                    {Math.round(r().duration / 60)} min
                    {r().partner
                        ? ` · avec ${r().partner!.name ?? "ton duo"}`
                        : ""}
                </span>
                <span class="flex items-center gap-3 text-ink-2">
                    <span class="tabular-nums text-ink">
                        {tally().kills} / {tally().deaths} / {tally().assists}
                    </span>
                    <Show when={tally().untraded}>
                        <span>
                            dont{" "}
                            <span class="text-negative">
                                {tally().untraded} mort
                                {tally().untraded > 1 ? "s" : ""} sans échange
                            </span>
                        </span>
                    </Show>
                    <Show when={r().duoDeaths.length}>
                        <span class="text-ink-3">
                            ·{" "}
                            <span class="text-negative">
                                {r().duoDeaths.length} mort
                                {r().duoDeaths.length > 1 ? "s" : ""} à deux
                            </span>
                        </span>
                    </Show>
                </span>
            </header>

            <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
                {/* Left: what happened, the video over the whole game */}
                <div class="flex min-w-0 flex-col gap-3">
                    <div class="relative overflow-hidden rounded-lg bg-black">
                        <Show
                            when={recording()}
                            fallback={
                                <div class="flex items-center gap-4 bg-surface p-4">
                                    <ReviewMinimap
                                        review={r()}
                                        now={now()}
                                        class="w-56 shrink-0"
                                    />
                                    <p class="text-ink-2">
                                        {recording.loading
                                            ? "Recherche de la vidéo…"
                                            : "Pas de vidéo pour cette partie. La frise et la carte marchent quand même."}
                                    </p>
                                </div>
                            }
                        >
                            {(file) => (
                                <>
                                    <video
                                        ref={(el) => {
                                            video = el;
                                            setVideoEl(el);
                                        }}
                                        class="block w-full"
                                        src={convertFileSrc(file().path)}
                                        controls
                                        preload="metadata"
                                        onLoadedMetadata={(e) =>
                                            setVideoLength(
                                                e.currentTarget.duration,
                                            )
                                        }
                                        onTimeUpdate={(e) => {
                                            const o = offset();
                                            if (o === undefined) return;
                                            setNow(
                                                Math.max(
                                                    0,
                                                    Math.min(
                                                        r().duration,
                                                        e.currentTarget
                                                            .currentTime - o,
                                                    ),
                                                ),
                                            );
                                        }}
                                    />
                                    <div class="absolute right-2 top-2 flex flex-col items-end gap-1">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setShowMap(!showMap())
                                            }
                                            class="rounded bg-black/60 px-1.5 py-0.5 text-[11px] text-ink-2 hover:text-ink"
                                        >
                                            {showMap()
                                                ? "Masquer la carte agrandie"
                                                : "Carte agrandie"}
                                        </button>
                                        <Show when={showMap()}>
                                            <MinimapLoupe
                                                video={videoEl()}
                                                class="w-[min(18rem,40%)] shadow-lg ring-1 ring-black/60"
                                            />
                                        </Show>
                                    </div>
                                </>
                            )}
                        </Show>
                    </div>

                    <div class="flex items-center gap-2 text-[12px]">
                        <IconButton
                            label="Moment précédent (P)"
                            onClick={() => step(-1)}
                        >
                            ‹
                        </IconButton>
                        <span class="w-11 text-center tabular-nums text-ink">
                            {clock(now())}
                        </span>
                        <IconButton
                            label="Moment suivant (N)"
                            onClick={() => step(1)}
                        >
                            ›
                        </IconButton>
                        <span class="text-ink-3">
                            Or de l'équipe :{" "}
                            <span
                                class={cn(
                                    "tabular-nums",
                                    goldNow() >= 0
                                        ? "text-positive"
                                        : "text-negative",
                                )}
                            >
                                {goldNow() >= 0 ? "+" : "−"}
                                {Math.abs(goldNow()).toLocaleString("fr-FR")}
                            </span>
                        </span>
                        <Show when={recording()}>
                            <span class="ml-auto flex items-center gap-2 text-[11px] text-ink-3">
                                <Show
                                    when={offset() !== undefined}
                                    fallback={
                                        <span>
                                            Vidéo plus courte que la partie :
                                            pas calée sur la frise.
                                        </span>
                                    }
                                >
                                    <Show when={calibrating()}>
                                        <button
                                            class="rounded border border-line px-1.5 hover:text-ink"
                                            onClick={() => nudge(5)}
                                        >
                                            −5 s
                                        </button>
                                        <button
                                            class="rounded border border-line px-1.5 hover:text-ink"
                                            onClick={() => nudge(-5)}
                                        >
                                            +5 s
                                        </button>
                                        <span class="ml-2">Carte :</span>
                                        <button
                                            class="rounded border border-line px-1.5 hover:text-ink"
                                            aria-label="Cadre de la carte plus petit"
                                            onClick={() =>
                                                setMinimapSize(
                                                    minimapSize() - 0.01,
                                                )
                                            }
                                        >
                                            −
                                        </button>
                                        <button
                                            class="rounded border border-line px-1.5 hover:text-ink"
                                            aria-label="Cadre de la carte plus grand"
                                            onClick={() =>
                                                setMinimapSize(
                                                    minimapSize() + 0.01,
                                                )
                                            }
                                        >
                                            +
                                        </button>
                                    </Show>
                                    <button
                                        type="button"
                                        class="hover:text-ink-2"
                                        onClick={() =>
                                            setCalibrating(!calibrating())
                                        }
                                    >
                                        {calibrating()
                                            ? "OK"
                                            : "Vidéo décalée ?"}
                                    </button>
                                </Show>
                            </span>
                        </Show>
                    </div>

                    <ReviewTimeline
                        review={r()}
                        now={now()}
                        notes={notes()}
                        name={props.name}
                        onSeek={seek}
                    />
                </div>

                {/* Right: what to look at, beside the video */}
                <section class="flex min-h-0 flex-col gap-2 rounded-lg bg-surface p-3 xl:max-h-[calc(100vh-220px)]">
                    <div class="flex gap-4 border-b border-line text-[13px]">
                        <Tab
                            active={tab() === "moments"}
                            onClick={() => setTab("moments")}
                        >
                            À revoir
                            <span class="text-ink-3">{unseen() || "✓"}</span>
                        </Tab>
                        <Tab
                            active={tab() === "deaths"}
                            onClick={() => setTab("deaths")}
                        >
                            Morts
                            <span class="text-ink-3">{r().deaths.length}</span>
                        </Tab>
                        <Tab
                            active={tab() === "notes"}
                            onClick={() => setTab("notes")}
                        >
                            Notes
                            <span class="text-ink-3">{notes().length}</span>
                        </Tab>
                    </div>

                    <Show when={tab() === "moments"}>
                        <Show
                            when={flags().length}
                            fallback={
                                <p class="py-1 text-ink-2">
                                    Rien de marquant dans cette partie.
                                </p>
                            }
                        >
                            <ul class="-mx-1 flex flex-col gap-0.5 overflow-y-auto">
                                <For each={flags()}>
                                    {(m) => (
                                        <li>
                                            <button
                                                type="button"
                                                onClick={() => watch(m.at)}
                                                aria-current={
                                                    current() === m.at
                                                        ? "true"
                                                        : undefined
                                                }
                                                class={cn(
                                                    "flex w-full items-start gap-2.5 rounded-md px-2 py-2 text-left transition hover:bg-raised",
                                                    current() === m.at &&
                                                        "bg-raised ring-1 ring-line",
                                                    seen().has(m.at) &&
                                                        current() !== m.at &&
                                                        "opacity-50",
                                                )}
                                            >
                                                <span
                                                    class={cn(
                                                        "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                                                        m.severity === 3
                                                            ? "bg-negative"
                                                            : m.severity === 2
                                                              ? "bg-amber-400"
                                                              : "bg-sky-400",
                                                    )}
                                                />
                                                <span class="w-10 shrink-0 tabular-nums text-ink-2">
                                                    {clock(m.at)}
                                                </span>
                                                <span class="flex flex-1 flex-col gap-1">
                                                    <span class="leading-snug">
                                                        {m.text}
                                                    </span>
                                                    <For
                                                        each={deathsAt(
                                                            m.at,
                                                            m.end,
                                                        )}
                                                    >
                                                        {(d) => (
                                                            <DeathLine
                                                                who={d.who}
                                                                text={explained(
                                                                    d,
                                                                )}
                                                                sight={sightOf(
                                                                    d,
                                                                )}
                                                                compact
                                                            />
                                                        )}
                                                    </For>
                                                </span>
                                                <Show when={seen().has(m.at)}>
                                                    <span
                                                        class="text-ink-3"
                                                        aria-label="Déjà vu"
                                                    >
                                                        ✓
                                                    </span>
                                                </Show>
                                            </button>
                                        </li>
                                    )}
                                </For>
                            </ul>
                            <p class="mt-auto pt-1 text-[11px] text-ink-3">
                                Les plus graves d'abord. N et P passent d'un
                                moment à l'autre.
                            </p>
                        </Show>
                    </Show>

                    <Show when={tab() === "deaths"}>
                        <Show
                            when={r().deaths.length}
                            fallback={
                                <p class="py-1 text-ink-2">
                                    Aucune mort dans cette partie.
                                </p>
                            }
                        >
                            <ul class="-mx-1 flex flex-col gap-0.5 overflow-y-auto">
                                <For each={r().deaths}>
                                    {(d) => (
                                        <li
                                            class={cn(
                                                "rounded-md px-2 py-2 transition hover:bg-raised",
                                                now() >= d.at - LEAD_SECONDS &&
                                                    now() <= d.at + 10 &&
                                                    "bg-raised ring-1 ring-line",
                                            )}
                                        >
                                            <button
                                                type="button"
                                                onClick={() => seek(d.at)}
                                                class="flex w-full items-start gap-2.5 text-left"
                                            >
                                                <span class="w-10 shrink-0 tabular-nums text-ink-2">
                                                    {clock(d.at)}
                                                </span>
                                                <DeathLine
                                                    who={d.who}
                                                    text={explained(d)}
                                                    sight={sightOf(d)}
                                                />
                                            </button>
                                            <Show when={offset() !== undefined}>
                                                <div class="pl-[50px]">
                                                    <DeathStrip
                                                        at={d.at}
                                                        offset={offset()!}
                                                        snap={snap}
                                                        onSeek={(at) =>
                                                            seek(at, false)
                                                        }
                                                    />
                                                </div>
                                            </Show>
                                        </li>
                                    )}
                                </For>
                            </ul>
                            <p class="mt-auto pt-1 text-[11px] text-ink-3">
                                {recording()
                                    ? "Sous chaque mort, la mini-carte de ta vidéo 15 s et 5 s avant : regarde où était leur jungler, et s'il était visible."
                                    : "Lu dans la chronologie Riot : les positions n'y sont relevées qu'une fois par minute, la vision n'y est pas."}
                            </p>
                        </Show>
                    </Show>

                    <Show when={tab() === "notes"}>
                        <form
                            class="flex gap-2"
                            onSubmit={(e) => {
                                e.preventDefault();
                                if (!draft().trim()) return;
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
                                placeholder={`Note à ${clock(now())}…`}
                                value={draft()}
                                onInput={(e) => setDraft(e.currentTarget.value)}
                                class="min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1.5 placeholder:text-ink-3 focus:border-ink-3 focus:outline-none"
                            />
                        </form>
                        <Show
                            when={notes().length}
                            fallback={
                                <p class="text-[12px] text-ink-3">
                                    Mets la vidéo sur un moment et écris ce que
                                    tu retiens : la note se place sur la frise.
                                </p>
                            }
                        >
                            <ul class="flex flex-col overflow-y-auto">
                                <For each={notes()}>
                                    {(n, i) => (
                                        <li class="group flex items-start gap-2.5 px-1 py-1.5">
                                            <button
                                                type="button"
                                                class="w-10 shrink-0 text-left tabular-nums text-amber-300 hover:underline"
                                                onClick={() =>
                                                    seek(n.at, false)
                                                }
                                            >
                                                {clock(n.at)}
                                            </button>
                                            <span class="flex-1 leading-snug">
                                                {n.text}
                                            </span>
                                            <button
                                                type="button"
                                                aria-label="Supprimer la note"
                                                class="text-ink-3 opacity-0 transition hover:text-ink group-hover:opacity-100 focus:opacity-100"
                                                onClick={() =>
                                                    removeReviewNote(
                                                        r().gameId,
                                                        i(),
                                                    )
                                                }
                                            >
                                                ✕
                                            </button>
                                        </li>
                                    )}
                                </For>
                            </ul>
                        </Show>
                    </Show>
                </section>
            </div>
        </div>
    );
}

/** A death explained: who, what happened, then the circumstances. */
function DeathLine(props: {
    who: "me" | "partner";
    text: DeathText;
    /** What the recording's minimap showed just before. */
    sight?: string;
    /** Under a moment of the list, smaller. */
    compact?: boolean;
}) {
    return (
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span
                class={cn(
                    "leading-snug",
                    props.compact ? "text-[12px] text-ink-2" : "text-ink",
                )}
            >
                <span
                    class="font-medium"
                    style={{
                        color: props.who === "me" ? ME_COLOR : PARTNER_COLOR,
                    }}
                >
                    {props.who === "me" ? "Toi" : "Duo"}
                </span>{" "}
                · {props.text.title}
            </span>
            <span class="text-[12px] leading-snug text-ink-3">
                {props.text.details.join(" · ")}
            </span>
            <Show when={props.sight}>
                <span class="text-[12px] leading-snug text-sky-300/90">
                    {props.sight}
                </span>
            </Show>
        </span>
    );
}

function IconButton(props: {
    label: string;
    onClick: () => void;
    children: string;
}) {
    return (
        <button
            type="button"
            aria-label={props.label}
            title={props.label}
            onClick={() => props.onClick()}
            class="flex h-7 w-7 items-center justify-center rounded-md text-[18px] text-ink-2 hover:bg-raised hover:text-ink"
        >
            {props.children}
        </button>
    );
}

function Tab(props: {
    active: boolean;
    onClick: () => void;
    children: JSX.Element;
}) {
    return (
        <button
            type="button"
            onClick={() => props.onClick()}
            class={cn(
                "-mb-px flex items-center gap-1.5 border-b-2 pb-1.5 transition",
                props.active
                    ? "border-ink text-ink"
                    : "border-transparent text-ink-3 hover:text-ink-2",
            )}
        >
            {props.children}
        </button>
    );
}
