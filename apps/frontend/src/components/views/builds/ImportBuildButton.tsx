import { Show, createEffect, createSignal, on } from "solid-js";
import { Button } from "../../common/Button";
import { useBuild } from "../../../contexts/BuildContext";
import { useDataset } from "../../../contexts/DatasetContext";
import { useLolClient } from "../../../contexts/LolClientContext";
import { useMedia } from "../../../hooks/useMedia";
import {
    ImportPart,
    ImportResult,
    importBuildToClient,
} from "../../../utils/clientImport";

const PART_LABELS: Record<keyof ImportResult, string> = {
    runes: "runes",
    spells: "sorts",
    itemSet: "set d'objets",
};

/** One line saying what went into the client, and what did not and why. */
export function describeImport(result: ImportResult) {
    const parts = Object.entries(result) as [keyof ImportResult, ImportPart][];
    const done = parts
        .filter(([, p]) => p === "ok")
        .map(([k]) => PART_LABELS[k]);
    const notes: string[] = [];
    if (result.runes === "full") {
        notes.push(
            "pas de page de runes libre : supprime-en une ou renomme-la « DraftGap »",
        );
    }
    const failed = parts
        .filter(([, p]) => p === "failed")
        .map(([k]) => PART_LABELS[k]);
    if (failed.length) notes.push(`échec : ${failed.join(", ")}`);
    const head = done.length
        ? `Importé : ${done.join(", ")}.`
        : "Rien n'a été importé.";
    return notes.length ? `${head} ${notes.join(" ; ")}.` : head;
}

/**
 * Puts the "À jouer" build in the League client: the desktop app only, and
 * only with the client open. The spells are set only when the build is the
 * player's own pick in champion select.
 */
export function ImportBuildButton() {
    const { isDesktop } = useMedia();
    const { recommendedBuild, championKey } = useBuild();
    const { dataset } = useDataset();
    const { champSelectSession } = useLolClient();
    const [busy, setBusy] = createSignal(false);
    const [message, setMessage] = createSignal<string>();

    // What was said of one build is not true of the next
    createEffect(on(recommendedBuild, () => setMessage(undefined)));

    const mySpells = () => {
        const session = champSelectSession;
        const me = session.myTeam.find(
            (s) => s.cellId === session.localPlayerCellId,
        );
        const key = championKey();
        if (!me || !key) return undefined;
        const mine =
            me.championId === Number(key) ||
            me.championPickIntent === Number(key);
        return mine
            ? { spell1Id: me.spell1Id, spell2Id: me.spell2Id }
            : undefined;
    };

    const onImport = async () => {
        const build = recommendedBuild();
        const key = championKey();
        const champion = key ? dataset()?.championData[key] : undefined;
        if (!build || !key || !champion) return;
        setBusy(true);
        setMessage(undefined);
        try {
            const result = await importBuildToClient({
                build,
                championId: Number(key),
                championName: champion.name,
                mySpells: mySpells(),
            });
            if (recommendedBuild() === build) {
                setMessage(describeImport(result));
            }
        } finally {
            setBusy(false);
        }
    };

    return (
        <Show when={isDesktop}>
            <div class="flex flex-wrap items-center gap-3">
                <Button
                    variant="secondary"
                    disabled={busy()}
                    onClick={onImport}
                >
                    {busy() ? "Import…" : "Importer dans le client"}
                </Button>
                <span class="text-[12px] text-ink-3">
                    {message() ??
                        (mySpells()
                            ? "Runes, sorts et set d'objets."
                            : "Runes et set d'objets ; les sorts quand c'est ton pick.")}
                </span>
            </div>
        </Show>
    );
}
