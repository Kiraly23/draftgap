import {
    createContext,
    createEffect,
    createSignal,
    JSXElement,
    on,
    onCleanup,
    useContext,
} from "solid-js";
import {
    DraftRecord,
    MODEL_VERSION,
    type PickSnapshot,
    exportRecords,
    draftMatchesGame,
    isCalibrationQueue,
    isDraftRecord,
    resultOf,
    shouldGiveUp,
} from "@draftgap/core/src/draft/calibration";
import { draftTerms } from "@draftgap/core/src/backtest/temporal";
import { resolvePriorGames, resolveWeights } from "@draftgap/core/src/draft/analysis";
import { useDataset } from "./DatasetContext";
import { getMatch } from "../api/lcu-api";
import { useMedia } from "../hooks/useMedia";
import { logError } from "../utils/log";
import { readStored, writeStored } from "../utils/storage";
import { useDraft } from "./DraftContext";
import { useDraftAnalysis } from "./DraftAnalysisContext";
import { ClientState, useLolClient } from "./LolClientContext";
import { useUser } from "./UserContext";

const STORAGE_KEY = "draftgap-draft-records";
/** The most recent ones are kept: enough for a season of games. */
const MAX_RECORDS = 500;
/**
 * Back in the menu, the game just played is often not in the history yet
 * (the client is still on its stats screen): asked again this often while
 * results are pending.
 */
const RETRY_MS = 60 * 1000;

const readRecords = () =>
    readStored<DraftRecord[]>(
        STORAGE_KEY,
        (value, keepCopy) => {
            if (!Array.isArray(value)) throw new Error("not a list");
            const records = value.filter(isDraftRecord);
            if (records.length < value.length) keepCopy();
            return records;
        },
        () => [],
    );

const isPending = (r: DraftRecord) => r.win === undefined && !r.void;

/**
 * Keeps every draft the app predicted as its game started, then reads the
 * game's result back from the client's history, so the predictions can be
 * held against what happened.
 */
export function createDraftRecordsContext() {
    const { isDesktop } = useMedia();
    const { config } = useUser();
    const { allyTeam, opponentTeam } = useDraft();
    const { dataset, dataset30Days } = useDataset();
    const { allyDraftAnalysis, draftAnalysisConfig, allyWeightedComps, opponentWeightedComps } =
        useDraftAnalysis();
    const { clientState, liveGame, currentSummoner, champSelectSession } = useLolClient();
    const [records, setRecords] = createSignal(readRecords());

    let lastPick: { id: number; snapshot: PickSnapshot } | undefined;

    function rememberAdvice(snapshot?: PickSnapshot) {
        const session = champSelectSession;
        if (clientState() !== ClientState.InChampSelect || !session.gameId) return;
        const me = session.myTeam.find((c) => c.cellId === session.localPlayerCellId);
        if (!me || me.championId) return;
        lastPick = snapshot ? { id: session.gameId, snapshot } : undefined;
    }

    function save(next: DraftRecord[]) {
        const kept = next.slice(-MAX_RECORDS);
        setRecords(kept);
        writeStored(STORAGE_KEY, kept);
    }

    // A game starting: the draft as it was locked, once per game. Followed
    // on the whole live game, not its id, so a draft that only matches once
    // the client has listed every champion is still caught.
    createEffect(
        on(liveGame, (game) => {
            if (!game) return;
            if (!isCalibrationQueue(game.queueId)) return;
            if (records().some((r) => r.gameId === game.gameId)) return;
            const locked = (team: typeof allyTeam) =>
                team.filter((p) => p.championKey).length === 5;
            const analysis = allyDraftAnalysis();
            if (!locked(allyTeam) || !locked(opponentTeam) || !analysis) return;
            const ally = allyTeam.map((p) => p.championKey!);
            const enemy = opponentTeam.map((p) => p.championKey!);
            if (!draftMatchesGame({ ally, enemy }, game)) return;
            const patch = dataset();
            const full = dataset30Days();
            if (
                !patch || !full || !Number.isFinite(analysis.winrate) ||
                !Number.isFinite(analysis.winrateStdError) ||
                [...ally, ...enemy].some((key) => !patch.championData[key])
            ) return;
            const settings = draftAnalysisConfig();
            const allies = allyWeightedComps();
            const enemies = opponentWeightedComps();
            const terms = draftTerms(patch, full, allies, enemies, settings);
            if (!terms) return;
            save([
                ...records(),
                {
                    gameId: game.gameId,
                    recordedAt: Date.now(),
                    model: {
                        version: MODEL_VERSION,
                        patch: patch.version,
                        bracket: config.eloBracket,
                        patchDataAt: patch.date,
                        fullDataAt: full.date,
                        priors: resolvePriorGames(settings),
                        weights: resolveWeights(settings),
                        terms,
                        roles: {
                            ally: allies.map(({ comp, probability }) => ({
                                probability, picks: Array.from(comp.entries()),
                            })),
                            enemy: enemies.map(({ comp, probability }) => ({
                                probability, picks: Array.from(comp.entries()),
                            })),
                        },
                        chosen: game.me.championKey,
                        pick: lastPick?.id === game.gameId ? lastPick.snapshot : undefined,
                    },
                    winrate: analysis.winrate,
                    winrateStdError: analysis.winrateStdError,
                    ally,
                    enemy,
                    queueId: game.queueId,
                    puuid: currentSummoner.puuid || undefined,
                    ignoreChampionWinrates: config.ignoreChampionWinrates,
                    riskLevel: config.riskLevel,
                },
            ]);
        }),
    );

    // Back in the menu: read the results of the games that are over
    let resolving = false;
    async function resolve() {
        const puuid = currentSummoner.puuid;
        if (!isDesktop || resolving || !puuid) return;
        const pending = records().filter(isPending);
        if (!pending.length) return;
        resolving = true;
        try {
            const found = new Map<number, Partial<DraftRecord>>();
            for (const r of pending) {
                let game;
                try {
                    game = await getMatch(r.gameId);
                } catch (e) {
                    // The client failing says nothing about the game: no
                    // attempt is counted, it is asked again later
                    logError("draft-records", e);
                    continue;
                }
                const result = game
                    ? resultOf(game, r.puuid ?? puuid)
                    : "unreadable";
                if (typeof result === "boolean") {
                    found.set(r.gameId, { win: result });
                } else if (result === "remake") {
                    found.set(r.gameId, { void: "remake" });
                } else {
                    // Not served yet, or served without what it takes
                    const missed = { ...r, attempts: (r.attempts ?? 0) + 1 };
                    found.set(
                        r.gameId,
                        shouldGiveUp(missed, Date.now())
                            ? { attempts: missed.attempts, void: "unreadable" }
                            : { attempts: missed.attempts },
                    );
                }
            }
            if (found.size) {
                save(
                    records().map((r) =>
                        found.has(r.gameId)
                            ? { ...r, ...found.get(r.gameId) }
                            : r,
                    ),
                );
            }
        } finally {
            resolving = false;
        }
    }

    createEffect(
        on(clientState, (state) => {
            if (state !== ClientState.MainMenu) return;
            void resolve();
            const timer = setInterval(() => {
                if (!records().some(isPending)) {
                    clearInterval(timer);
                    return;
                }
                void resolve();
            }, RETRY_MS);
            onCleanup(() => clearInterval(timer));
        }),
    );

    const exportable = () => exportRecords(records(), currentSummoner.puuid);
    return { records, exportable, rememberAdvice };
}

const DraftRecordsContext =
    createContext<ReturnType<typeof createDraftRecordsContext>>();

export function DraftRecordsProvider(props: { children: JSXElement }) {
    return (
        <DraftRecordsContext.Provider value={createDraftRecordsContext()}>
            {props.children}
        </DraftRecordsContext.Provider>
    );
}

export function useDraftRecords() {
    const useCtx = useContext(DraftRecordsContext);
    if (!useCtx) throw new Error("No DraftRecordsContext found");
    return useCtx;
}
