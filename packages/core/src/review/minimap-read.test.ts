import { describe, expect, it } from "bun:test";
import {
    MINIMAP_PIXELS,
    enemiesNear,
    onMinimap,
    readMinimap,
    sightBefore,
} from "./minimap-read";

const SIZE = MINIMAP_PIXELS;
type Rgb = [number, number, number];
const RED: Rgb = [220, 50, 50];
const BLUE: Rgb = [80, 160, 220];
const GROUND: Rgb = [60, 70, 55];
const FACE: Rgb = [180, 140, 120];

/** A minimap of plain ground, with icons drawn on it. */
function picture(
    icons: { x: number; y: number; ring: Rgb; face?: Rgb }[],
    shapes: { x: number; y: number; r: number; fill: Rgb }[] = [],
) {
    const rgb = new Uint8Array(SIZE * SIZE * 3);
    for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
            let c = GROUND;
            for (const s of shapes) {
                if (Math.hypot(x - s.x, y - s.y) <= s.r) c = s.fill;
            }
            for (const i of icons) {
                const d = Math.hypot(x - i.x, y - i.y);
                if (d <= 9.5) c = i.face ?? FACE;
                else if (d <= 11.5) c = i.ring;
            }
            rgb.set(c, (y * SIZE + x) * 3);
        }
    }
    return rgb;
}

describe("readMinimap", () => {
    it("finds icons and tells the teams by their ring", () => {
        const icons = readMinimap(
            picture([
                { x: 40, y: 60, ring: RED },
                { x: 200, y: 150, ring: BLUE },
            ]),
        );
        expect(icons).toHaveLength(2);
        const enemy = icons.find((i) => i.team === "enemy")!;
        const ally = icons.find((i) => i.team === "ally")!;
        expect(Math.abs(enemy.x * SIZE - 40)).toBeLessThanOrEqual(1.5);
        expect(Math.abs(enemy.y * SIZE - 60)).toBeLessThanOrEqual(1.5);
        expect(Math.abs(ally.x * SIZE - 200)).toBeLessThanOrEqual(1.5);
    });

    it("finds nothing on bare ground", () => {
        expect(readMinimap(picture([]))).toEqual([]);
    });

    it("takes no filled red shape for an icon: towers are not champions", () => {
        const icons = readMinimap(
            picture([], [{ x: 100, y: 100, r: 9, fill: RED }]),
        );
        expect(icons).toEqual([]);
    });

    it("takes no big red disc for an icon either", () => {
        const icons = readMinimap(
            picture([], [{ x: 100, y: 100, r: 13, fill: RED }]),
        );
        expect(icons).toEqual([]);
    });

    it("finds a ring partly hidden under another icon", () => {
        const icons = readMinimap(
            picture([
                { x: 100, y: 100, ring: RED },
                { x: 114, y: 100, ring: BLUE },
            ]),
        );
        expect(icons.some((i) => i.team === "enemy")).toBe(true);
    });
});

describe("onMinimap", () => {
    it("puts blue's base at the bottom left and red's at the top right", () => {
        const blue = onMinimap(1550, 1600);
        const red = onMinimap(13300, 13300);
        expect(blue.x).toBeLessThan(0.2);
        expect(blue.y).toBeGreaterThan(0.8);
        expect(red.x).toBeGreaterThan(0.8);
        expect(red.y).toBeLessThan(0.2);
    });
});

describe("enemiesNear", () => {
    it("counts only enemies, and only near the point", () => {
        const spot = onMinimap(7400, 7400);
        const icons = [
            { team: "enemy" as const, x: spot.x + 0.05, y: spot.y },
            { team: "enemy" as const, x: spot.x + 0.3, y: spot.y },
            { team: "ally" as const, x: spot.x, y: spot.y },
        ];
        expect(enemiesNear(icons, 7400, 7400)).toBe(1);
    });
});

describe("sightBefore", () => {
    it("says the danger was seen when enemies were near just before", () => {
        expect(sightBefore([0, 0, 2])).toBe("seen");
    });
    it("says they went into the fog when seen only earlier", () => {
        expect(sightBefore([1, 0, 0])).toBe("lost");
    });
    it("says they came out of the fog when never seen", () => {
        expect(sightBefore([0, 0, 0])).toBe("fog");
    });
    it("reads around pictures that could not be read", () => {
        expect(sightBefore([undefined, 0, undefined])).toBe("fog");
        expect(sightBefore([undefined, undefined])).toBeUndefined();
    });
});
