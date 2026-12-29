import { personalInputs } from "@draftgap/core/src/draft/advice";
import {
    JSXElement,
    batch,
    createContext,
    createEffect,
    createMemo,
    createSignal,
    useContext,
} from "solid-js";
import { useDraft } from "./DraftContext";
import { usePersonal } from "./PersonalContext";
import { useUser } from "./UserContext";
import { getTeamDamageDistribution } from "@draftgap/core/src/damage-distribution/damage-distribution";
import { analyzeDraftMarginalized } from "@draftgap/core/src/draft/analysis";
import { topTeamComps } from "@draftgap/core/src/draft/team-comp";
import { analyzeTeamShape } from "@draftgap/core/src/draft/team-shape";
import type { Role } from "@draftgap/core/src/models/Role";
import { Team } from "@draftgap/core/src/models/Team";
import { PickData } from "@draftgap/core/src/models/dataset/PickData";
import predictRoles, {
    getTeamComps,
} from "@draftgap/core/src/role/role-predictor";
import { useDataset } from "./DatasetContext";
import { useDraftFilters } from "./DraftFiltersContext";

export function createDraftAnalysisContext() {
    const { config, setConfig } = useUser();
    const { stats } = usePersonal();
    const { allyTeam, opponentTeam, selection } = useDraft();
    const { roleFilter, setRoleFilter } = useDraftFilters();
    const { isLoaded, dataset, dataset30Days } = useDataset();

    // Your teammates' pre-locks count by default, and the eye toggle is
    // remembered between sessions
    const analyzeHovers = () => config.analyzeHovers ?? true;
    const setAnalyzeHovers = (value: boolean | ((prev: boolean) => boolean)) =>
        setConfig(
            "analyzeHovers",
            typeof value === "function" ? value(analyzeHovers()) : value,
        );

    function getTeamCompsForTeam(team: Team, extraKey?: string) {
        if (!isLoaded()) return [];

        const picks = team === "ally" ? allyTeam : opponentTeam;

        const championData = picks
            .filter(
                (pick) =>
                    pick.championKey || (analyzeHovers() && pick.hoverKey),
            )
            .map((pick) => ({
                ...dataset()!.championData[pick.championKey || pick.hoverKey!],
                role: pick.role,
            }));
        if (extraKey !== undefined) {
            if (championData.length >= 5 || championData.some((c) => c.key === extraKey))
                return [];
            championData.push({ ...dataset()!.championData[extraKey], role: undefined });
        }
        // The current patch may lack a newly released champion. A draft
        // missing a participant cannot safely be scored as a complete draft.
        if (championData.some((champion) => !champion.statsByRole)) return [];
        return getTeamComps(championData);
    }

    const allyTeamComps = createMemo(() => getTeamCompsForTeam("ally"));
    const opponentTeamComps = createMemo(() => getTeamCompsForTeam("opponent"));
    const allyTeamComp = createMemo(
        () =>
            allyTeamComps().at(0)?.[0] ??
            (new Map() as ReturnType<typeof allyTeamComps>[number][0]),
    );
    const opponentTeamComp = createMemo(
        () =>
            opponentTeamComps().at(0)?.[0] ??
            (new Map() as ReturnType<typeof opponentTeamComps>[number][0]),
    );

    const allyRoles = createMemo(() => predictRoles(allyTeamComps()));
    const opponentRoles = createMemo(() => predictRoles(opponentTeamComps()));

    const draftAnalysisConfig = () => ({
        ignoreChampionWinrates: config.ignoreChampionWinrates,
        riskLevel: config.riskLevel,
        minGames: config.minGames,
        minPickrate: config.minPickrate,
        pickrateHalf: config.pickrateHalf,
        weights: config.weights,
        // Measured on the dataset when it was published; falls back to the
        // client's reference values on datasets that predate this.
        priorGames: dataset30Days()?.priorGames,
        personalStats: personalInputs(config.adviceMode, stats(), undefined)
            .personalStats,
    });

    // Flex picks leave the role assignment ambiguous, so the analysis averages
    // over the most likely assignments instead of committing to the top one.
    const allyWeightedComps = createMemo(() =>
        config.marginalizeRoles
            ? topTeamComps(allyTeamComps())
            : topTeamComps(allyTeamComps(), { max: 1 }),
    );
    const weightOpponents = (comps: ReturnType<typeof opponentTeamComps>) =>
        topTeamComps(comps, config.marginalizeRoles ? {} : { max: 1 });
    const opponentWeightedComps = createMemo(() => weightOpponents(opponentTeamComps()));
    /** A flex pick may move another enemy to a different role. */
    const opponentsWith = (key: string) => {
        const comps = getTeamCompsForTeam("opponent", key);
        return comps.some(([, p]) => p > 0) ? weightOpponents(comps) : [];
    };

    const allyDraftAnalysis = createMemo(() => {
        if (!isLoaded()) return undefined;
        return analyzeDraftMarginalized(
            dataset()!,
            dataset30Days()!,
            allyWeightedComps(),
            opponentWeightedComps(),
            draftAnalysisConfig(),
        );
    });
    const opponentDraftAnalysis = createMemo(() => {
        if (!isLoaded()) return undefined;
        return analyzeDraftMarginalized(
            dataset()!,
            dataset30Days()!,
            opponentWeightedComps(),
            allyWeightedComps(),
            draftAnalysisConfig(),
        );
    });

    // Structural properties of the whole team, which the pairwise rating model
    // cannot see. Advisory only: they never enter the winrate.
    const allyTeamShape = createMemo(() => {
        if (!isLoaded()) return undefined;
        return analyzeTeamShape(dataset()!, allyTeamComp());
    });
    const opponentTeamShape = createMemo(() => {
        if (!isLoaded()) return undefined;
        return analyzeTeamShape(dataset()!, opponentTeamComp());
    });

    const allyDamageDistribution = createMemo(() => {
        if (!isLoaded()) return undefined;
        if (!allyTeamComps().length) return undefined;
        return getTeamDamageDistribution(dataset()!, allyTeamComps()[0][0]);
    });

    const opponentDamageDistribution = createMemo(() => {
        if (!isLoaded()) return undefined;
        if (!opponentTeamComps().length) return undefined;
        return getTeamDamageDistribution(dataset()!, opponentTeamComps()[0][0]);
    });

    function getTeamData(team: Team): Map<string, PickData> {
        if (!isLoaded()) return new Map();

        const picks = team === "ally" ? allyTeam : opponentTeam;
        const roles = team === "ally" ? allyRoles() : opponentRoles();

        const teamData = new Map<string, PickData>();

        for (const pick of picks) {
            if (!pick.championKey && (!analyzeHovers() || !pick.hoverKey))
                continue;

            const key = pick.championKey ?? pick.hoverKey!;

            const championData = dataset()!.championData[key];
            if (!championData) continue;
            const probabilityByRole = roles.get(key) ?? new Map<Role, number>();
            teamData.set(key, {
                ...championData,
                probabilityByRole,
            });
        }

        return teamData;
    }

    const allyTeamData = createMemo(() => getTeamData("ally"));
    const opponentTeamData = createMemo(() => getTeamData("opponent"));

    const getLockedRoles = (team: Team) => {
        if (!selection.team) return new Set();
        const teamDraft = team === "ally" ? allyTeam : opponentTeam;

        return new Set(teamDraft.map((p) => p.role));
    };
    const getFilledRoles = (team: Team) => {
        if (!selection.team) return new Set();

        const teamComp =
            team === "ally"
                ? allyTeamComps().at(0)?.[0]
                : opponentTeamComps().at(0)?.[0];
        if (!teamComp) return new Set();

        return new Set(teamComp.keys());
    };

    createEffect(() => {
        if (!selection.team) return;

        const filledRoles = getFilledRoles(selection.team!);
        if (roleFilter() !== undefined && filledRoles.has(roleFilter())) {
            setRoleFilter(undefined);
        }
    });

    const [analysisPick, _setAnalysisPick] = createSignal<{
        team: Team;
        championKey: string;
    }>();
    const [showAnalysisPick, setShowAnalysisPick] = createSignal(false);

    function setAnalysisPick(
        pick: { team: Team; championKey: string } | undefined,
    ) {
        if (!pick) {
            setShowAnalysisPick(false);
            return;
        }
        if (!isInDraft(pick)) return;
        batch(() => {
            _setAnalysisPick(pick);
            setShowAnalysisPick(true);
        });
    }

    const isInDraft = (pick: { team: Team; championKey: string }) =>
        [
            ...(pick.team === "ally"
                ? allyTeamComp()
                : opponentTeamComp()
            ).values(),
        ].includes(pick.championKey);

    // The champion left the draft (a trade, a dodge): nothing left to show
    createEffect(() => {
        if (showAnalysisPick() && !isInDraft(analysisPick()!)) {
            setShowAnalysisPick(false);
        }
    });

    return {
        allyTeamData,
        opponentTeamData,
        allyDraftAnalysis,
        opponentDraftAnalysis,
        allyDamageDistribution,
        opponentDamageDistribution,
        allyTeamShape,
        opponentTeamShape,
        allyTeamComps,
        opponentTeamComps,
        allyWeightedComps,
        opponentWeightedComps,
        opponentsWith,
        allyTeamComp,
        opponentTeamComp,
        allyRoles,
        opponentRoles,
        getLockedRoles,
        getFilledRoles,
        draftAnalysisConfig,
        analysisPick,
        showAnalysisPick,
        setAnalysisPick,
        analyzeHovers,
        setAnalyzeHovers,
    };
}

export const DraftAnalysisContext =
    createContext<ReturnType<typeof createDraftAnalysisContext>>();

export function DraftAnalysisProvider(props: { children: JSXElement }) {
    return (
        <DraftAnalysisContext.Provider value={createDraftAnalysisContext()}>
            {props.children}
        </DraftAnalysisContext.Provider>
    );
}

export function useDraftAnalysis() {
    const useCtx = useContext(DraftAnalysisContext);
    if (!useCtx) throw new Error("No DraftAnalysisContext found");

    return useCtx;
}
