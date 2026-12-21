export const EloBracket = ["emerald_plus", "master_plus"] as const;
export type EloBracket = (typeof EloBracket)[number];

export const displayNameByEloBracket: Record<EloBracket, string> = {
    emerald_plus: "Emerald+",
    master_plus: "Master+",
};

export const DEFAULT_ELO_BRACKET: EloBracket = "emerald_plus";

export const isEloBracket = (value: unknown): value is EloBracket =>
    EloBracket.includes(value as EloBracket);
