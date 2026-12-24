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
    BoxSlot,
    NuzlockeAction,
    NuzlockeGame,
    NuzlockeMode,
    NuzlockeRun,
    NuzlockeState,
    drawRunStarters,
    normalizeRun,
    parseNuzlockeGame,
    pendingNuzlockeGameIds,
    playableInRoles,
    replayRun,
    slotKey,
} from "@draftgap/core/src/nuzlocke/nuzlocke";
import {
    RunOwner,
    decodeRunCode,
    encodeRunCode,
} from "@draftgap/core/src/nuzlocke/share";
import {
    LcuGame,
    LcuTimeline,
    awaitsTimeline,
    findMe,
} from "@draftgap/core/src/focus/lcu-games";
import { useDataset } from "./DatasetContext";
import { ClientState, useLolClient } from "./LolClientContext";
import { useDraft } from "./DraftContext";
import { useMedia } from "../hooks/useMedia";
import { isRunAccount } from "../utils/runAccount";
import { logError } from "../utils/log";
import {
    getCurrentSummoner,
    getMatch,
    getMatchHistory,
    getMatchTimeline,
    getPlayerMatchHistory,
} from "../api/lcu-api";

const NUZLOCKE_KEY = "draftgap-nuzlocke";

/** What is left of a finished run, to beat next time. */
export type PastRun = {
    startedAt: number;
    endedAt: number;
    mode?: NuzlockeMode;
    roles?: Role[];
    /** Runs ended before several roles existed. */
    role?: Role;
    wins: number;
    losses: number;
    arenas: number;
    peak: number;
    wiped: boolean;
};

/** A premade's run, from the code they shared, and their games read since. */
export type FollowedRun = {
    owner: RunOwner;
    run: NuzlockeRun;
    sharedAt: number;
    games: Record<string, NuzlockeGame>;
};

type Stored = {
    run?: NuzlockeRun;
    /** The account the run is played on, known from its first game. */
    runOwner?: string;
    /** The run's games read so far, by game id. */
    games: Record<string, NuzlockeGame>;
    pastRuns: PastRun[];
    /** By the owner's puuid. */
    followed: Record<string, FollowedRun>;
};

function readStored(): Stored {
    try {
        const raw = localStorage.getItem(NUZLOCKE_KEY);
        const parsed = raw
            ? (JSON.parse(raw) as Partial<Record<keyof Stored, unknown>>)
            : {};
        const followed: Record<string, FollowedRun> = {};
        for (const [puuid, entry] of Object.entries(
            (parsed.followed ?? {}) as Record<string, FollowedRun>,
        )) {
            const run = normalizeRun(entry?.run);
            if (run)
                followed[puuid] = { ...entry, run, games: entry.games ?? {} };
        }
        return {
            run: normalizeRun(parsed.run),
            runOwner:
                typeof parsed.runOwner === "string"
                    ? parsed.runOwner
                    : undefined,
            games: (parsed.games ?? {}) as Record<string, NuzlockeGame>,
            pastRuns: (parsed.pastRuns ?? []) as PastRun[],
            followed,
        };
    } catch {
        return { games: {}, pastRuns: [], followed: {} };
    }
}

/** What the draft table shows for the selected slot, when a box limits it. */
export type BoxFilter = {
    /** The premade's name, or undefined for your own run. */
    owner?: string;
    mode: NuzlockeMode;
    roles: Role[];
    /** Slot keys of the living champions. */
    alive: Set<string>;
    showAll: () => void;
};

export function createNuzlockeContext() {
    const { dataset30Days, isLoaded } = useDataset();
    const { clientState, champSelectSession, playedGame, awaitGame } =
        useLolClient();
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
    const followed = () => stored().followed;

    function updateRun(update: (run: NuzlockeRun) => NuzlockeRun) {
        setStored((s) => (s.run ? { ...s, run: update(s.run) } : s));
    }

    const canPlay = createMemo(() => {
        if (!isLoaded()) return () => true;
        return playableInRoles(dataset30Days()!);
    });

    const state = createMemo(() => {
        const current = run();
        if (!current) return undefined;
        return replayRun(current, Object.values(stored().games), canPlay());
    });

    const followedStates = createMemo(() => {
        const states: Record<string, NuzlockeState> = {};
        for (const [puuid, entry] of Object.entries(followed())) {
            states[puuid] = replayRun(
                entry.run,
                Object.values(entry.games),
                canPlay(),
            );
        }
        return states;
    });

    const aliveKeys = createMemo(
        () => new Set(state()?.box.map((c) => c.key) ?? []),
    );

    /**
     * Starters for a new run, redrawn as often as you like. Those in `keep`
     * stay for the roles they are in: adding a role draws only that one.
     */
    function drawStarters(
        mode: NuzlockeMode,
        roles: Role[],
        keep: BoxSlot[] = [],
    ) {
        if (!isLoaded()) return [];
        return drawRunStarters(
            dataset30Days()!,
            mode,
            roles,
            ownedChampions(),
            Math.random,
            keep,
        );
    }

    function startRun(mode: NuzlockeMode, roles: Role[], starters: BoxSlot[]) {
        setStored((s) => ({
            ...s,
            run: {
                startedAt: Date.now(),
                mode,
                roles: mode === "hardcore" ? [] : roles,
                starters,
                actions: [],
                ignoredGames: [],
                nicknames: {},
                onlyBox: true,
            },
            runOwner: undefined,
            games: {},
        }));
    }

    /** Ends the run, wiped or given up, and keeps its record. */
    function endRun() {
        const current = run();
        const final = state();
        if (!current || !final) return;
        setStored((s) => ({
            ...s,
            run: undefined,
            runOwner: undefined,
            games: {},
            pastRuns: [
                {
                    startedAt: current.startedAt,
                    endedAt: Date.now(),
                    mode: current.mode,
                    roles: current.roles,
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

    function act(type: NuzlockeAction["type"], slot: BoxSlot) {
        updateRun((r) => ({
            ...r,
            actions: [
                ...r.actions,
                {
                    type,
                    championKey: slot.championKey,
                    role: slot.role,
                    at: Date.now(),
                },
            ],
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

    function setNickname(slot: BoxSlot, nickname: string) {
        updateRun((r) => {
            const nicknames = { ...r.nicknames };
            if (nickname.trim()) nicknames[slotKey(slot)] = nickname.trim();
            else delete nicknames[slotKey(slot)];
            return { ...r, nicknames };
        });
    }

    function setOnlyBox(onlyBox: boolean) {
        updateRun((r) => ({ ...r, onlyBox }));
    }

    function setFollowedOnlyBox(puuid: string, onlyBox: boolean) {
        setStored((s) => {
            const entry = s.followed[puuid];
            if (!entry) return s;
            return {
                ...s,
                followed: {
                    ...s.followed,
                    [puuid]: { ...entry, run: { ...entry.run, onlyBox } },
                },
            };
        });
    }

    // Who you are in the client, for your code and to tell it from a
    // premade's
    const [me, setMe] = createSignal<RunOwner>();

    async function currentOwner() {
        const summoner = (await getCurrentSummoner()) as
            | (Awaited<ReturnType<typeof getCurrentSummoner>> & {
                  gameName?: string;
                  tagLine?: string;
              })
            | null;
        if (!summoner?.puuid) {
            throw new Error("Le client League n'est pas prêt.");
        }
        const owner = {
            puuid: summoner.puuid,
            name: summoner.gameName
                ? `${summoner.gameName}#${summoner.tagLine ?? ""}`
                : summoner.displayName || "Premade",
        };
        setMe(owner);
        return owner;
    }

    const OTHER_ACCOUNT =
        "Ta run ne correspond pas à ce compte : connecte-toi sur celui qui la joue.";
    /** Told by the champions in this account's own history. */
    const isOthersRun = (owner: RunOwner, history: LcuGame[]) =>
        !isRunAccount({
            owner: stored().runOwner,
            puuid: owner.puuid,
            known: Object.values(stored().games),
            history: history.flatMap((g) => {
                // The history list only carries your own participant
                const me =
                    g.participants?.length === 1
                        ? g.participants[0]
                        : findMe(g, owner.puuid);
                return g.gameId && me?.championId
                    ? {
                          gameId: g.gameId,
                          championKey: String(me.championId),
                      }
                    : [];
            }),
        });

    /** Your run as a code for your premades. Desktop only: it needs your puuid. */
    async function shareCode() {
        const current = run();
        if (!current) throw new Error("Pas de run en cours.");
        const owner = await currentOwner();
        const history = (await getMatchHistory())?.games?.games ?? [];
        if (isOthersRun(owner, history)) throw new Error(OTHER_ACCOUNT);
        return encodeRunCode({ owner, run: current, sharedAt: Date.now() });
    }

    /**
     * Follows the run in a premade's code, or refreshes it with a newer one.
     * Games already read are kept while it is the same run. Returns an error
     * to show, or undefined.
     */
    function importCode(code: string) {
        const shared = decodeRunCode(code);
        if (!shared) return "Code illisible : copie-le en entier.";
        if (shared.owner.puuid === me()?.puuid) {
            return "C'est ton propre code.";
        }

        const previous = followed()[shared.owner.puuid];
        if (
            previous &&
            previous.run.startedAt === shared.run.startedAt &&
            previous.sharedAt > shared.sharedAt
        ) {
            return "Tu as déjà un code plus récent pour cette run.";
        }

        if (previous && previous.run.startedAt > shared.run.startedAt) {
            return "Ce code vient d'une run plus ancienne que celle que tu suis.";
        }

        const sameRun = previous?.run.startedAt === shared.run.startedAt;
        setStored((s) => ({
            ...s,
            followed: {
                ...s.followed,
                [shared.owner.puuid]: {
                    owner: shared.owner,
                    sharedAt: shared.sharedAt,
                    run: {
                        ...shared.run,
                        onlyBox: previous?.run.onlyBox ?? true,
                    },
                    games: sameRun ? previous!.games : {},
                },
            },
        }));
        void syncGames();
        return undefined;
    }

    function unfollow(puuid: string) {
        setStored((s) => {
            const rest = { ...s.followed };
            delete rest[puuid];
            return { ...s, followed: rest };
        });
    }

    /**
     * The ally slot of a player in champion select: yours, a followed
     * premade's, or someone else's. Outside champion select every ally slot
     * is yours.
     */
    function slotOwner(
        team: "ally" | "opponent" | undefined,
        index: number,
    ): "me" | string | undefined {
        if (team === "opponent") return undefined;
        if (clientState() !== ClientState.InChampSelect) return "me";
        const cell = champSelectSession.myTeam?.[index];
        if (!cell || team === undefined) return "me";
        if (cell.cellId === champSelectSession.localPlayerCellId) return "me";
        return cell.puuid && followed()[cell.puuid] ? cell.puuid : undefined;
    }

    /** The box the draft table is limited to for this slot, if any: yours
     * when no team is given. */
    function boxFilterFor(
        team: "ally" | "opponent" | undefined,
        index: number,
    ): BoxFilter | undefined {
        const owner = slotOwner(team, index);
        if (owner === undefined) return undefined;

        if (owner === "me") {
            const current = run();
            if (!current?.onlyBox || state()?.wiped) return undefined;
            return {
                mode: current.mode,
                roles: current.roles,
                alive: aliveKeys(),
                showAll: () => setOnlyBox(false),
            };
        }

        const entry = followed()[owner];
        const entryState = followedStates()[owner];
        if (!entry?.run.onlyBox || !entryState || entryState.wiped) {
            return undefined;
        }
        return {
            owner: entry.owner.name,
            mode: entry.run.mode,
            roles: entry.run.roles,
            alive: new Set(entryState.box.map((c) => c.key)),
            showAll: () => setFollowedOnlyBox(owner, false),
        };
    }

    const [syncing, setSyncing] = createSignal(false);
    const [syncError, setSyncError] = createSignal<string>();
    const [lastSync, setLastSync] = createSignal<number>();

    // Games that could not be read this session, by `puuid:gameId`, not
    // asked for again
    const unreadable = new Set<string>();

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

    /**
     * Reads the new games of your run and of every followed premade. A game
     * played together is fetched once for all.
     */
    async function syncOnce() {
        if (!isDesktop) return;
        const current = run();
        const following = Object.values(followed());
        if (!current && following.length === 0) return;

        setSyncing(true);
        setSyncError(undefined);
        try {
            const fetched = new Map<
                number,
                { game: LcuGame; timeline?: LcuTimeline } | null
            >();
            async function fetchGame(gameId: number) {
                if (!fetched.has(gameId)) {
                    const game = await getMatch(gameId);
                    const timeline = game
                        ? await getMatchTimeline(gameId).catch(() => null)
                        : null;
                    fetched.set(
                        gameId,
                        game ? { game, timeline: timeline ?? undefined } : null,
                    );
                }
                return fetched.get(gameId);
            }

            async function readGames(
                puuid: string,
                history: LcuGame[],
                startedAt: number,
                known: Record<string, NuzlockeGame>,
            ) {
                const pending = pendingNuzlockeGameIds(
                    history,
                    startedAt,
                    new Set(Object.keys(known).map(Number)),
                ).filter((id) => !unreadable.has(`${puuid}:${id}`));

                const games: Record<string, NuzlockeGame> = {};
                for (const gameId of pending) {
                    const entry = await fetchGame(gameId);
                    // Read again when `playedGame` tells it is complete
                    if (entry && awaitsTimeline(entry.game, entry.timeline)) {
                        awaitGame(gameId);
                        continue;
                    }
                    const parsed = entry
                        ? parseNuzlockeGame(entry.game, entry.timeline, puuid)
                        : undefined;
                    if (parsed) games[gameId] = parsed;
                    else unreadable.add(`${puuid}:${gameId}`);
                }
                return games;
            }

            const owner = await currentOwner();

            let others = false;
            if (current) {
                const history = (await getMatchHistory())?.games?.games ?? [];
                others = isOthersRun(owner, history);
                const games = others
                    ? {}
                    : await readGames(
                          owner.puuid,
                          history,
                          current.startedAt,
                          stored().games,
                      );
                setStored((s) => {
                    // The run may have ended while the games were read
                    if (others || s.run?.startedAt !== current.startedAt) {
                        return s;
                    }
                    const all = { ...s.games, ...games };
                    const runOwner =
                        s.runOwner ??
                        (Object.keys(all).length ? owner.puuid : undefined);
                    return Object.keys(games).length || runOwner !== s.runOwner
                        ? { ...s, runOwner, games: all }
                        : s;
                });
            }

            for (const entry of following) {
                const puuid = entry.owner.puuid;
                const history = await getPlayerMatchHistory(puuid);
                const games = await readGames(
                    puuid,
                    history?.games?.games ?? [],
                    entry.run.startedAt,
                    entry.games,
                );
                if (!Object.keys(games).length) continue;
                setStored((s) => {
                    const latest = s.followed[puuid];
                    if (latest?.run.startedAt !== entry.run.startedAt) return s;
                    return {
                        ...s,
                        followed: {
                            ...s.followed,
                            [puuid]: {
                                ...latest,
                                games: { ...latest.games, ...games },
                            },
                        },
                    };
                });
            }

            setLastSync(Date.now());
            if (others) setSyncError(OTHER_ACCOUNT);
        } catch (e) {
            setSyncError(e instanceof Error ? e.message : String(e));
            logError("nuzlocke-sync", e);
        } finally {
            setSyncing(false);
        }
    }

    // The last game is in the history by the time you are back in the menu,
    // and champion select is when the premades' boxes matter
    createEffect(
        on(
            () =>
                [
                    clientState(),
                    run()?.startedAt,
                    Object.keys(followed()).length,
                    playedGame(),
                ] as const,
            ([client]) => {
                if (
                    client === ClientState.MainMenu ||
                    client === ClientState.InChampSelect
                ) {
                    void syncGames();
                }
            },
        ),
    );

    const ctx = {
        run,
        state,
        followed,
        followedStates,
        pastRuns: () => stored().pastRuns,
        aliveKeys,
        canPlay,
        drawStarters,
        startRun,
        endRun,
        revive: (slot: BoxSlot) => act("revive", slot),
        capture: (slot: BoxSlot) => act("capture", slot),
        kill: (slot: BoxSlot) => act("kill", slot),
        undoLastAction,
        toggleIgnored,
        setNickname,
        setOnlyBox,
        setFollowedOnlyBox,
        shareCode,
        importCode,
        unfollow,
        boxFilterFor,
        /** Asked for by hand: what could not be read is tried again. */
        syncGames: () => {
            unreadable.clear();
            return syncGames();
        },
        syncing,
        syncError,
        lastSync,
    };

    const debug = ((window as any).DRAFTGAP_DEBUG ??= {});
    debug.nuzlocke = {
        ...ctx,
        encodeRunCode,
        /** Adds games by hand, to try the view without the client. */
        addGames: (games: NuzlockeGame[], puuid?: string) =>
            setStored((s) => {
                const byId = Object.fromEntries(
                    games.map((g) => [g.gameId, g]),
                );
                if (!puuid) return { ...s, games: { ...s.games, ...byId } };
                const entry = s.followed[puuid];
                if (!entry) return s;
                return {
                    ...s,
                    followed: {
                        ...s.followed,
                        [puuid]: {
                            ...entry,
                            games: { ...entry.games, ...byId },
                        },
                    },
                };
            }),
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
