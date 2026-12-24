/**
 * Garde, pour un patch, les seuls nombres dont le moteur a besoin.
 * Usage : bun run extract 16.24 [dossier de fichiers déjà téléchargés]
 */
export const CHAMPIONS = [
    "kaisa",
    "kogmaw",
    "jinx",
    "xayah",
    "vayne",
    "ezreal",
];
const CDRAGON = "https://raw.communitydragon.org";
const DDRAGON = "https://ddragon.leagueoflegends.com/cdn";
const STATS = [
    "mFlatPhysicalDamageMod",
    "mFlatMagicDamageMod",
    "mPercentAttackSpeedMod",
    "mFlatCritChanceMod",
    "mFlatCritDamageMod",
    "mPercentArmorPenetrationMod",
    "mPercentMagicPenetrationMod",
    "mFlatMagicPenetrationMod",
    "mAbilityHasteMod",
    "mFlatHPPoolMod",
    "flatMPPoolMod",
    "mFlatArmorMod",
    "mFlatSpellBlockMod",
    "mPercentLifeStealMod",
    "PercentOmnivampMod",
    "PhysicalLethality",
    "mFlatMovementSpeedMod",
    "mPercentMovementSpeedMod",
];
/** Objets de départ des tireurs. */
const STARTERS = ["1055", "1086", "1083", "1056"];
type Json = Record<string, any>;

const [patch, folder] = process.argv.slice(2);
if (import.meta.main) {
    if (!patch) throw new Error("Donne un patch, par exemple 16.24");
    const read = async (file: string, url: string): Promise<Json> => {
        const local = folder ? Bun.file(`${folder}/${file}`) : undefined;
        if (local && (await local.exists())) return local.json();
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${url} : ${response.status}`);
        return response.json() as Promise<Json>;
    };
    const bins = await read(
        `itb-${patch}.json`,
        `${CDRAGON}/${patch}/game/items.cdtb.bin.json`,
    );
    const shop = await read(
        `i-${patch}.1.json`,
        `${DDRAGON}/${patch}.1/data/en_US/item.json`,
    );
    const shopFr = await read(
        `i-fr-${patch}.1.json`,
        `${DDRAGON}/${patch}.1/data/fr_FR/item.json`,
    );

    const values = (list: Json[] = []) =>
        Object.fromEntries(
            list.map((v) => [v.name ?? v.mName, v.values ?? v.mValue ?? 0]),
        );
    const items: Json = {};
    for (const [id, entry] of Object.entries<Json>(shop.data)) {
        const bin = bins[`Items/${id}`];
        const boots = entry.tags.includes("Boots");
        if (
            !bin ||
            id.length > 4 ||
            !entry.maps["11"] ||
            !entry.gold.purchasable ||
            entry.requiredChampion ||
            (boots ? entry.gold.total < 500 : entry.gold.total < 2200) ||
            (!boots && entry.into?.length && id !== "3004")
        )
            continue;
        items[id] = {
            name: entry.name,
            nameFr: shopFr.data[id]?.name ?? entry.name,
            gold: entry.gold.total,
            boots,
            stats: Object.fromEntries(
                STATS.filter((s) => bin[s]).map((s) => [s, bin[s]]),
            ),
            groups: (bin.mItemGroups ?? []).filter(
                (g: string) => bins[g]?.mMaxGroupOwnable === 1,
            ),
            values: values(bin.mDataValues),
            calcs: bin.mItemCalculations ?? {},
        };
    }
    // Composants : tout ce qui entre dans la recette d'un objet gardé.
    const parts = new Set(STARTERS);
    const collect = (id: string) => {
        for (const part of shop.data[id]?.from ?? []) {
            if (!items[part]) parts.add(part);
            collect(part);
        }
    };
    Object.keys(items).forEach(collect);
    for (const [id, item] of Object.entries<Json>(items))
        item.from = shop.data[id].from ?? [];
    for (const id of parts) {
        const entry = shop.data[id];
        const bin = bins[`Items/${id}`];
        if (!bin || !entry) continue;
        items[id] = {
            name: entry.name,
            nameFr: shopFr.data[id]?.name ?? entry.name,
            gold: entry.gold.total,
            boots: id === "1001",
            part: STARTERS.includes(id) ? "départ" : "composant",
            from: entry.from ?? [],
            stats: Object.fromEntries(
                STATS.filter((s) => bin[s]).map((s) => [s, bin[s]]),
            ),
            groups: (bin.mItemGroups ?? []).filter(
                (g: string) => bins[g]?.mMaxGroupOwnable === 1,
            ),
            values: values(bin.mDataValues),
            calcs: bin.mItemCalculations ?? {},
        };
    }
    // La boutique vend la Manamune, qui devient la Muramana une fois chargée.
    const muramana = bins["Items/3042"];
    items["3004"] = {
        ...items["3004"],
        name: "Muramana",
        nameFr: "Muramana",
        stats: Object.fromEntries(
            STATS.filter((s) => muramana[s]).map((s) => [s, muramana[s]]),
        ),
        values: values(muramana.mDataValues),
        calcs: muramana.mItemCalculations,
    };

    const champions: Json = {};
    for (const id of CHAMPIONS) {
        const bin = await read(
            `${id}-${patch}.json`,
            `${CDRAGON}/${patch}/game/data/characters/${id}/${id}.bin.json`,
        );
        const root = Object.entries<Json>(bin).find(([key]) =>
            key.endsWith("CharacterRecords/Root"),
        )![1];
        const base = (key: string) =>
            root[key]?.baseValue ?? root[key] ?? undefined;
        const attack = root.basicAttack;
        const spells: Json = {};
        for (const [key, value] of Object.entries<Json>(bin)) {
            const spell = value?.mSpell;
            if (!spell) continue;
            const calcs = spell.mSpellCalculations ?? {};
            const data = values(spell.DataValues);
            if (!Object.keys(data).length && !Object.keys(calcs).length)
                continue;
            spells[key.split("/").at(-1)!] = {
                cooldown: spell.cooldownTime,
                mana: spell.mana ?? spell.manaValues,
                cast: spell.spellCastTime,
                effects: (spell.mEffectAmount ?? []).map(
                    (e: Json) => e.value ?? [],
                ),
                values: data,
                calcs,
            };
        }
        const resource = Object.values<any>(root.primaryAbilityResource)
            .filter((v) => typeof v === "object")
            .map((v) => v.baseValue);
        champions[id] = {
            hp: [base("baseHPModifiable"), base("hpPerLevelModifiable")],
            ad: [
                base("baseDamageModifiable"),
                base("damagePerLevelModifiable"),
            ],
            armor: [
                base("baseArmorModifiable"),
                base("armorPerLevelModifiable"),
            ],
            mr: [base("baseMR"), base("mrPerLevel")],
            mana: resource.slice(0, 2),
            attackSpeed: base("attackSpeedModifiable"),
            attackSpeedRatio: base("attackSpeedRatioModifiable"),
            attackSpeedGrowth: base("attackSpeedPerLevelModifiable"),
            range: base("attackRangeModifiable"),
            moveSpeed: base("baseMoveSpeedModifiable") ?? base("baseMoveSpeed"),
            windup: attack.mAttackTotalTime
                ? attack.mAttackCastTime / attack.mAttackTotalTime
                : 0.3 + attack.mAttackDelayCastOffsetPercent,
            spells,
        };
    }
    const file = `${import.meta.dir}/../data/${patch}.json`;
    await Bun.write(file, JSON.stringify({ patch, champions, items }));
    console.log(patch, Object.keys(items).length, "objets");
}
