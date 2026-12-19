/**
 * The bits of the obs-websocket 5 protocol (built into OBS Studio 28 and
 * later) the app needs to start and stop a recording around each game.
 * See https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md
 */

export const OBS_DEFAULT_PORT = 4455;

const toBase64 = (bytes: ArrayBuffer) =>
    btoa(String.fromCharCode(...new Uint8Array(bytes)));

async function sha256Base64(text: string) {
    const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(text),
    );
    return toBase64(digest);
}

/** The answer to OBS's challenge: base64(sha256(base64(sha256(password + salt)) + challenge)). */
export async function obsAuthentication(
    password: string,
    salt: string,
    challenge: string,
) {
    return sha256Base64((await sha256Base64(password + salt)) + challenge);
}

export function identifyMessage(authentication?: string) {
    return {
        op: 1,
        d: authentication
            ? { rpcVersion: 1, authentication }
            : { rpcVersion: 1 },
    };
}

export function requestMessage(requestType: string, requestId: string) {
    return { op: 6, d: { requestType, requestId } };
}
