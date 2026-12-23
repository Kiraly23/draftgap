/// <reference types="bun" />
import { beforeEach, describe, expect, it, mock } from "bun:test";
import "../test/solidClient";

const data = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => void data.set(key, value),
    },
});
(globalThis as any).window ??= globalThis;

let myName = "Autre#EUW";
let friends: () => Promise<unknown[]> = async () => [];
let ranks: () => Promise<null> = async () => null;
let awaited: number[] = [];
let history = (): unknown[] => [game];
let match = async (): Promise<unknown> => game;
let state = () => "off";
let playedGame = (): number | undefined => undefined;
let timeline: { frames: unknown[] } | null = null;
const DAY = 24 * 3600 * 1000;
const game = {
    gameId: 5,
    gameCreation: 5 * DAY,
    gameDuration: 1800,
    queueId: 420,
    participantIdentities: [
        { participantId: 1, player: { puuid: "me" } },
        { participantId: 2, player: { puuid: "old" } },
    ],
    participants: [
        { participantId: 1, teamId: 100, championId: 1, stats: { win: true } },
        { participantId: 2, teamId: 100, championId: 2, stats: { win: true } },
    ],
};
mock.module("./LolClientContext", () => ({
    ClientState: { MainMenu: "menu", InChampSelect: "draft" },
    useLolClient: () => ({
        playedGame: () => playedGame(),
        awaitGame: (id: number) => awaited.push(id),
        clientState: () => state(),
        currentSummoner: {
            puuid: "me",
            get gameName() {
                return myName.split("#")[0];
            },
            tagLine: "EUW",
        },
    }),
}));
mock.module("./NuzlockeContext", () => ({ useNuzlocke: () => ({}) }));
mock.module("../hooks/useMedia", () => ({
    useMedia: () => ({ isDesktop: true }),
}));
mock.module("../api/lcu-api", () => ({
    getCurrentSummoner: async () => null,
    getFriends: () => friends(),
    getMatch: () => match(),
    getMatchHistory: async () => ({ games: { games: history() } }),
    getMatchTimeline: async () => timeline,
    getRankedStats: () => ranks(),
}));
const { createRoot, createSignal } = await import("solid-js");
const { createDuoContext } = await import("./DuoContext");
const { RUSH_PRESET } = await import("./duoPreset");

const flush = () => new Promise((resolve) => setTimeout(resolve, 10));
function open(partnerName: string) {
    data.set(
        "draftgap-duo",
        JSON.stringify({
            setup: {
                me: { puuid: "me", name: myName },
                partner: { puuid: "old", name: partnerName },
                myRole: 3,
                partnerRole: 1,
                since: 1 * DAY,
                rules: {},
            },
        }),
    );
    return createRoot((dispose) => ({ duo: createDuoContext(), dispose }));
}

beforeEach(() => {
    data.clear();
    timeline = null;
    awaited = [];
    history = () => [game];
    match = async () => game;
    game.gameCreation = 5 * DAY;
    myName = "Autre#EUW";
    friends = async () => [];
    ranks = async () => null;
});

describe("answers that come late", () => {
    it("does not put the preset over a partner picked by hand", async () => {
        myName = RUSH_PRESET.me;
        let answer = () => {};
        const [gameName, gameTag] = RUSH_PRESET.partner.split("#");
        friends = () =>
            new Promise((resolve) => {
                answer = () => resolve([{ puuid: "old", gameName, gameTag }]);
            });
        const { duo, dispose } = createRoot((dispose) => ({
            duo: createDuoContext(),
            dispose,
        }));
        void duo.sync();
        await flush();
        friends = async () => [];
        await duo.start({
            partner: { puuid: "new", name: "New#1" },
            myRole: 3,
            partnerRole: 1,
            since: 1 * DAY,
        });
        answer();
        await flush();
        expect(duo.setup()?.partner.puuid).toBe("new");
        dispose();
    });

    it("does not bring back games left out by a new start date", async () => {
        // Both players' ranks are waited for
        const answers: (() => void)[] = [];
        ranks = () =>
            new Promise((resolve) => answers.push(() => resolve(null)));
        const { duo, dispose } = open("Old#1");
        void duo.sync();
        await flush();
        ranks = async () => null;
        await duo.start({
            partner: { puuid: "old", name: "Old#1" },
            myRole: 3,
            partnerRole: 1,
            since: 10 * DAY,
        });
        expect(answers).toHaveLength(2);
        answers.forEach((answer) => answer());
        await flush();
        expect(duo.setup()?.since).toBe(10 * DAY);
        expect(duo.allGames()).toEqual([]);
        dispose();
    });

    it("does not bring back the last partner with their new name", async () => {
        myName = RUSH_PRESET.me;
        let answer = () => {};
        const [gameName, gameTag] = RUSH_PRESET.partner.split("#");
        friends = () =>
            new Promise((resolve) => {
                answer = () => resolve([{ puuid: "old", gameName, gameTag }]);
            });
        const { duo, dispose } = open("Old#1");
        void duo.sync();
        await flush();
        friends = async () => [];
        await duo.start({
            partner: { puuid: "new", name: "New#1" },
            myRole: 3,
            partnerRole: 1,
            since: 1 * DAY,
        });
        answer();
        await flush();
        expect(duo.setup()?.partner.puuid).toBe("new");
        dispose();
    });
});

describe("a game whose timeline comes later", () => {
    it("is analysed once the timeline is there, not before", async () => {
        game.gameCreation = Date.now() - 1800_000;
        const { duo, dispose } = open("Old#1");
        await duo.sync();
        expect(duo.allGames()).toHaveLength(1);
        expect(duo.analyses()[5]).toBeUndefined();
        expect(awaited).toEqual([5]);
        timeline = { frames: [] };
        await duo.sync();
        expect(duo.allGames()).toHaveLength(1);
        expect(duo.analyses()[5]).toBeDefined();
        dispose();
    });

    it("is read again on its own when the app opened after the game", async () => {
        game.gameCreation = Date.now() - 1800_000;
        const [ready, setReady] = createSignal<number>();
        playedGame = ready;
        state = () => "menu";
        const { duo, dispose } = open("Old#1");
        await flush();
        expect(duo.analyses()[5]).toBeUndefined();
        expect(awaited).toEqual([5]);
        timeline = { frames: [] };
        setReady(5);
        await flush();
        expect(duo.allGames()).toHaveLength(1);
        expect(duo.analyses()[5]).toBeDefined();
        dispose();
        playedGame = () => undefined;
        state = () => "off";
    });
});

describe("what was read is not lost", () => {
    const setup = {
        partner: { puuid: "old", name: "Old#1" },
        myRole: 3,
        partnerRole: 1,
    } as const;

    it("keeps the games when the start date moves back", async () => {
        const { duo, dispose } = open("Old#1");
        await duo.sync();
        expect(duo.allGames()).toHaveLength(1);
        history = () => [];
        await duo.start({ ...setup, since: 0.5 * DAY });
        await flush();
        expect(duo.allGames()).toHaveLength(1);
        dispose();
    });

    it("does not put the preset over another account's duo", async () => {
        const { duo, dispose } = open("Old#1");
        await duo.sync();
        data.set(
            "draftgap-duo",
            data
                .get("draftgap-duo")!
                .replace('"me":{"puuid":"me"', '"me":{"puuid":"smurf"'),
        );
        dispose();
        myName = RUSH_PRESET.me;
        const [gameName, gameTag] = RUSH_PRESET.partner.split("#");
        friends = async () => [{ puuid: "mate", gameName, gameTag }];
        const again = createRoot((dispose) => ({
            duo: createDuoContext(),
            dispose,
        }));
        expect(again.duo.setup()?.me?.puuid).toBe("smurf");
        await again.duo.sync();
        expect(again.duo.setup()?.me?.puuid).toBe("smurf");
        expect(again.duo.allGames()).toHaveLength(1);
        again.dispose();
    });

    it("reads an analysis again after the client failed to answer", async () => {
        const { duo, dispose } = open("Old#1");
        await duo.sync();
        dispose();
        const stored = JSON.parse(data.get("draftgap-duo")!);
        stored.analyses = {};
        data.set("draftgap-duo", JSON.stringify(stored));
        const again = createRoot((dispose) => ({
            duo: createDuoContext(),
            dispose,
        }));
        match = async () => {
            throw new Error("client");
        };
        await again.duo.analyze(5);
        expect(again.duo.analyses()[5]).toBeUndefined();
        match = async () => game;
        await again.duo.analyze(5);
        expect(again.duo.analyses()[5]).toBeDefined();
        again.dispose();
    });

    it("shows the ranked games when there are no normal ones", async () => {
        const { duo, dispose } = open("Old#1");
        await duo.sync();
        duo.setQueue("normal");
        expect(duo.queue()).toBe("ranked");
        dispose();
    });

    it("does not put the preset over a partner with the same name", async () => {
        myName = RUSH_PRESET.me;
        const { duo, dispose } = open(RUSH_PRESET.partner);
        await duo.sync();
        dispose();
        // As kept before accounts were
        const stored = JSON.parse(data.get("draftgap-duo")!);
        delete stored.setup.me;
        data.set("draftgap-duo", JSON.stringify(stored));
        const [gameName, gameTag] = RUSH_PRESET.partner.split("#");
        friends = async () => [{ puuid: "mate", gameName, gameTag }];
        const again = createRoot((dispose) => ({
            duo: createDuoContext(),
            dispose,
        }));
        await again.duo.sync();
        expect(again.duo.setup()?.partner.puuid).toBe("old");
        expect(again.duo.allGames()).toHaveLength(1);
        expect(again.duo.analyses()[5]).toBeDefined();
        again.dispose();
    });

    it("keeps each duo's weekly themes apart", async () => {
        const { duo, dispose } = open("Old#1");
        duo.setTheme(1000, "Vision");
        const other = { puuid: "new", name: "New#1" };
        await duo.start({ ...setup, partner: other, since: 1 * DAY });
        await flush();
        expect(duo.themes()).toEqual({});
        duo.setTheme(1000, "Dragons");
        await duo.start({ ...setup, since: 1 * DAY });
        await flush();
        expect(duo.themes()).toEqual({ "1000": "Vision" });
        dispose();
    });

    it("gives the themes kept by week alone to the current duo", () => {
        open("Old#1").dispose();
        const stored = JSON.parse(data.get("draftgap-duo")!);
        stored.themes = { "1000": "Vision" };
        data.set("draftgap-duo", JSON.stringify(stored));
        createRoot((dispose) => {
            const duo = createDuoContext();
            expect(duo.themes()).toEqual({ "1000": "Vision" });
            dispose();
        });
    });

    it("keeps the themes of each account with the same partner apart", () => {
        open("Old#1").dispose();
        const as = (puuid: string | undefined, theme?: string) => {
            const stored = JSON.parse(data.get("draftgap-duo")!);
            stored.setup.me = puuid && { puuid, name: `${puuid}#1` };
            data.set("draftgap-duo", JSON.stringify(stored));
            // Saved by an effect, which runs once the root is made
            const { duo, dispose } = createRoot((dispose) => ({
                duo: createDuoContext(),
                dispose,
            }));
            if (theme) duo.setTheme(1000, theme);
            const themes = duo.themes();
            dispose();
            return themes;
        };
        const write = (puuid: string, theme: string) => {
            as(puuid, theme);
            return as(puuid);
        };
        expect(write("a", "Vision")).toEqual({ "1000": "Vision" });
        expect(as("b")).toEqual({});
        expect(write("b", "Dragons")).toEqual({ "1000": "Dragons" });
        expect(as("a")).toEqual({ "1000": "Vision" });
    });

    it("gives the account its themes once it is known", async () => {
        const { duo, dispose } = open("Old#1");
        dispose();
        const stored = JSON.parse(data.get("draftgap-duo")!);
        delete stored.setup.me;
        stored.themes = { "1000": "Vision" };
        data.set("draftgap-duo", JSON.stringify(stored));
        const again = createRoot((dispose) => ({
            duo: createDuoContext(),
            dispose,
        }));
        expect(again.duo.themes()).toEqual({ "1000": "Vision" });
        await again.duo.sync();
        expect(again.duo.setup()?.me?.puuid).toBe("me");
        expect(again.duo.themes()).toEqual({ "1000": "Vision" });
        again.dispose();
        expect(duo.setup()?.partner.puuid).toBe("old");
    });
});
