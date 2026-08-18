import { describe, expect, it } from "bun:test";
import {
    accuracy,
    brierScore,
    calibrationBins,
    expectedCalibrationError,
    logLoss,
    Prediction,
} from "./metrics";

function createRandom(seed: number) {
    let state = seed;
    return () => {
        state = (state * 1664525 + 1013904223) % 4294967296;
        return state / 4294967296;
    };
}

/** Predictions whose outcomes really are drawn with the promised probability. */
function sampleCalibrated(count: number, seed: number): Prediction[] {
    const random = createRandom(seed);
    return Array.from({ length: count }, () => {
        const predicted = 0.2 + random() * 0.6;
        return { predicted, won: random() < predicted };
    });
}

describe("metrics", () => {
    it("scores a perfect predictor at zero", () => {
        const predictions: Prediction[] = [
            { predicted: 1, won: true },
            { predicted: 0, won: false },
            { predicted: 1, won: true },
        ];
        expect(brierScore(predictions)).toBeCloseTo(0, 9);
        expect(logLoss(predictions)).toBeCloseTo(0, 6);
        expect(accuracy(predictions)).toBe(1);
    });

    it("scores a coin flip at the baseline", () => {
        const predictions: Prediction[] = Array.from(
            { length: 100 },
            (_, i) => ({ predicted: 0.5, won: i % 2 === 0 }),
        );
        expect(brierScore(predictions)).toBeCloseTo(0.25, 9);
        expect(logLoss(predictions)).toBeCloseTo(Math.LN2, 9);
    });

    it("punishes a confident mistake harder in log loss than in Brier", () => {
        const wrong: Prediction[] = [{ predicted: 0.999, won: false }];
        expect(brierScore(wrong)).toBeLessThan(1);
        expect(logLoss(wrong)).toBeGreaterThan(5);
    });

    it("stays finite on a prediction of exactly zero or one", () => {
        expect(logLoss([{ predicted: 0, won: true }])).toBeFinite();
        expect(logLoss([{ predicted: 1, won: false }])).toBeFinite();
    });

    it("reports a small calibration error on genuinely calibrated data", () => {
        const predictions = sampleCalibrated(20000, 7);
        expect(expectedCalibrationError(predictions)).toBeLessThan(0.02);
    });

    it("reports a large calibration error on an overconfident model", () => {
        // Same outcomes, but every prediction pushed away from 50%
        const overconfident = sampleCalibrated(20000, 7).map((p) => ({
            ...p,
            predicted: Math.min(
                0.999,
                Math.max(0.001, 0.5 + (p.predicted - 0.5) * 3),
            ),
        }));
        expect(expectedCalibrationError(overconfident)).toBeGreaterThan(0.1);
    });

    it("lines observed frequencies up with predictions in each bin", () => {
        const bins = calibrationBins(sampleCalibrated(40000, 11));
        const populated = bins.filter((bin) => bin.count > 200);

        expect(populated.length).toBeGreaterThan(3);
        for (const bin of populated) {
            expect(bin.observed).toBeCloseTo(bin.meanPredicted, 1);
        }
    });

    it("puts every prediction in exactly one bin", () => {
        const predictions = sampleCalibrated(1000, 3);
        const bins = calibrationBins(predictions);
        const counted = bins.reduce((sum, bin) => sum + bin.count, 0);
        expect(counted).toBe(predictions.length);
    });

    it("returns NaN rather than a misleading zero with no data", () => {
        expect(brierScore([])).toBeNaN();
        expect(logLoss([])).toBeNaN();
        expect(accuracy([])).toBeNaN();
        expect(expectedCalibrationError([])).toBeNaN();
    });
});
