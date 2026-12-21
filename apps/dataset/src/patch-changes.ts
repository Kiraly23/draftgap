import { getVersions } from "./riot";

type ChampionFull = Record<string, any>;

async function getChampionFull(version: string): Promise<ChampionFull> {
    const res = await fetch(
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/championFull.json`,
    );
    if (!res.ok) throw new Error(`Could not fetch championFull for ${version}`);
    return ((await res.json()) as { data: ChampionFull }).data;
}

/**
 * Only what can change a champion's strength. Lore, skins and images move
 * between patches without meaning anything for the draft.
 */
function balanceView(champion: any) {
    return JSON.stringify({
        stats: champion.stats,
        spells: champion.spells.map((spell: any) => ({
            cooldown: spell.cooldownBurn,
            cost: spell.costBurn,
            range: spell.rangeBurn,
            effect: spell.effectBurn,
        })),
        passive: champion.passive.description,
    });
}

/**
 * Champion keys whose kit or stats changed in this patch.
 *
 * A champion that was just changed is, for our purposes, a different champion
 * from the one the 30-day window measured — so its history deserves less
 * weight. Riot publishes every patch, so this needs no maintenance.
 *
 * Returns undefined rather than guessing if the previous patch cannot be read.
 */
export async function getChampionsChangedThisPatch(
    version: string,
): Promise<Set<string> | undefined> {
    try {
        const versions = await getVersions();
        const index = versions.indexOf(version);
        const previous = index === -1 ? versions[1] : versions[index + 1];
        if (!previous) return undefined;

        const [before, after] = await Promise.all([
            getChampionFull(previous),
            getChampionFull(version),
        ]);

        const changed = new Set<string>();
        for (const [id, champion] of Object.entries(after)) {
            const previousChampion = before[id];
            // A champion released this patch has no history at all
            if (
                !previousChampion ||
                balanceView(previousChampion) !== balanceView(champion)
            ) {
                changed.add(champion.key);
            }
        }

        console.log(
            `Champions changed in ${version} (vs ${previous}): ${changed.size}`,
        );
        return changed;
    } catch (e) {
        console.warn(
            "Could not determine which champions changed this patch:",
            (e as Error).message,
        );
        return undefined;
    }
}
