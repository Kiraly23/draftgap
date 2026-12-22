import {
    OBS_DEFAULT_PORT,
    identifyMessage,
    obsAuthentication,
    requestMessage,
} from "@draftgap/core/src/recording/obs";
import { asRecord, readStored, writeStored } from "./storage";

type ObsMessage = { op: number; d: Record<string, any> };

const OPEN_TIMEOUT_MS = 5000;
/** Stopping a long recording can take OBS a few seconds. */
const REQUEST_TIMEOUT_MS = 20_000;

/**
 * One connection to OBS's built-in WebSocket server, kept for the requests
 * of one game. Fails with a message to show when OBS is closed, the server
 * is off or the password is wrong.
 */
export async function connectObs(options: {
    port?: number;
    password?: string;
}) {
    const socket = new WebSocket(
        `ws://127.0.0.1:${options.port || OBS_DEFAULT_PORT}`,
    );
    const pending = new Map<
        string,
        {
            resolve: (d: Record<string, any>) => void;
            reject: (e: Error) => void;
        }
    >();
    let nextId = 0;

    await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
            socket.close();
            reject(
                new Error(
                    "OBS ne répond pas : est-il ouvert, avec le serveur WebSocket activé ?",
                ),
            );
        }, OPEN_TIMEOUT_MS);
        const fail = (message: string) => {
            clearTimeout(timer);
            reject(new Error(message));
        };
        socket.onerror = () =>
            fail(
                "OBS ne répond pas : est-il ouvert, avec le serveur WebSocket activé ?",
            );
        socket.onclose = (event) => {
            // 4009: authentication failed
            if (event.code === 4009) fail("Mot de passe OBS refusé.");
        };
        socket.onmessage = async (event) => {
            const message = JSON.parse(event.data) as ObsMessage;
            if (message.op === 0) {
                const auth = message.d.authentication;
                if (auth && !options.password) {
                    fail(
                        "OBS demande un mot de passe : renseigne-le dans les réglages.",
                    );
                    socket.close();
                    return;
                }
                const answer = auth
                    ? await obsAuthentication(
                          options.password!,
                          auth.salt,
                          auth.challenge,
                      )
                    : undefined;
                socket.send(JSON.stringify(identifyMessage(answer)));
            } else if (message.op === 2) {
                clearTimeout(timer);
                resolve();
            }
        };
    });

    socket.onmessage = (event) => {
        const message = JSON.parse(event.data) as ObsMessage;
        if (message.op !== 7) return;
        const waiting = pending.get(message.d.requestId);
        if (!waiting) return;
        pending.delete(message.d.requestId);
        if (message.d.requestStatus?.result) {
            waiting.resolve(message.d.responseData ?? {});
        } else {
            waiting.reject(
                new Error(
                    `OBS a refusé ${message.d.requestType} : ${
                        message.d.requestStatus?.comment ??
                        message.d.requestStatus?.code
                    }`,
                ),
            );
        }
    };
    socket.onclose = () => {
        for (const waiting of pending.values()) {
            waiting.reject(new Error("La connexion à OBS s'est fermée."));
        }
        pending.clear();
    };

    return {
        request(requestType: string) {
            const id = String(nextId++);
            return new Promise<Record<string, any>>((resolve, reject) => {
                // A closed socket drops what it is given without a word
                if (socket.readyState !== WebSocket.OPEN) {
                    reject(new Error("La connexion à OBS s'est fermée."));
                    return;
                }
                const timer = setTimeout(() => {
                    pending.delete(id);
                    reject(new Error(`OBS n'a pas répondu à ${requestType}.`));
                }, REQUEST_TIMEOUT_MS);
                pending.set(id, {
                    resolve: (d) => {
                        clearTimeout(timer);
                        resolve(d);
                    },
                    reject: (e) => {
                        clearTimeout(timer);
                        reject(e);
                    },
                });
                socket.send(JSON.stringify(requestMessage(requestType, id)));
            });
        },
        close: () => socket.close(),
    };
}

export type ObsConnection = Awaited<ReturnType<typeof connectObs>>;

/**
 * Starts recording unless OBS already is. Returns whether the recording is
 * ours to stop. Only OBS confirming makes it ours: without an answer, one
 * that is on may be yours, and is left alone.
 */
export async function startObsRecording(obs: Pick<ObsConnection, "request">) {
    const status = await obs.request("GetRecordStatus");
    if (status.outputActive) return false;
    try {
        await obs.request("StartRecord");
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(
            `${reason.replace(/\.$/, "")}. Partie non suivie : si OBS enregistre, arrête-le toi-même.`,
        );
    }
    return true;
}

const RECORDINGS_KEY = "draftgap-recordings";

/** The file OBS wrote for each game it recorded, by game id. */
export function recordedGames(): Record<string, string> {
    return readStored<Record<string, string>>(
        RECORDINGS_KEY,
        asRecord,
        () => ({}),
    );
}

export function saveRecordedGame(gameId: number, path: string) {
    writeStored(RECORDINGS_KEY, { ...recordedGames(), [gameId]: path });
}
