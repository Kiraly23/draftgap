export type Prediction = {
    /** Predicted probability that the ally team wins. */
    predicted: number;
    /** What actually happened. */
    won: boolean;
};

// Keeps log loss finite when a prediction sits at 0 or 1
const EPSILON = 1e-9;
const clamp = (p: number) => Math.min(Math.max(p, EPSILON), 1 - EPSILON);

/**
 * Mean squared error of the probabilities. Lower is better; always predicting
 * 50% scores 0.25, so anything above that is worse than saying nothing.
 */
export function brierScore(predictions: Prediction[]) {
    if (predictions.length === 0) return NaN;

    const total = predictions.reduce((sum, { predicted, won }) => {
        const outcome = won ? 1 : 0;
        return sum + (predicted - outcome) ** 2;
    }, 0);

    return total / predictions.length;
}

/**
 * Log loss. Punishes confident mistakes far harder than Brier does; always
 * predicting 50% scores ln(2) = 0.693.
 */
export function logLoss(predictions: Prediction[]) {
    if (predictions.length === 0) return NaN;

    const total = predictions.reduce((sum, { predicted, won }) => {
        const p = clamp(predicted);
        return sum - (won ? Math.log(p) : Math.log(1 - p));
    }, 0);

    return total / predictions.length;
}

/**
 * Share of predictions that pointed at the team that actually won. Ignores
 * confidence entirely, so read it alongside the scores above.
 */
export function accuracy(predictions: Prediction[]) {
    if (predictions.length === 0) return NaN;

    const correct = predictions.filter(
        ({ predicted, won }) => predicted >= 0.5 === won,
    ).length;

    return correct / predictions.length;
}

export type CalibrationBin = {
    from: number;
    to: number;
    count: number;
    /** Mean predicted probability inside the bin. */
    meanPredicted: number;
    /** Share of those drafts that actually won. */
    observed: number;
};

/**
 * Group predictions by confidence and compare what was promised to what
 * happened. A well calibrated model puts `observed` next to `meanPredicted` in
 * every bin: of the drafts it called at 55%, roughly 55% should win.
 */
export function calibrationBins(
    predictions: Prediction[],
    binCount = 10,
): CalibrationBin[] {
    const bins: CalibrationBin[] = Array.from({ length: binCount }, (_, i) => ({
        from: i / binCount,
        to: (i + 1) / binCount,
        count: 0,
        meanPredicted: 0,
        observed: 0,
    }));

    for (const { predicted, won } of predictions) {
        const index = Math.min(
            binCount - 1,
            Math.max(0, Math.floor(predicted * binCount)),
        );
        const bin = bins[index];
        bin.count++;
        bin.meanPredicted += predicted;
        bin.observed += won ? 1 : 0;
    }

    return bins.map((bin) =>
        bin.count === 0
            ? bin
            : {
                  ...bin,
                  meanPredicted: bin.meanPredicted / bin.count,
                  observed: bin.observed / bin.count,
              },
    );
}

/**
 * Expected calibration error: the average gap between promise and reality,
 * weighted by how many drafts fall in each bin. 0 is perfect.
 */
export function expectedCalibrationError(
    predictions: Prediction[],
    binCount = 10,
) {
    if (predictions.length === 0) return NaN;

    return calibrationBins(predictions, binCount)
        .filter((bin) => bin.count > 0)
        .reduce(
            (sum, bin) =>
                sum +
                (bin.count / predictions.length) *
                    Math.abs(bin.meanPredicted - bin.observed),
            0,
        );
}

export function summarizePredictions(predictions: Prediction[]) {
    return {
        count: predictions.length,
        brierScore: brierScore(predictions),
        logLoss: logLoss(predictions),
        accuracy: accuracy(predictions),
        expectedCalibrationError: expectedCalibrationError(predictions),
        // What you would score by refusing to predict anything
        baselineBrierScore: 0.25,
        baselineLogLoss: Math.LN2,
    };
}
