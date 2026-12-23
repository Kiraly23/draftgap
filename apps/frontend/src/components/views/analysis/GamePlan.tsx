import { createMemo, For, JSX, Show } from "solid-js";
import {
    BOT_LANE_GAP,
    botLaneOf,
    damageMixOf,
    JUNGLE_EARLY_GAP,
    JungleLane,
    jungleOf,
    lanesForJungler,
} from "@draftgap/core/src/draft/game-plan";
import { useDraftFilters } from "../../../contexts/DraftFiltersContext";
import { DuoGameAnalysis } from "@draftgap/core/src/duo/game-analysis";
import {
    avoidedSide,
    duoTrends,
    focusTrend,
} from "@draftgap/core/src/duo/trends";
import { Role } from "@draftgap/core/src/models/Role";
import { ratingToWinrate } from "@draftgap/core/src/rating/ratings";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { useExtraDraftAnalysis } from "../../../contexts/ExtraDraftAnalysisContext";
import { useOwnDuo } from "../../../hooks/useOwnDuo";
import {
    ARCHETYPE_NAME,
    EDGE_ADVICE,
    ENEMY_SUPPORT_THREAT,
    useChampionName,
} from "../focus/FocusGameSection";
import { record, WORDING } from "../duo/DuoTrends";
import {
    FULL_TEAM,
    TempoTag,
    useWinPlan,
    WinPlanColumns,
    WinPlanSource,
} from "./WinConditions";

/** Teams need this many champions before their shape means anything. */
const MIN_CHAMPIONS = 3;

const signed = (points: number) =>
    `${points < 0 ? "−" : "+"}${Math.abs(points).toFixed(1).replace(".", ",")} pt`;
const ratingPoints = (rating: number) => (ratingToWinrate(rating) - 0.5) * 100;
const percent = (share: number) => `${Math.round(share * 100)} %`;

/**
 * What the draft asks of the game, in one card: the early game (where to
 * play, the bottom lane, the junglers), then how each team wins once both
 * line-ups are complete, then what to build against and the duo's own weak
 * spot. Each line shows once the champions it needs are known.
 */
export function GamePlan() {
    const { dataset, dataset30Days } = useDataset();
    const { allyTeamComp, opponentTeamComp, draftAnalysisConfig } =
        useDraftAnalysis();
    const { allyDraftExtraAnalysis, opponentDraftExtraAnalysis } =
        useExtraDraftAnalysis();
    const duo = useOwnDuo();
    const name = useChampionName();
    const { myRole: roleInDraft } = useDraftFilters();
    // Your position in champion select first, else the duo's usual one
    const myRole = () => roleInDraft(duo.setup()?.myRole);
    const isJungler = () => myRole() === Role.Jungle;

    const ready = () =>
        dataset() !== undefined && dataset30Days() !== undefined;

    const bot = createMemo(() =>
        ready()
            ? botLaneOf(
                  dataset30Days()!,
                  allyTeamComp(),
                  opponentTeamComp(),
                  draftAnalysisConfig(),
              )
            : undefined,
    );
    const jungle = createMemo(() => {
        const ally = allyDraftExtraAnalysis();
        const enemy = opponentDraftExtraAnalysis();
        if (!ready() || !ally || !enemy) return undefined;
        return jungleOf(
            dataset30Days()!,
            allyTeamComp(),
            opponentTeamComp(),
            draftAnalysisConfig(),
            ally,
            enemy,
        );
    });
    const lanes = createMemo(() =>
        ready() && isJungler()
            ? lanesForJungler(
                  dataset30Days()!,
                  allyTeamComp(),
                  opponentTeamComp(),
                  draftAnalysisConfig(),
              )
            : [],
    );
    const damage = createMemo(() =>
        ready() && opponentTeamComp().size >= MIN_CHAMPIONS
            ? damageMixOf(dataset()!, opponentTeamComp())
            : undefined,
    );
    const duoFocus = createMemo(() => {
        if (!duo.setup()) return undefined;
        const read = duo
            .games()
            .map((g) => duo.analyses()[g.gameId])
            .filter((a): a is DuoGameAnalysis => a !== undefined);
        return focusTrend(duoTrends(read));
    });
    const plan = useWinPlan(allyTeamComp, opponentTeamComp);
    const early = () => bot() || jungle() || lanes().length > 0;
    const teamsFilling = () =>
        !plan() &&
        allyTeamComp().size >= MIN_CHAMPIONS &&
        opponentTeamComp().size >= MIN_CHAMPIONS;

    const partnerName = () =>
        duo.setup()?.partner.name.split("#")[0] ??
        (isJungler() ? "Ton ADC" : "Ton jungle");

    const pair = (map: Map<Role, string>) =>
        [map.get(Role.Bottom), map.get(Role.Support)]
            .filter((k): k is string => k !== undefined)
            .map(name)
            .join(" + ");

    return (
        <Show
            when={early() || plan() || damage() || duoFocus()}
        >
            <section class="mb-10 flex flex-col gap-4 rounded-lg border border-neutral-800 bg-surface p-5">
                <header class="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 class="text-[16px] font-semibold">Plan de jeu</h3>
                    <Show when={plan()}>
                        {(p) => <TempoTag side={p().tempo.side} />}
                    </Show>
                </header>

                <Show when={early()}>
                    <GroupTitle>Début de partie</GroupTitle>
                </Show>

                <Show when={lanes().length > 0}>
                    <PlanLine label="Où jouer">
                        <For each={lanes()}>
                            {(l) => (
                                <p>
                                    <strong>{LANE_NAME[l.lane]}</strong>{" "}
                                    <span
                                        classList={{
                                            "text-winrate-good":
                                                l.lean === "winning",
                                            "text-winrate-shiggo":
                                                l.lean === "losing",
                                        }}
                                    >
                                        {signed(l.points)}
                                    </span>{" "}
                                    : {LEAN_ADVICE[l.lean]}
                                </p>
                            )}
                        </For>
                    </PlanLine>
                </Show>

                <Show when={bot()}>
                    {(b) => (
                        <PlanLine label="Lane bot">
                            <p>
                                <strong>{pair(allyTeamComp())}</strong> contre{" "}
                                <strong>{pair(opponentTeamComp())}</strong> :{" "}
                                {signed(ratingPoints(b().rating))} selon leurs
                                matchups,{" "}
                                {Math.abs(ratingPoints(b().rating)) <
                                BOT_LANE_GAP
                                    ? "dans la moyenne"
                                    : b().rating > 0
                                      ? "à votre avantage"
                                      : "contre vous"}
                                .
                            </p>
                            <Show
                                when={
                                    !isJungler() &&
                                    b().plan?.you &&
                                    b().plan?.enemy
                                }
                            >
                                <p>
                                    {ARCHETYPE_NAME[b().plan!.you!]} contre{" "}
                                    {ARCHETYPE_NAME[b().plan!.enemy!]} —{" "}
                                    {EDGE_ADVICE[b().plan!.edge!]}
                                </p>
                            </Show>
                            <Show when={!isJungler() && b().plan?.enemySupport}>
                                {(style) => (
                                    <p>{ENEMY_SUPPORT_THREAT[style()]}</p>
                                )}
                            </Show>
                        </PlanLine>
                    )}
                </Show>

                <Show when={jungle()}>
                    {(j) => (
                        <PlanLine label="Jungle">
                            <p>
                                <strong>
                                    {name(allyTeamComp().get(Role.Jungle)!)}
                                </strong>{" "}
                                contre{" "}
                                <strong>
                                    {name(opponentTeamComp().get(Role.Jungle)!)}
                                </strong>{" "}
                                : {jungleText(j().earlyGap)} Matchup direct :{" "}
                                {signed(ratingPoints(j().rating))}.
                            </p>
                        </PlanLine>
                    )}
                </Show>

                <Show when={plan()}>
                    {(p) => (
                        <WinPlanColumns
                            plan={p()}
                            ally={allyTeamComp()}
                            enemy={opponentTeamComp()}
                        />
                    )}
                </Show>
                <Show when={teamsFilling()}>
                    <p class="text-[13px] text-neutral-400">
                        Comment gagner et à quoi faire attention : dès que les
                        deux équipes ont leurs {FULL_TEAM} champions.
                    </p>
                </Show>

                <Show when={damage()}>
                    {(d) => (
                        <PlanLine label="Leurs dégâts">
                            <p>
                                {percent(d().physical)} physiques ·{" "}
                                {percent(d().magic)} magiques
                                <Show when={d().true >= 0.05}>
                                    {" "}
                                    · {percent(d().true)} bruts
                                </Show>
                                {d().lopsided && opponentTeamComp().size === 5
                                    ? ` : ${d().lopsided === "physical" ? "l'armure" : "la résistance magique"} répond à la plupart d'entre eux.`
                                    : " : rien à acheter en priorité contre eux."}
                            </p>
                        </PlanLine>
                    )}
                </Show>

                <Show when={duoFocus()}>
                    {(t) => {
                        const wording = () => WORDING[t().key](partnerName());
                        return (
                            <PlanLine label="Votre duo">
                                <p>
                                    À surveiller :{" "}
                                    <strong>
                                        {t().wanted
                                            ? wording().no
                                            : wording().yes}
                                    </strong>{" "}
                                    ({record(avoidedSide(t()))} quand ça
                                    arrive). Thème : {wording().theme}.
                                </p>
                            </PlanLine>
                        );
                    }}
                </Show>

                <Show when={plan()}>
                    {(p) => <WinPlanSource plan={p()} />}
                </Show>
                <Show when={bot() && !isJungler()}>
                    <p class="text-neutral-400 text-[12px]">
                        Les conseils de lane viennent de tes guides ADC, pas du
                        dataset.
                    </p>
                </Show>
                <Show when={lanes().length > 0}>
                    <p class="text-neutral-400 text-[12px]">
                        Où jouer : le matchup de chaque lane selon le dataset.
                        Un écart sous 1,6 pt ou dans la marge d'erreur compte
                        comme égal.
                    </p>
                </Show>
            </section>
        </Show>
    );
}

export const LANE_NAME: Record<JungleLane["lane"], string> = {
    top: "Top",
    middle: "Mid",
    bot: "Bot",
};

export const LEAN_ADVICE: Record<JungleLane["lean"], string> = {
    winning: "lane gagnante, joue de ce côté : ganks, plaques et objectifs.",
    losing: "lane perdante, couvre-la contre leurs ganks plutôt que de la ganker.",
    even: "égale, suis les vagues et les sorts d'invocateur.",
};

function jungleText(earlyGap: number) {
    if (Math.abs(earlyGap) < JUNGLE_EARLY_GAP)
        return "pas d'écart net dans les parties courtes.";
    return earlyGap > 0
        ? `le vôtre gagne plus les parties courtes (${signed(earlyGap)}) : jouez tôt autour de lui, ganks bot et invades.`
        : `le leur gagne plus les parties courtes (${signed(earlyGap)}) : couvrez ses ganks bot et évitez les escarmouches avant 20 min.`;
}

function GroupTitle(props: { children: JSX.Element }) {
    return (
        <h4 class="text-[13px] font-semibold text-neutral-400">
            {props.children}
        </h4>
    );
}

function PlanLine(props: { label: string; children: JSX.Element }) {
    return (
        <div class="grid grid-cols-[7rem_1fr] gap-4 border-t border-neutral-800 pt-3">
            <span class="pt-0.5 text-neutral-400 text-[12px]">
                {props.label}
            </span>
            <div class="flex flex-col gap-1 text-neutral-200">
                {props.children}
            </div>
        </div>
    );
}
