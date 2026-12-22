import { createEffect, on, onCleanup } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { useLolClient } from "../contexts/LolClientContext";
import { useUser } from "../contexts/UserContext";
import { useMedia } from "../hooks/useMedia";
import { ObsConnection, ObsRefusal, connectObs, saveRecordedGame } from "../utils/obs";
import { logError } from "../utils/log";
import { createSerialQueue } from "../utils/serial";
import { createErrorToast } from "../utils/toast";

/**
 * Records each game when turned on in the settings, with the recorder built
 * into the app or with OBS: starts when the
 * game loads, stops when it ends, and keeps which file is which game so its
 * analysis can replay a death. Renders nothing.
 *
 * A recording OBS was already making is left alone: it is yours.
 */
export function GameRecorder() {
    const { isDesktop } = useMedia();
    const { liveGame } = useLolClient();
    const { config } = useUser();

    let current:
        | {
              gameId: number;
              /** OBS's connection; none for the built-in recorder. */
              obs?: ObsConnection;
              startedByUs: boolean;
          }
        | undefined;
    // One change at a time: a game ending while its recording starts waits
    // for it, and the next game waits for that one to be stopped
    const inTurn = createSerialQueue();
    // The game on now: a start that waited its turn may come too late
    let wanted: number | undefined;

    const fail = (error: unknown) => {
        logError("obs", error);
        createErrorToast(
            error instanceof Error
                ? error.message
                : typeof error === "string"
                  ? error
                  : "Enregistrement : erreur inconnue.",
        );
    };

    async function start(gameId: number) {
        if (gameId !== wanted || !config.recorder) return;
        if (config.recorder === "builtin") {
            if (!config.videoFolder) {
                createErrorToast(
                    "Partie non enregistrée : choisis le dossier « Tes vidéos » dans les réglages.",
                );
                return;
            }
            try {
                const path = await invoke<string>("start_recording", {
                    folder: config.videoFolder,
                    gameId,
                });
                current = { gameId, startedByUs: true };
                saveRecordedGame(gameId, path);
            } catch (error) {
                fail(error);
            }
            return;
        }
        let obs: ObsConnection | undefined;
        try {
            obs = await connectObs({
                port: config.obsPort,
                password: config.obsPassword,
            });
            const status = await obs.request("GetRecordStatus");
            const startedByUs = !status.outputActive;
            if (startedByUs) {
                try {
                    await obs.request("StartRecord");
                } catch (error) {
                    // Refused: a recording on now is yours, not ours
                    if (error instanceof ObsRefusal) throw error;
                    // No answer does not mean it did not start: unless OBS
                    // says so, it must still be stopped after the game
                    const after = await obs
                        .request("GetRecordStatus")
                        .catch(() => undefined);
                    if (after && !after.outputActive) throw error;
                }
            }
            current = { gameId, obs, startedByUs };
        } catch (error) {
            obs?.close();
            fail(error);
        }
    }

    async function stop() {
        const game = current;
        current = undefined;
        if (!game) return;
        if (!game.obs) {
            try {
                // The final file, once its parts are joined
                const path = await invoke<string | null>("stop_recording");
                if (path) saveRecordedGame(game.gameId, path);
            } catch (error) {
                fail(error);
            }
            return;
        }
        try {
            if (game.startedByUs) {
                const result = await game.obs.request("StopRecord");
                if (typeof result.outputPath === "string") {
                    saveRecordedGame(game.gameId, result.outputPath);
                }
            }
        } catch (error) {
            fail(error);
        } finally {
            game.obs.close();
        }
    }

    createEffect(
        on(
            () =>
                isDesktop && config.recorder ? liveGame()?.gameId : undefined,
            (gameId, previous) => {
                if (gameId === previous) return;
                wanted = gameId;
                if (previous !== undefined) void inTurn(stop);
                if (gameId !== undefined) void inTurn(() => start(gameId));
            },
        ),
    );

    onCleanup(() => {
        wanted = undefined;
        void inTurn(stop);
    });

    return null;
}
