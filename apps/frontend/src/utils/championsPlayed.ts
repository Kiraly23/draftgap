import type { PersonalHistory } from "@draftgap/core/src/draft/personal-history";
import type { DuoGame } from "@draftgap/core/src/duo/duo";
import type { FocusGame } from "@draftgap/core/src/focus/mastery";
import { knownChampions } from "@draftgap/core/src/focus/pool-plan";
import type { Role } from "@draftgap/core/src/models/Role";

/** Everything that tells which champions the current account knows in a role. */
export function championsPlayed(
    role: Role,
    log: Record<string, FocusGame>,
    history: PersonalHistory,
    duo: {
        setup: () => { myRole: Role } | undefined;
        allGames: () => DuoGame[];
    },
) {
    const inRole = [
        ...Object.values(log).filter((g) => g.role === role),
        ...history.games.filter((g) => g.role === role),
        // Games of the duo are played in the duo's roles
        ...(duo.setup()?.myRole === role
            ? duo.allGames().map((g) => ({
                  gameId: g.gameId,
                  championKey: g.me.championKey,
              }))
            : []),
    ];
    return knownChampions(inRole, {}, history.mastery);
}
