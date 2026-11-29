import {
    JSXElement,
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
    lanePartnerRole,
} from "@draftgap/core/src/focus/focus-analysis";
import {
    computeFocusMastery,
    FocusGame,
    LaneBenchmark,
    laneMetricFor,
    laneOpponentShares,
} from "@draftgap/core/src/focus/mastery";
import {
    parseFocusGame,
    pendingFocusGameIds,
} from "@draftgap/core/src/focus/lcu-games";
import {
    DPM_LANE_BY_ROLE,
    dpmPatches,
    laneBenchmarkFromDpm,
} from "@draftgap/core/src/focus/dpm";
import { EloBracket } from "@draftgap/core/src/models/rank/elo-bracket";
import { useUser } from "./UserContext";
import { useDataset } from "./DatasetContext";
import { ClientState, useLolClient } from "./LolClientContext";
import { useDraftAnalysis } from "./DraftAnalysisContext";
import { useDraft } from "./DraftContext";
import { getTeamComps } from "@draftgap/core/src/role/role-predictor";
import { useMedia } from "../hooks/useMedia";
import { logError } from "../utils/log";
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

/**
 * At this many lane games the champion's common matchups clear the 200 games
 * the per-matchup benchmark asks for; below it, the patch has barely started
 * and the previous one says more.
 */
const MIN_PATCH_GAMES = 5000;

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
    const stored =
        readJson<Record<string, FocusGame | null>>(FOCUS_GAMES_KEY) ?? {};
    return Object.fromEntries(
        Object.entries(stored).filter(
            (entry): entry is [string, FocusGame] => entry[1] !== null,
        ),
    );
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
    const { clientState } = useLolClient();
    const { opponentTeamComp, draftAnalysisConfig, analyzeHovers } =
        useDraftAnalysis();
    const { allyTeam } = useDraft();
    const { isDesktop } = useMedia();

    const [gameLog, setGameLog] = createSignal<FocusGameLog>(readGameLog());
    createEffect(() => writeJson(FOCUS_GAMES_KEY, gameLog()));

    // Games looked at this session that turned out not to be the focus, so a
    // sync does not fetch them again until the app restarts
    const rejected = new Set<number>();

    function startFocus(
        championKey: string,
        role: Role,
        { startedAt = Date.now(), targetGames = 65 } = {},
    ) {
        setConfig("focus", { championKey, role, startedAt, targetGames });
    }

    function stopFocus() {
        setConfig("focus", undefined);
    }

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

    async function syncGames() {
        const focus = config.focus;
        if (!focus || !isDesktop || syncing()) return;

        setSyncing(true);
        setSyncError(undefined);
        try {
            const summoner = await getCurrentSummoner();
            if (!summoner?.puuid) {
                throw new Error("Le client League n'est pas prêt.");
            }

            const history = await getMatchHistory();
            const log = { ...gameLog() };
            const pending = pendingFocusGameIds(
                history?.games?.games ?? [],
                summoner.puuid,
                focus,
                focus.startedAt,
                new Set([...Object.keys(log).map(Number), ...rejected]),
            );

            // The history list only carries your own participant: the lane
            // opponent and the timeline need a request per game
            for (const gameId of pending) {
                const game = await getMatch(gameId);
                if (!game) continue;
                const timeline = await getMatchTimeline(gameId).catch(
                    () => null,
                );
                const parsed = parseFocusGame(
                    game,
                    timeline ?? undefined,
                    summoner.puuid,
                    focus,
                );
                if (parsed) log[gameId] = parsed;
                else rejected.add(gameId);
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
                    // Offline or refused: try the other patch, cache nothing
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

    const laneBenchmark = () => (benchmark.error ? undefined : benchmark());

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

    const mastery = createMemo(() => {
        const focus = config.focus;
        if (!focus || !isLoaded()) return undefined;

        // In the bottom lane the enemy of the other bottom role is half the
        // lane, so meeting the supports counts as much as meeting the ADCs
        const partnerRole = lanePartnerRole(focus.role);

        return computeFocusMastery(
            focusGames(),
            laneOpponentShares(dataset30Days()!, focus),
            laneBenchmark(),
            {
                targetGames: focus.targetGames,
                metric: laneMetricFor(focus.role),
                laneMateShares:
                    partnerRole === undefined
                        ? undefined
                        : laneOpponentShares(dataset30Days()!, focus, partnerRole),
            },
        );
    });

    return {
        startFocus,
        stopFocus,
        focusAnalysis,
        mastery,
        focusGames,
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
