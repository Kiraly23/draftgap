import { NuzlockeRun, normalizeRun } from "./nuzlocke";

/**
 * A run shared with premades, as a code to paste. There is no server between
 * two players: the code carries what only its owner knows (the starters, the
 * start, the revives and captures made by hand), and the games come from the
 * owner's match history, which the League client serves for any player. So a
 * premade's box follows their games by itself; only what they do by hand
 * needs a fresh code.
 */
export type RunOwner = {
    /** Riot's id for the player, what their match history is read by. */
    puuid: string;
    /** Riot ID, for display. */
    name: string;
};

export type SharedRun = {
    owner: RunOwner;
    run: NuzlockeRun;
    sharedAt: number;
};

const PREFIX = "NZL1.";

/** Puuids are 78 characters of letters, digits, `-` and `_`. */
export const isPuuid = (value: unknown): value is string =>
    typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);

function toBase64Url(bytes: Uint8Array) {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary)
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "");
}

function fromBase64Url(text: string) {
    const base64 = text.replaceAll("-", "+").replaceAll("_", "/");
    const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export function encodeRunCode(shared: SharedRun) {
    // Whether the owner filters their own draft table is theirs alone
    const { onlyBox: _, ...run } = shared.run;
    const json = JSON.stringify({
        o: shared.owner,
        r: run,
        t: shared.sharedAt,
    });
    return PREFIX + toBase64Url(new TextEncoder().encode(json));
}

/**
 * The run in a pasted code, found anywhere in the text so a message pasted
 * whole still works. Everything is checked: a code is input from someone
 * else. Returns undefined for anything that is not a valid code.
 */
export function decodeRunCode(text: string): SharedRun | undefined {
    if (text.length > 50_000) return undefined;
    const match = text.match(/NZL1\.([A-Za-z0-9_-]+)/);
    if (!match) return undefined;

    try {
        const parsed = JSON.parse(
            new TextDecoder().decode(fromBase64Url(match[1])),
        ) as Record<string, unknown>;

        const owner = parsed.o as Record<string, unknown> | undefined;
        if (!owner || !isPuuid(owner.puuid)) return undefined;
        const name =
            typeof owner.name === "string" && owner.name.trim()
                ? owner.name.trim().slice(0, 40)
                : "Premade";

        const run = normalizeRun(parsed.r);
        if (!run) return undefined;

        const sharedAt =
            typeof parsed.t === "number" && Number.isFinite(parsed.t)
                ? parsed.t
                : run.startedAt;

        return {
            owner: { puuid: owner.puuid, name },
            run: { ...run, onlyBox: true },
            sharedAt,
        };
    } catch {
        return undefined;
    }
}
