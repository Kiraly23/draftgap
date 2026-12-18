import { createMemo, JSX, Show } from "solid-js";
import {
    BOT_LANE_GAP,
    botLaneOf,
    damageMixOf,
    JUNGLE_EARLY_GAP,
    jungleOf,
} from "@draftgap/core/src/draft/game-plan";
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
import { useDuo } from "../../../contexts/DuoContext";
import {
    ARCHETYPE_NAME,
    EDGE_ADVICE,
    ENEMY_SUPPORT_THREAT,
    useChampionName,
} from "../focus/FocusGameSection";
import { record, WORDING } from "../duo/DuoTrends";

/** Teams need this many champions before their shape means anything. */
const MIN_CHAMPIONS = 3;

const signed = (points: number) =>
    `${points < 0 ? "−" : "+"}${Math.abs(points).toFixed(1).replace(".", ",")} pt`;
const ratingPoints = (rating: number) => (ratingToWinrate(rating) - 0.5) * 100;
const percent = (share: number) => `${Math.round(share * 100)} %`;

/**
 * What the draft asks of the game: which team is stronger early, how the
 * bottom lane and the junglers stand, what to build against, and the duo's
 * own weak spot. Each line shows once the champions it needs are known.
 */
export function GamePlan() {
    const { dataset, dataset30Days } = useDataset();
    const { allyTeamComp, opponentTeamComp, draftAnalysisConfig } =
        useDraftAnalysis();
    const { allyDraftExtraAnalysis, opponentDraftExtraAnalysis } =
        useExtraDraftAnalysis();
    const duo = useDuo();
    const name = useChampionName();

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
    const partnerName = () =>
        duo.setup()?.partner.name.split("#")[0] ?? "Ton jungle";

    const pair = (map: Map<Role, string>) =>
        [map.get(Role.Bottom), map.get(Role.Support)]
            .filter((k): k is string => k !== undefined)
            .map(name)
            .join(" + ");

    return (
        <Show when={bot() || jungle() || damage() || duoFocus()}>
            <section class="mb-10 flex flex-col gap-4 rounded-lg border border-neutral-800 bg-[#141414] p-5">
                <h3 class="text-3xl uppercase">Plan de jeu</h3>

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
                            <Show when={b().plan?.you && b().plan?.enemy}>
                                <p>
                                    {ARCHETYPE_NAME[b().plan!.you!]} contre{" "}
                                    {ARCHETYPE_NAME[b().plan!.enemy!]} —{" "}
                                    {EDGE_ADVICE[b().plan!.edge!]}
                                </p>
                            </Show>
                            <Show when={b().plan?.enemySupport}>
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

                <Show when={bot()}>
                    <p class="text-xs text-neutral-400">
                        Les conseils de lane viennent de tes guides ADC, pas du
                        dataset.
                    </p>
                </Show>
            </section>
        </Show>
    );
}

function jungleText(earlyGap: number) {
    if (Math.abs(earlyGap) < JUNGLE_EARLY_GAP)
        return "pas d'écart net dans les parties courtes.";
    return earlyGap > 0
        ? `le vôtre gagne plus les parties courtes (${signed(earlyGap)}) : jouez tôt autour de lui, ganks bot et invades.`
        : `le leur gagne plus les parties courtes (${signed(earlyGap)}) : couvrez ses ganks bot et évitez les escarmouches avant 20 min.`;
}

function PlanLine(props: { label: string; children: JSX.Element }) {
    return (
        <div class="grid grid-cols-[7rem_1fr] gap-4 border-t border-neutral-800 pt-3">
            <span class="pt-0.5 text-xs uppercase tracking-wide text-neutral-400">
                {props.label}
            </span>
            <div class="flex flex-col gap-1 text-neutral-200">
                {props.children}
            </div>
        </div>
    );
}
