import { RiskLevel } from "../../risk/risk-level";
import { TermWeights } from "../../draft/analysis";
import { EloBracket } from "../rank/elo-bracket";
import { FocusSettings } from "../../focus/focus-analysis";
import type { HistoryQueue } from "../../draft/personal-history";

export type StatsSite = "op.gg" | "u.gg" | "lolalytics";

/**
 * How a pick is chosen for you: from the draft's data alone, with what is
 * known of you as well, or the latter within the pool you saved.
 */
export const AdviceMode = ["optimal", "personal", "pool"] as const;
export type AdviceMode = (typeof AdviceMode)[number];

export const TieBreak = {
    /** The estimate resting on the most data — the safest floor. */
    Solid: "solid",
    /** The one you have the most mastery on. */
    Familiar: "familiar",
    /**
     * The one you have played least. A tie means the ranking costs nothing, so
     * the margin is spent on learning a champion instead.
     */
    Learn: "learn",
} as const;
export type TieBreak = (typeof TieBreak)[keyof typeof TieBreak];

export const displayNameByTieBreak: Record<TieBreak, string> = {
    solid: "Score prudent",
    familiar: "Victoire · maîtrise",
    learn: "Apprentissage",
};

export const DraftTablePlacement = {
    Bottom: "bottom",
    Hidden: "hidden",
    InPlace: "in-place",
} as const;
type DraftTablePlacement =
    (typeof DraftTablePlacement)[keyof typeof DraftTablePlacement];

export type DraftGapConfig = {
    // GAME RECORDINGS
    /** Where your games are recorded (Outplayed or the like); empty for none. */
    videoFolder?: string;
    /** Your duo partner's recordings, a folder synced between you; empty for none. */
    duoVideoFolder?: string;
    /** Seconds the recording tool keeps after the game ends, to time clips. */
    videoTailSeconds?: number;
    /**
     * What records each game: the recorder built into the app (FFmpeg, into
     * `videoFolder`), OBS through its WebSocket server, or nothing.
     */
    recorder?: "builtin" | "obs";
    /** The port of OBS's WebSocket server; 4455 when unset. */
    obsPort?: number;
    /** The password of OBS's WebSocket server, if it asks for one. */
    obsPassword?: string;

    // DRAFT ANALYSIS
    ignoreChampionWinrates: boolean;
    riskLevel: RiskLevel;
    minGames: number;
    /** Hide the picks made in fewer than this share of a role's games. */
    minPickrate: number;
    /** The pickrate at which a suggested pick keeps half its champion advantage; 0 keeps it all. */
    pickrateHalf: number;
    eloBracket: EloBracket;
    /** Average the analysis over the plausible role assignments of flex picks. */
    marginalizeRoles: boolean;
    /** Show sampling noise and flag the suggestions that cannot be told apart. */
    showUncertainty: boolean;
    /** One coefficient per block of terms; 1 keeps the plain sum. */
    weights: TermWeights;
    /** Re-rank the top suggestions by what the enemy can still pick in response. */
    anticipateEnemyPicks: boolean;
    /** How a pick is chosen for you (see `AdviceMode`). */
    adviceMode: AdviceMode;
    /** The queues whose results say how you do on a champion. */
    historyQueues: HistoryQueue[];
    /**
     * How to settle a tie between statistically equivalent picks. Mastery
     * survives a small sample where a personal winrate does not, so it can
     * decide even with few games spread across many champions.
     */
    tieBreak: TieBreak;

    /** The champion being learned, which gets a view of its own. */
    focus?: FocusSettings;
    /**
     * Every champion focused so far, by `championKey:role`, each with its own
     * start and goal, so coming back to one picks its count up where it was.
     */
    focusHistory?: Record<string, FocusSettings>;
    /** Switch the focus to the champion you pick in champion select. */
    focusFollowsPick: boolean;
    /**
     * Count the champions your teammates hover before their turn (their
     * pre-locks) as picked in the analysis. The client only shares your own
     * team's, and yours stays out so the table keeps suggesting for you.
     */
    analyzeHovers?: boolean;

    // DRAFT SUGGESTIONS
    showFavouritesAtTop: boolean;
    banPlacement: DraftTablePlacement;
    unownedPlacement: DraftTablePlacement;
    showAdvancedWinrates: boolean;
    language: string;

    // MISC
    defaultStatsSite: StatsSite;
    enableBetaFeatures: boolean;

    // LOL CLIENT
    disableLeagueClientIntegration: boolean;
};
