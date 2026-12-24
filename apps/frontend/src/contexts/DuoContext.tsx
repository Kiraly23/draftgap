import {
    JSXElement,
    createContext,
    createEffect,
    createMemo,
    createSignal,
    on,
    onCleanup,
    useContext,
} from "solid-js";
import { Role } from "@draftgap/core/src/models/Role";
import {
    Ally,
    DEFAULT_RULES,
    DuoGame,
    DuoPlayer,
    DuoQueue,
    RankSnapshot,
    SessionRules,
    addSnapshot,
    currentSession,
    findFriend,
    findPlayer,
    frequentAllies,
    parseDuoGame,
    parseRankedStats,
    pendingDuoGameIds,
    queueOf,
    sameRiotId,
    sessionVerdict,
} from "@draftgap/core/src/duo/duo";
import {
    DuoGameAnalysis,
    GAME_ANALYSIS_VERSION,
    analyzeDuoGame,
} from "@draftgap/core/src/duo/game-analysis";
import {
    LcuGame,
    awaitsTimeline,
    findMe,
} from "@draftgap/core/src/focus/lcu-games";
import { ClientState, useLolClient } from "./LolClientContext";
import { useNuzlocke } from "./NuzlockeContext";
import { useMedia } from "../hooks/useMedia";
import { logError } from "../utils/log";
import { isRunAccount } from "../utils/runAccount";
import { asRecord, readStored, writeStored } from "../utils/storage";
import { LolSummonerSummoner } from "../types/Lcu";
import { isPresetPartner, RUSH_PRESET } from "./duoPreset";
import {
    getCurrentSummoner,
    getFriends,
    getMatch,
    getMatchHistory,
    getMatchTimeline,
    getRankedStats,
} from "../api/lcu-api";

const DUO_KEY = "draftgap-duo";
/** Older games read per sync: each costs two requests to the client. */
const ANALYSES_PER_SYNC = 5;

/** What can be noted about a game, to see what keeps losing them. */
export const CAUSES = [
    "Draft",
    "Lane",
    "Jungle early",
    "Objectifs",
    "Teamfights",
    "Équipe (AFK, tilt)",
] as const;
export type Cause = (typeof CAUSES)[number];

export type GameNote = { cause?: Cause; note?: string };

export type DuoSetup = {
    /**
     * The account the climb is played on: another one logged in is not read,
     * so a main account's rank never mixes into the rush's. Absent on a duo
     * set up before this existed, until its first sync.
     */
    me?: DuoPlayer;
    partner: DuoPlayer;
    myRole: Role;
    partnerRole: Role;
    /** Games from then on count. */
    since: number;
    rules: SessionRules;
};

type Stored = {
    setup?: DuoSetup;
    /** Games played together, by game id. */
    games: Record<string, DuoGame>;
    /** Your solo/duo games without the partner, not read again. */
    solo: number[];
    notes: Record<string, GameNote>;
    /** What each game together says, read from its timeline, by game id. */
    analyses: Record<string, DuoGameAnalysis>;
    ranks: { me: RankSnapshot[]; partner: RankSnapshot[] };
    /** What each duo works on, by both players and week start. */
    themes: Record<string, string>;
};

const emptyStored = (): Stored => ({
    games: {},
    solo: [],
    notes: {},
    analyses: {},
    ranks: { me: [], partner: [] },
    themes: {},
});

type DuoPlayers = Pick<DuoSetup, "me" | "partner">;

const themeKey = (duo: DuoPlayers, week: string | number) =>
    `${duo.me?.puuid ?? ""}:${duo.partner.puuid}:${week}`;

/** The themes written before this duo's account was known, given to it. */
function claimThemes(themes: Record<string, string>, duo: DuoPlayers) {
    const unclaimed = themeKey({ partner: duo.partner }, "");
    if (!duo.me) return themes;
    const claimed = { ...themes };
    for (const [key, theme] of Object.entries(themes)) {
        if (!key.startsWith(unclaimed)) continue;
        delete claimed[key];
        claimed[themeKey(duo, key.slice(unclaimed.length))] ??= theme;
    }
    return claimed;
}

function parseJournal(value: unknown): Stored {
    const parsed: Partial<Stored> = asRecord(value);
    const setup = parsed.setup?.partner ? parsed.setup : undefined;
    return {
        ...emptyStored(),
        ...parsed,
        ranks: {
            me: parsed.ranks?.me ?? [],
            partner: parsed.ranks?.partner ?? [],
        },
        // Kept by week alone before: they are the current duo's
        themes: Object.fromEntries(
            Object.entries(parsed.themes ?? {}).map(([key, theme]) => [
                setup && /^\d+$/.test(key) ? themeKey(setup, key) : key,
                theme,
            ]),
        ),
    };
}

/** Two weeks back, at midnight: a new duo sees its last games at once. */
export function defaultSince() {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - 14);
    return date.getTime();
}

/** Whether games read for one setup still belong to the other. */
const isSameDuo = (a: DuoSetup | undefined, b: DuoSetup) =>
    a?.me?.puuid === b.me?.puuid &&
    a?.partner.puuid === b.partner.puuid &&
    a?.since === b.since;

/** The logged-in account, by Riot ID. */
function accountOf(
    summoner: Partial<LolSummonerSummoner> | null | undefined,
): DuoPlayer | undefined {
    if (!summoner?.puuid) return undefined;
    const name = summoner.gameName
        ? summoner.tagLine
            ? `${summoner.gameName}#${summoner.tagLine}`
            : summoner.gameName
        : summoner.displayName || "Ce compte";
    return { puuid: summoner.puuid, name };
}

export function createDuoContext() {
    const { clientState, currentSummoner, playedGame, awaitGame } = useLolClient();
    const nuzlocke = useNuzlocke();
    const { isDesktop } = useMedia();

    const [stored, setStored] = createSignal<Stored>(
        readStored(DUO_KEY, parseJournal, emptyStored),
    );
    createEffect(() => void writeStored(DUO_KEY, stored()));

    // One memo per part of the store: a note or a theme written leaves the
    // games, and everything computed from them, alone
    const setup = createMemo(() => stored().setup);
    const gameMap = createMemo(() => stored().games);
    const notes = createMemo(() => stored().notes);
    const analyses = createMemo(() => stored().analyses);
    const ranks = createMemo(() => stored().ranks);
    const partnerPuuid = createMemo(() => setup()?.partner.puuid);
    const allThemes = createMemo(() => stored().themes);
    /** This duo's themes, by week start. */
    const themes = createMemo(() => {
        const duo = setup();
        if (!duo) return {};
        const prefix = themeKey(duo, "");
        return Object.fromEntries(
            Object.entries(allThemes()).flatMap(([key, theme]) =>
                key.startsWith(prefix)
                    ? [[key.slice(prefix.length), theme]]
                    : [],
            ),
        ) as Record<string, string>;
    });

    const allGames = createMemo(() =>
        Object.values(gameMap()).sort((a, b) => b.playedAt - a.playedAt),
    );
    const gamesIn = (queue: DuoQueue) =>
        allGames().filter((g) => queueOf(g) === queue);
    const rankedGames = createMemo(() => gamesIn("ranked"));
    const normalGames = createMemo(() => gamesIn("normal"));

    // The queue the page shows: the one picked, else ranked once there is any
    const [pickedQueue, setQueue] = createSignal<DuoQueue>();
    const queue = (): DuoQueue =>
        // Without normal games the switch is hidden: no way back from there
        !normalGames().length
            ? "ranked"
            : (pickedQueue() ?? (rankedGames().length ? "ranked" : "normal"));
    /** The games of the queue shown, latest first. */
    const games = createMemo(() =>
        queue() === "ranked" ? rankedGames() : normalGames(),
    );

    // The session's verdict moves with the clock: a pause runs out
    const [now, setNow] = createSignal(Date.now());
    const clock = setInterval(() => setNow(Date.now()), 30_000);
    onCleanup(() => clearInterval(clock));

    const session = createMemo(() => currentSession(games(), now()));
    const verdict = createMemo(() =>
        sessionVerdict(session(), setup()?.rules ?? DEFAULT_RULES, now()),
    );

    async function start(next: Omit<DuoSetup, "rules" | "me">) {
        const me = await myAccount().catch(() => undefined);
        setStored((s) => {
            const sameAccount =
                !s.setup?.me || !me || s.setup.me.puuid === me.puuid;
            const samePartner =
                sameAccount && s.setup?.partner.puuid === next.partner.puuid;
            return {
                ...s,
                setup: {
                    ...next,
                    me: me ?? s.setup?.me,
                    rules: s.setup?.rules ?? DEFAULT_RULES,
                },
                // An earlier start keeps the games too: the client's history
                // may no longer have them. The sync adds the older ones
                games: samePartner
                    ? Object.fromEntries(
                          Object.entries(s.games).filter(
                              ([, g]) => g.playedAt >= next.since,
                          ),
                      )
                    : {},
                solo: samePartner ? s.solo : [],
                analyses: samePartner ? s.analyses : {},
                // The account may only be known from now on
                themes:
                    samePartner && !s.setup?.me
                        ? claimThemes(s.themes, { ...next, me })
                        : s.themes,
                ranks: samePartner
                    ? s.ranks
                    : { me: sameAccount ? s.ranks.me : [], partner: [] },
            };
        });
        void sync();
    }

    function stop() {
        setStored(emptyStored());
    }

    function setRules(rules: SessionRules) {
        setStored((s) =>
            s.setup ? { ...s, setup: { ...s.setup, rules } } : s,
        );
    }

    function setNote(gameId: number, note: GameNote) {
        setStored((s) => {
            const notes = { ...s.notes };
            const merged = { ...notes[gameId], ...note };
            if (!merged.cause && !merged.note?.trim()) delete notes[gameId];
            else notes[gameId] = merged;
            return { ...s, notes };
        });
    }

    function setTheme(weekStart: number, theme: string) {
        setStored((s) => {
            if (!s.setup) return s;
            const themes = { ...s.themes };
            const key = themeKey(s.setup, weekStart);
            if (theme.trim()) themes[key] = theme;
            else delete themes[key];
            return { ...s, themes };
        });
    }

    const [syncing, setSyncing] = createSignal(false);
    const [syncError, setSyncError] = createSignal<string>();
    const [lastSync, setLastSync] = createSignal<number>();
    // Games that could not be read this session, not asked for again
    const unreadable = new Set<number>();

    async function myAccount() {
        const account =
            accountOf(currentSummoner) ?? accountOf(await getCurrentSummoner());
        if (!account) throw new Error("Le client League n'est pas prêt.");
        return account;
    }

    async function myPuuid() {
        return (await myAccount()).puuid;
    }

    /** The account logged in, when it is not the one the rush is played on. */
    const [otherAccount, setOtherAccount] = createSignal<DuoPlayer>();

    async function readRank(puuid: string) {
        try {
            return parseRankedStats(await getRankedStats(puuid));
        } catch (e) {
            logError("duo-rank", e);
            return undefined;
        }
    }

    /** Set when the preset's partner was found nowhere yet. */
    const [presetMissing, setPresetMissing] = createSignal(false);
    // Games already searched for the preset's partner, not read again
    const searched = new Set<number>();

    /** The other half of the preset: in the friend list, or in the last games. */
    async function findPresetPartner(riotId: string) {
        try {
            const friend = findFriend(await getFriends(), riotId);
            if (friend) return friend;
        } catch (e) {
            logError("duo-friends", e);
        }
        const history = (await getMatchHistory(0, 19))?.games?.games ?? [];
        for (const g of history) {
            if (!g.gameId || searched.has(g.gameId)) continue;
            searched.add(g.gameId);
            const game = await getMatch(g.gameId);
            const found = game && findPlayer(game, riotId);
            if (found) return found;
        }
        return undefined;
    }

    /**
     * A Riot ID can change while the puuid stays: the duo set up under the
     * old names keeps working, and takes the new ones for display.
     */
    async function refreshNames(
        current: DuoSetup,
        account: DuoPlayer,
        partnerName: string,
    ) {
        const me =
            current.me && current.me.name !== account.name
                ? { ...current.me, name: account.name }
                : current.me;
        let partner = current.partner;
        if (!sameRiotId(partner.name, partnerName)) {
            const found = await findPresetPartner(partnerName);
            if (found?.puuid === partner.puuid) {
                partner = { ...partner, name: found.name };
            }
        }
        if (me === current.me && partner === current.partner) return;
        setStored((s) =>
            // The duo may have changed while the name was looked for
            isSameDuo(s.setup, current)
                ? { ...s, setup: { ...s.setup!, me, partner } }
                : s,
        );
    }

    /**
     * On either of the preset's accounts, sets the duo up by itself, from
     * that player's side: the partner's app gets the roles the other way
     * round. Not when it already is set up on this account (by the preset,
     * or on the setup screen). Returns whether it did: the new duo then
     * syncs on its own.
     */
    async function applyPreset() {
        try {
            const account = await myAccount();
            const side = sameRiotId(account.name, RUSH_PRESET.me)
                ? {
                      partner: RUSH_PRESET.partner,
                      myRole: RUSH_PRESET.myRole,
                      partnerRole: RUSH_PRESET.partnerRole,
                  }
                : isPresetPartner(account.name)
                  ? {
                        partner: RUSH_PRESET.me,
                        myRole: RUSH_PRESET.partnerRole,
                        partnerRole: RUSH_PRESET.myRole,
                    }
                  : undefined;
            if (!side) return false;
            const current = setup();
            if (current?.me?.puuid === account.puuid) {
                await refreshNames(current, account, side.partner);
                return false;
            }
            // Another account's duo, or one with someone else: replacing it
            // would erase its games, so that is left to the setup screen
            if (
                current &&
                (current.me || !sameRiotId(current.partner.name, side.partner))
            ) {
                return false;
            }
            const partner = await findPresetPartner(side.partner);
            // A duo picked by hand, or another account, during the search
            const unchanged = current
                ? isSameDuo(setup(), current)
                : !setup();
            if (!unchanged || (await myPuuid()) !== account.puuid) return false;
            setPresetMissing(!partner);
            if (!partner) return false;
            // The same name on another account: its games stay
            if (current && current.partner.puuid !== partner.puuid) return false;
            const samePartner = current?.partner.puuid === partner.puuid;
            await start({
                partner,
                myRole: side.myRole,
                partnerRole: side.partnerRole,
                since: samePartner ? current!.since : defaultSince(),
            });
            return true;
        } catch (e) {
            logError("duo-preset", e);
            return false;
        }
    }

    // Games whose analysis could not be read this session, not asked again
    const unanalyzable = new Set<number>();
    const [analyzing, setAnalyzing] = createSignal<ReadonlySet<number>>(
        new Set(),
    );

    async function readAnalysis(
        gameId: number,
        me: string,
        partner: string,
        game?: LcuGame | null,
    ) {
        let full: LcuGame | null | undefined;
        try {
            full = game ?? (await getMatch(gameId));
        } catch (e) {
            // The client did not answer: the next sync asks again
            logError("duo-analysis", e);
            return "later" as const;
        }
        try {
            if (!full) return undefined;
            const timeline = await getMatchTimeline(gameId).catch(() => null);
            if (awaitsTimeline(full, timeline)) {
                awaitGame(gameId);
                return "later" as const;
            }
            return analyzeDuoGame(full, timeline ?? undefined, me, partner);
        } catch (e) {
            logError("duo-analysis", e);
            return undefined;
        }
    }

    function keepAnalyses(found: Record<string, DuoGameAnalysis>) {
        if (!Object.keys(found).length) return;
        setStored((s) => ({
            ...s,
            analyses: { ...s.analyses, ...found },
        }));
    }

    const needsAnalysis = (gameId: number) => {
        const a = stored().analyses[gameId];
        return (
            (!a || a.version < GAME_ANALYSIS_VERSION) &&
            !unanalyzable.has(gameId)
        );
    };

    /** Reads one game's analysis now, when its panel is opened. */
    async function analyze(gameId: number) {
        const current = setup();
        if (!isDesktop || !current?.me || analyzing().has(gameId)) return;
        unanalyzable.delete(gameId);
        if (!needsAnalysis(gameId)) return;
        setAnalyzing((ids) => new Set([...ids, gameId]));
        try {
            const analysis = await readAnalysis(
                gameId,
                current.me.puuid,
                current.partner.puuid,
            );
            // The duo may have changed while the game was read
            if (!isSameDuo(setup(), current)) return;
            if (analysis === "later") return;
            if (analysis) keepAnalyses({ [gameId]: analysis });
            else unanalyzable.add(gameId);
        } finally {
            setAnalyzing((ids) => {
                const next = new Set(ids);
                next.delete(gameId);
                return next;
            });
        }
    }

    // One sync at a time: a call during one asks for another right after, so
    // the duo set up by the preset in the middle of a sync is read too
    let running: Promise<void> | undefined;
    let again = false;

    /** Reads the new games played together, and both players' rank. */
    function sync() {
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
        if (!isDesktop) return;
        if (await applyPreset()) return;
        const current = setup();
        if (!current) return;
        setSyncing(true);
        setSyncError(undefined);
        try {
            const account = await myAccount();
            const history = (await getMatchHistory())?.games?.games ?? [];
            // One set up before accounts were kept is this one's only if its
            // games are in this account's history, on the same champions
            const isMine = isRunAccount({
                owner: current.me?.puuid,
                puuid: account.puuid,
                known: allGames().map((g) => ({
                    gameId: g.gameId,
                    championKey: g.me.championKey,
                })),
                history: history.flatMap((g) => {
                    const championId = findMe(g, account.puuid)?.championId;
                    return g.gameId && championId
                        ? [{ gameId: g.gameId, championKey: String(championId) }]
                        : [];
                }),
            });
            if (!isMine) {
                setOtherAccount(account);
                return;
            }
            setOtherAccount(undefined);
            if (!current.me) {
                // A duo set up before accounts were kept takes this one
                setStored((s) =>
                    s.setup && !s.setup.me
                        ? {
                              ...s,
                              setup: { ...s.setup, me: account },
                              themes: claimThemes(s.themes, {
                                  ...s.setup,
                                  me: account,
                              }),
                          }
                        : s,
                );
            }
            const me = account.puuid;
            const known = new Set([
                ...Object.keys(stored().games).map(Number),
                ...stored().solo,
                ...unreadable,
            ]);
            const found: Record<string, DuoGame> = {};
            const analyses: Record<string, DuoGameAnalysis> = {};
            const solo: number[] = [];
            for (const gameId of pendingDuoGameIds(
                history,
                current.since,
                known,
            )) {
                const game = await getMatch(gameId);
                const parsed = game
                    ? parseDuoGame(game, me, current.partner.puuid)
                    : undefined;
                if (parsed) {
                    found[gameId] = parsed;
                    const analysis = await readAnalysis(
                        gameId,
                        me,
                        current.partner.puuid,
                        game,
                    );
                    if (analysis && analysis !== "later")
                        analyses[gameId] = analysis;
                } else if (parsed === null) solo.push(gameId);
                else unreadable.add(gameId);
            }
            // A few older games a sync, latest first, until all are read
            const older = allGames()
                .map((g) => g.gameId)
                .filter((id) => !found[id] && needsAnalysis(id))
                .slice(0, ANALYSES_PER_SYNC);
            for (const gameId of older) {
                const analysis = await readAnalysis(
                    gameId,
                    me,
                    current.partner.puuid,
                );
                if (analysis === "later") continue;
                if (analysis) analyses[gameId] = analysis;
                else unanalyzable.add(gameId);
            }

            const [myRank, partnerRank] = await Promise.all([
                readRank(me),
                readRank(current.partner.puuid),
            ]);
            const at = Date.now();

            setStored((s) => {
                // The duo may have changed while the games were read
                if (!isSameDuo(s.setup, { ...current, me: account })) return s;
                // Only what changed is replaced, and nothing at all when the
                // sync found nothing: the page then recomputes nothing
                const next = { ...s };
                let changed = false;
                if (Object.keys(found).length) {
                    next.games = { ...s.games, ...found };
                    changed = true;
                }
                if (Object.keys(analyses).length) {
                    next.analyses = { ...s.analyses, ...analyses };
                    changed = true;
                }
                if (solo.length) {
                    next.solo = [...s.solo, ...solo];
                    changed = true;
                }
                const me = myRank
                    ? addSnapshot(s.ranks.me, myRank, at)
                    : s.ranks.me;
                const partner = partnerRank
                    ? addSnapshot(s.ranks.partner, partnerRank, at)
                    : s.ranks.partner;
                if (me !== s.ranks.me || partner !== s.ranks.partner) {
                    next.ranks = { me, partner };
                    changed = true;
                }
                return changed ? next : s;
            });
            setLastSync(at);
        } catch (e) {
            setSyncError(e instanceof Error ? e.message : String(e));
            logError("duo-sync", e);
        } finally {
            setSyncing(false);
        }
    }

    /**
     * The players you queued with lately, to pick the duo from: the allies
     * seen more than once in your last games, and the premades whose
     * Nuzlocke you follow.
     */
    async function findAllies(): Promise<Ally[]> {
        const me = await myPuuid();
        const history = (await getMatchHistory(0, 49))?.games?.games ?? [];
        // Every queue: two accounts under level 30 play normals together
        const recent = history.slice(0, 20);
        const full: LcuGame[] = [];
        for (const g of recent) {
            const game = g.gameId ? await getMatch(g.gameId) : null;
            if (game) full.push(game);
        }
        const allies = frequentAllies(full, me);
        for (const entry of Object.values(nuzlocke.followed())) {
            if (!allies.some((a) => a.puuid === entry.owner.puuid)) {
                allies.push({ ...entry.owner, games: 0, lastPlayed: 0 });
            }
        }
        return allies;
    }

    // Back in the menu, then again once the client's history has the game
    createEffect(
        on(
            () =>
                [
                    clientState(),
                    // The memo, not the store: a note written must not sync
                    partnerPuuid(),
                    currentSummoner.puuid,
                    playedGame(),
                ] as const,
            ([client]) => {
                if (
                    client === ClientState.MainMenu ||
                    client === ClientState.InChampSelect
                ) {
                    void sync();
                }
            },
        ),
    );

    const ctx = {
        setup,
        games,
        allGames,
        /** Only ranked moves the LP: the forecast reads these. */
        rankedGames,
        normalGames,
        queue,
        setQueue,
        notes,
        analyses,
        analyze,
        analyzing,
        ranks,
        themes,
        session,
        verdict,
        now,
        start,
        stop,
        setRules,
        setNote,
        setTheme,
        /** Asked for by hand: what could not be read is tried again. */
        sync: () => {
            unreadable.clear();
            unanalyzable.clear();
            return sync();
        },
        syncing,
        syncError,
        lastSync,
        findAllies,
        /** The account logged in now, if the client is. */
        account: () => accountOf(currentSummoner),
        otherAccount,
        preset: RUSH_PRESET,
        presetMissing,
    };

    const debug = ((window as any).DRAFTGAP_DEBUG ??= {});
    debug.duo = {
        ...ctx,
        /** Fills the page by hand, to try it without the client. */
        fake: (fake: Partial<Stored>) => setStored((s) => ({ ...s, ...fake })),
    };

    return ctx;
}

const DuoContext = createContext<ReturnType<typeof createDuoContext>>();

export function DuoProvider(props: { children: JSXElement }) {
    return (
        <DuoContext.Provider value={createDuoContext()}>
            {props.children}
        </DuoContext.Provider>
    );
}

export function useDuo() {
    const useCtx = useContext(DuoContext);
    if (!useCtx) throw new Error("No DuoContext found");

    return useCtx;
}
