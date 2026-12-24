import { describe, expect, it } from "bun:test";
import { Role } from "@draftgap/core/src/models/Role";
import {
    activePool, addPool, changePool, claimPools, NO_POOLS, parsePools, poolsOf, removePool, withActive,
} from "./pools";

const base = { role: Role.Bottom, name: "Pool", champions: ["1", "2", "1"] };

describe("champion pools", () => {
    it("holds several per role, the last made being used", () => {
        let pools = addPool(NO_POOLS, { ...base, account: "me" }, "a");
        pools = addPool(pools, { ...base, name: "Fun", account: "me" }, "b");
        expect(poolsOf(pools, "me", Role.Bottom).map((p) => p.id)).toEqual(["a", "b"]);
        expect(activePool(pools, "me", Role.Bottom)?.id).toBe("b");
        expect(activePool(pools, "me", Role.Top)).toBeUndefined();
        pools = withActive(pools, "me", Role.Bottom, "a");
        expect(activePool(pools, "me", Role.Bottom)?.champions).toEqual(["1", "2"]);
        expect(activePool(removePool(pools, "a"), "me", Role.Bottom)?.id).toBe("b");
    });

    it("keeps an account's pools from another", () => {
        const pools = addPool(
            addPool(NO_POOLS, base, "before any account"), { ...base, account: "me" }, "mine",
        );
        expect(poolsOf(pools, "other", Role.Bottom)).toEqual([]);
        expect(poolsOf(pools, "me", Role.Bottom).map((p) => p.id)).toEqual(["mine"]);
        // One made before any account was known waits to be claimed
        expect(poolsOf(claimPools(pools, "other"), "other", Role.Bottom).map((p) => p.id))
            .toEqual(["before any account"]);
    });

    it("drops the priority of a champion taken out", () => {
        const pools = changePool(addPool(NO_POOLS, base, "a"), "a", { priority: ["1", "2"] });
        expect(changePool(pools, "a", { champions: ["2", "3"] }).list[0])
            .toMatchObject({ champions: ["2", "3"], priority: ["2"], name: "Pool" });
    });

    it("comes back the same after a restart, without what is damaged", () => {
        let copies = 0;
        const keep = () => copies++;
        const pools = addPool(NO_POOLS, { ...base, account: "me" }, "a");
        const stored = JSON.parse(JSON.stringify(pools));
        expect(parsePools(stored, keep)).toEqual(pools);
        expect(copies).toBe(0);
        expect(parsePools({ list: [...stored.list, null, { id: "x" }], active: { a: 3 } }, keep))
            .toEqual({ list: pools.list, active: {} });
        expect(copies).toBe(1);
        expect(() => parsePools({}, keep)).toThrow();
    });
});
