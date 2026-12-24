import { atLevel, growth, type Item, type Spell } from "./data";
import { compile, STAT, type Linear } from "./formulas";
import type { Condition, Setup, Target } from "./scenarios";

export const ATTACK_SPEED_CAP = 3.003;
export const FIGHT = 15;
const ORDER: Record<string, string> = { kaisa: "QEW", kogmaw: "WQE" };

export function ranks(champion: string, level: number) {
    const [first, second, third] = ORDER[champion];
    const r = [6, 11, 16].filter((l) => level >= l).length;
    const rank: Record<string, number> = { R: r, Q: 0, W: 0, E: 0 };
    // Un point dans chaque compétence d'abord, puis dans l'ordre.
    for (let l = 1; l <= Math.min(18, level); l++) {
        if ([6, 11, 16].includes(l)) continue;
        const allowed = Math.min(5, Math.ceil(l / 2));
        const pick =
            [first, second, third].find((k) => l <= 3 && rank[k] === 0) ??
            [first, second, third].find((k) => rank[k] < allowed);
        if (pick) rank[pick]++;
    }
    return rank;
}

const interpolate = (from: number, to: number, level: number) =>
    from + ((to - from) * Math.min(17, level - 1)) / 17;
const at = (spell: Spell, name: string, rank: number) => {
    const value = spell.values[name];
    if (value === undefined) throw new Error(`Valeur absente : ${name}`);
    return Array.isArray(value) ? value[rank] : value;
};

/** Statistiques fixes d'un build, calculées une fois pour tous les combats. */
export function prepare(setup: Setup) {
    const { patch, level, runes } = setup;
    const champion = patch.champions[setup.champion];
    const equipped: [string, Item][] = [...setup.items, setup.boots].map(
        (id) => [id, patch.items[id]],
    );
    const sum = (stat: string) =>
        equipped.reduce(
            (total, [, item]) => total + (item.stats[stat] ?? 0),
            0,
        );
    const has = (id: string) => equipped.some(([key]) => key === id);
    const value = (id: string, name: string) => {
        const found = patch.items[id].values[name];
        if (found === undefined) throw new Error(`${id} : ${name} absent`);
        return found;
    };
    const formula = (id: string, name: string): Linear | null =>
        has(id) ? compile(patch.items[id], name, level) : null;
    const rank = ranks(setup.champion, level);

    const baseAd = atLevel(champion.ad, level);
    const bonusHp = sum("mFlatHPPoolMod");
    const mana = atLevel(champion.mana, level) + sum("flatMPPoolMod");
    const itemAd =
        sum("mFlatPhysicalDamageMod") +
        (has("3004") ? 0.02 * mana : 0) +
        (has("2501") ? value("2501", "HPToADPercentage") * bonusHp : 0);
    const itemAp =
        (sum("mFlatMagicDamageMod") +
            (has("4633")
                ? value("4633", "HealthToAPConversionPercent") * bonusHp
                : 0)) *
        (has("3089") ? 1 + value("3089", "APAmp") : 1);
    const levelAs = growth(champion.attackSpeedGrowth, level) / 100;
    const itemAs = sum("mPercentAttackSpeedMod");
    // Éclat d'adaptabilité : 9 d'AP ou 5,4 d'AD.
    const adaptiveAd = itemAd >= itemAp;
    const apAmp = has("3089") ? 1 + value("3089", "APAmp") : 1;
    return {
        id: setup.champion,
        champion,
        level,
        rank,
        runes,
        gold: equipped.reduce((total, [, item]) => total + item.gold, 0),
        baseAd,
        bonusAd: itemAd + (adaptiveAd ? 5.4 : 0),
        ap: itemAp + (adaptiveAd ? 0 : 9 * apAmp),
        apAmp,
        adaptiveAd,
        // Légende : alacrité pleine (18 %) et éclat de vitesse d'attaque (10 %).
        bonusAs:
            itemAs +
            levelAs +
            0.28 +
            (setup.champion === "kogmaw"
                ? at(champion.spells.KogMawQ, "AttackSpeed", rank.Q)
                : 0),
        crit: Math.min(1, sum("mFlatCritChanceMod")),
        critDamage: 1 + sum("mFlatCritDamageMod"),
        lethality: sum("PhysicalLethality"),
        armorPen: equipped.reduce(
            (left, [, i]) =>
                left * (1 - (i.stats.mPercentArmorPenetrationMod ?? 0)),
            1,
        ),
        magicPen: equipped.reduce(
            (left, [, i]) =>
                left * (1 - (i.stats.mPercentMagicPenetrationMod ?? 0)),
            1,
        ),
        flatMagicPen: sum("mFlatMagicPenetrationMod"),
        haste:
            sum("mAbilityHasteMod") +
            (has("3161") ? value("3161", "AHBase") : 0),
        mana,
        bonusHp,
        hp: atLevel(champion.hp, level) + bonusHp + 65,
        lifesteal: sum("mPercentLifeStealMod") + sum("PercentOmnivampMod"),
        evolved: {
            Q: itemAd + growth(champion.ad[1], level) >= 100,
            W: itemAp >= 100,
            E: itemAs + levelAs >= 1,
        },
        blade: has("3153") ? value("3153", "RangedValue") : 0,
        rageblade: has("3124")
            ? {
                  damage: value("3124", "OnHitDamage"),
                  speed: value("3124", "AttackSpeedPerStack"),
                  stacks: value("3124", "MaxStacks"),
              }
            : null,
        terminus: formula("3302", "OnHitDamage"),
        terminusPen: has("3302") ? value("3302", "PenPerHit") : 0,
        nashor: formula("3115", "TotalOnHitDamage"),
        witsEnd: formula("3091", "OnHitDamage"),
        muramanaHit: formula("3004", "OnHitDamage"),
        muramanaSpell: formula("3004", "RangedItemCalcValue"),
        kraken: formula("6672", "DamageAmount"),
        krakenMax: has("6672") ? value("6672", "MaxAmpNumber") : 1,
        hullbreaker: formula("3181", "MaxStackDamage"),
        shiv: has("3087") ? value("3087", "ChainDamage") : 0,
        shivStacks: has("3087") ? value("3087", "BonusEnergizedStacks") : 0,
        stormrazor: formula("3095", "TotalProcDamage"),
        firecannon: has("3094") ? value("3094", "BonusDamage") : 0,
        cyclosword: has("6699")
            ? {
                  share: value("6699", "PercentCurrentHPRanged") / 100,
                  lethality: value("6699", "LethalityBonusModRanged"),
              }
            : null,
        energized: ["3087", "3095", "3094", "6699"].some(has),
        spellblade:
            formula("3078", "SpellbladeDamage") ??
            formula("3508", "SpellbladeDamage") ??
            formula("3100", "SpellbladeDamage") ??
            formula("2510", "SpellbladeDamage"),
        spellbladeMagic: has("3100") || has("2510"),
        lichBane: has("3100"),
        dusk: has("2510"),
        yunTal: has("3032"),
        hexoptics: has("2523") ? value("2523", "MaxDamageAmp") : 0,
        dominik: has("3036")
            ? {
                  bonus: value("3036", "MaxBonusDamagePercent"),
                  hp: value("3036", "MaxBonusHealth"),
              }
            : null,
        collector: has("6676") ? value("6676", "ExecuteThreshold") : 0,
        navori: has("6675") ? value("6675", "CDRAmount") : 0,
        cleaver: has("3071") ? value("3071", "ShredPerStack") : 0,
        curse: has("8010") ? value("8010", "ShredPerStack") : 0,
        liandry: has("6653"),
        blackfire: formula("2503", "BurnDamagePerSecondCalc"),
        luden: formula("6655", "SingleTargetMax"),
        shojin: has("3161") ? value("3161", "SpellDamageIncrease") * 0.5 : 0,
        shadowflame: has("4645") ? value("4645", "SpellItemDamageAmp") : 0,
        riftmaker: has("4633"),
        eclipse: has("6692")
            ? value("6692", "MeleePercMaxHP") *
              value("6692", "RangedPercMaxHPMult")
            : 0,
        bastion: formula("2520", "AbilityDamageCalc"),
        gunblade: formula("3146", "ActiveDamage"),
        passive:
            setup.champion === "kaisa"
                ? {
                      base: compile(
                          champion.spells.KaisaPassive,
                          "PBaseDamage",
                          level,
                      ),
                      stack: compile(
                          champion.spells.KaisaPassive,
                          "PCurrentPerStackDamage",
                          level,
                      ),
                      execute: compile(
                          champion.spells.KaisaPassive,
                          "PExecutePercentage",
                          level,
                      ),
                  }
                : null,
    };
}
export type Build = ReturnType<typeof prepare>;
export type Outcome = {
    /** Dégâts infligés à 3, 8 et 15 secondes, plafonnés aux PV de la cible. */
    damage: [number, number, number];
    /** Temps pour tuer ; prolongé au même rythme si la cible survit. */
    kill: number;
    killed: boolean;
    /**
     * Même temps, lissé entre les deux derniers coups. Le temps réel avance
     * d'une attaque à la fois et cacherait un petit changement de dégâts.
     */
    pace: number;
    attacks: number;
    heal: number;
    /** Part physique, magique et brute. */
    split: [number, number, number];
};
/** Hypothèses que l'on peut changer pour voir si un résultat en dépend. */
export type Options = {
    /** Les bonus de dégâts en % s'ajoutent au lieu de se multiplier. */
    additive?: boolean;
    /** Secondes perdues à chaque compétence à viser : trajet, visée. */
    castDelay?: number;
    /** Crépuscule et aube ne répète pas les effets à l'impact. */
    noRepeat?: boolean;
    /** Remplace la part de cumuls de Yun Tal et Muramana. */
    stacked?: number;
    /** Seule la compétence principale est utilisée. */
    simple?: boolean;
};
/** Compétences utilisées ; le reste du temps, le champion attaque. */
export type Rotation = string;
export const ROTATIONS: Record<string, Rotation[]> = {
    kaisa: ["Q", "QW", "QE", "QWE"],
    kogmaw: ["W", "WQ", "WR", "WQR", "WQER"],
};

export function simulate(
    b: Build,
    target: Target,
    c: Condition,
    rotation: Rotation,
    options: Options = {},
): Outcome {
    const kaisa = b.id === "kaisa";
    const stacked = options.stacked ?? c.stacked;
    const { spells } = b.champion;
    let t = 0;
    let hp = target.hp;
    let dealt = 0;
    let d3 = -1;
    let d8 = -1;
    let heal = 0;
    let eventDamage = 0;
    let lastEvent = 0;
    let pace = -1;
    let attacks = 0;
    let mana = b.mana;
    const split: [number, number, number] = [0, 0, 0];

    let conqueror = 0;
    let tempo = 0;
    let press = 0;
    let blades = b.runes.keystone === "lames" ? 3 : 0;
    let bladesReady = 10;
    let rage = 0;
    let phantom = 0;
    let light = true;
    let dark = 0;
    let plasma = 0;
    let plasmaShare = 0;
    let energy = c.charged ? 100 : 0;
    let cycloUntil = -1;
    let krakenCount = 0;
    let hullCount = 0;
    let cleaver = 0;
    let curse = 0;
    let shojin = 0;
    let armed = false;
    let spellbladeReady = 0;
    let yunUntil = -1;
    let yunReady = 0;
    let eclipseLast = -9;
    let eclipseReady = 0;
    let ludenReady = 0;
    let bastionReady = 0;
    let burnUntil = 0;
    let shredUntil = -1;
    let speedUntil = -1;
    let bileUntil = -1;
    let casts = 0;
    const ready: Record<string, number> = { Q: 0, W: 0, E: 0, R: 0 };
    const shred = kaisa ? 0 : at(spells.KogMawQ, "ShredAmount", b.rank.Q) / 100;
    const crit = Math.min(1, b.crit + (b.yunTal ? 0.25 * stacked : 0));
    const perConqueror = interpolate(1.8, 4, b.level);

    const bonusAd = () =>
        b.bonusAd + (b.adaptiveAd ? conqueror * perConqueror * 0.6 : 0);
    const ap = () =>
        (b.ap + (b.adaptiveAd ? 0 : conqueror * perConqueror * b.apAmp)) *
        (b.blackfire && t < burnUntil ? 1.04 : 1);
    const evaluate = (f: Linear) => {
        const extra = bonusAd();
        return (
            f[STAT.flat] +
            f[STAT.baseAd] * b.baseAd +
            f[STAT.totalAd] * (b.baseAd + extra) +
            f[STAT.bonusAd] * extra +
            f[STAT.ap] * ap() +
            f[STAT.crit] * crit +
            f[STAT.bonusHp] * b.bonusHp +
            f[STAT.totalHp] * b.hp +
            f[STAT.mana] * b.mana +
            f[STAT.lethality] * b.lethality
        );
    };
    const attackSpeed = () => {
        const bonus =
            b.bonusAs +
            tempo * 0.04 +
            (blades > 0 ? 0.6 : 0) +
            (b.rageblade ? rage * b.rageblade.speed : 0) +
            (t < yunUntil ? 0.3 : 0) +
            (t < speedUntil ? spells.KaisaE.effects[4][b.rank.E] : 0) +
            (armed && b.lichBane ? 0.5 : 0);
        const speed =
            b.champion.attackSpeed + bonus * b.champion.attackSpeedRatio;
        return {
            bonus,
            speed: blades > 0 ? speed : Math.min(ATTACK_SPEED_CAP, speed),
        };
    };

    const PHYSICAL = 0;
    const MAGIC = 1;
    const TRUE = 2;
    function hit(type: number, raw: number, ability = false) {
        if (raw <= 0) return;
        let mult = 1;
        const shredded = t < shredUntil ? 1 - shred : 1;
        const darkPen = 1 - dark * b.terminusPen;
        if (type === PHYSICAL) {
            const armor =
                target.armor *
                    shredded *
                    (1 - cleaver * b.cleaver) *
                    b.armorPen *
                    darkPen -
                b.lethality -
                (t < cycloUntil ? b.cyclosword!.lethality : 0);
            mult = 100 / (100 + Math.max(0, armor));
        } else if (type === MAGIC) {
            const mr =
                target.mr *
                    shredded *
                    (1 - curse * b.curse) *
                    b.magicPen *
                    darkPen -
                b.flatMagicPen;
            mult = 100 / (100 + Math.max(0, mr));
        }
        const health = hp / target.hp;
        const amps = [
            press >= 3 ? 0.08 : 0,
            b.runes.slot === "début"
                ? health > 0.6
                    ? 0.08
                    : 0
                : health < 0.4
                  ? 0.08
                  : 0,
            b.dominik
                ? b.dominik.bonus * Math.min(1, target.bonusHp / b.dominik.hp)
                : 0,
            b.riftmaker ? Math.min(0.08, 0.02 * Math.floor(t)) : 0,
            b.liandry ? Math.min(0.06, 0.02 * Math.floor(t)) : 0,
            ability ? shojin * b.shojin : 0,
            type !== PHYSICAL && health < 0.4 ? b.shadowflame : 0,
        ];
        let amp = 1;
        for (const a of amps) amp = options.additive ? amp + a : amp * (1 + a);
        const full = raw * mult * amp;
        eventDamage += full;
        if (hp <= 0) return;
        const amount = Math.min(hp, full);
        hp -= amount;
        dealt += amount;
        split[type] += amount;
        heal += amount * (conqueror >= 12 ? 0.05 : 0);
        if (type === PHYSICAL && b.cleaver) cleaver = Math.min(5, cleaver + 1);
        if (type === MAGIC && ability && b.curse)
            curse = Math.min(4, curse + 1);
        if (b.collector && hp > 0 && hp < b.collector * target.hp) {
            dealt += hp;
            split[TRUE] += hp;
            hp = 0;
        }
    }
    /** Un coup ou une compétence : sert à lisser le moment de la mort. */
    function event(run: () => void) {
        const life = hp;
        eventDamage = 0;
        run();
        if (hp <= 0 && pace < 0) {
            const needed = Math.max(0, life - b.collector * target.hp);
            pace =
                lastEvent +
                (t - lastEvent) *
                    Math.min(1, needed / Math.max(1, eventDamage));
        }
        lastEvent = t;
    }
    /** Avance le temps, avec les brûlures. */
    function advance(to: number) {
        if (to <= t) return;
        for (const stop of [3, 8, to]) {
            if (stop <= t || stop > to) continue;
            const burning = Math.min(stop, burnUntil) - t;
            if (burning > 0) {
                if (b.liandry) hit(MAGIC, 0.02 * target.hp * burning);
                if (b.blackfire) hit(MAGIC, evaluate(b.blackfire) * burning);
            }
            t = stop;
            if (stop === 3 && d3 < 0) d3 = dealt;
            if (stop === 8 && d8 < 0) d8 = dealt;
        }
    }
    function addPlasma(count: number) {
        for (let i = 0; i < count; i++) {
            if (plasma < 4) {
                plasma++;
                continue;
            }
            plasma = 0;
            hit(MAGIC, evaluate(b.passive!.execute) * (target.hp - hp), true);
        }
    }
    function eclipse() {
        if (!b.eclipse) return;
        if (t - eclipseLast <= 2 && t >= eclipseReady) {
            hit(PHYSICAL, b.eclipse * target.hp);
            eclipseReady = t + 6;
            eclipseLast = -9;
        } else eclipseLast = t;
    }
    /** Effets à l'impact, appliqués une seconde fois par l'effet fantôme. */
    function onHit() {
        if (b.passive) {
            hit(
                MAGIC,
                evaluate(b.passive.base) + plasma * evaluate(b.passive.stack),
                true,
            );
            addPlasma(1);
        } else if (t < bileUntil) {
            const share =
                (at(
                    spells.KogMawBioArcaneBarrage,
                    "MaxHealthDamage",
                    b.rank.W,
                ) +
                    at(spells.KogMawBioArcaneBarrage, "APRatio", b.rank.W) *
                        ap()) /
                100;
            hit(MAGIC, share * target.hp, true);
        }
        if (b.blade) hit(PHYSICAL, b.blade * hp);
        if (b.rageblade) hit(MAGIC, b.rageblade.damage);
        if (b.terminus) hit(MAGIC, evaluate(b.terminus));
        if (b.nashor) hit(MAGIC, evaluate(b.nashor));
        if (b.witsEnd) hit(MAGIC, evaluate(b.witsEnd));
        if (b.muramanaHit) hit(PHYSICAL, evaluate(b.muramanaHit) * stacked);
    }
    /** Effets communs à toute compétence qui touche. */
    function abilityHit(share: number) {
        if (b.runes.keystone === "conquérant")
            conqueror = Math.min(12, conqueror + 2 * share);
        if (b.muramanaSpell)
            hit(PHYSICAL, evaluate(b.muramanaSpell) * share * stacked);
        if (b.shojin) shojin = Math.min(4, shojin + share);
        if (b.liandry || b.blackfire)
            burnUntil = Math.max(burnUntil, t + 3 * share);
        if (b.luden && t >= ludenReady) {
            hit(MAGIC, evaluate(b.luden) * share);
            ludenReady = t + 12;
        }
        if (b.bastion && t >= bastionReady) {
            hit(TRUE, evaluate(b.bastion) * share);
            bastionReady = t + 20;
        }
        eclipse();
    }
    const recharge = (base: number) => (base * 100) / (100 + b.haste);
    const castTime = (key: string) => {
        if (kaisa) {
            if (key === "W") return 0.4 + (options.castDelay ?? 0);
            if (key === "E")
                return Math.max(0.6, 1.2 - 0.4 * attackSpeed().bonus);
            return 0;
        }
        return key === "W" ? 0 : 0.25 + (options.castDelay ?? 0);
    };
    const spellOf = (key: string) =>
        kaisa
            ? { Q: spells.KaisaQ, W: spells.KaisaW, E: spells.KaisaE }[key]!
            : {
                  Q: spells.KogMawQ,
                  W: spells.KogMawBioArcaneBarrage,
                  E: spells.KogMawVoidOoze,
                  R: spells.KogMawLivingArtillery,
              }[key]!;
    const cost = (key: string) =>
        (spellOf(key).mana?.[b.rank[key] - 1] ?? 0) *
        (key === "R" ? Math.min(10, casts + 1) : 1);

    function cast(key: string) {
        const spell = spellOf(key);
        const rank = b.rank[key];
        mana -= cost(key);
        ready[key] = t + recharge(spell.cooldown![rank]);
        advance(t + castTime(key));
        if (b.spellblade && t >= spellbladeReady) armed = true;
        if (kaisa && key === "Q") {
            const missiles = (b.evolved.Q ? 12 : 6) * c.isolation;
            const each =
                at(spell, "BaseDamage", rank) +
                at(spell, "BonusADRatio", rank) * bonusAd() +
                at(spell, "APRatio", rank) * ap();
            hit(
                PHYSICAL,
                each *
                    (1 + (missiles - 1) * at(spell, "ExtraHitReduction", rank)),
                true,
            );
            abilityHit(1);
        } else if (kaisa && key === "W") {
            hit(MAGIC, evaluate(compileW(b)) * c.accuracy, true);
            plasmaShare += (b.evolved.W ? 3 : 2) * c.accuracy;
            const whole = Math.floor(plasmaShare + 1e-9);
            plasmaShare -= whole;
            addPlasma(whole);
            if (b.evolved.W) ready.W -= (ready.W - t) * 0.75 * c.accuracy;
            abilityHit(c.accuracy);
        } else if (kaisa) {
            speedUntil = t + 4;
        } else if (key === "W") {
            bileUntil = t + 8;
        } else if (key === "R") {
            casts++;
            const missing = 1 - hp / target.hp;
            const raw =
                at(spell, "Damage", rank) +
                at(spell, "APRatio", rank) * ap() +
                0.75 * bonusAd();
            hit(
                MAGIC,
                raw * (missing > 0.6 ? 2 : 1 + 0.8333 * missing) * c.accuracy,
                true,
            );
            abilityHit(c.accuracy);
        } else {
            const raw =
                at(spell, "BaseDamage", rank) +
                at(spell, "APRatio", rank) * ap();
            hit(MAGIC, raw * c.accuracy, true);
            // Un projectile manqué ne réduit rien : durée moyenne raccourcie.
            if (key === "Q") shredUntil = t + 4 * c.accuracy;
            abilityHit(c.accuracy);
        }
    }

    function attackLands() {
        attacks++;
        const { bonus } = attackSpeed();
        const total = b.baseAd + bonusAd();
        const first = hp;
        if (b.runes.keystone === "tempo") {
            if (tempo === 6)
                hit(
                    b.adaptiveAd ? PHYSICAL : MAGIC,
                    interpolate(6, 24, b.level) * (1 + bonus),
                );
            else tempo++;
        }
        const damage =
            total * (1 + crit * b.critDamage) * (1 + b.hexoptics * c.distance);
        if (b.energized && energy >= 100) {
            energy = 0;
            if (b.shiv) hit(MAGIC, b.shiv);
            if (b.stormrazor) hit(MAGIC, evaluate(b.stormrazor));
            if (b.firecannon) hit(MAGIC, b.firecannon);
            if (b.cyclosword) {
                hit(PHYSICAL, b.cyclosword.share * hp);
                cycloUntil = t + 4;
            }
        }
        // Le passif de Kai'Sa se lit avant les dégâts de l'attaque.
        onHit();
        hit(PHYSICAL, damage);
        if (armed && b.spellblade) {
            armed = false;
            spellbladeReady = t + 1.5;
            hit(b.spellbladeMagic ? MAGIC : PHYSICAL, evaluate(b.spellblade));
            if (b.dusk && !options.noRepeat) onHit();
        }
        if (b.kraken && ++krakenCount === 3) {
            krakenCount = 0;
            const missing = 1 - hp / target.hp;
            hit(
                PHYSICAL,
                evaluate(b.kraken) * (1 + (b.krakenMax - 1) * missing),
            );
        }
        if (b.hullbreaker && ++hullCount === 5) {
            hullCount = 0;
            hit(PHYSICAL, evaluate(b.hullbreaker));
        }
        if (b.rageblade) {
            if (rage < b.rageblade.stacks) rage++;
            else if (phantom === 2) {
                phantom = 0;
                onHit();
            } else phantom++;
        }
        if (b.terminus) {
            if (!light) dark = Math.min(3, dark + 1);
            light = !light;
        }
        if (blades > 0) {
            hit(
                TRUE,
                interpolate(2, 20, b.level) + 0.12 * bonusAd() + 0.1 * ap(),
            );
            blades--;
            if (!blades) bladesReady = t + 10;
        } else if (b.runes.keystone === "lames" && t >= bladesReady) blades = 3;
        if (
            b.runes.keystone === "attaque soutenue" &&
            press < 3 &&
            ++press === 3
        ) {
            press = 2;
            hit(b.adaptiveAd ? PHYSICAL : MAGIC, interpolate(40, 160, b.level));
            press = 3;
        }
        if (b.runes.keystone === "conquérant")
            conqueror = Math.min(12, conqueror + 1);
        eclipse();
        if (b.energized) energy = Math.min(100, energy + 6 + b.shivStacks);
        if (b.yunTal) {
            if (t >= yunReady) {
                yunUntil = t + 6;
                yunReady = t + 30;
            } else yunReady -= 1 + crit;
        }
        if (b.navori)
            for (const key of ["Q", "W", "E"])
                if (ready[key] > t) ready[key] -= (ready[key] - t) * b.navori;
        if (kaisa) ready.E -= 0.5;
        heal += (first - hp) * b.lifesteal;
    }

    if (b.gunblade) event(() => hit(MAGIC, evaluate(b.gunblade!)));
    let nextAttack = 0;
    while (hp > 0 && t < FIGHT) {
        const start = Math.max(t, nextAttack);
        let chosen = "";
        let when = Infinity;
        for (const key of rotation) {
            if (!b.rank[key] || mana < cost(key)) continue;
            const from = Math.max(t, ready[key]);
            if (from <= start && from < when && from < FIGHT) {
                when = from;
                chosen = key;
            }
        }
        if (chosen) {
            advance(when);
            if (hp > 0) event(() => cast(chosen));
            continue;
        }
        const period = 1 / attackSpeed().speed;
        const land = start + period * b.champion.windup;
        if (land > FIGHT) {
            advance(FIGHT);
            break;
        }
        advance(land);
        if (hp <= 0) break;
        event(attackLands);
        nextAttack = start + period / c.uptime;
    }
    const kill = hp <= 0 ? t : (FIGHT * target.hp) / Math.max(1, dealt);
    return {
        damage: [d3 < 0 ? dealt : d3, d8 < 0 ? dealt : d8, dealt],
        kill,
        pace: Math.max(0.05, pace < 0 ? kill : pace),
        killed: hp <= 0,
        attacks,
        heal,
        split,
    };
}
const wCache = new WeakMap<Build, Linear>();
function compileW(b: Build) {
    let line = wCache.get(b);
    if (!line) {
        line = compile(
            b.champion.spells.KaisaW,
            "TotalDamage",
            b.level,
            b.rank.W,
        );
        wCache.set(b, line);
    }
    return line;
}

/** Le meilleur enchaînement de compétences pour ce combat. */
export function best(
    b: Build,
    target: Target,
    c: Condition,
    options: Options = {},
) {
    let result: (Outcome & { rotation: string }) | undefined;
    const rotations = ROTATIONS[b.id].slice(0, options.simple ? 1 : undefined);
    for (const rotation of rotations) {
        const outcome = simulate(b, target, c, rotation, options);
        if (!result || outcome.pace < result.pace)
            result = { ...outcome, rotation };
    }
    return result!;
}
