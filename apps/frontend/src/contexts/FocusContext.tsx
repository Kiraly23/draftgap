import {
    JSXElement,
    batch,
    createContext,
    createEffect,
    createMemo,
    createResource,
    createSignal,
    on,
    useContext,
} from "solid-js";
import { Role } from "@draftgap/core/src/models/Role";
import {
    analyzeFocus,
    FocusChampion,
    FocusSettings,
    lanePartnerRole,
} from "@draftgap/core/src/focus/focus-analysis";
import {
    computeFocusMastery,
    FOCUS_GAME_VERSION,
    FocusGame,
    LaneBenchmark,
    laneMetricFor,
    laneOpponentShares,
} from "@draftgap/core/src/focus/mastery";
import {
    awaitsTimeline,
    parseFocusGame,
    pendingFocusGameIds,
    reparseFocusGame,
} from "@draftgap/core/src/focus/lcu-games";
import {
    DPM_LANE_BY_ROLE,
    dpmPatches,
    laneBenchmarkFromDpm,
} from "@draftgap/core/src/focus/dpm";
import { EloBracket } from "@draftgap/core/src/models/rank/elo-bracket";
import { useUser } from "./UserContext";
import { useDataset } from "./DatasetContext";
import {
    ClientState,
    roleFromPosition,
    useLolClient,
} from "./LolClientContext";
import { useDraftAnalysis } from "./DraftAnalysisContext";
import { useDraft } from "./DraftContext";
import { getTeamComps } from "@draftgap/core/src/role/role-predictor";
import { useMedia } from "../hooks/useMedia";
import { logError } from "../utils/log";
import { asRecord, readStored, writeStored } from "../utils/storage";
import {
    getCurrentSummoner,
    getDpmBuild,
    getMatch,
    getMatchHistory,
    getMatchTimeline,
} from "../api/lcu-api";

const FOCUS_GAMES_KEY = "draftgap-focus-games";
const DPM_CACHE_PREFIX = "draftgap-dpm-";

/** A patch still in progress gains games all day; a finished one never changes. */
const DPM_CACHE_MS = 12 * 60 * 60 * 1000;
/** After dpm.lol refused or failed, how long before it is asked again. */
const DPM_RETRY_MS = 60 * 60 * 1000;
// This session's failures, by cache key: not kept, a restart tries again
const dpmFailedAt = new Map<string, number>();

/**
 * At this many lane games the champion's common matchups clear the 200 games
 * the per-matchup benchmark asks for; below it, the patch has barely started
 * and the previous one says more.
 */
const MIN_PATCH_GAMES = 5000;

/**
 * Games logged by an older version, read again per sync for the fields added
 * since. Two requests each: a whole log is caught up in one or two syncs
 * without holding the first one up for long.
 */
const REREADS_PER_SYNC = 30;

/**
 * The focus games found so far, by game id.
 *
 * Only games that count are kept. A verdict that a game is not the focus —
 * another role, say — depends on how positions are read, and was wrong while
 * the client's own labels were trusted; kept on disk, it would never be
 * revisited. They are remembered for the session only.
 */
type FocusGameLog = Record<string, FocusGame>;

/** Earlier versions also stored rejected games, as null: drop them. */
function readGameLog(): FocusGameLog {
    return readStored<FocusGameLog>(
        FOCUS_GAMES_KEY,
        (value) =>
            Object.fromEntries(
                Object.entries(asRecord<FocusGame | null>(value)).filter(
                    (entry): entry is [string, FocusGame] => entry[1] !== null,
                ),
            ),
        () => ({}),
    );
}

/** One entry per champion, rank and patch: the outdated ones only take room. */
function dropOldBenchmarks() {
    for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(DPM_CACHE_PREFIX)) continue;
        const fetchedAt = readJson<{ fetchedAt?: number }>(key)?.fetchedAt ?? 0;
        if (Date.now() - fetchedAt >= DPM_CACHE_MS) localStorage.removeItem(key);
    }
}

function readJson<T>(key: string): T | undefined {
    try {
        const stored = localStorage.getItem(key);
        return stored ? (JSON.parse(stored) as T) : undefined;
    } catch {
        return undefined;
    }
}

function writeJson(key: string, value: unknown) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        // A full or blocked storage only costs a refetch next time
    }
}

type BenchmarkSource = {
    championId: string;
    role: Role;
    tier: EloBracket;
    version: string;
    /** Data Dragon id to champion key, to read dpm.lol's names. */
    keyById: Map<string, string>;
};

export function createFocusContext() {
    const { config, setConfig } = useUser();
    const { dataset, dataset30Days, isLoaded } = useDataset();
    const { clientState, champSelectSession, playedGame, awaitGame } =
        useLolClient();
    const { opponentTeamComp, draftAnalysisConfig, analyzeHovers } =
        useDraftAnalysis();
    const { allyTeam } = useDraft();
    const { isDesktop } = useMedia();

    const [gameLog, setGameLog] = createSignal<FocusGameLog>(readGameLog());
    dropOldBenchmarks();
    createEffect(() => void writeStored(FOCUS_GAMES_KEY, gameLog()));

    const focusId = (focus: FocusChampion) =>
        `${focus.championKey}:${focus.role}`;

    // Games looked at this session that turned out not to count for a focus,
    // so a sync does not fetch them again until the app restarts
    const rejected = new Map<string, Set<number>>();
    function rejectedFor(focus: FocusChampion) {
        const id = focusId(focus);
        const known = rejected.get(id) ?? new Set<number>();
        rejected.set(id, known);
        return known;
    }
    // Old games the client could not serve this session, not asked again
    const unreadable = new Set<number>();

    /** Every champion focused so far, the current one included. */
    const focusPool = createMemo(() => {
        const pool: Record<string, FocusSettings> = {
            ...config.focusHistory,
        };
        if (config.focus) pool[focusId(config.focus)] = { ...config.focus };
        return Object.values(pool);
    });

    function rememberFocus(focus: FocusSettings) {
        setConfig("focusHistory", (history) => ({
            ...history,
            [focusId(focus)]: { ...focus },
        }));
    }

    function startFocus(
        championKey: string,
        role: Role,
        { startedAt = Date.now(), targetGames = 65 } = {},
    ) {
        const focus = { championKey, role, startedAt, targetGames };
        batch(() => {
            if (config.focus) rememberFocus(config.focus);
            setConfig("focus", focus);
            rememberFocus(focus);
        });
    }

    /**
     * Back to a champion focused before, with its own start and goal; one
     * never focused starts counting now.
     */
    function switchFocus(championKey: string, role: Role) {
        const current = config.focus;
        if (current?.championKey === championKey && current.role === role) {
            return;
        }

        const next = config.focusHistory?.[focusId({ championKey, role })] ?? {
            championKey,
            role,
            startedAt: Date.now(),
            targetGames: current?.targetGames ?? 65,
        };
        batch(() => {
            if (current) rememberFocus(current);
            setConfig("focus", { ...next });
            rememberFocus(next);
        });
    }

    function stopFocus() {
        batch(() => {
            if (config.focus) rememberFocus(config.focus);
            setConfig("focus", undefined);
        });
    }

    /**
     * Your own pick in champion select, or the champion you said you would
     * pick before your turn, in the position the game gave you. Only where
     * there is one: ARAM, Arena, blind pick or a custom game have no role to
     * learn a champion in.
     */
    const ownPick = createMemo(() => {
        if (clientState() !== ClientState.InChampSelect) return undefined;

        const me = champSelectSession.myTeam?.find(
            (s) => s.cellId === champSelectSession.localPlayerCellId,
        );
        const role = me?.assignedPosition
            ? roleFromPosition(me.assignedPosition)
            : undefined;
        const champion = me?.championId || me?.championPickIntent;
        if (role === undefined || !champion) return undefined;

        // A string, so the effect below only runs when the pick changes
        return `${champion}:${role}`;
    });

    createEffect(
        on(
            () => [ownPick(), config.focusFollowsPick] as const,
            ([pick, follow]) => {
                if (!pick || !follow) return;
                const [championKey, role] = pick.split(":");
                if (!dataset()?.championData[championKey]) return;
                switchFocus(championKey, Number(role) as Role);
            },
        ),
    );

    const focusGames = createMemo(() => {
        const focus = config.focus;
        if (!focus) return [];

        return Object.values(gameLog())
            .filter(
                (game): game is FocusGame =>
                    !!game &&
                    game.championKey === focus.championKey &&
                    game.role === focus.role &&
                    game.playedAt >= focus.startedAt,
            )
            .sort((a, b) => b.playedAt - a.playedAt);
    });

    const [syncing, setSyncing] = createSignal(false);
    const [syncError, setSyncError] = createSignal<string>();
    const [lastSync, setLastSync] = createSignal<number>();

    async function fetchGame(gameId: number) {
        const game = await getMatch(gameId);
        if (!game) return undefined;
        const timeline = await getMatchTimeline(gameId).catch(() => null);
        return { game, timeline: timeline ?? undefined };
    }

    /**
     * Fetches the new games of every champion focused so far, not only the
     * current one: the last game on another champion is still in the history
     * when the focus has already followed the next pick.
     */
    // One sync at a time; one asked for during it runs right after, so the
    // game just played is not left out until the next
    let running: Promise<void> | undefined;
    let again = false;
    function syncGames() {
        if (running) {
            again = true;
            return running;
        }
        running = (async () => {
            try {
                for (let round = 0; round < 3; round++) {
                    again = false;
                    await syncOnce();
                    if (!again) break;
                }
            } finally {
                running = undefined;
            }
        })();
        return running;
    }

    async function syncOnce() {
        const pool = focusPool();
        if (!pool.length || !isDesktop) return;

        setSyncing(true);
        setSyncError(undefined);
        try {
            const summoner = await getCurrentSummoner();
            if (!summoner?.puuid) {
                throw new Error("Le client League n'est pas prêt.");
            }

            const history = await getMatchHistory();
            const games = history?.games?.games ?? [];
            const log = { ...gameLog() };
            // One champion can be focused in two roles: a game is fetched once
            const fetched = new Map<
                number,
                Awaited<ReturnType<typeof fetchGame>>
            >();
            // A game the client fails on leaves the others to be read; a few
            // in a row, and it is the client that is gone
            let failure: unknown;
            let failures = 0;

            for (const focus of pool) {
                const skipped = rejectedFor(focus);
                const pending = pendingFocusGameIds(
                    games,
                    summoner.puuid,
                    focus,
                    focus.startedAt,
                    new Set([...Object.keys(log).map(Number), ...skipped]),
                );

                // The history list only carries your own participant: the
                // lane opponent and the timeline need a request per game
                for (const gameId of pending) {
                    if (failures >= 3) break;
                    if (!fetched.has(gameId)) {
                        try {
                            fetched.set(gameId, await fetchGame(gameId));
                            failures = 0;
                        } catch (e) {
                            fetched.set(gameId, undefined);
                            failure = e;
                            failures++;
                        }
                    }
                    const entry = fetched.get(gameId);
                    if (!entry) continue;
                    // Read again when `playedGame` tells it is complete
                    if (awaitsTimeline(entry.game, entry.timeline)) {
                        awaitGame(gameId);
                        continue;
                    }

                    const parsed = parseFocusGame(
                        entry.game,
                        entry.timeline,
                        summoner.puuid,
                        focus,
                    );
                    if (parsed) log[gameId] = parsed;
                    else skipped.add(gameId);
                }
            }

            // The new games show now: reading old ones again takes a while
            setGameLog({ ...log });
            if (failure) throw failure;

            const stale = Object.values(log)
                .filter(
                    (game) =>
                        (game.version ?? 1) < FOCUS_GAME_VERSION &&
                        !unreadable.has(game.gameId),
                )
                .sort((a, b) => b.playedAt - a.playedAt)
                .slice(0, REREADS_PER_SYNC);
            for (const previous of stale) {
                const entry =
                    fetched.get(previous.gameId) ??
                    (await fetchGame(previous.gameId).catch(() => undefined));
                // Without its timeline a game reads no better than before:
                // left for another session rather than marked as read
                if (!entry?.timeline) {
                    unreadable.add(previous.gameId);
                    continue;
                }
                // A game that no longer reads the same keeps what it had,
                // marked as read so it is not fetched again
                log[previous.gameId] = reparseFocusGame(
                    previous,
                    entry.game,
                    entry.timeline,
                ) ?? { ...previous, version: FOCUS_GAME_VERSION };
            }

            setGameLog(log);
            setLastSync(Date.now());
        } catch (e) {
            setSyncError(e instanceof Error ? e.message : String(e));
            logError("focus-sync", e);
        } finally {
            setSyncing(false);
        }
    }

    // The last game is in the history by the time the next one starts, and
    // champion select is when the focus view is looked at
    createEffect(
        on(
            () =>
                [
                    clientState(),
                    config.focus?.championKey,
                    config.focus?.role,
                    config.focus?.startedAt,
                    playedGame(),
                ] as const,
            ([state]) => {
                if (
                    state === ClientState.MainMenu ||
                    state === ClientState.InChampSelect
                ) {
                    void syncGames();
                }
            },
        ),
    );

    const keyById = createMemo(
        () =>
            new Map(
                Object.values(dataset()?.championData ?? {}).map((c) => [
                    c.id,
                    c.key,
                ]),
            ),
    );

    async function fetchBenchmark(
        source: BenchmarkSource,
    ): Promise<LaneBenchmark | undefined> {
        const lane = DPM_LANE_BY_ROLE[source.role];
        let fallback: LaneBenchmark | undefined;

        for (const patch of dpmPatches(source.version)) {
            const cacheKey = `${DPM_CACHE_PREFIX}${source.championId}:${lane}:${source.tier}:${patch}`;
            const cached = readJson<{
                fetchedAt: number;
                benchmark: LaneBenchmark | null;
            }>(cacheKey);

            let benchmark: LaneBenchmark | undefined;
            if (cached && Date.now() - cached.fetchedAt < DPM_CACHE_MS) {
                benchmark = cached.benchmark ?? undefined;
            } else if (
                Date.now() - (dpmFailedAt.get(cacheKey) ?? 0) <
                DPM_RETRY_MS
            ) {
                // Refused a moment ago: asking again on every focus change
                // only adds two failing requests
                continue;
            } else {
                try {
                    const build = await getDpmBuild(
                        source.championId,
                        lane,
                        source.tier,
                        patch,
                    );
                    benchmark = build
                        ? laneBenchmarkFromDpm(build, source.role, (id) =>
                              source.keyById.get(id),
                          )
                        : undefined;
                    writeJson(cacheKey, {
                        fetchedAt: Date.now(),
                        benchmark: benchmark ?? null,
                    });
                } catch {
                    // Offline or refused: try the other patch, and this one
                    // again in a while
                    dpmFailedAt.set(cacheKey, Date.now());
                    continue;
                }
            }

            if (benchmark && benchmark.games >= MIN_PATCH_GAMES) {
                return benchmark;
            }
            fallback ??= benchmark;
        }

        return fallback;
    }

    const [benchmark] = createResource(() => {
        const focus = config.focus;
        const current = dataset();
        if (!isDesktop || !focus || !current) return undefined;

        const champion = current.championData[focus.championKey];
        if (!champion) return undefined;

        return {
            championId: champion.id,
            role: focus.role,
            tier: config.eloBracket,
            version: current.version,
            keyById: keyById(),
        } satisfies BenchmarkSource;
    }, fetchBenchmark);

    // While the next champion's loads, the last one's is still there
    const laneBenchmark = () =>
        benchmark.error || benchmark.loading ? undefined : benchmark();

    /**
     * The ally team as it will be once the focus champion is played in its
     * role. The draft's own prediction does not know that, and can hand the
     * role to a flex pick; here the focus is fixed first and the others are
     * placed around it. An ally explicitly set to that role still wins.
     */
    const focusAllyComp = createMemo(() => {
        const focus = config.focus;
        if (!focus || !isLoaded()) return new Map<Role, string>();

        const champions = allyTeam
            .map((pick) => ({
                key: pick.championKey ?? (analyzeHovers() ? pick.hoverKey : undefined),
                role: pick.role,
            }))
            .filter(
                (pick): pick is { key: string; role: Role | undefined } =>
                    !!pick.key && pick.key !== focus.championKey,
            )
            .map((pick) => ({
                ...dataset()!.championData[pick.key],
                role: pick.role,
            }));

        if (!champions.some((c) => c.role === focus.role)) {
            champions.push({
                ...dataset()!.championData[focus.championKey],
                role: focus.role,
            });
        }

        return getTeamComps(champions).at(0)?.[0] ?? new Map<Role, string>();
    });

    const focusAnalysis = createMemo(() => {
        const focus = config.focus;
        if (!focus || !isLoaded()) return undefined;

        return analyzeFocus(
            dataset()!,
            dataset30Days()!,
            { championKey: focus.championKey, role: focus.role },
            focusAllyComp(),
            opponentTeamComp(),
            draftAnalysisConfig(),
        );
    });

    /** Every logged game in a role, whatever the champion. */
    const roleGames = (role: Role) =>
        Object.values(gameLog()).filter((game) => game.role === role);

    function masteryOf(
        focus: FocusChampion & { targetGames: number },
        games: FocusGame[],
        benchmark: LaneBenchmark | undefined,
    ) {
        // In the bottom lane the enemy of the other bottom role is half the
        // lane, so meeting the supports counts as much as meeting the ADCs
        const partnerRole = lanePartnerRole(focus.role);

        return computeFocusMastery(
            games,
            laneOpponentShares(dataset30Days()!, focus),
            benchmark,
            {
                targetGames: focus.targetGames,
                metric: laneMetricFor(focus.role),
                laneMateShares:
                    partnerRole === undefined
                        ? undefined
                        : laneOpponentShares(
                              dataset30Days()!,
                              focus,
                              partnerRole,
                          ),
                roleGames: roleGames(focus.role),
            },
        );
    }

    const mastery = createMemo(() => {
        const focus = config.focus;
        if (!focus || !isLoaded()) return undefined;

        return masteryOf(focus, focusGames(), laneBenchmark());
    });

    /**
     * Every champion played in the focus role, the best mastered first. Only
     * the current focus has the dpm.lol benchmark, fetched for it alone: the
     * others are judged against the opponent in front.
     */
    const poolMastery = createMemo(() => {
        const focus = config.focus;
        if (!focus || !isLoaded()) return [];
        const current = focusId(focus);
        const log = Object.values(gameLog());

        return focusPool()
            .filter((entry) => entry.role === focus.role)
            .flatMap((entry) => {
                const games = log
                    .filter(
                        (game) =>
                            game.championKey === entry.championKey &&
                            game.role === entry.role &&
                            game.playedAt >= entry.startedAt,
                    )
                    .sort((a, b) => b.playedAt - a.playedAt);
                if (games.length === 0) return [];

                const isCurrent = focusId(entry) === current;
                return [
                    {
                        focus: entry,
                        isCurrent,
                        wins: games.filter((g) => g.win).length,
                        // All against the opponent, the current one too: rows
                        // are compared, and the benchmark exists for one only
                        mastery: masteryOf(entry, games, undefined),
                    },
                ];
            })
            .sort((a, b) => b.mastery.rate - a.mastery.rate);
    });

    /**
     * The other champions focused before that have games counted, the most
     * recently played first. One only hovered in champion select stays out.
     */
    const otherFocuses = createMemo(() => {
        const current = config.focus ? focusId(config.focus) : undefined;
        const log = Object.values(gameLog());

        return focusPool()
            .filter((focus) => focusId(focus) !== current)
            .map((focus) => {
                const played = log.filter(
                    (game) =>
                        game.championKey === focus.championKey &&
                        game.role === focus.role &&
                        game.playedAt >= focus.startedAt,
                );
                return {
                    focus,
                    games: played.length,
                    lastPlayed: Math.max(0, ...played.map((g) => g.playedAt)),
                };
            })
            .filter((entry) => entry.games > 0)
            .sort((a, b) => b.lastPlayed - a.lastPlayed);
    });

    return {
        startFocus,
        switchFocus,
        stopFocus,
        otherFocuses,
        focusAnalysis,
        mastery,
        poolMastery,
        focusGames,
        gameLog,
        laneBenchmark,
        benchmarkLoading: () => benchmark.loading,
        syncGames,
        syncing,
        syncError,
        lastSync,
    };
}

const FocusContext = createContext<ReturnType<typeof createFocusContext>>();

export function FocusProvider(props: { children: JSXElement }) {
    return (
        <FocusContext.Provider value={createFocusContext()}>
            {props.children}
        </FocusContext.Provider>
    );
}

export function useFocus() {
    const useCtx = useContext(FocusContext);
    if (!useCtx) throw new Error("No FocusContext found");

    return useCtx;
}
