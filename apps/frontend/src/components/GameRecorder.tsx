import { createEffect, on, onCleanup } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { useLolClient } from "../contexts/LolClientContext";
import { useUser } from "../contexts/UserContext";
import { useMedia } from "../hooks/useMedia";
import { ObsConnection, connectObs, saveRecordedGame } from "../utils/obs";
import { logError } from "../utils/log";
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
    // A game ending while OBS is still being reached waits for it, so a
    // recording it starts is always stopped
    let starting: Promise<void> | undefined;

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
        try {
            const obs = await connectObs({
                port: config.obsPort,
                password: config.obsPassword,
            });
            const status = await obs.request("GetRecordStatus");
            const startedByUs = !status.outputActive;
            if (startedByUs) await obs.request("StartRecord");
            current = { gameId, obs, startedByUs };
        } catch (error) {
            fail(error);
        }
    }

    async function stop() {
        await starting;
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
                if (previous !== undefined) void stop();
                if (gameId !== undefined) starting = start(gameId);
            },
        ),
    );

    onCleanup(() => void stop());

    return null;
}
