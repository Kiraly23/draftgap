import { Tier } from "@draftgap/core/src/duo/duo";

/** Each tier in the colour of its emblem, for ranks and their bars. */
export const TIER_COLORS: Record<Tier, string> = {
    IRON: "#7d726d",
    BRONZE: "#b0775d",
    SILVER: "#9fb0bc",
    GOLD: "#e0b04f",
    PLATINUM: "#4fb5ad",
    EMERALD: "#2fbf7a",
    DIAMOND: "#7b9cf0",
    MASTER: "#c06be6",
    GRANDMASTER: "#ec5a5f",
    CHALLENGER: "#f6d27a",
};

export const ME_COLOR = "#d6b598";
export const PARTNER_COLOR = "#60a5fa";
/** The same colours as rings, written out for Tailwind to find them. */
export const ME_RING = "ring-[#d6b598]";
export const PARTNER_RING = "ring-[#60a5fa]";

export const percent = (share: number, digits = 0) =>
    `${(share * 100).toLocaleString("fr-FR", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    })} %`;

/** A CSS length: always with a dot. */
export const width = (share: number) =>
    `${(Math.max(0, Math.min(1, share)) * 100).toFixed(2)}%`;

export const count = (n: number) => n.toLocaleString("fr-FR");

export const signedPoints = (delta: number) =>
    `${delta >= 0 ? "+" : "−"}${Math.abs(delta * 100).toLocaleString("fr-FR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
    })} pt`;

/** LP with its sign, to a tenth: "+3,1", "−0,4". */
export const signedLp = (lp: number) =>
    `${lp >= 0 ? "+" : "−"}${Math.abs(lp).toLocaleString("fr-FR", {
        maximumFractionDigits: 1,
    })}`;

export function formatClock(time: number) {
    return new Date(time).toLocaleTimeString("fr-FR", {
        hour: "2-digit",
        minute: "2-digit",
    });
}

export function formatWeek(start: number) {
    const end = start + 6 * 24 * 60 * 60 * 1000;
    const day = (t: number) =>
        new Date(t).toLocaleDateString("fr-FR", {
            day: "numeric",
            month: "short",
        });
    return `${day(start)} – ${day(end)}`;
}

/** A date input's value, in local time. */
export function toDateInput(time: number) {
    const d = new Date(time);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local midnight of a date input's value: `new Date("2026-12-01")` is UTC. */
export function fromDateInput(value: string) {
    const [y, m, d] = value.split("-").map(Number);
    if (!y || !m || !d) return undefined;
    return new Date(y, m - 1, d).getTime();
}
