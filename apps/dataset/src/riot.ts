export async function getVersions() {
    const res = await fetch(
        "https://ddragon.leagueoflegends.com/api/versions.json",
    );
    const json = (await res.json()) as string[];

    return json;
}

export type RiotChampion = {
    id: string;
    key: string;
    name: string;
    i18n: Record<string, { name: string }>;
    /** Riot's classes: Fighter, Tank, Mage, Marksman, Assassin, Support. */
    tags: string[];
    /** Base attack range, which separates melee from ranged. */
    attackRange: number;
};

export async function getChampions(version: string, locale = "en_US") {
    const res = await fetch(
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/${locale}/champion.json`,
    );
    const json = (await res.json()) as { data: Record<string, RiotChampion> };

    return Object.values(json.data).map((v: any) => ({
        id: v.id,
        key: v.key,
        name: v.name,
        // Structural facts about the champion, published with the data so the
        // client never has to hardcode what a champion is
        tags: (v.tags ?? []) as string[],
        attackRange: (v.stats?.attackrange ?? 0) as number,
    }));
}

export type RiotRunePath = {
    id: number;
    key: string;
    icon: string;
    name: string;
    slots: [RiotRuneSlot, RiotRuneSlot, RiotRuneSlot, RiotRuneSlot];
};

export type RiotRuneSlot = {
    runes: RiotRune[];
};

export type RiotRune = {
    id: number;
    key: string;
    icon: string;
    name: string;
    shortDesc: string;
    longDesc: string;
};

export async function getRunes(version: string) {
    const res = await fetch(
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/runesReforged.json`,
    );
    const json = (await res.json()) as RiotRunePath[];

    return json;
}

export type RiotItem = {
    name: string;
    gold: {
        total: number;
    };
};

export async function getItems(version: string) {
    const res = await fetch(
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/item.json`,
    );
    const json = (await res.json()) as { data: Record<string, RiotItem> };

    return json.data;
}

export type RiotSummonerSpell = {
    name: string;
    key: string;
};

export async function getSummonerSpells(version: string) {
    const res = await fetch(
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/summoner.json`,
    );
    const json = (await res.json()) as {
        data: Record<string, RiotSummonerSpell>;
    };

    return json.data;
}
