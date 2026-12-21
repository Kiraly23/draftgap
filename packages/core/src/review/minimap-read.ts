/**
 * Reads the game's minimap, as cut from a recording: where the champion
 * icons are, and whose team they are on, from the coloured ring around each
 * one (red for the enemies, blue for your team). The champion itself is not
 * told apart: a skin changes its picture, not its ring.
 */

/** Side of the pictures read, in pixels: what the app cuts them to. */
export const MINIMAP_PIXELS = 270;

export type MinimapIcon = {
    team: "ally" | "enemy";
    /** Centre, from 0 to 1 across the minimap, left to right and top down. */
    x: number;
    y: number;
};

// The ring of an icon at this size: an annulus about 10 to 12 pixels out,
// around a picture that is no colour of a ring
const RING_INNER = 9.5;
const RING_OUTER = 12;
const PICTURE = 6.5;
const REACH = Math.ceil(RING_OUTER);
/** Share of the ring that must be its colour; enemies are found more easily. */
const RING_SHARE = { enemy: 0.22, ally: 0.33 };
/** Share of the picture inside that may be the ring's colour. */
const PICTURE_SHARE = 0.15;
/** Icons are never closer than this, in pixels. */
const APART = 15;

const isRed = (r: number, g: number, b: number) =>
    r > 165 && g < 105 && b < 105;
const isBlue = (r: number, g: number, b: number) =>
    b > 170 && r < 140 && g > 110;

const offsets = (from: number, to: number) => {
    const out: [number, number][] = [];
    for (let dy = -REACH; dy <= REACH; dy++) {
        for (let dx = -REACH; dx <= REACH; dx++) {
            const d = Math.hypot(dx, dy);
            if (d >= from && d <= to) out.push([dx, dy]);
        }
    }
    return out;
};
const RING = offsets(RING_INNER, RING_OUTER);
/** Eighths of the circle each point of the ring is in. */
const OCTANT = RING.map(([dx, dy]) =>
    Math.min(
        7,
        Math.floor(((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI)) * 8),
    ),
);
const PER_OCTANT = Array.from(
    { length: 8 },
    (_, o) => OCTANT.filter((k) => k === o).length,
);
/**
 * Eighths of the ring that must each be a quarter its colour or more: a ring
 * goes round, a red shape beside a point covers only one side of it. Half
 * the ring is enough, for an icon half hidden under another.
 */
const ROUND_OCTANTS = 4;
const INSIDE = offsets(0, PICTURE);

/** The champion icons in a minimap picture: RGB, `size` pixels a side. */
export function readMinimap(
    rgb: Uint8Array,
    size = MINIMAP_PIXELS,
): MinimapIcon[] {
    const icons: MinimapIcon[] = [];
    for (const team of ["enemy", "ally"] as const) {
        const test = team === "enemy" ? isRed : isBlue;
        // The mask with a margin all round, so no point needs a bounds check
        const wide = size + 2 * REACH;
        const mask = new Uint8Array(wide * wide);
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const i = (y * size + x) * 3;
                if (test(rgb[i], rgb[i + 1], rgb[i + 2])) {
                    mask[(y + REACH) * wide + x + REACH] = 1;
                }
            }
        }
        const ring = RING.map(([dx, dy]) => dy * wide + dx);
        const inside = INSIDE.map(([dx, dy]) => dy * wide + dx);
        const ringNeeded = RING_SHARE[team] * ring.length;
        const insideAllowed = PICTURE_SHARE * inside.length;
        const found: { x: number; y: number; score: number }[] = [];
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const c = (y + REACH) * wide + x + REACH;
                let onRing = 0;
                for (let k = 0; k < ring.length; k++)
                    onRing += mask[c + ring[k]];
                if (onRing <= ringNeeded) continue;
                let within = 0;
                for (let k = 0; k < inside.length; k++) {
                    within += mask[c + inside[k]];
                }
                if (within >= insideAllowed) continue;
                const perOctant = [0, 0, 0, 0, 0, 0, 0, 0];
                for (let k = 0; k < ring.length; k++) {
                    perOctant[OCTANT[k]] += mask[c + ring[k]];
                }
                let round = 0;
                for (let o = 0; o < 8; o++) {
                    if (perOctant[o] >= PER_OCTANT[o] / 4) round++;
                }
                if (round < ROUND_OCTANTS) continue;
                found.push({
                    x,
                    y,
                    score: onRing / ring.length - within / inside.length,
                });
            }
        }
        // The best centre of each icon, the others around it dropped
        found.sort((a, b) => b.score - a.score);
        const kept: typeof found = [];
        for (const f of found) {
            if (kept.every((k) => Math.hypot(k.x - f.x, k.y - f.y) > APART)) {
                kept.push(f);
            }
        }
        for (const k of kept) {
            icons.push({ team, x: (k.x + 0.5) / size, y: (k.y + 0.5) / size });
        }
    }
    return icons;
}

/**
 * Where a point of the map (its own units, blue's base at the bottom left)
 * is on the minimap picture, from 0 to 1. Measured on the game's minimap at
 * 1440p from the two nexuses.
 */
export function onMinimap(x: number, y: number) {
    return { x: 0.0424 + 6.22e-5 * x, y: 0.9607 - 6.22e-5 * y };
}

/** How close an enemy must be, on the minimap, to count as near: ~2500 units. */
export const NEAR = 0.155;

/** The enemies seen near a point of the map in a minimap picture. */
export function enemiesNear(icons: MinimapIcon[], x: number, y: number) {
    const spot = onMinimap(x, y);
    return icons.filter(
        (i) =>
            i.team === "enemy" &&
            Math.hypot(i.x - spot.x, i.y - spot.y) <= NEAR,
    ).length;
}

/**
 * What the minimap showed before a death, from the enemies seen near it at
 * a few moments, oldest first:
 * - "seen": some were there just before, the danger could be seen;
 * - "lost": seen earlier, then gone into the fog;
 * - "fog": none seen at all, they came out of the fog.
 * Undefined when no picture could be read.
 */
export function sightBefore(counts: (number | undefined)[]) {
    const read = counts.filter((c): c is number => c !== undefined);
    if (!read.length) return undefined;
    const last = counts[counts.length - 1];
    if (last !== undefined && last > 0) return "seen" as const;
    return read.some((c) => c > 0) ? ("lost" as const) : ("fog" as const);
}
