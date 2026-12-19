import {
    ClientRunePage,
    DRAFTGAP_PAGE_NAME,
    itemSetPayload,
    runePagePayload,
    runePageTarget,
    spellsPayload,
    upsertItemSet,
} from "@draftgap/core/src/builds/client-import";
import { RecommendedBuild } from "@draftgap/core/src/builds/recommend";
import { getCurrentSummoner, lcuRead, lcuWrite } from "../api/lcu-api";
import { logError } from "./log";

export type ImportPart = "ok" | "skipped" | "full" | "failed";

export type ImportResult = {
    runes: ImportPart;
    spells: ImportPart;
    itemSet: ImportPart;
};

async function attempt(context: string, run: () => Promise<ImportPart>) {
    try {
        return await run();
    } catch (error) {
        logError(`import:${context}`, error);
        return "failed" as const;
    }
}

/**
 * Puts the build in the client: a rune page named "DraftGap <champion>"
 * (only ever the app's own page, rewritten), the spells when the build is the
 * player's own pick in champion select, and an item set for the champion.
 * Each part is tried on its own, so one failing leaves the others done.
 */
export async function importBuildToClient(options: {
    build: RecommendedBuild;
    championId: number;
    championName: string;
    /** The player's current spells when this build is their pick in champion select */
    mySpells?: { spell1Id?: number; spell2Id?: number };
}): Promise<ImportResult> {
    const { build, championId, championName, mySpells } = options;
    const name = `${DRAFTGAP_PAGE_NAME} ${championName}`;

    const runes = await attempt("runes", async () => {
        const page = runePagePayload(build, name);
        if (!page) return "skipped";
        const [pages, inventory] = await Promise.all([
            lcuRead<ClientRunePage[]>("lol-perks/v1/pages"),
            lcuRead<{ ownedPageCount?: number }>("lol-perks/v1/inventory"),
        ]);
        const target = runePageTarget(
            pages ?? [],
            inventory?.ownedPageCount ?? 0,
        );
        if (target.action === "full") return "full";
        if (target.action === "replace") {
            await lcuWrite("DELETE", `lol-perks/v1/pages/${target.id}`);
        }
        await lcuWrite("POST", "lol-perks/v1/pages", page);
        return "ok";
    });

    const spells = await attempt("spells", async () => {
        if (!mySpells || !build.summonerSpells) return "skipped";
        await lcuWrite(
            "PATCH",
            "lol-champ-select/v1/session/my-selection",
            spellsPayload(build.summonerSpells.id, mySpells),
        );
        return "ok";
    });

    const itemSet = await attempt("itemSet", async () => {
        if (!build.startingSet && !build.boots && !build.items.length) {
            return "skipped";
        }
        const summoner = await getCurrentSummoner();
        if (!summoner?.summonerId) return "failed";
        const path = `lol-item-sets/v1/item-sets/${summoner.summonerId}/sets`;
        const current = await lcuRead<{ itemSets?: { uid?: string }[] }>(path);
        const set = itemSetPayload(build, championId, name, {
            start: "Départ",
            core: "Bottes et objets",
        });
        await lcuWrite("PUT", path, {
            ...(current ?? {}),
            itemSets: upsertItemSet(current?.itemSets ?? [], set),
        });
        return "ok";
    });

    return { runes, spells, itemSet };
}
