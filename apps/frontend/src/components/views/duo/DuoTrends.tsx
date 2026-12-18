import { createMemo, For, Show } from "solid-js";
import {
    avoidedSide,
    duoTrends,
    focusTrend,
    MIN_FOCUS_GAIN,
    MIN_TREND_GAMES,
    TrendKey,
    WinLoss,
} from "@draftgap/core/src/duo/trends";
import { DuoGameAnalysis } from "@draftgap/core/src/duo/game-analysis";
import { weekStart } from "@draftgap/core/src/duo/duo";
import { useDuo } from "../../../contexts/DuoContext";
import { cn } from "../../../utils/style";
import { Section } from "./parts";

/** What each habit reads as, when it happened and when it did not. */
export const WORDING: Record<
    TrendKey,
    (partner: string) => { yes: string; no: string; theme: string }
> = {
    lane: () => ({
        yes: "Lane gagnée à 15 min (+300 or)",
        no: "Lane pas gagnée à 15 min",
        theme: "Lane : finir devant à 15 min",
    }),
    earlyDeaths: () => ({
        yes: "Tu meurs 2 fois ou plus avant 14 min",
        no: "Tu meurs moins de 2 fois avant 14 min",
        theme: "Zéro mort avant 14 min",
    }),
    ganked: () => ({
        yes: "Le jungle adverse tue au bot avant 14 min",
        no: "Aucun gank adverse réussi au bot",
        theme: "Suivre le jungle adverse pendant la lane",
    }),
    ganking: (partner) => ({
        yes: `${partner} tue au bot avant 14 min`,
        no: `Aucun gank réussi de ${partner} au bot`,
        theme: "Préparer les ganks bot : poussée et vision",
    }),
    jungleLead: (partner) => ({
        yes: `${partner} devant son vis-à-vis à 15 min`,
        no: `${partner} pas devant son vis-à-vis à 15 min`,
        theme: "Jungle : finir devant son vis-à-vis à 15 min",
    }),
    partnerDeaths: (partner) => ({
        yes: `${partner} meurt 2 fois ou plus avant 14 min`,
        no: `${partner} meurt moins de 2 fois avant 14 min`,
        theme: "Jungle : zéro mort avant 14 min",
    }),
    dragons: () => ({
        yes: "Plus de dragons que l'adversaire",
        no: "Pas plus de dragons que l'adversaire",
        theme: "Bot poussé avant chaque dragon",
    }),
    controlWards: () => ({
        yes: "2 pinks ou plus achetées",
        no: "Moins de 2 pinks achetées",
        theme: "2 pinks par partie",
    }),
};

export const record = (r: WinLoss) => `${r.wins} V – ${r.games - r.wins} D`;

/**
 * What comes with your wins and your losses, over the games read in the
 * queue shown, and the one habit worth a week's theme.
 */
export function Trends() {
    const duo = useDuo();
    const partner = () =>
        duo.setup()?.partner.name.split("#")[0] ?? "Ton jungle";
    const wording = (key: TrendKey) => WORDING[key](partner());

    const read = createMemo(() =>
        duo
            .games()
            .map((g) => duo.analyses()[g.gameId])
            .filter((a): a is DuoGameAnalysis => a !== undefined),
    );
    const trends = createMemo(() => duoTrends(read()));
    const focus = () => focusTrend(trends());

    const thisWeek = () => weekStart(duo.now());
    const themed = (theme: string) => duo.themes()[thisWeek()] === theme;

    return (
        <Section
            anchor="duo-trends"
            title="Tendances"
            aside={
                <span class="text-sm text-neutral-400">
                    sur {read().length} partie{read().length > 1 ? "s" : ""} lue
                    {read().length > 1 ? "s" : ""}
                </span>
            }
        >
            <Show
                when={trends().length}
                fallback={
                    <p class="text-neutral-400">
                        Les tendances apparaissent à {MIN_TREND_GAMES} parties
                        lues ensemble ({read().length} pour l'instant) : ce qui
                        revient dans vos victoires et dans vos défaites.
                    </p>
                }
            >
                <Show when={focus()}>
                    {(t) => (
                        <div class="flex flex-col gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
                            <span class="text-xs font-semibold uppercase tracking-wide text-amber-300">
                                À travailler
                            </span>
                            <span class="font-header text-2xl uppercase">
                                {t().wanted
                                    ? wording(t().key).no
                                    : wording(t().key).yes}
                            </span>
                            <span class="tabular-nums text-neutral-300">
                                {record(avoidedSide(t()))} quand ça arrive,{" "}
                                {record(t().wanted ? t().with : t().without)}{" "}
                                sinon.
                            </span>
                            <div class="flex flex-wrap items-center gap-3">
                                <span class="text-neutral-200">
                                    Thème proposé :{" "}
                                    <strong>{wording(t().key).theme}</strong>
                                </span>
                                <button
                                    type="button"
                                    disabled={themed(wording(t().key).theme)}
                                    class="rounded-md border border-amber-400/60 px-3 py-1 text-sm uppercase tracking-wide text-amber-200 transition hover:bg-amber-400/15 disabled:cursor-default disabled:border-neutral-700 disabled:text-neutral-400 disabled:hover:bg-transparent"
                                    onClick={() =>
                                        duo.setTheme(
                                            thisWeek(),
                                            wording(t().key).theme,
                                        )
                                    }
                                >
                                    {themed(wording(t().key).theme)
                                        ? "Thème de la semaine"
                                        : "En faire le thème de la semaine"}
                                </button>
                            </div>
                        </div>
                    )}
                </Show>

                <div class="overflow-x-auto">
                    <table class="w-full text-left">
                        <thead class="text-xs uppercase text-neutral-400">
                            <tr>
                                <th class="py-2 pr-4 font-normal">Quand…</th>
                                <th class="py-2 pr-4 font-normal">
                                    C'est le cas
                                </th>
                                <th class="py-2 font-normal">Sinon</th>
                            </tr>
                        </thead>
                        <tbody>
                            <For each={trends()}>
                                {(t) => (
                                    <tr class="border-t border-neutral-800">
                                        <td class="py-2 pr-4">
                                            {wording(t.key).yes}
                                        </td>
                                        <td class="py-2 pr-4">
                                            <RecordBar
                                                record={t.with}
                                                better={
                                                    t.gain >= MIN_FOCUS_GAIN &&
                                                    t.wanted
                                                }
                                                worse={
                                                    t.gain >= MIN_FOCUS_GAIN &&
                                                    !t.wanted
                                                }
                                            />
                                        </td>
                                        <td class="py-2">
                                            <RecordBar
                                                record={t.without}
                                                better={
                                                    t.gain >= MIN_FOCUS_GAIN &&
                                                    !t.wanted
                                                }
                                                worse={
                                                    t.gain >= MIN_FOCUS_GAIN &&
                                                    t.wanted
                                                }
                                            />
                                        </td>
                                    </tr>
                                )}
                            </For>
                        </tbody>
                    </table>
                </div>
                <p class="text-xs text-neutral-400">
                    Des fréquences, pas des causes : une lane gagnée vient
                    autant du draft que du jeu. Sur si peu de parties, un écart
                    se confirme ou s'efface en quelques parties. Les habitudes
                    vues dans une seule partie d'un côté sont laissées de côté.
                </p>
            </Show>
        </Section>
    );
}

/** A record and the share of it won, marked when it is the side to seek. */
function RecordBar(props: {
    record: WinLoss;
    better?: boolean;
    worse?: boolean;
}) {
    const share = () => props.record.wins / props.record.games;
    return (
        <div class="flex min-w-36 items-center gap-3">
            <span
                class={cn("w-20 shrink-0 tabular-nums", {
                    "text-green-300": props.better,
                    "text-red-300": props.worse,
                    "text-neutral-300": !props.better && !props.worse,
                })}
            >
                {record(props.record)}
            </span>
            <div
                class="flex h-1.5 w-24 overflow-hidden rounded-full bg-red-500/40"
                title={`${Math.round(share() * 100)} % de victoires`}
            >
                <div
                    class="bg-green-500"
                    style={{ width: `${share() * 100}%` }}
                />
            </div>
        </div>
    );
}
