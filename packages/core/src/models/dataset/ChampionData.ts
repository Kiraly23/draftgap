import { ChampionRoleData } from "./ChampionRoleData";
import { Role } from "../Role";
import { ChampionAttributes } from "../../draft/team-shape";

export interface ChampionData {
    id: string;
    key: string;
    name: string;
    i18n: Record<
        string,
        {
            name: string;
        }
    >;
    statsByRole: Record<Role, ChampionRoleData>;
    /**
     * Class and range, straight from Riot. Absent on datasets published before
     * this existed — the team shape analysis degrades to damage only.
     */
    attributes?: ChampionAttributes;
}
