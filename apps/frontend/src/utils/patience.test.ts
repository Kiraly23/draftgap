/// <reference types="bun" />
import { describe, expect, it } from "bun:test";
import { createPatience } from "./patience";

describe("createPatience", () => {
    it("lets the allowed failures pass, then gives up", () => {
        const patience = createPatience();
        expect([1, 2, 3].map(() => patience.failed(2))).toEqual([
            false,
            false,
            true,
        ]);
    });

    it("only counts failures in a row", () => {
        const patience = createPatience();
        patience.failed(1);
        patience.succeeded();
        expect(patience.failed(1)).toBe(false);
        expect(patience.failed(1)).toBe(true);
    });

    it("gives up at once when none is allowed", () => {
        expect(createPatience().failed(0)).toBe(true);
    });
});
