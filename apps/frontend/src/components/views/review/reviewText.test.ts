/// <reference types="bun" />
import { describe, expect, it } from "bun:test";
import { ReviewFlag } from "@draftgap/core/src/review/game-review";
import { momentsOf } from "./reviewText";

const flag = (f: Partial<ReviewFlag> & Pick<ReviewFlag, "at" | "kind">) =>
    ({ severity: 1, ...f }) as ReviewFlag;

describe("review signals in the moment list", () => {
    it("says your jungler's level against theirs at an objective", () => {
        const [m] = momentsOf([
            flag({
                at: 510,
                kind: "objective-level-gap",
                lost: "DRAGON",
                levels: [5, 6],
            }),
        ]);
        expect(m.text).toBe(
            "Le drake se joue avec votre jungler niveau 5 contre 6 pour le leur.",
        );
        expect(m.severity).toBe(1);
    });

    it("says how long your jungler stayed away", () => {
        const [m] = momentsOf([
            flag({ at: 1560, kind: "jungle-away", amount: 3 }),
        ]);
        expect(m.text).toBe(
            "Votre jungler est à plus de 3 000 unités de l'équipe, 3 min d'affilée.",
        );
    });

    it("tells a death alone after the death, not twice", () => {
        const [m] = momentsOf([
            flag({ at: 1205, kind: "untraded-death", severity: 3, mine: true }),
            flag({ at: 1205, kind: "death-alone", mine: true }),
        ]);
        expect(m.text).toBe(
            "Tu meurs sans échange, puis aucun allié à moins de 2 000 unités.",
        );
        expect(m.severity).toBe(3);
    });

    it("tells your duo's death alone on its own", () => {
        const [m] = momentsOf([
            flag({ at: 900, kind: "death-alone", mine: false }),
        ]);
        expect(m.text).toBe(
            "Ton duo meurt sans allié à moins de 2 000 unités.",
        );
    });
});
