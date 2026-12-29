import { adviseMe } from "@draftgap/core/src/draft/advice";
import type { Suggestion } from "@draftgap/core/src/draft/suggestions";
import type { AdviceMode } from "@draftgap/core/src/models/user/Config";
import { useDraft } from "../contexts/DraftContext";
import { useDraftFilters } from "../contexts/DraftFiltersContext";
import { useDraftSuggestions } from "../contexts/DraftSuggestionsContext";
import { useNuzlocke } from "../contexts/NuzlockeContext";
import { usePersonal } from "../contexts/PersonalContext";
import { useUser } from "../contexts/UserContext";
import { limitRows } from "../utils/draftRows";

/**
 * What is advised to you, in any mode, under the limits of the draft table.
 * The table and the diagnostic both go through here: one cannot tell what
 * the other would not.
 */
export function useAdvice() {
    const { bans, ownedChampions, selection } = useDraft();
    const { roleFilter, favouriteFilter } = useDraftFilters();
    const { suggestionsIn, theorySuggestions, playerRole } =
        useDraftSuggestions();
    const { config, isFavourite } = useUser();
    const nuzlocke = useNuzlocke();
    const personal = usePersonal();

    /**
     * A Nuzlocke run limits a pick to the living champions of its box: yours
     * for your slot, a followed premade's for theirs.
     */
    const box = () => nuzlocke.boxFilterFor(selection.team, selection.index);
    /** Yours, whatever slot is selected: while others pick, it is not yours. */
    const ownBox = () => nuzlocke.boxFilterFor(undefined, 0);
    const favouritesOnly = () => favouriteFilter();
    const limit = (rows: Suggestion[], within = box()) =>
        limitRows(rows, {
            role: roleFilter(),
            box: within,
            favourite: favouritesOnly() ? isFavourite : undefined,
        });
    /** Whether the table is on your own pick. */
    const forMe = () =>
        selection.team === "ally" &&
        (roleFilter() === undefined || roleFilter() === playerRole());

    /** `scored`: your team's rows, when they are already scored in this mode. */
    function adviceInputs(
        mode: AdviceMode,
        scored = suggestionsIn(mode),
        /** The same question if the draft went on otherwise. */
        change: {
            without?: string[];
            theory?: Suggestion[];
            rows?: (rows: Suggestion[]) => Suggestion[];
        } = {},
    ) {
        const role = playerRole();
        const then = change.rows ?? ((rows: Suggestion[]) => rows);
        const rows = limit(then(scored), ownBox()).filter((s) => s.role === role);
        const shown = new Set(rows.map((s) => s.championKey));
        return {
            mode,
            rows,
            theory: then(change.theory ?? theorySuggestions()).filter(
                (s) => s.role === role && shown.has(s.championKey),
            ),
            pool: personal.poolIn(role),
            stats: personal.stats(),
            known: personal.knows(role),
            rules: {
                bans: new Set([...bans, ...(change.without ?? [])]),
                owned: ownedChampions(),
                playerRole: role,
                favourite: isFavourite,
                objective: config.tieBreak,
            },
        };
    }
    const adviseIn = (...args: Parameters<typeof adviceInputs>) =>
        adviseMe(adviceInputs(...args));
    return { box, ownBox, favouritesOnly, limit, forMe, adviseIn, adviceInputs };
}
