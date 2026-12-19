import { describe, expect, it } from "bun:test";
import { clipStart, findRecording } from "./recordings";

const MIN = 60_000;
// A 30-minute game created at t=0: it ends at 30 min, plus loading
const game = { playedAt: 0, duration: 30 * 60 };
const file = (path: string, modifiedMs: number, sizeBytes = 2e9) => ({
    path,
    modifiedMs,
    sizeBytes,
});

describe("findRecording", () => {
    it("takes the file written when the game ended", () => {
        const files = [
            file("yesterday.mp4", -24 * 60 * MIN),
            file("this-game.mp4", 32 * MIN),
            file("next-game.mp4", 70 * MIN),
        ];
        expect(findRecording(files, game)?.path).toBe("this-game.mp4");
    });

    it("prefers the whole game to a highlight saved in the same window", () => {
        const files = [
            file("highlight.mp4", 31 * MIN, 50e6),
            file("whole.mp4", 33 * MIN, 3e9),
        ];
        expect(findRecording(files, game)?.path).toBe("whole.mp4");
    });

    it("finds nothing outside the game's window", () => {
        expect(findRecording([file("old.mp4", 5 * MIN)], game)).toBeUndefined();
        expect(findRecording([], game)).toBeUndefined();
    });
});

describe("clipStart", () => {
    it("counts back from the end of the video, a few seconds early", () => {
        // A 32-minute video of a 30-minute game: 2 minutes of loading first
        expect(clipStart(10 * 60, 32 * 60, 30 * 60, 0)).toBe(12 * 60 - 10);
    });

    it("applies the calibration and never starts before the video", () => {
        expect(clipStart(10 * 60, 32 * 60, 30 * 60, 5)).toBe(12 * 60 - 15);
        expect(clipStart(3, 30 * 60, 30 * 60, 0)).toBe(0);
    });

    it("gives nothing for a video shorter than the game", () => {
        expect(clipStart(10 * 60, 60, 30 * 60, 0)).toBeUndefined();
    });
});
