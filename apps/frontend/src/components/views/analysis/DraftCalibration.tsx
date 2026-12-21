import { createMemo, createSignal, For, Show } from "solid-js";
import {
    calibrationOf,
    MIN_CALIBRATION_GAMES,
    RANKED_QUEUES,
    VERDICT_STD_ERRORS,
} from "@draftgap/core/src/draft/calibration";
import { useDraftRecords } from "../../../contexts/DraftRecordsContext";
import { useMedia } from "../../../hooks/useMedia";
import { cn } from "../../../utils/style";

const percent = (share: number) =>
    `${(share * 100).toFixed(1).replace(".", ",")} %`;
const decimal = (value: number, digits: number) =>
    value.toFixed(digits).replace(".", ",").replace("-", "−");

/**
 * Whether the drafts' predicted winrates matched your results: once enough
 * games are read, the predictions against a flat 50 %, then by bin. Only the
 * desktop app reads the client's games, so the card stays out of the web app.
 */
export function DraftCalibration() {
    const { isDesktop } = useMedia();
    return (
        <Show when={isDesktop}>
            <DraftCalibrationCard />
        </Show>
    );
}

function DraftCalibrationCard() {
    const { records, exportable } = useDraftRecords();
    const [exportText, setExportText] = createSignal("");
    const [copied, setCopied] = createSignal(false);
    async function copyHistory() {
        const text = JSON.stringify(exportable());
        setCopied(false);
        try {
            await navigator.clipboard.writeText(text);
            setExportText("");
            setCopied(true);
        } catch {
            setExportText(text);
        }
    }
    const [rankedOnly, setRankedOnly] = createSignal(false);
    const calibration = createMemo(() =>
        calibrationOf(records(), rankedOnly() ? RANKED_QUEUES : undefined),
    );
    const pending = () =>
        records().filter((r) => r.win === undefined && !r.void).length;
    const winrate = () => calibration().wins / calibration().games;

    const verdictText = () => {
        const c = calibration();
        const figures = `gain de Brier ${decimal(c.brierGain, 4)} ± ${decimal(c.brierGainStdError, 4)}, à comparer à 0`;
        switch (c.verdict) {
            case "better":
                return `Ses prédictions font mieux qu'un 50 % systématique, au-delà du hasard (${figures}).`;
            case "worse":
                return `Ses prédictions font moins bien qu'un 50 % systématique, au-delà du hasard (${figures}).`;
            default:
                return `Sur ${c.games} parties, ses prédictions ne sont pas distinguables du hasard (${figures} ; il faudrait s'en écarter de ${VERDICT_STD_ERRORS} erreurs-types). C'est le cas attendu : la draft ne déplace que quelques points, et même une app parfaite ne se distinguerait d'un pile ou face qu'avec des centaines, voire des milliers de parties.`;
        }
    };

    return (
        <section class="mb-10 flex flex-col gap-3 rounded-lg border border-neutral-800 bg-surface p-5">
            <div class="flex flex-wrap items-center justify-between gap-3">
                <h3 class="text-[16px] font-semibold">
                    L'app avait-elle raison ?
                </h3>
                <Show when={exportable().length > 0}>
                    <button
                        type="button"
                        class="rounded border border-line px-2 py-1 text-[13px] hover:bg-raised"
                        title="Parties terminées de ce compte, toutes files, sans identifiant de joueur"
                        onClick={() => void copyHistory()}
                    >
                        {copied() ? "Historique copié" : "Copier le JSON"}
                    </button>
                </Show>
                <div class="flex gap-1 text-[13px]">
                    <For
                        each={
                            [
                                [false, "Toutes (normales incluses)"],
                                [true, "Classées seulement"],
                            ] as const
                        }
                    >
                        {([value, label]) => (
                            <button
                                type="button"
                                class={cn(
                                    "rounded px-2 py-1",
                                    rankedOnly() === value
                                        ? "bg-neutral-700 text-neutral-100"
                                        : "text-neutral-400 hover:bg-neutral-800",
                                )}
                                aria-pressed={rankedOnly() === value}
                                onClick={() => setRankedOnly(value)}
                            >
                                {label}
                            </button>
                        )}
                    </For>
                </div>
            </div>
            <Show when={exportText()}>
                <textarea
                    class="w-full bg-surface text-ink"
                    aria-label="Historique JSON à copier"
                    readOnly
                    value={exportText()}
                    onFocus={(e) => e.currentTarget.select()}
                />
            </Show>
            <Show
                when={calibration().games >= MIN_CALIBRATION_GAMES}
                fallback={
                    <p class="text-neutral-300">
                        {calibration().games} partie
                        {calibration().games > 1 ? "s" : ""} jouée
                        {calibration().games > 1 ? "s" : ""} sur{" "}
                        {MIN_CALIBRATION_GAMES} avant de juger
                        {pending()
                            ? ` (${pending()} en attente du résultat)`
                            : ""}
                        . Chaque draft de normale ou de classée est gardée au
                        lancement de la partie, avec son winrate prédit, puis
                        comparée au résultat lu dans ton historique au retour au
                        menu.
                    </p>
                }
            >
                <p class="text-neutral-200">{verdictText()}</p>
                <p class="text-neutral-300">
                    L'app prédisait {percent(calibration().predicted)} en
                    moyenne ; tu en as gagné {percent(winrate())}. Cet écart
                    n'est pas une erreur de l'app : elle ne juge que la draft,
                    pas ton niveau. Un joueur qui monte vers Master gagne plus
                    que sa draft ne le prédit, c'est attendu. Ce qui compte,
                    c'est si les drafts mieux notées gagnent plus souvent que
                    les autres, dans le tableau ci-dessous.
                </p>
                <table class="w-full max-w-xl text-left">
                    <thead class="text-neutral-400 text-[12px]">
                        <tr>
                            <th class="py-2 pr-4 font-normal">
                                Winrate prédit
                            </th>
                            <th class="py-2 pr-4 font-normal">Parties</th>
                            <th class="py-2 pr-4 font-normal">Prédit</th>
                            <th class="py-2 font-normal">Gagnées</th>
                        </tr>
                    </thead>
                    <tbody class="tabular-nums">
                        <For each={calibration().bins}>
                            {(bin) => (
                                <tr class="border-t border-neutral-800">
                                    <td class="py-2 pr-4">{bin.label}</td>
                                    <td class="py-2 pr-4">{bin.games}</td>
                                    <td class="py-2 pr-4">
                                        {bin.games
                                            ? percent(bin.predicted)
                                            : "–"}
                                    </td>
                                    <td class="py-2">
                                        {bin.games
                                            ? `${bin.wins} (${percent(bin.wins / bin.games)})`
                                            : "–"}
                                    </td>
                                </tr>
                            )}
                        </For>
                    </tbody>
                </table>
            </Show>
            <p class="text-neutral-400 text-[12px]">
                Le winrate d'une draft varie de quelques points seulement : il
                faut des centaines de parties pour qu'un écart entre tranches
                soit plus que du hasard. Ton niveau et ton jeu pèsent bien plus
                que la draft ; ce tableau dit si la draft ajoute quelque chose
                par-dessus.
            </p>
        </section>
    );
}
