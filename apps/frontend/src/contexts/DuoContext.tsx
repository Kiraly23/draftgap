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
    RankSnapshot,
    SessionRules,
    addSnapshot,
    currentSession,
    frequentAllies,
    parseDuoGame,
    parseRankedStats,
    pendingDuoGameIds,
    sessionVerdict,
} from "@draftgap/core/src/duo/duo";
import { LcuGame } from "@draftgap/core/src/focus/lcu-games";
import { ClientState, useLolClient } from "./LolClientContext";
import { useNuzlocke } from "./NuzlockeContext";
import { useMedia } from "../hooks/useMedia";
import { logError } from "../utils/log";
import {
    getCurrentSummoner,
    getMatch,
    getMatchHistory,
    getRankedStats,
} from "../api/lcu-api";

const DUO_KEY = "draftgap-duo";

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
    ranks: { me: RankSnapshot[]; partner: RankSnapshot[] };
    /** What the duo works on, by week start. */
    themes: Record<string, string>;
};

const emptyStored = (): Stored => ({
    games: {},
    solo: [],
    notes: {},
    ranks: { me: [], partner: [] },
    themes: {},
});

function readStored(): Stored {
    try {
        const raw = localStorage.getItem(DUO_KEY);
        if (!raw) return emptyStored();
        const parsed = JSON.parse(raw) as Partial<Stored>;
        return {
            ...emptyStored(),
            ...parsed,
            ranks: {
                me: parsed.ranks?.me ?? [],
                partner: parsed.ranks?.partner ?? [],
            },
        };
    } catch {
        return emptyStored();
    }
}

/** Two weeks back, at midnight: a new duo sees its last games at once. */
export function defaultSince() {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - 14);
    return date.getTime();
}

export function createDuoContext() {
    const { clientState, currentSummoner } = useLolClient();
    const nuzlocke = useNuzlocke();
    const { isDesktop } = useMedia();

    const [stored, setStored] = createSignal<Stored>(readStored());
    createEffect(() => {
        try {
            localStorage.setItem(DUO_KEY, JSON.stringify(stored()));
        } catch {
            // A full or blocked storage loses the journal; nothing to do here
        }
    });

    const setup = () => stored().setup;
    const games = createMemo(() =>
        Object.values(stored().games).sort((a, b) => b.playedAt - a.playedAt),
    );

    // The session's verdict moves with the clock: a pause runs out
    const [now, setNow] = createSignal(Date.now());
    const clock = setInterval(() => setNow(Date.now()), 30_000);
    onCleanup(() => clearInterval(clock));

    const session = createMemo(() => currentSession(games(), now()));
    const verdict = createMemo(() =>
        sessionVerdict(session(), setup()?.rules ?? DEFAULT_RULES, now()),
    );

    function start(next: Omit<DuoSetup, "rules">) {
        setStored((s) => {
            const samePartner = s.setup?.partner.puuid === next.partner.puuid;
            return {
                ...s,
                setup: { ...next, rules: s.setup?.rules ?? DEFAULT_RULES },
                // A new partner or an earlier start: the games are read again
                games:
                    samePartner && next.since >= (s.setup?.since ?? 0)
                        ? Object.fromEntries(
                              Object.entries(s.games).filter(
                                  ([, g]) => g.playedAt >= next.since,
                              ),
                          )
                        : {},
                solo:
                    samePartner && next.since >= (s.setup?.since ?? 0)
                        ? s.solo
                        : [],
                ranks: samePartner ? s.ranks : { me: s.ranks.me, partner: [] },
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
            const themes = { ...s.themes };
            if (theme.trim()) themes[weekStart] = theme;
            else delete themes[weekStart];
            return { ...s, themes };
        });
    }

    const [syncing, setSyncing] = createSignal(false);
    const [syncError, setSyncError] = createSignal<string>();
    const [lastSync, setLastSync] = createSignal<number>();
    // Games that could not be read this session, not asked for again
    const unreadable = new Set<number>();

    async function myPuuid() {
        const puuid =
            currentSummoner.puuid || (await getCurrentSummoner())?.puuid;
        if (!puuid) throw new Error("Le client League n'est pas prêt.");
        return puuid;
    }

    async function readRank(puuid: string) {
        try {
            return parseRankedStats(await getRankedStats(puuid));
        } catch (e) {
            logError("duo-rank", e);
            return undefined;
        }
    }

    /** Reads the new games played together, and both players' rank. */
    async function sync() {
        const current = setup();
        if (!isDesktop || !current || syncing()) return;
        setSyncing(true);
        setSyncError(undefined);
        try {
            const me = await myPuuid();
            const history = (await getMatchHistory())?.games?.games ?? [];
            const known = new Set([
                ...Object.keys(stored().games).map(Number),
                ...stored().solo,
                ...unreadable,
            ]);
            const found: Record<string, DuoGame> = {};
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
                if (parsed) found[gameId] = parsed;
                else if (parsed === null) solo.push(gameId);
                else unreadable.add(gameId);
            }

            const [myRank, partnerRank] = await Promise.all([
                readRank(me),
                readRank(current.partner.puuid),
            ]);
            const at = Date.now();

            setStored((s) => {
                // The duo may have changed while the games were read
                if (s.setup?.partner.puuid !== current.partner.puuid) return s;
                return {
                    ...s,
                    games: { ...s.games, ...found },
                    solo: [...s.solo, ...solo],
                    ranks: {
                        me: myRank
                            ? addSnapshot(s.ranks.me, myRank, at)
                            : s.ranks.me,
                        partner: partnerRank
                            ? addSnapshot(s.ranks.partner, partnerRank, at)
                            : s.ranks.partner,
                    },
                };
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
     * seen more than once in your last ranked games, and the premades whose
     * Nuzlocke you follow.
     */
    async function findAllies(): Promise<Ally[]> {
        const me = await myPuuid();
        const history = (await getMatchHistory(0, 49))?.games?.games ?? [];
        const ranked = history
            .filter((g) => g.queueId === 420 || g.queueId === 440)
            .slice(0, 20);
        const full: LcuGame[] = [];
        for (const g of ranked) {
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

    // The last game is in the history by the time you are back in the menu
    createEffect(
        on(
            () => [clientState(), setup()?.partner.puuid] as const,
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
        notes: () => stored().notes,
        ranks: () => stored().ranks,
        themes: () => stored().themes,
        session,
        verdict,
        now,
        start,
        stop,
        setRules,
        setNote,
        setTheme,
        sync,
        syncing,
        syncError,
        lastSync,
        findAllies,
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
