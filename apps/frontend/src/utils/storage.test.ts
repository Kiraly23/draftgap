/// <reference types="bun" />
import { beforeEach, describe, expect, it } from "bun:test";
import { asRecord, readStored, storageFailed, writeStored } from "./storage";

let full = false;
const data = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => {
            if (full) throw new Error("QuotaExceededError");
            data.set(key, value);
        },
    },
});

const read = (key: string) =>
    readStored<Record<string, string>>(key, asRecord, () => ({}));

beforeEach(() => {
    data.clear();
    full = false;
});

describe("stored values", () => {
    it("reads back what it saved, and falls back when nothing is", () => {
        expect(read("a")).toEqual({});
        expect(writeStored("a", { x: "1" })).toBe(true);
        expect(read("a")).toEqual({ x: "1" });
        expect(data.has("a-unreadable")).toBe(false);
    });

    it("keeps a copy of damaged content before it is written over", () => {
        data.set("b", '{"note": "import');
        expect(read("b")).toEqual({});
        writeStored("b", {});
        expect(data.get("b-unreadable")).toBe('{"note": "import');
    });

    it("sets aside valid JSON of the wrong shape too", () => {
        data.set("c", "null");
        expect(read("c")).toEqual({});
        expect(data.get("c-unreadable")).toBe("null");
    });

    it("keeps every damaged version, and once each", () => {
        for (const raw of ["{one", "{two", "{two"]) {
            data.set("f", raw);
            read("f");
        }
        expect(data.get("f-unreadable")).toBe("{one");
        expect(data.get("f-unreadable-2")).toBe("{two");
        expect(data.has("f-unreadable-3")).toBe(false);
    });

    it("keeps a copy when only part of the value is taken", () => {
        data.set("g", "[1,null]");
        const list = readStored<unknown[]>(
            "g",
            (value, keepCopy) => {
                keepCopy();
                return (value as unknown[]).filter(Boolean);
            },
            () => [],
        );
        expect(list).toEqual([1]);
        expect(data.get("g-unreadable")).toBe("[1,null]");
    });

    it("reports a save that failed, until that same one works", () => {
        expect(storageFailed()).toBe(false);
        full = true;
        expect(writeStored("e", {})).toBe(false);
        full = false;
        writeStored("other", {});
        expect(storageFailed()).toBe(true);
        expect(writeStored("e", {})).toBe(true);
        expect(storageFailed()).toBe(false);
    });

    it("never writes over content it could not set aside", () => {
        data.set("d", "{damaged");
        full = true;
        read("d");
        full = false;
        expect(writeStored("d", {})).toBe(false);
        expect(data.get("d")).toBe("{damaged");
    });
});
