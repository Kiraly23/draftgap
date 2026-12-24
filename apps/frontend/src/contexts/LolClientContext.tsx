import {
    batch,
    createContext,
    createEffect,
    createMemo,
    createSignal,
    JSX,
    onCleanup,
    useContext,
    untrack,
} from "solid-js";
import { createStore } from "solid-js/store";
import {
    getChampSelectSession,
    getCurrentSummoner,
    getGameflowSession,
    getGridChampions,
    getMatchHistory,
    getMatchTimeline,
    getPickableChampionIds,
} from "../api/lcu-api";
import { getRoleFromString, Role } from "@draftgap/core/src/models/Role";
import { Team } from "@draftgap/core/src/models/Team";
import {
    isLivePhase,
    parseGameflowSession,
} from "@draftgap/core/src/live/live-game";
import {
    LolChampSelectChampSelectPlayerSelection,
    LolChampSelectChampSelectSession,
    LolSummonerSummoner,
} from "../types/Lcu";
import {
    createImportFavouritePicksSuccessToast,
    createImportFavouritePicksToast,
} from "../utils/toast";
import { useDraft } from "./DraftContext";
import { useMedia } from "../hooks/useMedia";
import { useUser } from "./UserContext";
import { LolalyticsRole } from "../../../dataset/src/lolalytics/roles";
import { logError } from "../utils/log";
import { measure } from "../utils/timings";
import { startPolling } from "../utils/poll";
import { createPatience } from "../utils/patience";
import { createPlayedGameWatcher } from "../utils/playedGame";
import { createAccountTracker } from "../utils/accountTracker";
import { useDraftFilters } from "./DraftFiltersContext";

const createChampSelectSession = (): LolChampSelectChampSelectSession => ({
    actions: [],
    allowBattleBoost: false,
    allowDuplicatePicks: false,
    allowLockedEvents: false,
    allowSkinSelection: false,
    bans: {
        myTeamBans: [],
        numBans: 0,
        theirTeamBans: [],
    },
    benchChampionIds: [],
    benchEnabled: false,
    boostableSkinCount: 0,
    chatDetails: {
        chatRoomName: "",
        chatRoomPassword: "",
    },
    counter: 0,
    entitledFeatureState: {
        additionalRerolls: 0,
        unlockedSkinIds: [],
    },
    gameId: 0,
    hasSimultaneousBans: false,
    hasSimultaneousPicks: false,
    isCustomGame: false,
    isSpectating: false,
    localPlayerCellId: 0,
    lockedEventIndex: 0,
    myTeam: [],
    recoveryCounter: 0,
    rerollsRemaining: 0,
    skipChampionSelect: false,
    theirTeam: [],
    timer: {
        adjustedTimeLeftInPhase: 0,
        internalNowInEpochMs: 0,
        isInfinite: false,
        phase: "",
        totalTimeInPhase: 0,
    },
    trades: [],
});

export function roleFromPosition(position: string): Role | undefined {
    return (
        {
            top: Role.Top,
            jungle: Role.Jungle,
            middle: Role.Middle,
            bottom: Role.Bottom,
            utility: Role.Support,
        } as Record<string, Role>
    )[position];
}

export const ClientState = {
    NotFound: "NotFound",
    MainMenu: "MainMenu",
    InChampSelect: "InChampSelect",
    /** A game is loading or being played. */
    InGame: "InGame",
    Disabled: "Disabled",
} as const;

export type ClientState = (typeof ClientState)[keyof typeof ClientState];

/** The structure of a gameflow session, without who is in it. */
function describeSession(session: unknown, puuid: string) {
    const s = (session ?? {}) as Record<string, any>;
    const data = (s.gameData ?? {}) as Record<string, any>;
    const team = (value: unknown) =>
        Array.isArray(value)
            ? `${value.length} [${Object.keys(value[0] ?? {}).join(",")}]`
            : typeof value;
    return JSON.stringify({
        phase: s.phase,
        gameId: typeof data.gameId,
        queue: typeof data.queue?.id,
        teamOne: team(data.teamOne),
        teamTwo: team(data.teamTwo),
        selections: team(data.playerChampionSelections),
        puuidKnown: Boolean(puuid),
    });
}

export const createLolClientContext = () => {
    const { isDesktop } = useMedia();
    const {
        pickChampion,
        hoverChampion,
        select,
        resetAll,
        allyTeam,
        opponentTeam,
        bans,
        setBans,
        setOwnedChampions,
    } = useDraft();
    const { account: shownAccount, setAccount, isFavourite, setFavourite } =
        useUser();
    const { enterChampSelect, leaveChampSelect } = useDraftFilters();

    const [clientState, setClientState] = createSignal<ClientState>(
        ClientState.NotFound,
    );
    const [clientError, setClientError] = createSignal<string | undefined>();
    const [champSelectSession, setChampSelectSession] =
        createStore<LolChampSelectChampSelectSession>(
            createChampSelectSession(),
        );
    /** The client's gameflow session while a game is on. */
    const [gameflowSession, setGameflowSession] = createSignal<unknown>();
    const [hasCurrentSummoner, setHasCurrentSummoner] = createSignal(false);
    const [currentSummoner, setCurrentSummoner] =
        createStore<LolSummonerSummoner>({
            displayName: "",
            internalName: "",
            percentCompleteForNextLevel: 0,
            profileIconId: 0,
            puuid: "",
            rerollPoints: {
                currentPoints: 0,
                maxRolls: 0,
                numberOfRolls: 0,
                pointsCostToRoll: 0,
                pointsToReroll: 0,
            },
            summonerId: 0,
            summonerLevel: 0,
            xpSinceLastLevel: 0,
            xpUntilNextLevel: 0,
            accountId: "",
            nameChangeFlag: false,
            privacy: "",
        });

    const updateChampSelectSession = (
        session: LolChampSelectChampSelectSession,
        firstTime = false,
    ) => {
        const nextPick = session.actions
            .flat()
            .find((a) => a.type === "pick" && !a.completed);

        const getRole = (role: string) => {
            return {
                top: Role.Top,
                jungle: Role.Jungle,
                bottom: Role.Bottom,
                middle: Role.Middle,
                utility: Role.Support,
            }[role];
        };

        const positions = new Map(
            firstTime
                ? []
                : champSelectSession.myTeam.map((s) => [
                      s.cellId,
                      s.assignedPosition,
                  ]),
        );
        // What the client said last time, by player: a slot filled by hand is
        // only overwritten when the client has something new to say about it
        const choices = new Map(
            firstTime
                ? []
                : [
                      ...champSelectSession.myTeam,
                      ...champSelectSession.theirTeam,
                  ].map((s) => [
                      s.cellId,
                      { locked: s.championId, intent: s.championPickIntent },
                  ]),
        );
        const positionChanged = (s: LolChampSelectChampSelectPlayerSelection) =>
            positions.has(s.cellId) &&
            positions.get(s.cellId) !== s.assignedPosition;

        const processSelection = (
            selection: LolChampSelectChampSelectPlayerSelection,
            team: Team,
            index: number,
        ) => {
            const teamPicks = team === "ally" ? allyTeam : opponentTeam;

            const role = selection.assignedPosition
                ? getRole(selection.assignedPosition)
                : undefined;

            if (selection.championId) {
                const championKey = selection.championId.toString();
                if (teamPicks[index].championKey === championKey) {
                    // Entered by hand, and now locked for real
                    const before = choices.get(selection.cellId);
                    const justLocked =
                        !!before && before.locked !== selection.championId;
                    // Two players swapped positions after picking. Only a
                    // change from the client counts: a role set by hand stays
                    if (
                        role !== undefined &&
                        (positionChanged(selection) ||
                            (justLocked && teamPicks[index].role !== role))
                    ) {
                        pickChampion(team, index, championKey, role, {
                            updateSelection: false,
                            resetFilters: false,
                            reportEvent: false,
                            updateView: false,
                        });
                    }
                    return justLocked;
                }
                const resetFilters =
                    hasCurrentSummoner() &&
                    currentSummoner.summonerId === selection.summonerId;
                pickChampion(team, index, championKey, role, {
                    updateSelection: false,
                    resetFilters,
                });

                return true;
            } else {
                let championKey = undefined;
                if (
                    selection.championPickIntent &&
                    selection.summonerId !== currentSummoner.summonerId
                ) {
                    championKey = selection.championPickIntent.toString();
                }
                const before = choices.get(selection.cellId);
                const setByHand =
                    teamPicks[index].championKey !== undefined &&
                    !!before &&
                    !before.locked &&
                    before.intent === selection.championPickIntent;
                if (setByHand) return false;
                if (
                    teamPicks[index].championKey !== undefined ||
                    teamPicks[index].hoverKey !== championKey ||
                    (championKey &&
                        role !== undefined &&
                        positionChanged(selection))
                ) {
                    hoverChampion(team, index, championKey, role);
                }
            }

            return false;
        };

        batch(() => {
            let draftChanged = firstTime;
            for (let i = 0; i < session.myTeam.length; i++) {
                const selection = session.myTeam[i];
                draftChanged =
                    processSelection(selection, "ally", i) || draftChanged;
            }
            for (let i = 0; i < session.theirTeam.length; i++) {
                const selection = session.theirTeam[i];
                draftChanged =
                    processSelection(selection, "opponent", i) || draftChanged;
            }

            // Handle bans
            const bannedChampions = session.actions
                .flat()
                .map((a) =>
                    a.completed && a.type === "ban"
                        ? String(a.championId)
                        : null,
                )
                .filter(Boolean) as string[];
            if (
                bannedChampions.length !== bans.length ||
                bannedChampions.some((b, i) => b !== bans[i])
            ) {
                setBans(bannedChampions);
            }

            // Set next pick if draft has changed
            if (nextPick && draftChanged) {
                const nextPickTeamSelection = nextPick.isAllyAction
                    ? session.myTeam
                    : session.theirTeam;
                const index = nextPickTeamSelection.findIndex(
                    (s) => s.cellId === nextPick.actorCellId,
                );

                // Only update next pick if ally
                // Irritating to have it update when opponent picks
                if (nextPick.isAllyAction) {
                    select(
                        nextPick.isAllyAction ? "ally" : "opponent",
                        index,
                        false,
                    );
                }
            }

            setChampSelectSession(session);
        });
    };

    // Changes with each champion select and each stop: an answer that comes
    // back under another number is about a draft that is over
    let draftEntry = 0;

    const checkImportFavourites = async () => {
        const DRAFTGAP_IMPORT_FAVOURITES_LAST_ASKED =
            "draftgap-import-favourites-last-asked";
        const lastAsked = localStorage.getItem(
            DRAFTGAP_IMPORT_FAVOURITES_LAST_ASKED,
        );
        if (lastAsked) {
            const lastAskedDate = new Date(lastAsked);
            const now = new Date();
            const ONE_WEEK = 1000 * 60 * 60 * 24 * 7;
            if (now.getTime() - lastAskedDate.getTime() < ONE_WEEK) {
                return;
            }
        }

        const entry = draftEntry;
        const gridChampions = await getGridChampions();
        if (entry !== draftEntry) return;
        if (!gridChampions) {
            console.error("Failed to get grid champions");
            return;
        }

        const lolFavourites = gridChampions?.flatMap((c) =>
            c.positionsFavorited.map((p) => ({
                championKey: c.id.toString(),
                role: getRoleFromString(p as LolalyticsRole),
            })),
        );

        const nonFavouritePicks = lolFavourites.filter(
            (f) => !isFavourite(f.championKey, f.role),
        );

        if (!nonFavouritePicks.length) {
            return;
        }

        const owner = shownAccount();
        createImportFavouritePicksToast(() => {
            // The toast can outlive the account it was shown for
            if (shownAccount() !== owner) return;
            for (const nonFavourite of nonFavouritePicks) {
                setFavourite(nonFavourite.championKey, nonFavourite.role, true);
            }

            createImportFavouritePicksSuccessToast(nonFavouritePicks.length);
        });

        localStorage.setItem(
            DRAFTGAP_IMPORT_FAVOURITES_LAST_ASKED,
            new Date().toISOString(),
        );
    };

    const updateUnownedChampions = async () => {
        const entry = draftEntry;
        const ownedChampions = await getPickableChampionIds();
        if (entry !== draftEntry) return;
        if (!ownedChampions) {
            console.error("Failed to get owned champions");
            return;
        }

        setOwnedChampions(new Set(ownedChampions.map((c) => String(c))));
    };

    let stopPolling: (() => void) | undefined;
    const account = createAccountTracker<LolSummonerSummoner>({
        read: getCurrentSummoner,
        apply: (summoner) =>
            batch(() => {
                if (summoner) {
                    setCurrentSummoner(summoner);
                    // With it, so nothing is read under another's name
                    setAccount(summoner.puuid);
                } else setCurrentSummoner("puuid", "");
                setHasCurrentSummoner(!!summoner);
            }),
    });

    /** The last game played, once the client's history has it. */
    // Told twice for the same game, it is read twice: a screen asks again when
    // its own read failed
    const [playedGame, setPlayedGame] = createSignal<number | undefined>(
        undefined,
        { equals: false },
    );
    const played = createPlayedGameWatcher({
        read: async (gameId, listed) => {
            try {
                const history = listed ? null : await getMatchHistory(0, 4);
                if (
                    !listed &&
                    !history?.games?.games?.some((g) => g.gameId === gameId)
                ) {
                    return "missing";
                }
            } catch {
                // Asked again at the next try
                return "missing";
            }
            const timeline = await getMatchTimeline(gameId).catch(() => null);
            return timeline ? "complete" : "partial";
        },
        found: setPlayedGame,
    });

    const startLolClientIntegration = () => {
        if (!isDesktop) return;

        // Called from an effect: what a step reads must not run it again,
        // and a second start must not leave two loops running
        stopPolling?.();
        stopPolling = untrack(() => startPolling(update));
    };

    const patience = createPatience();
    const pollDelay = () => {
        return {
            [ClientState.MainMenu]: 1000,
            [ClientState.InChampSelect]: 500,
            // Nothing in the session changes once the game has loaded
            [ClientState.InGame]: 3000,
            [ClientState.NotFound]: 2000,
            [ClientState.Disabled]: 2000,
        }[clientState()];
    };

    const update = async (active: () => boolean) => {
        try {
            const inMenu = clientState() === ClientState.MainMenu;
            const justRead = await account.check(inMenu, active);
            if (!active()) return 0;

            const session = await getChampSelectSession();
            if (!active()) return 0;
            if (session == null) {
                // Outside champion select, a game may be loading or on
                const flow = await getGameflowSession();
                if (!active()) return 0;
                const next = isLivePhase(
                    (flow as { phase?: unknown } | null)?.phase,
                )
                    ? ClientState.InGame
                    : ClientState.MainMenu;
                // A game reached without its draft, on any account
                if (next === ClientState.InGame && inMenu && !justRead) {
                    await account.enter(active);
                    if (!active()) return 0;
                }

                if (
                    clientState() !== ClientState.MainMenu &&
                    clientState() !== ClientState.InGame
                ) {
                    setBans([]);
                    setOwnedChampions(new Set<string>());
                }
                if (clientState() === ClientState.InChampSelect) {
                    draftEntry++;
                    leaveChampSelect();
                }

                batch(() => {
                    setGameflowSession(
                        next === ClientState.InGame ? flow : undefined,
                    );
                    setClientState(next);
                });
                const gameId = liveGame()?.gameId;
                if (gameId !== undefined) played.playing(gameId);
                if (next === ClientState.MainMenu) {
                    await played.check(active);
                    if (!active()) return 0;
                }
            } else {
                if (clientState() !== ClientState.InChampSelect && !justRead) {
                    await account.enter(active);
                    if (!active()) return 0;
                }
                const start = performance.now();
                const entering = clientState() !== ClientState.InChampSelect;
                const picked = () =>
                    [...allyTeam, ...opponentTeam]
                        .map((p) => p.championKey)
                        .join();
                const [picks, banned] = [picked(), bans.join()];
                batch(() => {
                    if (clientState() !== ClientState.InChampSelect) {
                        draftEntry++;
                        updateUnownedChampions();
                        checkImportFavourites();
                        resetAll();
                        setBans([]);
                    }

                    // The position the game gave you feeds the hints
                    // (bans, pick order, recommended pick), never the
                    // table's filter; none in blind pick, where the
                    // duo's role or the preference stands. Read each
                    // time: players can swap positions
                    const me = session.myTeam.find(
                        (s) => s.cellId === session.localPlayerCellId,
                    );
                    enterChampSelect(
                        me?.assignedPosition
                            ? roleFromPosition(me.assignedPosition)
                            : undefined,
                    );

                    updateChampSelectSession(
                        session,
                        clientState() !== ClientState.InChampSelect,
                    );
                    setClientState(ClientState.InChampSelect);
                });
                if (entering) measure("enter", start);
                else if (picked() !== picks) measure("pick", start);
                else if (bans.join() !== banned) measure("ban", start);
            }
            patience.succeeded();
            setClientError(undefined);
        } catch (e) {
            if (!active()) return 0;
            // About 2 s in a draft and 15 s in a game
            const allowed =
                {
                    [ClientState.InChampSelect as string]: 3,
                    [ClientState.InGame as string]: 5,
                }[clientState()] ?? 0;
            if (!patience.failed(allowed)) return pollDelay();
            if (clientState() === ClientState.InChampSelect) {
                leaveChampSelect();
            }
            // Another account may be logged in when the client is back
            draftEntry++;
            account.forget();
            setClientState(ClientState.NotFound);

            setClientError((e as any).toString());
            logError("client", e);
        }

        return pollDelay();
    };

    const stopLolClientIntegration = () => {
        stopPolling?.();
        stopPolling = undefined;
        draftEntry++;
        leaveChampSelect();
        account.forget();
        setClientState(ClientState.Disabled);
    };

    onCleanup(() => {
        stopLolClientIntegration();
        setClientState(ClientState.NotFound);
    });

    /** The game being loaded or played, seen from you. */
    const liveGame = createMemo(() =>
        clientState() === ClientState.InGame
            ? parseGameflowSession(gameflowSession(), currentSummoner.puuid)
            : undefined,
    );

    // A game the session cannot be read for would leave the game tab
    // closed with no sign why: write its shape, not its players, to the log
    createEffect(() => {
        if (clientState() !== ClientState.InGame || liveGame()) return;
        logError(
            "live",
            `Could not read the game session: ${describeSession(
                gameflowSession(),
                currentSummoner.puuid,
            )}`,
        );
    });

    const debug = ((window as any).DRAFTGAP_DEBUG ??= {});
    debug.live = {
        /** Shows a game as if the client were in it, to try the view. */
        show: (session: unknown, puuid: string) =>
            batch(() => {
                setCurrentSummoner("puuid", puuid);
                setGameflowSession(session);
                setClientState(ClientState.InGame);
            }),
        end: () =>
            batch(() => {
                setGameflowSession(undefined);
                setClientState(ClientState.MainMenu);
            }),
    };

    return {
        clientState,
        champSelectSession,
        currentSummoner,
        liveGame,
        playedGame,
        /** Tells `playedGame` once this game has its timeline. */
        awaitGame: played.awaiting,
        startLolClientIntegration,
        stopLolClientIntegration,
        clientError,
    };
};

export const LolClientContext =
    createContext<ReturnType<typeof createLolClientContext>>();

export function LolClientProvider(props: { children: JSX.Element }) {
    const ctx = createLolClientContext();

    return (
        <LolClientContext.Provider value={ctx}>
            {props.children}
        </LolClientContext.Provider>
    );
}

export const useLolClient = () => {
    const useCtx = useContext(LolClientContext);
    if (!useCtx) throw new Error("No LolClientContext found");

    return useCtx;
};
