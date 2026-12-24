import { asRecord } from "./storage";

/** What you ask of the recommended pool of a role. */
export type RoleWishes = { size: number; keep: string[]; exclude: string[] };
export type Wishes = Record<string, RoleWishes>;

export const WISH_SIZES = [3, 4, 5];
export const NO_WISHES: RoleWishes = { size: 3, keep: [], exclude: [] };

export const parseWishes = (value: unknown): Wishes =>
    Object.fromEntries(
        Object.entries(asRecord<Partial<RoleWishes>>(value)).map(
            ([role, { size, keep, exclude }]) => [
                role,
                {
                    size: WISH_SIZES.includes(size!) ? size! : NO_WISHES.size,
                    keep: Array.isArray(keep) ? keep : [],
                    exclude: Array.isArray(exclude) ? exclude : [],
                },
            ],
        ),
    );
