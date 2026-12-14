import { Role } from "@draftgap/core/src/models/Role";

/**
 * The climb this app is set up for: logged in on `me`, the duo tab sets
 * itself up with `partner` and these roles, with no setup screen. The
 * partner's puuid is found by Riot ID, in the friend list or the last games.
 */
export const RUSH_PRESET = {
    me: "Aderisch#EUW",
    partner: "JustSleeping#4433",
    myRole: Role.Bottom,
    partnerRole: Role.Jungle,
};
