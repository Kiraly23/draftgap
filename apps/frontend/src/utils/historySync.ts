import {
    addGames,
    HistoryEnd,
    HistoryGame,
    MAX_HISTORY_GAMES,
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
/** Games listed, kept or not, past which a reading stops in any case. */
const MAX_LISTED = 5 * MAX_HISTORY_GAMES;
/** Times a page is asked for before leaving the rest to the next sync. */
const PAGE_TRIES = 3;
/** Roles read between two saves, so little is lost when a game starts. */
const SAVE_EVERY = 10;
/** Between two games read in full: the client has other things to do. */
const PAUSE_MS = 150;
/** Answers without what the role needs, after which it is left unknown... */
const ROLE_TRIES = 5;
/** ...and between two of them: a client that is starting has gaps. */
const ROLE_RETRY_MS = 6 * 3600 * 1000;
/** A full reading is done again after this long, in case one fell short. */
const FULL_EVERY_MS = 7 * 24 * 3600 * 1000;

export type HistoryClient = {
    /** Undefined when the client answered without a list. */
    list: (
        puuid: string,
        from: number,
        to: number,
    ) => Promise<LcuGame[] | undefined>;
    mastery: () => Promise<
        { championId?: number; championPoints?: number }[] | null
    >;
    /** The account logged in now. */
    account: () => Promise<string | undefined>;
    game: (gameId: number) => Promise<LcuGame | null>;
    timeline: (gameId: number) => Promise<LcuTimeline | null>;
};

/**
 * The client understood and refuses: asked for games it does not have. Not
 * a logged out client, a busy one or one that does not answer.
 */
const isRefusal = (error: unknown) =>
    /LCU returned 4(00|16|22)\b/.test(String(error));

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
    now?: () => number;
}) {
    const { client, history, update } = options;
    const now = options.now ?? Date.now;
    const pause =
        options.pause ??
        (() => new Promise((resolve) => setTimeout(resolve, PAUSE_MS)));
    /** Failed reads this session, by game: those are asked for last. */
    const failed = new Map<number, number>();
    /** Accounts whose refused page was asked for again since the start. */
    const probed = new Set<string>();

    async function readPage(
        puuid: string,
        from: number,
        active: () => boolean,
    ) {
        for (let attempt = 1; ; attempt++) {
            try {
                const games = await client.list(puuid, from, from + PAGE - 1);
                if (!games) throw new Error("no list in the answer");
                return games;
            } catch (e) {
                if (from > 0 && isRefusal(e)) return "limit" as const;
                if (attempt >= PAGE_TRIES || !active()) throw e;
                await pause();
            }
        }
    }

    /**
     * Reads the list from the latest game back to the first one already
     * known, or to its end while older ones may be missing. A page that fails
     * leaves the history marked as incomplete: the next sync reads it all.
     */
    async function readList(puuid: string, active: () => boolean) {
        const { complete, completeAt = 0 } = history();
        const full =
            !complete ||
            // Costs a page or two, and the client may have changed its mind
            complete === "repeat" ||
            now() - completeAt > FULL_EVERY_MS ||
            (complete === "limit" && !probed.has(puuid));
        const known = new Set(
            full
                ? []
                : [
                      ...history().games.map((g) => g.gameId),
                      ...Object.keys(history().skipped ?? {}).map(Number),
                  ],
        );
        const seen = new Set<number>();
        const finish = (end: HistoryEnd) => {
            probed.add(puuid);
            update(puuid, (h) => ({
                ...h,
                complete: end,
                completeAt: now(),
                failedAt: undefined,
            }));
        };
        let kept = 0;
        let repeated = false;

        for (let from = 0; from < MAX_LISTED;) {
            const games = await readPage(puuid, from, active);
            if (!active()) return;
            if (games === "limit") return finish("limit");
            const ids = games.flatMap((g) => g.gameId ?? []);
            if (!games.length) {
                // Nothing at all may only be a client that is still loading
                if (seen.size) finish("oldest");
                return;
            }
            // The same games again say nothing of what comes after them
            if (ids.every((id) => seen.has(id))) {
                if (repeated) return finish("repeat");
                repeated = true;
                await pause();
                continue;
            }
            repeated = false;
            const found: HistoryGame[] = [];
            const skipped: PersonalHistory["skipped"] = {};
            for (const listed of games) {
                const game = readHistoryGame(listed, puuid);
                if (typeof game !== "string") found.push(game);
                else if (listed.gameId) skipped[listed.gameId] = game;
            }
            const joined = ids.some((id) => known.has(id));
            update(puuid, (h) => ({
                ...addGames(h, found, skipped),
                // Until the games in between are read too
                complete: joined ? complete : undefined,
                completeAt: joined ? completeAt : undefined,
                failedAt: joined ? undefined : h.failedAt,
            }));
            if (joined) return;
            kept += found.filter((g) => !seen.has(g.gameId)).length;
            if (kept >= MAX_HISTORY_GAMES) return finish("full");
            for (const id of ids) seen.add(id);
            from += games.length;
        }
        finish("full");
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
        const fails = (g: HistoryGame) => failed.get(g.gameId) ?? 0;
        const waiting = history()
            .games.filter(
                (g) => !g.roleRead && now() - (g.triedAt ?? 0) >= ROLE_RETRY_MS,
            )
            .sort((a, b) => fails(a) - fails(b));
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
                const timeline = game && (await client.timeline(known.gameId));
                failures = 0;
                if (game && awaitsTimeline(game, timeline)) continue;
                const role = game
                    ? readHistoryRole(game, timeline ?? undefined, puuid)
                    : undefined;
                // A game or a timeline missing now may be there next time;
                // both there and still no role, there will never be one
                const tries = (known.tries ?? 0) + 1;
                const told = !!game && !!timeline?.frames?.length;
                read.push({
                    ...known,
                    role,
                    roleRead: role !== undefined || told || tries >= ROLE_TRIES,
                    tries,
                    triedAt: now(),
                });
            } catch {
                failed.set(known.gameId, fails(known) + 1);
                // In a row, it is the client that is gone
                if (++failures >= 3) break;
            }
            if (read.length >= SAVE_EVERY) save();
            await pause();
        }
        save();
        if (failures >= 3) throw new Error("no full game could be read");
    }

    return async (
        puuid: string,
        /** Still this account, with the client there. */
        active: () => boolean,
        /** In the menu too: full games are not read during a draft. */
        idle: () => boolean,
    ) => {
        // What one part misses does not keep the others from being read
        const errors: unknown[] = [];
        const part = async (read: () => Promise<unknown>) => {
            if (active()) await read().catch((e) => errors.push(e));
        };
        await part(async () => {
            try {
                await readList(puuid, active);
            } catch (e) {
                update(puuid, (h) => ({ ...h, failedAt: now() }));
                throw e;
            }
        });
        await part(() => readMastery(puuid, active));
        if (active() && !errors.length)
            update(puuid, (h) => ({ ...h, syncedAt: now() }));
        await part(() => readRoles(puuid, () => active() && idle()));
        if (errors.length) throw errors[0];
    };
}
