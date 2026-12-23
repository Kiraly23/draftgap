import { Role, ROLES } from "@draftgap/core/src/models/Role";
import { asRecord } from "./storage";

/** Champions you chose to play in a role. Only you change it. */
export type ChampionPool = {
    id: string;
    name: string;
    role: Role;
    champions: string[];
    /** Those of `champions` to prefer when picks are close. */
    priority: string[];
    /** The account it was made on; none before any was known. */
    account?: string;
};

export type Pools = {
    list: ChampionPool[];
    /** The pool in use, by `poolSlot`. */
    active: Record<string, string>;
};

export const NO_POOLS: Pools = { list: [], active: {} };

const poolSlot = (account: string | undefined, role: Role) =>
    `${account ?? ""}:${role}`;

/** A role's pools for an account; those made before any was known are none's. */
export const poolsOf = (
    pools: Pools,
    account: string | undefined,
    role: Role,
) =>
    pools.list.filter((p) => p.role === role && p.account === account);

/** Pools made before any account was known, given to this one. */
export const claimPools = (pools: Pools, account: string): Pools => ({
    ...pools,
    list: pools.list.map((p) =>
        p.account === undefined ? { ...p, account } : p,
    ),
});

export function activePool(
    pools: Pools,
    account: string | undefined,
    role: Role,
) {
    const mine = poolsOf(pools, account, role);
    const id = pools.active[poolSlot(account, role)];
    return mine.find((p) => p.id === id) ?? mine[0];
}

export const withActive = (
    pools: Pools,
    account: string | undefined,
    role: Role,
    id: string,
): Pools => ({
    ...pools,
    active: { ...pools.active, [poolSlot(account, role)]: id },
});

const unique = (keys: string[]) => [...new Set(keys)];

/** Adds a pool, and uses it. */
export function addPool(
    pools: Pools,
    pool: Omit<ChampionPool, "id" | "priority">,
    id: string = crypto.randomUUID(),
): Pools {
    const list = [
        ...pools.list,
        { ...pool, id, champions: unique(pool.champions), priority: [] },
    ];
    return withActive({ ...pools, list }, pool.account, pool.role, id);
}

export function changePool(
    pools: Pools,
    id: string,
    next: Partial<Pick<ChampionPool, "name" | "champions" | "priority">>,
): Pools {
    return {
        ...pools,
        list: pools.list.map((pool) => {
            if (pool.id !== id) return pool;
            const changed = { ...pool, ...next };
            const champions = unique(changed.champions);
            return {
                ...changed,
                champions,
                // A champion taken out is no longer one to prefer
                priority: unique(changed.priority).filter((key) =>
                    champions.includes(key),
                ),
            };
        }),
    };
}

export const removePool = (pools: Pools, id: string): Pools => ({
    list: pools.list.filter((p) => p.id !== id),
    active: Object.fromEntries(
        Object.entries(pools.active).filter(([, active]) => active !== id),
    ),
});

const isKeys = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((key) => typeof key === "string");

function isPool(value: unknown): value is ChampionPool {
    const pool = value as Partial<ChampionPool> | null;
    return (
        !!pool &&
        typeof pool === "object" &&
        typeof pool.id === "string" &&
        typeof pool.name === "string" &&
        ROLES.includes(pool.role as Role) &&
        isKeys(pool.champions) &&
        isKeys(pool.priority) &&
        (pool.account === undefined || typeof pool.account === "string")
    );
}

export function parsePools(value: unknown, keepCopy: () => void): Pools {
    const { list, active } = asRecord<unknown>(value);
    if (!Array.isArray(list)) throw new Error("not pools");
    const pools = list.filter(isPool);
    if (pools.length < list.length) keepCopy();
    return {
        list: pools,
        active: Object.fromEntries(
            Object.entries(active ?? {}).filter(
                (entry): entry is [string, string] =>
                    typeof entry[1] === "string",
            ),
        ),
    };
}
