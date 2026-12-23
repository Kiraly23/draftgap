import {
    HistoryGame,
    mergeHistory,
    PersonalHistory,
    readHistoryGame,
    readHistoryRole,
} from "@draftgap/core/src/draft/personal-history";
import {
    awaitsTimeline,
    LcuGame,
    LcuTimeline,
} from "@draftgap/core/src/focus/lcu-games";

const PAGE = 200;
/** A first sync reads further back; the next ones stop at a known game. */
const MAX_PAGES = 10;
/** Roles read between two saves, so little is lost when a game starts. */
const SAVE_EVERY = 10;
/** Between two games read in full: the client has other things to do. */
const PAUSE_MS = 150;

export type HistoryClient = {
    list: (puuid: string, from: number, to: number) => Promise<LcuGame[]>;
    mastery: () => Promise<
        { championId?: number; championPoints?: number }[] | null
    >;
    /** The account logged in now. */
    account: () => Promise<string | undefined>;
    game: (gameId: number) => Promise<LcuGame | null>;
    timeline: (gameId: number) => Promise<LcuTimeline | null>;
};

/**
 * Brings an account's history up to date from the client: the games it lists,
 * the mastery points, then the role of each game, which takes the full game.
 */
export function createHistorySync(options: {
    client: HistoryClient;
    history: () => PersonalHistory;
    update: (
        puuid: string,
        change: (history: PersonalHistory) => PersonalHistory,
    ) => void;
    pause?: () => Promise<unknown>;
}) {
    const { client, history, update } = options;
    const pause =
        options.pause ??
        (() => new Promise((resolve) => setTimeout(resolve, PAUSE_MS)));
    /** Not readable for now: tried again when the app restarts. */
    const failed = new Set<number>();

    async function readList(puuid: string, active: () => boolean) {
        // A first reading cut short left older games out: read it all again
        const known = new Set(
            history().syncedAt ? history().games.map((g) => g.gameId) : [],
        );
        const seen = new Set<number>();
        let from = 0;
        for (let page = 0; page < MAX_PAGES; page++) {
            // What was read stays good if the client refuses to go further
            const games = await client
                .list(puuid, from, from + PAGE - 1)
                .catch((e) => {
                    if (page === 0) throw e;
                    return [];
                });
            if (!active()) return;
            const ids = games.flatMap((g) => g.gameId ?? []);
            const fresh = ids.filter((id) => !seen.has(id));
            const found = games.flatMap((g) => readHistoryGame(g, puuid) ?? []);
            if (found.length) {
                update(puuid, (h) => ({
                    ...h,
                    games: mergeHistory(h.games, found),
                }));
            }
            // The end, or a client that serves the same page again
            if (!fresh.length || ids.some((id) => known.has(id))) return;
            for (const id of ids) seen.add(id);
            from += games.length;
        }
    }

    async function readMastery(puuid: string, active: () => boolean) {
        const list = await client.mastery();
        // The client gives those of whoever is logged in when it answers
        if (!list?.length || (await client.account()) !== puuid || !active())
            return;
        const mastery = Object.fromEntries(
            list
                .filter((m) => m.championId && m.championPoints)
                .map((m) => [String(m.championId), m.championPoints!]),
        );
        update(puuid, (h) => ({ ...h, mastery }));
    }

    async function readRoles(puuid: string, active: () => boolean) {
        const waiting = history().games.filter(
            (g) => !g.roleRead && !failed.has(g.gameId),
        );
        let read: HistoryGame[] = [];
        const save = () => {
            if (!read.length) return;
            const done = new Map(read.map((g) => [g.gameId, g]));
            read = [];
            update(puuid, (h) => ({
                ...h,
                games: h.games.map((g) => done.get(g.gameId) ?? g),
            }));
        };
        let failures = 0;
        for (const known of waiting) {
            if (!active()) break;
            try {
                const game = await client.game(known.gameId);
                const timeline = await client.timeline(known.gameId);
                failures = 0;
                if (game && awaitsTimeline(game, timeline)) continue;
                read.push({
                    ...known,
                    role: game
                        ? readHistoryRole(game, timeline ?? undefined, puuid)
                        : undefined,
                    roleRead: true,
                });
            } catch {
                failed.add(known.gameId);
                // In a row, it is the client that is gone
                if (++failures >= 3) break;
            }
            if (read.length >= SAVE_EVERY) save();
            await pause();
        }
        save();
    }

    return async (
        puuid: string,
        /** Still this account, with the client there. */
        active: () => boolean,
        /** In the menu too: full games are not read during a draft. */
        idle: () => boolean,
    ) => {
        await readList(puuid, active);
        if (active()) await readMastery(puuid, active);
        if (!active()) return;
        update(puuid, (h) => ({ ...h, syncedAt: Date.now() }));
        await readRoles(puuid, () => active() && idle());
    };
}
