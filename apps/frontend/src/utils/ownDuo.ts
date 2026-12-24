import type { useDuo } from "../contexts/DuoContext";

type Duo = Pick<
    ReturnType<typeof useDuo>,
    "setup" | "allGames" | "games" | "analyses"
>;

/** A duo as seen from an account: nothing of it, unless it is played on it. */
export function ownDuo(duo: Duo, account: () => string | undefined): Duo {
    const none: ReturnType<Duo["allGames"]> = [];
    const mine = () => {
        const setup = duo.setup();
        return !!setup && setup.me?.puuid === account();
    };
    return {
        setup: () => (mine() ? duo.setup() : undefined),
        allGames: () => (mine() ? duo.allGames() : none),
        games: () => (mine() ? duo.games() : none),
        analyses: duo.analyses,
    };
}
