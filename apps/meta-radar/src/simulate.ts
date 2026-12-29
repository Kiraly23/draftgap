import { atLevel, growth, type Item } from "./data";
import { compile, STAT, type Linear } from "./formulas";
import { KITS, MAGIC, PHYSICAL, TRUE } from "./kits";
import type { Condition, Setup, Target } from "./scenarios";

export const ATTACK_SPEED_CAP = 3.003;
export const FIGHT = 15;

export function ranks(champion: string, level: number) {
    const [first, second, third] = KITS[champion].order;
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
/** Statistiques fixes d'un build, calculées une fois pour tous les combats. */
export function prepare(setup: Setup) {
    const { patch, level, runes } = setup;
    const charge = setup.charge ?? { yunTal: 1, muramana: 1 };
    const champion = patch.champions[setup.champion];
    const equipped: [string, Item][] = [
        ...setup.items,
        ...(setup.boots ? [setup.boots] : []),
    ].map((id) => [id, patch.items[id]]);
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
    const isKaisa = setup.champion === "kaisa";

    const baseAd = atLevel(champion.ad, level);
    const bonusHp = sum("mFlatHPPoolMod");
    // Une Manamune pas encore transformée a la moitié du mana de la Muramana.
    const mana =
        atLevel(champion.mana, level) +
        sum("flatMPPoolMod") -
        (has("3004") ? 500 * (1 - charge.muramana) : 0);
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
    const adaptiveAd = setup.adaptive
        ? setup.adaptive === "ad"
        : itemAd >= itemAp;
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
        // Éclat de vitesse d'attaque (10 %) et Légende : alacrité, de 3 à 18 %.
        // Supposée pleine au niveau 10 : son vrai rythme dépend de la partie.
        bonusAs:
            itemAs +
            levelAs +
            (setup.alacrity === false
                ? 0.1
                : 0.13 + 0.15 * Math.min(1, (level - 1) / 9)) +
            (KITS[setup.champion].passiveSpeed?.(champion, rank) ?? 0),
        crit: sum("mFlatCritChanceMod"),
        /** Critique gagné en attaquant, et part de Muramana déjà acquise. */
        yunTalCrit: has("3032") ? 0.25 * charge.yunTal : 0,
        muramana: charge.muramana,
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
        armor: atLevel(champion.armor, level) + sum("mFlatArmorMod"),
        mr: atLevel(champion.mr, level) + sum("mFlatSpellBlockMod"),
        lifesteal: sum("mPercentLifeStealMod") + sum("PercentOmnivampMod"),
        evolved: {
            Q: isKaisa && itemAd + growth(champion.ad[1], level) >= 100,
            W: isKaisa && itemAp >= 100,
            E: isKaisa && itemAs + levelAs >= 1,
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
        recurve: equipped.filter(([id]) => id === "1043").length * 15,
        hurricane: has("3085"),
        slingshot: has("3144"),
        alternator: has("3145"),
        guise: has("3147"),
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
            formula("2510", "SpellbladeDamage") ??
            formula("3057", "SpellbladeDamage"),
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
        lines: KITS[setup.champion].lines?.(champion, level, rank) ?? {},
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
    /** Cibles tuées, dégâts sur les autres cibles proches. */
    kills: number;
    area: number;
    /** Fin du combat pour le tireur : sa mort, sinon la dernière action. */
    end: number;
    alive: boolean;
    /** Part du temps passée à attaquer. */
    attacking: number;
};
/** Hypothèses que l'on peut changer pour voir si un résultat en dépend. */
export type Options = {
    /** Les bonus de dégâts en % s'ajoutent au lieu de se multiplier. */
    additive?: boolean;
    /** Secondes perdues à chaque compétence à viser : trajet, visée. */
    castDelay?: number;
    /** Crépuscule et aube ne répète pas les effets à l'impact. */
    noRepeat?: boolean;
    /** Perd le même temps après chaque attaque, quelle que soit la vitesse. */
    fixedPause?: boolean;
    /** Secondes avant que Déluge de lames et Yun Tal soient disponibles. */
    readyAt?: number;
    /** Guinsoo déjà chargée sur la vague, sans cumul de coup fantôme. */
    stackedRageblade?: boolean;
    /** Dominik sans son bonus contre les PV supplémentaires. */
    noGiant?: boolean;
    /** Durée du combat ; 15 s sinon. */
    length?: number;
    /** Cibles suivantes, prises une fois la première morte. */
    next?: Target[];
    /** Les cibles suivantes sont collées à la première : dégâts de zone. */
    clumped?: boolean;
    /** Secondes pour changer de cible. */
    swap?: number;
    /** Moments où le tireur ne peut rien faire. */
    breaks?: [number, number][];
    /** Dégâts reçus par seconde, avant résistances. */
    threat?: { physical: number; magic: number; from: number; to: number };
    /** Points de vie prêtés par un allié. */
    shield?: number;
    /** Seule la compétence principale est utilisée. */
    simple?: boolean;
    /** Tirage au sort entre 0 et 1 : critiques, visée, déplacements, contrôles. */
    random?: () => number;
};
/** Compétences utilisées ; le reste du temps, le champion attaque. */
export type Rotation = string;
export function simulate(
    b: Build,
    first: Target,
    c: Condition,
    rotation: Rotation,
    options: Options = {},
): Outcome {
    const { random } = options;
    const limit = options.length ?? FIGHT;
    const foes = [first, ...(options.next ?? [])];
    const lives = foes.map((f) => f.hp);
    let current = 0;
    // Cible en cours : le même objet, mis à jour quand on en change.
    const target = { ...first };
    const { spells } = b.champion;
    let t = 0;
    let hp = target.hp;
    let life = b.hp + (options.shield ?? 0);
    let alive = true;
    let area = 0;
    let busy = 0;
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
    let blades = 0;
    let bladesReady = options.readyAt ?? 0;
    let bladesAdded = 0;
    let lastAttack = -1;
    let lastProc = options.stackedRageblade ? 0 : -1;
    let lastHit = 0;
    let rage = options.stackedRageblade ? b.rageblade?.stacks ?? 0 : 0;
    let phantom = 0;
    let light = true;
    let dark = 0;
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
    let yunReady = options.readyAt ?? 0;
    let eclipseLast = -9;
    let eclipseReady = 0;
    let ludenReady = 0;
    let bastionReady = 0;
    let burnUntil = 0;
    let slingshotReady = 0;
    let alternatorReady = 0;
    let stunAt =
        random && c.stuns ? -Math.log(1 - random()) / c.stuns : Infinity;
    let scale = 1;
    const ready: Record<string, number> = { Q: 0, W: 0, E: 0, R: 0 };
    const crit = Math.min(1, b.crit + b.yunTalCrit);
    const perConqueror = interpolate(1.8, 4, b.level);

    const bonusAd = () =>
        b.bonusAd +
        (kit.bonusAd?.() ?? 0) +
        (b.adaptiveAd ? conqueror * perConqueror * 0.6 : 0);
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
            (kit.speed?.() ?? 0) +
            (armed && b.lichBane ? 0.5 : 0);
        const speed =
            b.champion.attackSpeed +
            bonus * (kit.speedShare?.() ?? 1) * b.champion.attackSpeedRatio;
        return {
            bonus,
            speed: blades > 0 ? speed : Math.min(ATTACK_SPEED_CAP, speed),
        };
    };

    function hit(type: number, raw: number, ability = false) {
        raw *= scale;
        if (raw <= 0) return;
        let mult = 1;
        const shredded = kit.resist?.() ?? 1;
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
            b.dominik && !options.noGiant
                ? b.dominik.bonus * Math.min(1, target.bonusHp / b.dominik.hp)
                : 0,
            b.riftmaker ? Math.min(0.08, 0.02 * Math.floor(t)) : 0,
            b.liandry || b.guise ? Math.min(0.06, 0.02 * Math.floor(t)) : 0,
            ability ? shojin * b.shojin : 0,
            type !== PHYSICAL && health < 0.4 ? b.shadowflame : 0,
        ];
        let amp = 1;
        for (const a of amps) amp = options.additive ? amp + a : amp * (1 + a);
        const full = raw * mult * amp;
        eventDamage += full;
        if (hp <= 0) return;
        lastHit = t;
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
        if (hp <= 0) {
            const needed = Math.max(0, life - b.collector * target.hp);
            pace =
                lastEvent +
                (t - lastEvent) *
                    Math.min(1, needed / Math.max(1, eventDamage));
        }
        lastEvent = t;
    }
    function suffer(from: number, to: number) {
        const { threat } = options;
        if (!threat || !alive) return;
        const time = Math.min(to, threat.to) - Math.max(from, threat.from);
        if (time <= 0) return;
        const rate =
            (threat.physical * 100) / (100 + b.armor) +
            (threat.magic * 100) / (100 + b.mr);
        life -= rate * time;
        if (life <= 0) alive = false;
    }
    /** Avance le temps, avec les brûlures et les dégâts reçus. */
    function advance(to: number) {
        if (to <= t) return;
        const pending = kit.pending?.();
        if (pending !== undefined && pending <= to) {
            advanceClock(pending);
            if (!alive || hp <= 0) return;
            event(() => kit.resolve!());
            if (hp <= 0) return;
        }
        advanceClock(to);
    }
    function advanceClock(to: number) {
        for (const stop of [3, 8, to]) {
            if (stop <= t || stop > to) continue;
            const burning = Math.min(stop, burnUntil) - t;
            suffer(t, stop);
            if (burning > 0) {
                if (b.liandry) hit(MAGIC, 0.02 * target.hp * burning);
                if (b.blackfire) hit(MAGIC, evaluate(b.blackfire) * burning);
            }
            t = stop;
            if (stop === 3 && d3 < 0) d3 = dealt;
            if (stop === 8 && d8 < 0) d8 = dealt;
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
        kit.onHit?.();
        if (b.blade) hit(PHYSICAL, b.blade * hp);
        if (b.rageblade) hit(MAGIC, b.rageblade.damage);
        if (b.terminus) hit(MAGIC, evaluate(b.terminus));
        if (b.nashor) hit(MAGIC, evaluate(b.nashor));
        if (b.witsEnd) hit(MAGIC, evaluate(b.witsEnd));
        if (b.muramanaHit) hit(PHYSICAL, evaluate(b.muramanaHit) * b.muramana);
        if (b.recurve) hit(PHYSICAL, b.recurve);
    }
    /** Composants qui se déclenchent sur les premiers dégâts, puis rechargent. */
    function firstBlood() {
        if (b.slingshot && t >= slingshotReady) {
            slingshotReady = t + 40;
            hit(MAGIC, 40);
        }
        if (b.alternator && t >= alternatorReady) {
            alternatorReady = t + 40;
            hit(MAGIC, 65);
        }
    }
    /** Effets communs à toute compétence qui touche. */
    function abilityHit(share: number) {
        if (share <= 0) return;
        firstBlood();
        if (b.runes.keystone === "conquérant")
            conqueror = Math.min(12, conqueror + 2 * share);
        if (b.muramanaSpell)
            hit(PHYSICAL, evaluate(b.muramanaSpell) * share * b.muramana);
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
    const spellOf = (key: string) => spells[KITS[b.id].spells[key]];
    const cost = (key: string) => {
        const base = spellOf(key).mana?.[b.rank[key] - 1] ?? 0;
        return kit.cost?.(key, base) ?? base;
    };
    function strikeWithBlade() {
        if (!armed || !b.spellblade) return;
        armed = false;
        spellbladeReady = t + 1.5;
        hit(b.spellbladeMagic ? MAGIC : PHYSICAL, evaluate(b.spellblade));
        if (b.dusk && !options.noRepeat) onHit();
    }
    let nextAttack = 0;
    /** Fin du déplacement qui suit une attaque : la relancer ne l'efface pas. */
    let pauseEnd = 0;
    const kit = KITS[b.id].create({
        b,
        c,
        target,
        options,
        rotation,
        crit,
        ready,
        now: () => t,
        health: () => hp,
        bonusAd,
        ap,
        speedBonus: () => attackSpeed().bonus,
        attackSpeed: () => attackSpeed().speed,
        evaluate,
        hit,
        scaled(share, run) {
            scale = share;
            run();
            scale = 1;
        },
        onHit,
        spellblade: strikeWithBlade,
        abilityHit,
        proc: onAttack,
        splash,
        nearby: () =>
            options.clumped
                ? lives.filter((x, i) => i > current && x > 0).length
                : 0,
    });
    /** Dégâts sur les autres cibles proches, sans les effets du premier coup. */
    function splash(type: number, raw: number | ((foe: Target) => number)) {
        if (!options.clumped) return;
        for (let i = current + 1; i < foes.length; i++) {
            if (lives[i] <= 0) continue;
            const foe = foes[i];
            const pen = 1 - dark * b.terminusPen;
            const resist =
                type === PHYSICAL
                    ? foe.armor * b.armorPen * pen - b.lethality
                    : foe.mr * b.magicPen * pen - b.flatMagicPen;
            const amp =
                (press >= 3 ? 1.08 : 1) *
                (b.dominik && !options.noGiant
                    ? 1 +
                      b.dominik.bonus * Math.min(1, foe.bonusHp / b.dominik.hp)
                    : 1);
            const amount = Math.min(
                lives[i],
                ((typeof raw === "number" ? raw : raw(foe)) *
                    amp *
                    scale *
                    100) /
                    (type === TRUE ? 100 : 100 + Math.max(0, resist)),
            );
            lives[i] -= amount;
            dealt += amount;
            area += amount;
        }
    }
    function krakenTick(count: number) {
        if (!b.kraken) return;
        krakenCount += count;
        if (krakenCount < 3 - 1e-9) return;
        krakenCount -= 3;
        const missing = 1 - hp / target.hp;
        hit(PHYSICAL, evaluate(b.kraken) * (1 + (b.krakenMax - 1) * missing));
    }
    /**
     * Effets lancés par une attaque, ou par une compétence qui compte comme
     * telle. `count` : part de cette attaque qui touche.
     */
    function onAttack(count: number, isCrit = 0) {
        // Une compétence à l'impact charge aussi l'énergie.
        if (b.energized)
            energy = Math.min(100, energy + count * (6 + b.shivStacks));
        krakenTick(count);
        if (b.rageblade) {
            if (rage < b.rageblade.stacks)
                rage = Math.min(b.rageblade.stacks, rage + count);
            else {
                phantom += count;
                if (phantom >= 3 - 1e-9) {
                    phantom -= 3;
                    onHit();
                    // Le second impact charge aussi le Tueur de krakens.
                    krakenTick(1);
                }
            }
        }
        if (b.yunTal && count) {
            if (t >= yunReady) {
                yunUntil = t + 6;
                yunReady = t + 30;
            } else yunReady -= count * (1 + isCrit);
        }
        lastProc = t;
    }
    /** Cumuls perdus quand on n'attaque plus depuis trop longtemps. */
    function expire(now: number) {
        const idle = now - lastAttack;
        if (tempo && idle > 6)
            tempo = Math.max(0, tempo - 1 - Math.floor((idle - 6) / 0.3));
        if (press < 3 && idle > 4) press = 0;
        if (dark && idle > 5) dark = 0;
        if (blades && lastAttack >= 0 && idle > 3) {
            blades = 0;
            bladesReady = lastAttack + 13;
        }
        if (now - lastProc > 4) rage = phantom = krakenCount = 0;
        if (now - lastHit > 5) conqueror = 0;
    }
    /** Cible suivante, sans les marques posées sur la précédente. */
    function nextFoe() {
        lives[current] = 0;
        while (current < foes.length && lives[current] <= 0) current++;
        if (current >= foes.length) return false;
        Object.assign(target, foes[current]);
        hp = lives[current];
        pace = -1;
        if (press < 3) press = 0;
        cleaver = curse = burnUntil = 0;
        kit.swap?.();
        nextAttack = Math.max(nextAttack, t + (options.swap ?? 0.5));
        return true;
    }

    function cast(key: string) {
        const accuracy = random ? (random() < c.accuracy ? 1 : 0) : c.accuracy;
        const spell = spellOf(key);
        const rank = b.rank[key];
        mana -= cost(key);
        ready[key] =
            t + recharge(spell.cooldown![rank]) * (kit.recharge?.(key) ?? 1);
        const lands = t + kit.castTime(key);
        advance(Math.min(lands, limit));
        // As with an auto attack, a cast is only credited when it lands.
        if (lands > limit || !alive || hp <= 0) return;
        if (b.spellblade && t >= spellbladeReady) armed = true;
        kit.cast(key, accuracy);
        if (kit.resets?.(key)) {
            nextAttack = Math.max(t, pauseEnd);
            // Chaque relance d'attaque ajoute une lame, deux au plus.
            if (blades > 0 && bladesAdded < 2) {
                blades++;
                bladesAdded++;
            }
        }
    }

    function attackLands() {
        attacks++;
        const { bonus } = attackSpeed();
        const total = b.baseAd + bonusAd();
        const before = hp;
        if (b.runes.keystone === "tempo") {
            if (tempo === 6)
                hit(
                    b.adaptiveAd ? PHYSICAL : MAGIC,
                    interpolate(6, 24, b.level) * (1 + bonus),
                );
            else tempo++;
        }
        const isCrit = random ? (random() < crit ? 1 : 0) : crit;
        const damage =
            total *
            (1 + isCrit * b.critDamage) *
            (1 + b.hexoptics * c.distance);
        if (b.energized && energy >= 100) {
            energy = 0;
            if (b.shiv) hit(MAGIC, b.shiv);
            if (b.stormrazor) hit(MAGIC, evaluate(b.stormrazor));
            if (b.firecannon) hit(MAGIC, b.firecannon);
            if (b.cyclosword) {
                // Sa létalité compte déjà pour ses propres dégâts.
                cycloUntil = t + 4;
                hit(PHYSICAL, b.cyclosword.share * hp);
            }
        }
        if (b.hurricane) bolts(damage);
        // Le passif de Kai'Sa se lit avant les dégâts de l'attaque.
        onHit();
        hit(PHYSICAL, kit.attack?.(damage) ?? damage);
        strikeWithBlade();
        if (b.hullbreaker && ++hullCount === 5) {
            hullCount = 0;
            hit(PHYSICAL, evaluate(b.hullbreaker));
        }
        onAttack(1, isCrit);
        if (b.terminus) {
            if (!light) dark = Math.min(3, dark + 1);
            light = !light;
        }
        if (blades > 0) {
            hit(
                TRUE,
                interpolate(2, 20, b.level) + 0.12 * bonusAd() + 0.1 * ap(),
            );
            if (!--blades) bladesReady = t + 10;
        }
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
        firstBlood();
        slingshotReady--;
        if (b.navori)
            for (const key of ["Q", "W", "E"])
                if (ready[key] > t) ready[key] -= (ready[key] - t) * b.navori;
        kit.afterAttack?.();
        lastAttack = t;
        heal += (before - hp) * b.lifesteal;
    }
    /** Ouragan de Runaan : deux carreaux au plus, à 60 % des dégâts. */
    function bolts(damage: number) {
        const share = Math.min(1, 2 / Math.max(1, foes.length - current - 1));
        splash(PHYSICAL, (foe) => share * (0.6 * damage + b.blade * foe.hp));
        const magic =
            (b.rageblade?.damage ?? 0) +
            (b.terminus ? evaluate(b.terminus) : 0) +
            (b.nashor ? evaluate(b.nashor) : 0) +
            (b.witsEnd ? evaluate(b.witsEnd) : 0);
        if (magic) splash(MAGIC, share * magic);
    }

    if (b.gunblade) event(() => hit(MAGIC, evaluate(b.gunblade!)));
    const breaks = [...(options.breaks ?? [])];
    let healed = 0;
    while (alive && t < limit) {
        if (hp <= 0 && !nextFoe()) break;
        life = Math.min(b.hp + (options.shield ?? 0), life + heal - healed);
        healed = heal;
        const start = Math.max(t, nextAttack);
        if (breaks.length && start >= breaks[0][0]) {
            // Hors de portée ou protégé : ni attaque ni compétence.
            const [, end] = breaks.shift()!;
            advance(Math.min(limit, Math.max(t, end)));
            nextAttack = Math.max(nextAttack, t);
            continue;
        }
        if (start >= stunAt) {
            // Immobilisé : ni attaque ni compétence.
            advance(Math.min(limit, Math.max(t, stunAt) + 0.5 + random!()));
            nextAttack = Math.max(nextAttack, t);
            stunAt = t - Math.log(1 - random!()) / c.stuns!;
            continue;
        }
        let chosen = "";
        let when = Infinity;
        for (const key of rotation) {
            if (!b.rank[key] || !(key in KITS[b.id].spells)) continue;
            if (mana < cost(key) || kit.wants?.(key) === false) continue;
            const from = Math.max(t, ready[key]);
            // Une relance prête juste avant un tir attend ce tir : elle doit
            // gagner au moins le temps que son lancement coûte.
            if (
                kit.resets?.(key) &&
                from > t &&
                start - from < 2 * kit.castTime(key)
            )
                continue;
            if (from <= start && from < when && from < limit) {
                when = from;
                chosen = key;
            }
        }
        if (chosen) {
            advance(when);
            expire(t);
            // Entre la décision et le lancer, une plume a pu disparaître.
            if (alive && hp > 0 && kit.wants?.(chosen) !== false)
                event(() => cast(chosen));
            continue;
        }
        // La vitesse se lit au départ du coup : un bonus a pu finir entre-temps.
        advance(Math.min(start, limit));
        if (hp <= 0 || !alive) continue;
        expire(t);
        // L'attaque qui déclenche Déluge de lames en profite déjà.
        if (b.runes.keystone === "lames" && !blades && start >= bladesReady) {
            blades = 3;
            bladesAdded = 0;
        }
        const period = 1 / attackSpeed().speed;
        const land = start + period * b.champion.windup;
        if (land > limit) {
            advance(limit);
            break;
        }
        advance(land);
        if (hp <= 0 || !alive) continue;
        event(attackLands);
        busy += period;
        // Au hasard : même temps perdu en moyenne, mais par à-coups.
        const pause =
            (options.fixedPause ? 1 : period) *
            (1 / c.uptime - 1) *
            (random ? -Math.log(1 - random()) : 1);
        nextAttack = start + period + pause;
        pauseEnd = land + pause;
    }
    if (hp <= 0) lives[current] = 0;
    const killed = lives.every((x, i) => (i === current ? hp <= 0 : x <= 0));
    const all = foes.reduce((sum, f) => sum + f.hp, 0);
    const kill = killed ? t : (limit * all) / Math.max(1, dealt);
    return {
        damage: [d3 < 0 ? dealt : d3, d8 < 0 ? dealt : d8, dealt],
        kill,
        pace: Math.max(0.05, killed && pace >= 0 ? pace : kill),
        killed,
        attacks,
        heal,
        split,
        kills: lives.filter((x, i) => (i === current ? hp <= 0 : x <= 0))
            .length,
        area,
        end: t,
        alive,
        attacking: Math.min(1, busy / Math.max(0.1, t)),
    };
}
/** Le meilleur enchaînement de compétences pour ce combat. */
export function best(
    b: Build,
    target: Target,
    c: Condition,
    options: Options = {},
    by: "pace" | "kill" = "pace",
) {
    let result: (Outcome & { rotation: string }) | undefined;
    const rotations = KITS[b.id].rotations.slice(
        0,
        options.simple ? 1 : undefined,
    );
    for (const rotation of rotations) {
        const outcome = simulate(b, target, c, rotation, options);
        if (!result || outcome[by] < result[by])
            result = { ...outcome, rotation };
    }
    return result!;
}
