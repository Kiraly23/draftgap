import { expect, test } from "bun:test";
import { loadPatch } from "./data";
import { withMarksmen } from "./marksmen";
import { CONDITIONS } from "./scenarios";
import { prepare, simulate } from "./simulate";

const patch = withMarksmen(await loadPatch("16.24"));
// Pas d'objet, 1 tir par seconde et 0,1 s de préparation. La cible reste
// au-dessus de 40 % des PV pendant les tests, sans bonus de fin de combat.
const dummy = { name: "test", hp: 10000, bonusHp: 0, armor: 0, mr: 0 };
function controlled(champion: string) {
    const build = prepare({
        patch,
        champion,
        level: 13,
        items: [],
        boots: "",
        runes: { keystone: "tempo", slot: "fin" },
    });
    return {
        ...build,
        bonusAs: 0,
        champion: {
            ...build.champion,
            windup: 0.1,
            attackSpeed: 1,
            attackSpeedRatio: 0,
        },
    };
}

test("Tristana fait exploser E au quatrième tir, une seule fois", () => {
    const b = controlled("tristana");
    const ad = b.baseAd + b.bonusAd;
    const shot = (length: number) =>
        simulate(b, dummy, CONDITIONS[0], "E", { length });
    expect(shot(3.19).split[0]).toBeCloseTo(3 * ad, 5);
    expect(shot(3.21).split[0]).toBeCloseTo(
        4 * ad + 2 * (160 + 0.8 * b.bonusAd),
        5,
    );
    expect(shot(4.15).split[0]).toBeCloseTo(shot(3.21).split[0], 5);
});

test("une charge incomplète explose après quatre secondes même en déplacement", () => {
    const b = controlled("tristana");
    const ad = b.baseAd + b.bonusAd;
    const shot = (length: number) =>
        simulate(b, dummy, { ...CONDITIONS[0], uptime: 0.1 }, "E", { length });
    expect(shot(4.09).split[0]).toBeCloseTo(ad, 5);
    expect(shot(4.11).split[0]).toBeCloseTo(
        ad + 1.25 * (160 + 0.8 * b.bonusAd),
        5,
    );
});

test("la charge de Tristana ne suit pas le prochain ennemi", () => {
    const b = controlled("tristana");
    const result = simulate(b, { ...dummy, hp: 1 }, CONDITIONS[0], "E", {
        length: 4.15,
        next: [dummy],
    });
    expect(result.split[0]).toBeCloseTo(
        1 + (result.attacks - 1) * (b.baseAd + b.bonusAd),
        5,
    );
});

test("Sivir, le retour du Q est différé et disparaît si la cible tombe", () => {
    const b = controlled("sivir");
    const hit = 160 + 0.7 * b.bonusAd;
    const shot = (length: number) =>
        simulate(b, dummy, CONDITIONS[0], "Q", { length });
    expect(shot(0.26).damage[2]).toBeCloseTo(hit, 5);
    expect(shot(1.06).damage[2] - shot(1.04).damage[2]).toBeCloseTo(hit, 5);
    const swap = simulate(b, { ...dummy, hp: 1 }, CONDITIONS[0], "Q", {
        length: 1.2,
        next: [dummy],
    });
    expect(swap.split[0]).toBeCloseTo(
        1 + swap.attacks * (b.baseAd + b.bonusAd),
        5,
    );
});

test("Sivir relance l’attaque avec W, sans rebond sur une cible isolée", () => {
    const b = controlled("sivir");
    const run = (clumped: boolean) =>
        simulate(b, dummy, CONDITIONS[0], "W", {
            length: 0.4,
            next: [dummy, dummy],
            clumped,
        });
    expect(run(false).attacks).toBe(2);
    expect(run(false).area).toBe(0);
    expect(run(true).area).toBeCloseTo(b.baseAd + b.bonusAd, 5);
});

test("préparer Guinsoo change le premier cycle uniquement si elle est équipée", () => {
    const foe = { ...dummy, hp: 5000 };
    const shoot = (items: string[], stackedRageblade: boolean) =>
        simulate(
            prepare({
                patch,
                champion: "vayne",
                level: 13,
                items,
                boots: "3006",
                runes: { keystone: "tempo", slot: "fin" },
            }),
            foe,
            CONDITIONS[0],
            "",
            { length: 2, stackedRageblade },
        );
    expect(shoot([], true)).toEqual(shoot([], false));
    expect(shoot(["3124"], true).damage[2]).toBeGreaterThan(
        shoot(["3124"], false).damage[2],
    );
});
