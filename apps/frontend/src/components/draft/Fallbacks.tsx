import { createMemo, For, Show } from "solid-js";
import {
    facing,
    type Fallback,
    fallbacks,
} from "@draftgap/core/src/draft/fallbacks";
import type { Suggestion } from "@draftgap/core/src/draft/suggestions";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDraftSuggestions } from "../../contexts/DraftSuggestionsContext";
import { useUser } from "../../contexts/UserContext";
import { useAdvice } from "../../hooks/useAdvice";
import { championName } from "../../utils/i18n";
import { ChampionIcon } from "../icons/ChampionIcon";

/** Counters worth a plan of their own, next to the pick being taken. */
const COUNTERS = 2;

/** What to play if the advised pick is lost, or met by one of its counters. */
export function Fallbacks(props: { planned: Suggestion; rows: Suggestion[] }) {
    const { dataset, dataset30Days } = useDataset();
    const { config } = useUser();
    const { draftAnalysisConfig } = useDraftAnalysis();
    const { pickAnswers, ifTaken } = useDraftSuggestions();
    const { adviseIn } = useAdvice();

    const plans = createMemo((before: Fallback[]) => {
        const month = dataset30Days();
        if (!month) return [];
        const { championKey, role } = props.planned;
        const feared = (pickAnswers(championKey, role)?.feared ?? []).slice(
            0,
            COUNTERS,
        );
        const mode = config.adviceMode;
        return fallbacks({
            planned: championKey,
            counters: feared.map((f) => f.championKey),
            gone: () => adviseIn(mode, props.rows, { without: [championKey] }),
            taken: () => {
                const next = ifTaken(championKey, mode);
                if (!next) return;
                return adviseIn(mode, next.rows, {
                    without: [championKey],
                    theory: next.theory,
                });
            },
            countered: (key) => {
                const opponent = feared.find((f) => f.championKey === key)!;
                return adviseIn(mode, props.rows, {
                    without: [key],
                    rows: (rows) =>
                        facing(rows, month, opponent, draftAnalysisConfig()),
                });
            },
            before,
        });
    }, []);

    const name = (key: string) => {
        const champion = dataset()?.championData[key];
        return champion ? championName(champion, config) : key;
    };

    return (
        <Show when={plans().length}>
            <div class="mb-4 flex flex-col gap-2 rounded-md border border-line bg-surface px-3 py-2 text-[13px]">
                <span class="text-[12px] font-medium text-ink-3">Plans B</span>
                <For each={plans()}>
                    {(plan) => (
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="text-ink-2">
                                {plan.alsoTaken
                                    ? `Si ${name(plan.championKey)} est banni ou pris en face`
                                    : plan.when === "gone"
                                      ? `Si ${name(plan.championKey)} est banni`
                                      : `Si ${name(plan.championKey)} sort en face`}
                            </span>
                            <ChampionIcon championKey={plan.instead} size={24} />
                            <span class="font-medium text-ink">
                                {plan.holds
                                    ? `${name(plan.instead)} reste un bon choix`
                                    : name(plan.instead)}
                            </span>
                            <Show when={plan.outside}>
                                <span class="rounded bg-raised px-1.5 text-yellow-400">
                                    Hors pool
                                </span>
                            </Show>
                        </div>
                    )}
                </For>
            </div>
        </Show>
    );
}
