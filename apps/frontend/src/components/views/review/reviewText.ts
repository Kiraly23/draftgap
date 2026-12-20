import {
    GameReview,
    ReviewEvent,
    ReviewFlag,
} from "@draftgap/core/src/review/game-review";

const MONSTER: Record<string, string> = {
    DRAGON: "le drake",
    ELDER_DRAGON: "le drake ancestral",
    HORDE: "les larves",
    RIFTHERALD: "le Héraut",
    BARON_NASHOR: "le Nashor",
    ATAKHAN: "Atakhan",
};

const BUILDING: Record<string, string> = {
    TOWER_BUILDING: "une tour",
    INHIBITOR_BUILDING: "un inhibiteur",
};

export const thingName = (thing?: string) =>
    (thing && (MONSTER[thing] ?? BUILDING[thing])) ?? "un objectif";

/** What a mark of the timeline was, in a short sentence. */
export function eventText(
    e: ReviewEvent,
    review: GameReview,
    name: (key: string) => string,
) {
    const champion = (id?: number) => {
        const p = review.players.find((q) => q.id === id);
        return p ? name(p.championKey) : "une exécution";
    };
    if (e.kind === "kill") {
        return `${champion(e.killerId)} tue ${champion(e.victimId)}`;
    }
    const side = e.ours ? "Ton équipe prend" : "Ils prennent";
    if (e.kind === "objective") return `${side} ${thingName(e.monster)}`;
    return e.ours
        ? `Ton équipe détruit ${thingName(e.building)}`
        : `Ils détruisent ${thingName(e.building)}`;
}

/** Why a moment is worth seeing again. */
export function flagText(f: ReviewFlag) {
    switch (f.kind) {
        case "untraded-death":
            return "Tu meurs sans échange : aucun kill de ton équipe dans les 15 s.";
        case "lost-objective":
            return f.mine
                ? `Ta mort, puis ${thingName(f.lost)} perdu dans la minute.`
                : `Des morts de ton équipe, puis ${thingName(f.lost)} perdu dans la minute.`;
        case "lost-fight":
            return `Combat perdu de ${f.amount} kills, avec toi dedans.`;
        case "gold-swing":
            return `L'équipe perd ${(f.amount ?? 0).toLocaleString("fr-FR")} or en une minute.`;
    }
}
