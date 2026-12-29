import type { Champion, Spell } from "./data";
import { compile, type Linear } from "./formulas";
import type { Condition, Target } from "./scenarios";
import type { Build, Options } from "./simulate";

export const PHYSICAL = 0;
export const MAGIC = 1;
export const TRUE = 2;
export const at = (spell: Spell, name: string, rank: number) => {
    const value = spell.values[name];
    if (value === undefined) throw new Error(`Valeur absente : ${name}`);
    return Array.isArray(value) ? value[rank] : value;
};

/** Ce qu'un champion peut lire et faire pendant un combat. */
export type World = {
    b: Build;
    c: Condition;
    target: Target;
    options: Options;
    rotation: string;
    crit: number;
    ready: Record<string, number>;
    now: () => number;
    health: () => number;
    bonusAd: () => number;
    ap: () => number;
    speedBonus: () => number;
    attackSpeed: () => number;
    evaluate: (f: Linear) => number;
    hit: (type: number, raw: number, ability?: boolean) => void;
    /** Applique `run` avec des dégâts réduits à cette part. */
    scaled: (share: number, run: () => void) => void;
    onHit: () => void;
    spellblade: () => void;
    abilityHit: (share: number) => void;
    /** Effets « à l'attaque » d'une compétence qui compte comme une attaque. */
    proc: (count: number) => void;
    /** Dégâts bruts sur chaque autre cible proche. */
    splash: (type: number, raw: number) => void;
    /** Autres cibles proches encore en vie. */
    nearby: () => number;
};
export type Kit = {
    castTime: (key: string) => number;
    cast: (key: string, accuracy: number) => void;
    onHit?: () => void;
    /** Bonus de vitesse d'attaque, et part de tous les bonus qui compte. */
    speed?: () => number;
    speedShare?: () => number;
    bonusAd?: () => number;
    /** Part de résistance qui reste à la cible. */
    resist?: () => number;
    /** Dégâts de l'attaque, qui peut aussi lancer autre chose. */
    attack?: (damage: number) => number;
    afterAttack?: () => void;
    cost?: (key: string, base: number) => number;
    recharge?: (key: string) => number;
    /** Attend un moment utile pour lancer. */
    wants?: (key: string) => boolean;
    resets?: (key: string) => boolean;
    /** Changement de cible : les marques restent sur l'ancienne. */
    swap?: () => void;
    /** Un seul effet différé sur la cible courante. */
    pending?: () => number;
    resolve?: () => void;
};
export type Definition = {
    /** Compétences montées en premier, d'après les plus jouées. */
    order: string;
    rotations: string[];
    spells: Record<string, string>;
    /** Vitesse d'attaque acquise en permanence. */
    passiveSpeed?: (champion: Champion, rank: Record<string, number>) => number;
    lines?: (
        champion: Champion,
        level: number,
        rank: Record<string, number>,
    ) => Record<string, Linear>;
    /** Ce que le calcul laisse de côté. */
    missing: string;
    create: (w: World) => Kit;
};

const kaisa: Definition = {
    order: "QEW",
    rotations: ["Q", "QW", "QE", "QWE"],
    spells: { Q: "KaisaQ", W: "KaisaW", E: "KaisaE" },
    missing: "R",
    lines: (champion, level, rank) => {
        const passive = (name: string) =>
            compile(champion.spells.KaisaPassive, name, level);
        return {
            base: passive("PBaseDamage"),
            stack: passive("PCurrentPerStackDamage"),
            execute: passive("PExecutePercentage"),
            W: compile(champion.spells.KaisaW, "TotalDamage", level, rank.W),
        };
    },
    create(w) {
        const { b, c, target, ready } = w;
        const { KaisaQ, KaisaE } = b.champion.spells;
        let plasma = 0;
        let marked = 0;
        let share = 0;
        let speedUntil = -1;
        const fade = () => {
            if (w.now() - marked > 4) plasma = 0;
            marked = w.now();
        };
        const mark = (count: number) => {
            fade();
            for (let i = 0; i < count; i++) {
                if (plasma < 4) {
                    plasma++;
                    continue;
                }
                plasma = 0;
                w.hit(
                    MAGIC,
                    w.evaluate(b.lines.execute) * (target.hp - w.health()),
                    true,
                );
            }
        };
        return {
            castTime: (key) =>
                key === "W"
                    ? 0.4 + (w.options.castDelay ?? 0)
                    : key === "E"
                      ? Math.max(0.6, 1.2 - 0.4 * w.speedBonus())
                      : 0,
            speed: () =>
                w.now() < speedUntil ? KaisaE.effects[4][b.rank.E] : 0,
            swap: () => (plasma = 0),
            onHit() {
                fade();
                w.hit(
                    MAGIC,
                    w.evaluate(b.lines.base) +
                        plasma * w.evaluate(b.lines.stack),
                    true,
                );
                mark(1);
            },
            afterAttack() {
                ready.E -= 0.5;
            },
            cast(key, accuracy) {
                if (key === "Q") {
                    const near = w.nearby();
                    const missiles =
                        (b.evolved.Q ? 12 : 6) *
                        (near ? 1 / (1 + near) : c.isolation);
                    const rank = b.rank.Q;
                    const each =
                        at(KaisaQ, "BaseDamage", rank) +
                        at(KaisaQ, "BonusADRatio", rank) * w.bonusAd() +
                        at(KaisaQ, "APRatio", rank) * w.ap();
                    const extra = at(KaisaQ, "ExtraHitReduction", rank);
                    const total = each * (1 + (missiles - 1) * extra);
                    w.hit(PHYSICAL, total, true);
                    w.splash(PHYSICAL, total);
                    w.abilityHit(1);
                } else if (key === "W") {
                    w.hit(MAGIC, w.evaluate(b.lines.W) * accuracy, true);
                    share += (b.evolved.W ? 3 : 2) * accuracy;
                    const whole = Math.floor(share + 1e-9);
                    share -= whole;
                    mark(whole);
                    if (b.evolved.W)
                        ready.W -= (ready.W - w.now()) * 0.75 * accuracy;
                    w.abilityHit(accuracy);
                } else speedUntil = w.now() + 4;
            },
        };
    },
};

const kogmaw: Definition = {
    order: "WQE",
    rotations: ["W", "WQ", "WR", "WQR", "WQER"],
    spells: {
        Q: "KogMawQ",
        W: "KogMawBioArcaneBarrage",
        E: "KogMawVoidOoze",
        R: "KogMawLivingArtillery",
    },
    missing: "passif",
    passiveSpeed: (champion, rank) =>
        at(champion.spells.KogMawQ, "AttackSpeed", rank.Q),
    create(w) {
        const { b, target } = w;
        const { spells } = b.champion;
        const bile = spells.KogMawBioArcaneBarrage;
        const shred = at(spells.KogMawQ, "ShredAmount", b.rank.Q) / 100;
        let bileUntil = -1;
        let shredUntil = -1;
        let shots = 0;
        return {
            castTime: (key) =>
                key === "W" ? 0 : 0.25 + (w.options.castDelay ?? 0),
            cost: (key, base) =>
                base * (key === "R" ? Math.min(10, shots + 1) : 1),
            resist: () => (w.now() < shredUntil ? 1 - shred : 1),
            onHit() {
                if (w.now() >= bileUntil) return;
                const share =
                    (at(bile, "MaxHealthDamage", b.rank.W) +
                        at(bile, "APRatio", b.rank.W) * w.ap()) /
                    100;
                w.hit(MAGIC, share * target.hp, true);
            },
            cast(key, accuracy) {
                if (key === "W") {
                    bileUntil = w.now() + 8;
                    return;
                }
                const rank = b.rank[key];
                if (key === "R") {
                    const spell = spells.KogMawLivingArtillery;
                    shots++;
                    const missing = 1 - w.health() / target.hp;
                    const raw =
                        at(spell, "Damage", rank) +
                        at(spell, "APRatio", rank) * w.ap() +
                        0.75 * w.bonusAd();
                    w.hit(
                        MAGIC,
                        raw *
                            (missing > 0.6 ? 2 : 1 + 0.8333 * missing) *
                            accuracy,
                        true,
                    );
                    w.splash(MAGIC, raw * accuracy);
                } else {
                    const spell =
                        key === "Q" ? spells.KogMawQ : spells.KogMawVoidOoze;
                    const raw =
                        at(spell, "BaseDamage", rank) +
                        at(spell, "APRatio", rank) * w.ap();
                    w.hit(MAGIC, raw * accuracy, true);
                    if (key === "E") w.splash(MAGIC, raw * accuracy);
                    // Un tir manqué ne réduit rien : durée moyenne raccourcie.
                    if (key === "Q") shredUntil = w.now() + 4 * accuracy;
                }
                w.abilityHit(accuracy);
            },
        };
    },
};

/** Part de la distance de charge parcourue par l'ultime à courte portée. */
const JINX_R_CHARGE = 0.3;
const jinx: Definition = {
    order: "QWE",
    // F : lance-roquettes au lieu de la mitrailleuse.
    rotations: ["", "W", "WR", "F", "FW", "FWR"],
    spells: { W: "JinxW", R: "JinxR" },
    missing: "E, zone des roquettes, passif",
    lines: (champion, level, rank) => ({
        W: compile(champion.spells.JinxW, "TotalDamage", level, rank.W),
        floor: compile(champion.spells.JinxR, "DamageFloor", level, rank.R),
        max: compile(champion.spells.JinxR, "DamageMax", level, rank.R),
    }),
    create(w) {
        const { b, target } = w;
        const { JinxQ, JinxR } = b.champion.spells;
        const rockets = w.rotation.startsWith("F");
        const most = at(JinxQ, "MinigunAttackSpeedMax", b.rank.Q) / 100;
        let stacks = 0;
        let last = 0;
        // Un cumul tombe toutes les 2,5 s sans attaquer.
        const left = () =>
            Math.max(0, stacks - Math.floor((w.now() - last) / 2.5));
        return {
            castTime: (key) =>
                (key === "W"
                    ? Math.max(0.4, 0.6 - 0.08 * w.speedBonus())
                    : 0.6) + (w.options.castDelay ?? 0),
            speed: () => (rockets ? 0 : (most * left()) / 3),
            speedShare: () => (rockets ? 0.9 : 1),
            attack(damage) {
                if (rockets) w.splash(PHYSICAL, damage * 1.1);
                return damage * (rockets ? 1.1 : 1);
            },
            afterAttack() {
                stacks = Math.min(3, left() + 1);
                last = w.now();
            },
            wants: (key) => key !== "R" || w.health() < target.hp / 2,
            cast(key, accuracy) {
                if (key === "W")
                    w.hit(PHYSICAL, w.evaluate(b.lines.W) * accuracy, true);
                else {
                    const low = w.evaluate(b.lines.floor);
                    const high = w.evaluate(b.lines.max);
                    const missing =
                        (at(JinxR, "PercentDamage", b.rank.R) / 100) *
                        (target.hp - w.health());
                    w.hit(
                        PHYSICAL,
                        (low + (high - low) * JINX_R_CHARGE + missing) *
                            accuracy,
                        true,
                    );
                }
                w.abilityHit(accuracy);
            },
        };
    },
};

const xayah: Definition = {
    order: "EWQ",
    rotations: ["WE", "QE", "QWE", "RQWE"],
    spells: { Q: "XayahQ", W: "XayahW", E: "XayahE", R: "XayahR" },
    missing: "cibles traversées par les plumes",
    lines: (champion, level, rank) => ({
        Q: compile(champion.spells.XayahQ, "TotalDamage", level, rank.Q),
        R: compile(champion.spells.XayahR, "Damage", level, rank.R),
    }),
    create(w) {
        const { b } = w;
        const { XayahW, XayahE } = b.champion.spells;
        let empowered = 0;
        let stormUntil = -1;
        let feathers: number[] = [];
        const drop = (count: number) => {
            for (let i = 0; i < count; i++) feathers.push(w.now() + 6);
        };
        const alive = () => feathers.filter((end) => end > w.now()).length;
        return {
            castTime: (key) =>
                key === "Q"
                    ? Math.max(0.1, 0.25 - 0.07 * w.speedBonus()) +
                      (w.options.castDelay ?? 0)
                    : key === "R"
                      ? 1.5
                      : 0,
            speed: () =>
                w.now() < stormUntil
                    ? at(XayahW, "WAttackSpeedAmount", b.rank.W) / 100
                    : 0,
            attack: (damage) => damage * (w.now() < stormUntil ? 1.25 : 1),
            afterAttack() {
                if (!empowered) return;
                empowered--;
                drop(1);
            },
            wants: (key) => key !== "E" || alive() >= 3,
            cast(key, accuracy) {
                empowered = Math.min(5, empowered + 3);
                if (key === "W") {
                    stormUntil = w.now() + 4;
                    return;
                }
                if (key === "E") {
                    const each =
                        (at(XayahE, "BaseDamage", b.rank.E) +
                            0.4 * w.bonusAd()) *
                        (1 + 0.5 * w.crit * b.critDamage);
                    let total = 0;
                    const count = alive();
                    for (let i = 0; i < count; i++)
                        total += each * Math.max(0.1, 1 - 0.05 * i);
                    feathers = [];
                    w.hit(PHYSICAL, total * accuracy, true);
                } else {
                    const raw =
                        w.evaluate(b.lines[key]) *
                        (key === "Q" ? 2 : 1) *
                        accuracy;
                    w.hit(PHYSICAL, raw, true);
                    w.splash(PHYSICAL, raw);
                    drop(key === "Q" ? 2 : 5);
                }
                w.abilityHit(accuracy);
            },
        };
    },
};

const vayne: Definition = {
    order: "QWE",
    rotations: ["Q", "RQ", "QE", "RQE"],
    spells: { Q: "VayneTumble", E: "VayneCondemn", R: "VayneInquisition" },
    missing: "étourdissement contre un mur",
    lines: (champion, level, rank) => ({
        Q: compile(champion.spells.VayneTumble, "ADRatioBonus", level, rank.Q),
        E: compile(champion.spells.VayneCondemn, "TotalDamage", level, rank.E),
    }),
    create(w) {
        const { b, target } = w;
        const { VayneSilveredBolts, VayneInquisition } = b.champion.spells;
        const bolts = () =>
            Math.max(
                at(VayneSilveredBolts, "DamageFloor", b.rank.W),
                at(VayneSilveredBolts, "MaxHealthRatio", b.rank.W) * target.hp,
            );
        let marks = 0;
        let marked = 0;
        let hourUntil = -1;
        const tumbleTime = 0.25;
        let empoweredUntil = -1;
        const mark = () => {
            if (w.now() - marked > 3.5) marks = 0;
            marked = w.now();
            if (!b.rank.W || ++marks < 3) return;
            marks = 0;
            w.hit(TRUE, bolts(), true);
        };
        return {
            castTime: (key) =>
                key === "R" ? 0.4 : key === "Q" ? tumbleTime : 0.25,
            bonusAd: () =>
                w.now() < hourUntil
                    ? at(VayneInquisition, "BonusAttackDamage", b.rank.R)
                    : 0,
            recharge: (key) =>
                key === "Q" && w.now() < hourUntil
                    ? 1 -
                      at(VayneInquisition, "TumbleCDReduction", b.rank.R) / 100
                    : 1,
            resets: (key) => key === "Q",
            swap: () => (marks = 0),
            onHit: mark,
            attack(damage) {
                if (w.now() <= empoweredUntil) {
                    // The simulator fires at the end of the windup, without
                    // projectile travel. Start the cooldown here, not on dash.
                    w.ready.Q -= empoweredUntil - w.now();
                    empoweredUntil = -1;
                    w.hit(PHYSICAL, w.evaluate(b.lines.Q), true);
                }
                return damage;
            },
            cast(key) {
                if (key === "Q") {
                    const duration = at(
                        b.champion.spells.VayneTumble,
                        "Duration",
                        b.rank.Q,
                    );
                    empoweredUntil = w.now() + duration;
                    // If the shot is lost, the cooldown starts on expiry.
                    w.ready.Q += tumbleTime + duration;
                } else if (key === "R")
                    hourUntil =
                        w.now() +
                        at(VayneInquisition, "BaseDuration", b.rank.R);
                else {
                    w.hit(PHYSICAL, w.evaluate(b.lines.E), true);
                    mark();
                    w.abilityHit(1);
                }
            },
        };
    },
};

const ezreal: Definition = {
    order: "QEW",
    rotations: ["Q", "WQ", "WQR"],
    spells: { Q: "EzrealQ", W: "EzrealW", R: "EzrealR" },
    missing: "E, gardé pour se déplacer",
    lines: (champion, level, rank) => ({
        Q: compile(champion.spells.EzrealQ, "Damage", level, rank.Q),
        W: compile(champion.spells.EzrealW, "Damage", level, rank.W),
        R: compile(champion.spells.EzrealR, "Damage", level, rank.R),
    }),
    create(w) {
        const { b, ready } = w;
        let stacks = 0;
        let last = 0;
        let orb = 0;
        const detonate = (share: number) => {
            if (!orb) return;
            w.hit(MAGIC, w.evaluate(b.lines.W) * orb * share, true);
            orb *= 1 - share;
            if (orb < 0.01) orb = 0;
        };
        return {
            castTime: (key) =>
                (key === "R" ? 1 : 0.25) + (w.options.castDelay ?? 0),
            speed: () => (w.now() - last > 6 ? 0 : 0.1 * stacks),
            swap: () => (orb = 0),
            attack(damage) {
                detonate(1);
                return damage;
            },
            cast(key, accuracy) {
                if (w.now() - last > 6) stacks = 0;
                stacks = Math.min(5, stacks + accuracy);
                last = w.now();
                if (key === "W") {
                    orb = accuracy;
                    return;
                }
                if (!accuracy) return;
                const raw = w.evaluate(b.lines[key]) * accuracy;
                w.hit(key === "Q" ? PHYSICAL : MAGIC, raw, true);
                if (key === "R") w.splash(MAGIC, raw);
                if (key === "Q") {
                    w.scaled(accuracy, () => {
                        w.onHit();
                        w.spellblade();
                    });
                    // Le Q compte comme une attaque pour Kraken, Guinsoo, Yun Tal.
                    w.proc(accuracy);
                    for (const k of ["Q", "W", "E", "R"])
                        ready[k] -= 1.5 * accuracy;
                }
                detonate(accuracy);
                w.abilityHit(accuracy);
            },
        };
    },
};

const tristana: Definition = {
    order: "EQW",
    rotations: ["Q", "QE", "EQ"],
    spells: { Q: "RapidFire", E: "ExplosiveCharge" },
    missing:
        "W et R réservés au déplacement, explosions passives sur les sbires",
    create(w) {
        const { b } = w;
        let rapidUntil = -1;
        let fuse = Infinity;
        let stacks = 0;
        const detonate = () => {
            if (fuse === Infinity) return;
            fuse = Infinity;
            const base = 35 + 25 * b.rank.E + 0.8 * (w.bonusAd() + w.ap());
            const damage =
                base * (1 + 0.25 * stacks) * (1 + 0.4 * w.crit * b.critDamage);
            w.hit(PHYSICAL, damage, true);
            w.splash(PHYSICAL, damage);
            w.abilityHit(1);
        };
        return {
            castTime: (key) =>
                key === "E" ? b.champion.windup / w.attackSpeed() : 0,
            speed: () => (w.now() < rapidUntil ? 0.2 * (1 + b.rank.Q) : 0),
            cast(key) {
                if (key === "Q") rapidUntil = w.now() + 7;
                else {
                    stacks = 0;
                    fuse = w.now() + 4;
                }
            },
            onHit() {
                if (fuse !== Infinity && ++stacks === 4) detonate();
            },
            pending: () => fuse,
            resolve: detonate,
            swap: () => {
                fuse = Infinity;
            },
        };
    },
};

const sivir: Definition = {
    order: "QWE",
    rotations: ["W", "WQ", "RWQ", "RQW"],
    spells: { Q: "BoomerangBlade", W: "Ricochet", R: "OnTheHunt" },
    missing: "bouclier, vitesse de déplacement et géométrie exacte des rebonds",
    create(w) {
        const { b, ready } = w;
        let bounceUntil = -1;
        let huntUntil = -1;
        let back = Infinity;
        let blade = 0;
        let fired = false;
        const pass = (accuracy: number) => {
            w.hit(PHYSICAL, blade * accuracy, true);
            w.splash(PHYSICAL, blade * accuracy);
            w.abilityHit(accuracy);
        };
        return {
            castTime: (key) =>
                key === "Q" ? Math.max(0.198, 0.25 - 0.15 * w.speedBonus()) : 0,
            speed: () => (w.now() < bounceUntil ? 0.15 + 0.05 * b.rank.W : 0),
            // Le premier tir précède la relance d'attaque du W.
            wants: (key) => key !== "W" || (fired && w.now() >= bounceUntil),
            resets: (key) => key === "W",
            cast(key, accuracy) {
                if (key === "W") bounceUntil = w.now() + 4;
                else if (key === "R") huntUntil = w.now() + 6 + 2 * b.rank.R;
                else {
                    blade =
                        (35 +
                            25 * b.rank.Q +
                            0.7 * w.bonusAd() +
                            0.8 * w.ap()) *
                        (1 + 0.4 * w.crit * b.critDamage);
                    pass(accuracy);
                    back = w.now() + 0.8;
                }
            },
            pending: () => back,
            resolve() {
                back = Infinity;
                const roll = w.options.random;
                pass(roll ? Number(roll() < w.c.accuracy) : w.c.accuracy);
            },
            attack(damage) {
                if (w.now() < bounceUntil)
                    w.splash(PHYSICAL, damage * (0.375 + 0.025 * b.rank.W));
                return damage;
            },
            afterAttack() {
                fired = true;
                if (w.now() < huntUntil) {
                    ready.Q -= 0.5;
                    ready.W -= 0.5;
                }
            },
            swap() {
                back = Infinity;
                if (w.now() < huntUntil) huntUntil = w.now() + 6 + 2 * b.rank.R;
            },
        };
    },
};

export const KITS: Record<string, Definition> = {
    tristana,
    sivir,
    kaisa,
    kogmaw,
    jinx,
    xayah,
    vayne,
    ezreal,
};
