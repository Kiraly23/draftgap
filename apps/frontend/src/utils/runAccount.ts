type Played = { gameId: number; championKey: string };

/**
 * Whether a run is played on the account whose history this is. The account
 * is kept once a game tells it. Until then the run's games must be in this
 * history with the champion they were won or lost on: a premade was in the
 * same games, on another one.
 */
export function isRunAccount(options: {
    owner: string | undefined;
    puuid: string;
    /** The run's games read so far. */
    known: Played[];
    /** The games in this account's history, with its own champion. */
    history: Played[];
}) {
    const { owner, puuid, known, history } = options;
    if (owner) return owner === puuid;
    if (!known.length) return true;
    const mine = new Map(history.map((g) => [g.gameId, g.championKey]));
    const shared = known.filter((g) => mine.has(g.gameId));
    return (
        shared.length > 0 &&
        shared.every((g) => mine.get(g.gameId) === g.championKey)
    );
}
