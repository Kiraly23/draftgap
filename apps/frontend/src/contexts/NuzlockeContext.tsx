import {
    JSXElement,
    createContext,
    createEffect,
    createMemo,
    createSignal,
    on,
    useContext,
} from "solid-js";
import { Role } from "@draftgap/core/src/models/Role";
import {
    NuzlockeAction,
    NuzlockeGame,
    NuzlockeRun,
    drawStarters,
    parseNuzlockeGame,
    pendingNuzlockeGameIds,
    playableInRole,
    replayRun,
    starterCandidates,
} from "@draftgap/core/src/nuzlocke/nuzlocke";
import { useDataset } from "./DatasetContext";
import { ClientState, useLolClient } from "./LolClientContext";
import { useDraft } from "./DraftContext";
import { useMedia } from "../hooks/useMedia";
import { logError } from "../utils/log";
import {
    getCurrentSummoner,
    getMatch,
    getMatchHistory,
    getMatchTimeline,
} from "../api/lcu-api";

const NUZLOCKE_KEY = "draftgap-nuzlocke";

/** What is left of a finished run, to beat next time. */
export type PastRun = {
    startedAt: number;
    endedAt: number;
    role: Role;
    wins: number;
    losses: number;
    arenas: number;
    peak: number;
    wiped: boolean;
};

type Stored = {
    run?: NuzlockeRun;
    /** The run's games read so far, by game id. */
    games: Record<string, NuzlockeGame>;
    pastRuns: PastRun[];
};

function readStored(): Stored {
    try {
        const raw = localStorage.getItem(NUZLOCKE_KEY);
        const parsed = raw ? (JSON.parse(raw) as Partial<Stored>) : {};
        return {
            run: parsed.run,
            games: parsed.games ?? {},
            pastRuns: parsed.pastRuns ?? [],
        };
    } catch {
        return { games: {}, pastRuns: [] };
    }
}

export function createNuzlockeContext() {
    const { dataset30Days, isLoaded } = useDataset();
    const { clientState, champSelectSession } = useLolClient();
    const { ownedChampions } = useDraft();
    const { isDesktop } = useMedia();

    const [stored, setStored] = createSignal<Stored>(readStored());
    createEffect(() => {
        try {
            localStorage.setItem(NUZLOCKE_KEY, JSON.stringify(stored()));
        } catch {
            // A full or blocked storage loses the run; nothing to do here
        }
    });

    const run = () => stored().run;

    function updateRun(update: (run: NuzlockeRun) => NuzlockeRun) {
        setStored((s) => (s.run ? { ...s, run: update(s.run) } : s));
    }

    const canPlay = createMemo(() => {
        const current = run();
        if (!current || !isLoaded()) return () => true;
        return playableInRole(dataset30Days()!, current.role);
    });

    const state = createMemo(() => {
        const current = run();
        if (!current) return undefined;
        return replayRun(current, Object.values(stored().games), canPlay());
    });

    const aliveKeys = createMemo(
        () => new Set(state()?.box.map((c) => c.championKey) ?? []),
    );

    /** Three champions to start a run with, redrawn as often as you like. */
    function drawRunStarters(role: Role) {
        if (!isLoaded()) return [];
        return drawStarters(
            starterCandidates(dataset30Days()!, role, ownedChampions()),
        );
    }

    function startRun(role: Role, starters: string[]) {
        setStored((s) => ({
            ...s,
            run: {
                startedAt: Date.now(),
                role,
                starters,
                actions: [],
                ignoredGames: [],
                nicknames: {},
                onlyBox: true,
            },
            games: {},
        }));
    }

    /** Ends the run, wiped or given up, and keeps its record. */
    function endRun() {
        const current = run();
        const final = state();
        if (!current || !final) return;
        setStored((s) => ({
            run: undefined,
            games: {},
            pastRuns: [
                {
                    startedAt: current.startedAt,
                    endedAt: Date.now(),
                    role: current.role,
                    wins: final.wins,
                    losses: final.losses,
                    arenas: final.arenas,
                    peak: final.peak,
                    wiped: final.wiped,
                },
                ...s.pastRuns,
            ],
        }));
    }

    function act(type: NuzlockeAction["type"], championKey: string) {
        updateRun((r) => ({
            ...r,
            actions: [...r.actions, { type, championKey, at: Date.now() }],
        }));
    }

    /** Takes back the last thing done by hand, for a misclick. */
    function undoLastAction() {
        updateRun((r) => ({ ...r, actions: r.actions.slice(0, -1) }));
    }

    function toggleIgnored(gameId: number) {
        updateRun((r) => ({
            ...r,
            ignoredGames: r.ignoredGames.includes(gameId)
                ? r.ignoredGames.filter((id) => id !== gameId)
                : [...r.ignoredGames, gameId],
        }));
    }

    function setNickname(championKey: string, nickname: string) {
        updateRun((r) => {
            const nicknames = { ...r.nicknames };
            if (nickname.trim()) nicknames[championKey] = nickname.trim();
            else delete nicknames[championKey];
            return { ...r, nicknames };
        });
    }

    function setOnlyBox(onlyBox: boolean) {
        updateRun((r) => ({ ...r, onlyBox }));
    }

    /**
     * The ally slot you play in champion select: your teammates' picks are
     * not bound by your box. Outside champion select every ally slot is yours.
     */
    const ownAllyIndex = createMemo(() => {
        if (clientState() !== ClientState.InChampSelect) return undefined;
        const index =
            champSelectSession.myTeam?.findIndex(
                (s) => s.cellId === champSelectSession.localPlayerCellId,
            ) ?? -1;
        return index >= 0 ? index : undefined;
    });

    /** Whether the draft table should only suggest your living champions. */
    function restrictsPick(
        team: "ally" | "opponent" | undefined,
        index: number,
    ) {
        const current = run();
        if (!current?.onlyBox || state()?.wiped) return false;
        if (team === "opponent") return false;
        const own = ownAllyIndex();
        return own === undefined || team === undefined || own === index;
    }

    const [syncing, setSyncing] = createSignal(false);
    const [syncError, setSyncError] = createSignal<string>();
    const [lastSync, setLastSync] = createSignal<number>();

    // Games that could not be read this session, not asked for again
    const unreadable = new Set<number>();

    async function syncGames() {
        const current = run();
        if (!current || !isDesktop || syncing()) return;

        setSyncing(true);
        setSyncError(undefined);
        try {
            const summoner = await getCurrentSummoner();
            if (!summoner?.puuid) {
                throw new Error("Le client League n'est pas prêt.");
            }

            const history = await getMatchHistory();
            const known = new Set([
                ...Object.keys(stored().games).map(Number),
                ...unreadable,
            ]);
            const pending = pendingNuzlockeGameIds(
                history?.games?.games ?? [],
                current.startedAt,
                known,
            );

            // The history list only carries your own participant: the enemy
            // laners take the full game, and their positions the timeline
            const games: Record<string, NuzlockeGame> = {};
            for (const gameId of pending) {
                const game = await getMatch(gameId);
                const timeline = game
                    ? await getMatchTimeline(gameId).catch(() => null)
                    : null;
                const parsed = game
                    ? parseNuzlockeGame(
                          game,
                          timeline ?? undefined,
                          summoner.puuid,
                      )
                    : undefined;
                if (parsed) games[gameId] = parsed;
                else unreadable.add(gameId);
            }

            if (Object.keys(games).length) {
                setStored((s) =>
                    // The run may have ended while the games were read
                    s.run?.startedAt === current.startedAt
                        ? { ...s, games: { ...s.games, ...games } }
                        : s,
                );
            }
            setLastSync(Date.now());
        } catch (e) {
            setSyncError(e instanceof Error ? e.message : String(e));
            logError("nuzlocke-sync", e);
        } finally {
            setSyncing(false);
        }
    }

    // The last game is in the history by the time you are back in the menu
    createEffect(
        on(
            () => [clientState(), run()?.startedAt] as const,
            ([client, startedAt]) => {
                if (
                    startedAt !== undefined &&
                    (client === ClientState.MainMenu ||
                        client === ClientState.InChampSelect)
                ) {
                    void syncGames();
                }
            },
        ),
    );

    const ctx = {
        run,
        state,
        pastRuns: () => stored().pastRuns,
        aliveKeys,
        canPlay,
        drawRunStarters,
        startRun,
        endRun,
        revive: (championKey: string) => act("revive", championKey),
        capture: (championKey: string) => act("capture", championKey),
        kill: (championKey: string) => act("kill", championKey),
        undoLastAction,
        toggleIgnored,
        setNickname,
        setOnlyBox,
        restrictsPick,
        syncGames,
        syncing,
        syncError,
        lastSync,
    };

    const debug = ((window as any).DRAFTGAP_DEBUG ??= {});
    debug.nuzlocke = {
        ...ctx,
        /** Adds games by hand, to try the view without the client. */
        addGames: (games: NuzlockeGame[]) =>
            setStored((s) => ({
                ...s,
                games: {
                    ...s.games,
                    ...Object.fromEntries(games.map((g) => [g.gameId, g])),
                },
            })),
    };

    return ctx;
}

const NuzlockeContext =
    createContext<ReturnType<typeof createNuzlockeContext>>();

export function NuzlockeProvider(props: { children: JSXElement }) {
    return (
        <NuzlockeContext.Provider value={createNuzlockeContext()}>
            {props.children}
        </NuzlockeContext.Provider>
    );
}

export function useNuzlocke() {
    const useCtx = useContext(NuzlockeContext);
    if (!useCtx) throw new Error("No NuzlockeContext found");

    return useCtx;
}
