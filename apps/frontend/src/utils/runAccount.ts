/**
 * Whether a run is played on the account whose history this is. The account
 * is kept once a game tells it: a run from before accounts were kept, or one
 * not played yet, is not given to whoever happens to be logged in.
 */
export function isRunAccount(options: {
    owner: string | undefined;
    puuid: string;
    /** The run's games read so far. */
    known: number[];
    /** The games in this account's history. */
    history: number[];
}) {
    const { owner, puuid, known, history } = options;
    if (owner) return owner === puuid;
    return !known.length || known.some((id) => history.includes(id));
}
