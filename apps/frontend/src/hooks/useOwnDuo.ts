import { useDuo } from "../contexts/DuoContext";
import { useUser } from "../contexts/UserContext";
import { ownDuo } from "../utils/ownDuo";

/**
 * The duo, for advice: its games and roles are those of one account, and
 * must not weigh on another's drafts. The duo's own pages use `useDuo`.
 */
export const useOwnDuo = () => ownDuo(useDuo(), useUser().account);
