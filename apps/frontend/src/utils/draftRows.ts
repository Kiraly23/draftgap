import type { Suggestion } from "@draftgap/core/src/draft/suggestions";
import type { Role } from "@draftgap/core/src/models/Role";

/** What limits the picks on offer, beyond bans and owned champions. */
export type RowLimits = {
    role?: Role;
    /** A Nuzlocke box: the champions still alive. */
    box?: { mode: string; roles: Role[]; alive: ReadonlySet<string> };
    /** Set when only favourites are asked for. */
    favourite?: (championKey: string, role: Role) => boolean;
};

/** The picks the table offers, and the only ones advice may choose from. */
export function limitRows(rows: Suggestion[], limits: RowLimits) {
    const { role, box, favourite } = limits;
    // A box by role has its own roles, which a role filter left on another
    // one would empty
    const roleOutsideBox = box?.mode === "lane" && !box.roles.includes(role!);
    return rows.filter(
        (s) =>
            (role === undefined || roleOutsideBox || s.role === role) &&
            (!box ||
                box.alive.has(
                    box.mode === "hardcore"
                        ? s.championKey
                        : `${s.championKey}:${s.role}`,
                )) &&
            (!favourite || favourite(s.championKey, s.role)),
    );
}
