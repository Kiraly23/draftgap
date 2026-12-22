/// <reference types="bun" />
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import "../test/solidClient";

const { createRoot, createSignal } = await import("solid-js");

/** An OBS that answers what each test decides, and notes what it is asked. */
let asked: string[] = [];
let recording = false;
let refuseStart = false;
class FakeObs {
    static OPEN = 1;
    readyState = 1;
    onmessage?: (event: { data: string }) => void;
    onclose?: (event: { code: number }) => void;
    constructor() {
        setTimeout(() => this.say(0, {}), 0);
    }
    say(op: number, d: unknown) {
        this.onmessage?.({ data: JSON.stringify({ op, d }) });
    }
    send(raw: string) {
        const { op, d } = JSON.parse(raw);
        if (op === 1) return void setTimeout(() => this.say(2, {}), 0);
        asked.push(d.requestType);
        const refused = d.requestType === "StartRecord" && refuseStart;
        if (d.requestType === "StartRecord") recording = true;
        setTimeout(() =>
            this.say(7, {
                requestId: d.requestId,
                requestType: d.requestType,
                requestStatus: { result: !refused, code: refused ? 500 : 100 },
                responseData: { outputActive: recording, outputPath: "v.mp4" },
            }),
        );
    }
    close() {
        this.readyState = 3;
        this.onclose?.({ code: 1000 });
    }
}
const realSocket = globalThis.WebSocket;
(globalThis as any).WebSocket = FakeObs;
afterAll(() => void (globalThis.WebSocket = realSocket));

const data = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => void data.set(key, value),
    },
});

const [liveGame, setLiveGame] = createSignal<{ gameId: number }>();
const errors: string[] = [];
// Whole: Bun keeps a replaced module for the test files that follow
mock.module("../contexts/LolClientContext", () => ({
    ClientState: { MainMenu: "menu", InChampSelect: "draft" },
    useLolClient: () => ({ liveGame }),
}));
mock.module("../contexts/UserContext", () => ({
    useUser: () => ({ config: { recorder: "obs" } }),
}));
mock.module("../hooks/useMedia", () => ({
    useMedia: () => ({ isDesktop: true }),
}));
mock.module("../utils/toast", () => ({
    createErrorToast: (message: string) => void errors.push(message),
}));
const { GameRecorder } = await import("./GameRecorder");
const { recordedGames } = await import("../utils/obs");

const flush = () => new Promise((resolve) => setTimeout(resolve, 40));

async function play(...games: number[]) {
    const dispose = createRoot((dispose) => {
        GameRecorder();
        return dispose;
    });
    for (const gameId of games) {
        setLiveGame({ gameId });
        await flush();
    }
    setLiveGame(undefined);
    await flush();
    dispose();
}
const stops = () => asked.filter((type) => type === "StopRecord").length;

beforeEach(() => {
    asked = [];
    errors.length = 0;
    recording = false;
    refuseStart = false;
    data.clear();
});

describe("GameRecorder with OBS", () => {
    it("stops the recording it started, and keeps its file", async () => {
        await play(1);
        expect(stops()).toBe(1);
        expect(recordedGames()).toEqual({ 1: "v.mp4" });
    });

    it("leaves a recording already on alone", async () => {
        recording = true;
        await play(1);
        expect(stops()).toBe(0);
        expect(recordedGames()).toEqual({});
    });

    it("leaves one it could not confirm alone, and says so", async () => {
        refuseStart = true;
        await play(1);
        expect(stops()).toBe(0);
        expect(recordedGames()).toEqual({});
        expect(errors).toHaveLength(1);
    });
});
