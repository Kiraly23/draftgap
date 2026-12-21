import {
    LcuGame,
    LcuParticipant,
    LcuTimeline,
    LcuTimelineEvent,
} from "./lcu-games";

/**
 * Fixtures for the edge-case tests: a full Summoner's Rift game, ids 1 to 5 on
 * the blue team (100) and 6 to 10 on the red team (200), in the order top,
 * jungle, middle, ADC, support. The champion of a player is 10 + their id and
 * their puuid is `p<id>`. Not a test file: it only holds builders.
 */

export const SLOTS = ["top", "jungle", "middle", "bottom", "support"] as const;

export const championOf = (id: number) => 10 + id;
export const puuidOf = (id: number) => `p${id}`;
export const teamOf = (id: number) => (id <= 5 ? 100 : 200);
export const slotOf = (id: number) => (id - 1) % 5;

/** Where each slot walks in the early game, on the map's 15000 x 15000 grid. */
const POSITIONS = [
    { x: 1000, y: 13000 },
    { x: 5000, y: 5000 },
    { x: 7500, y: 7500 },
    { x: 13000, y: 1500 },
    { x: 12000, y: 1800 },
];

export type FrameStats = {
    totalGold?: number;
    xp?: number;
    minionsKilled?: number;
    jungleMinionsKilled?: number;
};

export type RiftOptions = {
    /** Frames at 0..minutes, one a minute. */
    minutes?: number;
    /** Stats of a player at a minute; defaults are even for everyone. */
    stats?: (id: number, minute: number) => FrameStats;
    events?: LcuTimelineEvent[];
    /** Seconds. */
    duration?: number;
    /** Participants edited after the defaults, by id. */
    patch?: (id: number, p: LcuParticipant) => LcuParticipant;
    /** Whether the blue team won. */
    blueWins?: boolean;
    /** Leave the position out of the frames, so only labels can tell roles. */
    noPositions?: boolean;
    /** Where a player stands at a minute, over the defaults; null for none. */
    position?: (
        id: number,
        minute: number,
    ) => { x: number; y: number } | null | undefined;
};

export function rift(options: RiftOptions = {}) {
    const minutes = options.minutes ?? 20;
    const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const blueWins = options.blueWins ?? true;

    const game: LcuGame = {
        gameId: 1,
        gameCreation: 1_000_000,
        gameDuration: options.duration ?? minutes * 60,
        queueId: 420,
        participants: ids.map((id) => {
            const p: LcuParticipant = {
                participantId: id,
                teamId: teamOf(id),
                championId: championOf(id),
                spell1Id: slotOf(id) === 1 ? 11 : 4,
                spell2Id: 7,
                stats: {
                    win: teamOf(id) === 100 ? blueWins : !blueWins,
                    kills: 2,
                    deaths: 1,
                    assists: 3,
                    totalMinionsKilled: 100,
                    neutralMinionsKilled: 0,
                    goldEarned: 10000,
                    totalDamageDealtToChampions: 10000,
                    visionScore: 20,
                    visionWardsBoughtInGame: 1,
                },
            };
            return options.patch ? options.patch(id, p) : p;
        }),
        participantIdentities: ids.map((id) => ({
            participantId: id,
            player: {
                puuid: puuidOf(id),
                gameName: `P${id}`,
                tagLine: "EUW",
            },
        })),
    };

    const frames: NonNullable<LcuTimeline["frames"]> = [];
    for (let minute = 0; minute <= minutes; minute++) {
        const participantFrames: NonNullable<
            LcuTimeline["frames"]
        >[number]["participantFrames"] = {};
        for (const id of ids) {
            const slot = slotOf(id);
            const base: FrameStats = {
                totalGold: 500 + minute * 400,
                xp: minute * 500,
                // The ADC farms far more than the support, the jungler camps
                minionsKilled:
                    slot === 3 ? minute * 8 : slot === 4 ? minute : 0,
                jungleMinionsKilled: slot === 1 ? minute * 6 : 0,
            };
            participantFrames[String(id)] = {
                participantId: id,
                ...base,
                ...options.stats?.(id, minute),
                position: options.noPositions
                    ? undefined
                    : options.position?.(id, minute) === null
                      ? undefined
                      : (options.position?.(id, minute) ?? POSITIONS[slot]),
            };
        }
        frames.push({
            timestamp: minute * 60000,
            participantFrames,
            events: [],
        });
    }
    for (const event of options.events ?? []) {
        const index = Math.min(
            frames.length - 1,
            Math.floor((event.timestamp ?? 0) / 60000),
        );
        frames[index].events!.push(event);
    }
    const timeline: LcuTimeline = { frames };
    return { game, timeline };
}

export const kill = (
    seconds: number,
    killerId: number,
    victimId: number,
    assists: number[] = [],
): LcuTimelineEvent => ({
    type: "CHAMPION_KILL",
    timestamp: seconds * 1000,
    killerId,
    victimId,
    assistingParticipantIds: assists,
});
