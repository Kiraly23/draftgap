import { createEffect, on } from "solid-js";
import {
    getChampionMastery,
    getCurrentSummoner,
    getMatch,
    getMatchTimeline,
    getPlayerMatchHistory,
} from "../api/lcu-api";
import { ClientState, useLolClient } from "../contexts/LolClientContext";
import { usePersonal } from "../contexts/PersonalContext";
import { createHistorySync } from "../utils/historySync";
import { logError } from "../utils/log";
import { createSerialQueue } from "../utils/serial";
import { spanOf } from "../utils/timings";

/**
 * Keeps your history up to date by itself: when the client opens, when the
 * account changes and after each game. Renders nothing.
 */
export function HistorySync() {
    const { clientState, currentSummoner, playedGame } = useLolClient();
    const personal = usePersonal();
    const inTurn = createSerialQueue();
    const sync = createHistorySync({
        client: {
            list: async (puuid, from, to) =>
                (await getPlayerMatchHistory(puuid, from, to))?.games?.games,
            mastery: getChampionMastery,
            account: async () => (await getCurrentSummoner())?.puuid,
            game: getMatch,
            timeline: getMatchTimeline,
        },
        history: personal.history,
        update: personal.updateHistory,
    });

    const inMenu = () => clientState() === ClientState.MainMenu;
    const ready = () =>
        inMenu() || clientState() === ClientState.InChampSelect;

    // Only the last one asked for is run: a sync reads all there is
    let asked = 0;
    createEffect(
        on(
            [
                () => (ready() ? currentSummoner.puuid : ""),
                inMenu,
                playedGame,
                personal.syncAsked,
            ],
            ([puuid]) => {
                const turn = ++asked;
                if (!puuid) return;
                const active = () =>
                    turn === asked &&
                    ready() &&
                    currentSummoner.puuid === puuid &&
                    personal.account() === puuid;
                void inTurn(async () => {
                    if (!active()) return;
                    personal.setSyncing(true);
                    personal.setSyncError(undefined);
                    const done = spanOf("sync");
                    try {
                        await sync(puuid, active, inMenu);
                    } catch (e) {
                        logError("history-sync", e);
                        personal.setSyncError(
                            "Le client League n'a pas tout donné : ce qui manque sera redemandé au prochain retour au menu.",
                        );
                    } finally {
                        personal.setSyncing(false);
                        done();
                    }
                });
            },
        ),
    );

    return null;
}
