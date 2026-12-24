import { LcuGame } from "../focus/lcu-games";
import { RiskLevel } from "../risk/risk-level";
import type { TermWeights } from "./analysis";
import type { AdviceMode, TieBreak } from "../models/user/Config";
import type { PriorGames } from "../risk/risk-level";
import type { Role } from "../models/Role";

export const MODEL_VERSION = "3.13.0";

export type PickSnapshot = {
    at: number;
    role: Role;
    objective: TieBreak;
    advised: string;
    candidates: string[];
    personal: boolean;
    /** Absent from older records: the mode followed, and what the draft alone advised. */
    mode?: AdviceMode;
    optimal?: string;
    minGames: number;
    minPickrate: number;
    pickrateHalf: number;
};

type RecordedRoles = { probability: number; picks: [Role, string][] }[];

export type RecordedModel = {
    version: string;
    patch: string;
    bracket: string;
    patchDataAt: string;
    fullDataAt: string;
    priors: PriorGames;
    weights: TermWeights;
    terms: TermWeights;
    roles: { ally: RecordedRoles; enemy: RecordedRoles };
    chosen: string;
    pick?: PickSnapshot;
};

/** Below this, a game was a remake: it says nothing about the draft. */
export const MIN_GAME_SECONDS = 5 * 60;
/**
 * Games before the calibration is read at all. With n games the share won
 * is known to about 1/(2 sqrt n): 10 points at 25 games, still wider than
 * any gap between drafts the app reports.
 */
export const MIN_CALIBRATION_GAMES = 25;

/** Queues whose drafts are kept: normal draft, ranked solo/duo, ranked flex. */
export const NORMAL_DRAFT_QUEUE = 400;
export const RANKED_QUEUES = [420, 440];
export const CALIBRATION_QUEUES = [NORMAL_DRAFT_QUEUE, ...RANKED_QUEUES];

/**
 * A game the history does not serve is given up on only past both of these:
 * one transient failure, or a client closed for a weekend, does not void it.
 */
export const GIVE_UP_MS = 3 * 24 * 60 * 60 * 1000;
export const GIVE_UP_ATTEMPTS = 5;

/**
 * How far the Brier gain must sit from zero, in standard errors, before the
 * card says the predictions beat a flat 50 % or not. Measured by simulation
 * (scratchpad calib-se-sim.ts, 5000 runs, predictions spread 3 points around
 * even): a useless model is wrongly called "better" 2 % of the time at 25
 * games, under 1 % from 500. The price is power: a well calibrated model is
 * called "better" only 4 % of the time at 25 games, 9 % at 500, 26 % at
 * 2000. The draft's signal is that small; most of the time the honest
 * answer is "not distinguishable yet".
 */
export const VERDICT_STD_ERRORS = 2;

/** A draft as the app read it when the game started. */
export type DraftRecord = {
    gameId: number;
    model?: RecordedModel;
    /** Milliseconds. */
    recordedAt: number;
    /** Your side's predicted winrate and its uncertainty, 0 to 1. */
    winrate: number;
    winrateStdError: number;
    /** Champion keys in the order of the draft's slots, for the record. */
    ally: string[];
    enemy: string[];
    /** The game's queue, when the client said. */
    queueId?: number;
    /** The player the draft was recorded for. */
    puuid?: string;
    /** The analysis settings the prediction was made with. */
    ignoreChampionWinrates?: boolean;
    riskLevel?: RiskLevel;
    /** Times the history was asked for the game without an answer. */
    attempts?: number;
    /** Filled in once the game is over and read back. */
    win?: boolean;
    /** Set when the game could not count: a remake, or not found. */
    void?: "remake" | "unreadable";
};

const isNumber = (v: unknown): v is number =>
    typeof v === "number" && Number.isFinite(v);
const isStrings = (v: unknown): v is string[] =>
    Array.isArray(v) && v.every((s) => typeof s === "string");

/** Whether a value read back from storage is a usable record. */
export function isDraftRecord(value: unknown): value is DraftRecord {
    if (typeof value !== "object" || value === null) return false;
    const r = value as Record<string, unknown>;
    return (
        isNumber(r.gameId) &&
        isNumber(r.recordedAt) &&
        isNumber(r.winrate) &&
        r.winrate >= 0 &&
        r.winrate <= 1 &&
        isNumber(r.winrateStdError) && r.winrateStdError >= 0 &&
        isStrings(r.ally) &&
        isStrings(r.enemy) &&
        (r.queueId === undefined || isNumber(r.queueId)) &&
        (r.puuid === undefined || typeof r.puuid === "string") &&
        (r.attempts === undefined || isNumber(r.attempts)) &&
        (r.ignoreChampionWinrates === undefined ||
            typeof r.ignoreChampionWinrates === "boolean") &&
        (r.riskLevel === undefined ||
            (RiskLevel as readonly unknown[]).includes(r.riskLevel)) &&
        (r.win === undefined || typeof r.win === "boolean") &&
        (r.void === undefined || r.void === "remake" || r.void === "unreadable")
    );
}

/** Whether a game in this queue is worth recording. */
export function isCalibrationQueue(queueId: number | undefined) {
    return queueId !== undefined && CALIBRATION_QUEUES.includes(queueId);
}

/**
 * Whether the draft on screen is the game being played: the same champions
 * on each side, in any order. A draft left from an earlier lobby, or one
 * typed in by hand, would otherwise be recorded against this game.
 */
export function draftMatchesGame(
    draft: { ally: string[]; enemy: string[] },
    game: {
        allies: { championKey: string }[];
        enemies: { championKey: string }[];
    },
) {
    const same = (a: string[], b: { championKey: string }[]) => {
        const keys = b.map((p) => p.championKey).filter(Boolean);
        return (
            a.length === keys.length &&
            [...a].sort().join() === [...keys].sort().join()
        );
    };
    return same(draft.ally, game.allies) && same(draft.enemy, game.enemies);
}

/**
 * Whether a game the history still does not serve should be given up on.
 * Only a missing game counts as an attempt; a failed request does not.
 */
export function shouldGiveUp(record: DraftRecord, now: number) {
    return (
        (record.attempts ?? 0) >= GIVE_UP_ATTEMPTS &&
        now - record.recordedAt > GIVE_UP_MS
    );
}

/** Whether the player won the game, from the client's match history. */
export function resultOf(game: LcuGame, puuid: string) {
    if (game.gameDuration === undefined) return "unreadable";
    if (game.gameDuration < MIN_GAME_SECONDS) return "remake";
    const id = game.participantIdentities?.find(
        (identity) => identity.player?.puuid === puuid,
    )?.participantId;
    const win = game.participants?.find((p) => p.participantId === id)?.stats
        ?.win;
    return win === undefined ? "unreadable" : win;
}

export type CalibrationBin = {
    label: string;
    /** Bounds of the predicted winrate, 0 to 1. */
    from: number;
    to: number;
    games: number;
    wins: number;
    predicted: number;
};

/**
 * Bins of the predicted winrate. The app's predictions sit within a few
 * points of even, so the bins are narrow around it.
 */
const BINS: [string, number, number][] = [
    ["sous 47 %", 0, 0.47],
    ["47 à 50 %", 0.47, 0.5],
    ["50 à 53 %", 0.5, 0.53],
    ["53 % et plus", 0.53, 1.01],
];

export type CalibrationVerdict = "better" | "worse" | "undecided";

export type Calibration = {
    games: number;
    wins: number;
    /** Mean predicted winrate. */
    predicted: number;
    /** Mean squared error of the predictions against the results. */
    brier: number;
    /** The same for a flat 50 % on every game: the bar to beat. */
    flatBrier: number;
    /** flatBrier minus brier: above zero, the predictions did better. */
    brierGain: number;
    /** Standard error of that gain, from the games' own spread. */
    brierGainStdError: number;
    /** Whether the gain is clear of zero by VERDICT_STD_ERRORS. */
    verdict: CalibrationVerdict;
    bins: CalibrationBin[];
};

/**
 * How the drafts' predicted winrates held up against the games' results.
 * The Brier score is compared with predicting 50 % every time, game by game:
 * the gain's spread over the games says whether its sign means anything.
 * Pass `queues` to count only the games of those queues.
 */
export function calibrationOf(
    records: DraftRecord[],
    queues?: number[],
): Calibration {
    const played = records.filter(
        (r): r is DraftRecord & { win: boolean } =>
            r.win !== undefined &&
            !r.void &&
            (!queues ||
                (r.queueId !== undefined && queues.includes(r.queueId))),
    );
    const n = played.length;
    const outcome = (r: { win: boolean }) => (r.win ? 1 : 0);
    const mean = (f: (r: (typeof played)[number]) => number) =>
        n ? played.reduce((s, r) => s + f(r), 0) / n : 0;

    const gains = played.map(
        (r) => (0.5 - outcome(r)) ** 2 - (r.winrate - outcome(r)) ** 2,
    );
    const brierGain = n ? gains.reduce((s, g) => s + g, 0) / n : 0;
    const brierGainStdError =
        n > 1
            ? Math.sqrt(
                  gains.reduce((s, g) => s + (g - brierGain) ** 2, 0) /
                      (n - 1) /
                      n,
              )
            : Infinity;
    const margin = VERDICT_STD_ERRORS * brierGainStdError;

    return {
        games: n,
        wins: played.filter((r) => r.win).length,
        predicted: mean((r) => r.winrate),
        brier: mean((r) => (r.winrate - outcome(r)) ** 2),
        flatBrier: mean((r) => (0.5 - outcome(r)) ** 2),
        brierGain,
        brierGainStdError,
        verdict:
            brierGain > margin
                ? "better"
                : brierGain < -margin
                  ? "worse"
                  : "undecided",
        bins: BINS.map(([label, from, to]) => {
            const inBin = played.filter(
                (r) => r.winrate >= from && r.winrate < to,
            );
            return {
                label,
                from,
                to,
                games: inBin.length,
                wins: inBin.filter((r) => r.win).length,
                predicted: inBin.length
                    ? inBin.reduce((s, r) => s + r.winrate, 0) / inBin.length
                    : 0,
            };
        }),
    };
}


/** Keep the local account key out of the exported file. */
export function exportRecords(records: DraftRecord[], puuid: string) {
    return records
        .filter((r) => puuid && r.puuid === puuid && !r.void && r.win !== undefined)
        .map((r) => ({
            gameId: r.gameId,
            recordedAt: r.recordedAt,
            queueId: r.queueId,
            ally: r.ally,
            enemy: r.enemy,
            winrate: r.winrate,
            winrateStdError: r.winrateStdError,
            riskLevel: r.riskLevel,
            ignoreChampionWinrates: r.ignoreChampionWinrates,
            model: r.model,
            win: r.win,
        }));
}
