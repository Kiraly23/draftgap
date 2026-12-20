import { createSignal } from "solid-js";

/** The game the Review shows, picked from its list or from the Journal. */
export const [reviewGameId, setReviewGameId] = createSignal<number>();

export type ReviewNote = {
    /** Seconds into the game. */
    at: number;
    text: string;
};

const NOTES_KEY = "draftgap-review-notes";

function readNotes(): Record<string, ReviewNote[]> {
    try {
        return JSON.parse(localStorage.getItem(NOTES_KEY) || "{}");
    } catch {
        return {};
    }
}

const [notes, setNotes] = createSignal(readNotes());

function save(next: Record<string, ReviewNote[]>) {
    setNotes(next);
    localStorage.setItem(NOTES_KEY, JSON.stringify(next));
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
