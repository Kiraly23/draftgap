import { sameRiotId } from "@draftgap/core/src/duo/duo";
import { Role } from "@draftgap/core/src/models/Role";

/**
 * The climb this app is set up for: logged in on `me`, the duo tab sets
 * itself up with `partner` and these roles, with no setup screen. The
 * partner's puuid is found by Riot ID, in the friend list or the last games.
 */
export const RUSH_PRESET = {
    me: "Aderisch#EUW",
    partner: "G Smite trop tôt#4433",
    myRole: Role.Bottom,
    partnerRole: Role.Jungle,
    /** Riot IDs the partner went by before, still recognised. */
    partnerFormerNames: ["JustSleeping#4433"],
};

/** The preset's partner, under the Riot ID now or a former one. */
export const isPresetPartner = (riotId: string) =>
    [RUSH_PRESET.partner, ...RUSH_PRESET.partnerFormerNames].some((name) =>
        sameRiotId(riotId, name),
    );
