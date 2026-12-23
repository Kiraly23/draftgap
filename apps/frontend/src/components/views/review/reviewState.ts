import { createSignal } from "solid-js";
import { asRecord, readStored, writeStored } from "../../../utils/storage";

/** The game the Review shows, picked from its list or from the Journal. */
export const [reviewGameId, setReviewGameId] = createSignal<number>();

let account: string | undefined;

/** Another account's game is not one of yours: back to the latest. */
export function followReviewAccount(puuid: string) {
    if (!puuid) return;
    if (account && account !== puuid) setReviewGameId(undefined);
    account = puuid;
}

export type ReviewNote = {
    /** Seconds into the game. */
    at: number;
    text: string;
};

const NOTES_KEY = "draftgap-review-notes";

const [notes, setNotes] = createSignal(
    readStored<Record<string, ReviewNote[]>>(NOTES_KEY, asRecord, () => ({})),
);

function save(next: Record<string, ReviewNote[]>) {
    setNotes(next);
    writeStored(NOTES_KEY, next);
}

/** A game's notes, in game order. */
export const reviewNotes = (gameId: number) => notes()[gameId] ?? [];

export function addReviewNote(gameId: number, note: ReviewNote) {
    const text = note.text.trim();
    if (!text) return;
    save({
        ...notes(),
        [gameId]: [...reviewNotes(gameId), { at: note.at, text }].sort(
            (a, b) => a.at - b.at,
        ),
    });
}

export function removeReviewNote(gameId: number, index: number) {
    const left = reviewNotes(gameId).filter((_, i) => i !== index);
    const next = { ...notes() };
    if (left.length) next[gameId] = left;
    else delete next[gameId];
    save(next);
}

/** "12:34" for a moment of the game. */
export const clock = (seconds: number) => {
    const s = Math.max(0, Math.round(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const MINIMAP_KEY = "draftgap-review-minimap";

/**
 * Size of the minimap in the recordings, a share of the video's height, from
 * the bottom right corner. The game's default HUD at 1440p gives 0.375; a
 * smaller or bigger minimap in the game's settings needs another value.
 */
export const DEFAULT_MINIMAP_SIZE = 0.375;

const [minimapSize, setMinimapSizeSignal] = createSignal(
    Number(localStorage.getItem(MINIMAP_KEY)) || DEFAULT_MINIMAP_SIZE,
);
export { minimapSize };

export function setMinimapSize(size: number) {
    const next = Math.min(0.6, Math.max(0.15, Math.round(size * 1000) / 1000));
    setMinimapSizeSignal(next);
    localStorage.setItem(MINIMAP_KEY, String(next));
}
