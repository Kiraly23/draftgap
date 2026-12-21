import {
    DeathRead,
    GameReview,
    MapPlace,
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

/** One piece of why a moment is worth seeing again, short. */
function flagPiece(f: ReviewFlag, afterYourDeath: boolean) {
    switch (f.kind) {
        case "untraded-death":
            return "tu meurs sans échange";
        case "duo-death":
            return "ton duo et toi mourez ensemble";
        case "lost-objective":
            if (!f.mine) {
                return `${thingName(f.lost)} tombe après des morts de l'équipe`;
            }
            return afterYourDeath
                ? `${thingName(f.lost)} tombe dans la minute`
                : `tu meurs, puis ${thingName(f.lost)} tombe dans la minute`;
        case "lost-fight":
            return `combat perdu de ${f.amount} kills`;
        case "gold-swing":
            return `l'équipe perd ${(f.amount ?? 0).toLocaleString("fr-FR")} or en une minute`;
        case "objective-level-gap": {
            const [ours, theirs] = f.levels ?? [0, 0];
            return `${thingName(f.lost)} se joue avec ${f.mine ? "toi" : "votre jungler"} niveau ${ours} contre ${theirs} pour le leur`;
        }
        case "jungle-away": {
            const minutes = `${f.amount ?? 0} min d'affilée`;
            return f.mine
                ? `tu es à plus de 3 000 unités de ton équipe, ${minutes}`
                : `votre jungler est à plus de 3 000 unités de l'équipe, ${minutes}`;
        }
        case "death-alone":
            if (afterYourDeath) return "aucun allié à moins de 2 000 unités";
            return f.mine
                ? "tu meurs sans allié à moins de 2 000 unités"
                : "ton duo meurt sans allié à moins de 2 000 unités";
    }
}

/** Reasons this close together are told as one moment. */
const SAME_PLAY_SECONDS = 10;

/** The order a moment's reasons are told in: what happened, then its cost. */
const ORDER: Record<ReviewFlag["kind"], number> = {
    "lost-fight": 0,
    "duo-death": 1,
    "untraded-death": 2,
    "death-alone": 3,
    "lost-objective": 4,
    "gold-swing": 5,
    "objective-level-gap": 6,
    "jungle-away": 7,
};

export type ReviewMoment = {
    at: number;
    /** The last reason's time: a moment spans a few seconds. */
    end: number;
    severity: number;
    text: string;
};

/**
 * The flags gathered by moment: a death that was not traded and the
 * dragon lost after it are one thing to see again, said in one line.
 */
export function momentsOf(flags: ReviewFlag[]): ReviewMoment[] {
    // Reasons a few seconds apart are the same play
    const groups: ReviewFlag[][] = [];
    for (const f of [...flags].sort((a, b) => a.at - b.at)) {
        const last = groups[groups.length - 1];
        if (last && f.at - last[0].at <= SAME_PLAY_SECONDS) last.push(f);
        else groups.push([f]);
    }
    return groups
        .map((group) => {
            const at = group[0].at;
            const together = group.some((f) => f.kind === "duo-death");
            const untraded = group.some((f) => f.kind === "untraded-death");
            const ordered = group
                // Dying together says you died: once is enough
                .filter((f) => !(together && f.kind === "untraded-death"))
                // One reason of each kind is enough too
                .filter(
                    (f, i, all) =>
                        all.findIndex((g) => g.kind === f.kind) === i,
                )
                .sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
            const died = together || untraded;
            const pieces = ordered.map((f) => flagPiece(f, died));
            // A lost fight is the frame: what happened in it comes after
            let text =
                ordered[0]?.kind === "lost-fight" && pieces.length > 1
                    ? `${pieces[0]} : ${pieces.slice(1).join(", puis ")}`
                    : pieces.join(", puis ");
            if (together && untraded) {
                text = text.replace(
                    "mourez ensemble",
                    "mourez ensemble, sans échange",
                );
            }
            return {
                at,
                end: group[group.length - 1].at,
                severity: Math.max(...group.map((f) => f.severity)),
                text: text.charAt(0).toUpperCase() + text.slice(1) + ".",
            };
        })
        .sort((a, b) => b.severity - a.severity || a.at - b.at);
}

/** Where on the map, as you would say it. */
export function placeText(
    place: MapPlace,
    ownLane: boolean,
    who: "me" | "partner",
) {
    if (ownLane) return who === "me" ? "dans ta lane" : "dans sa lane";
    switch (place.area) {
        case "top":
            return "en lane top";
        case "mid":
            return "au mid";
        case "bot":
            return "en lane bot";
        case "river":
            return "dans la rivière";
        case "jungle":
            return place.side === "ours"
                ? "dans votre jungle"
                : "dans la jungle adverse";
        case "base":
            return place.side === "ours" ? "dans votre base" : "dans leur base";
    }
}

export type DeathText = {
    /** What happened, in a few words. */
    title: string;
    /** The circumstances, each a short piece. */
    details: string[];
};

/** A death read as a sentence: how it happened, and what it cost. */
export function deathText(
    d: DeathRead,
    review: GameReview,
    name: (key: string) => string,
): DeathText {
    const champion = (id?: number) => {
        const p = review.players.find((q) => q.id === id);
        return p ? name(p.championKey) : "";
    };
    const n = d.enemies.length;
    const who = d.enemies.map(champion).join(" + ");
    const title = d.gank
        ? `Gank à ${n} contre 1 (${who})`
        : n >= 2
          ? `${n} contre 1 (${who})`
          : n === 1
            ? `Duel perdu contre ${who}`
            : "Mort sous une tour ou des sbires";

    const details: string[] = [];
    if (d.place) details.push(placeText(d.place, d.inOwnLane, d.who));
    const other = d.who === "me" ? "ton duo" : "tu";
    if (d.duo?.state === "with") {
        details.push(d.who === "me" ? "ton duo était là" : "tu étais là");
    } else if (d.duo?.state === "dead") {
        details.push(
            d.who === "me" ? "ton duo venait de mourir" : "tu venais de mourir",
        );
    } else if (d.duo?.state === "far") {
        const where = placeText(d.duo.place, false, d.who);
        details.push(
            other === "tu" ? `tu étais ${where}` : `ton duo était ${where}`,
        );
    }
    const opponent = champion(d.opponentId);
    if (d.levelDiff) {
        const levels = Math.abs(d.levelDiff);
        details.push(
            `${levels} niveau${levels > 1 ? "x" : ""} ${d.levelDiff < 0 ? "de retard" : "d'avance"}${opponent ? ` sur ${opponent}` : ""}`,
        );
    }
    if (d.goldDiff !== undefined && Math.abs(d.goldDiff) >= 500) {
        details.push(
            `${d.goldDiff > 0 ? "+" : "−"}${Math.abs(d.goldDiff).toLocaleString("fr-FR")} or${opponent ? ` sur ${opponent}` : ""}`,
        );
    }
    details.push(d.traded ? "échangé" : "aucun kill en retour");
    if (d.cost) {
        details.push(
            `${thingName(d.cost.thing)} tombe ${d.cost.after} s après`,
        );
    }
    return { title, details };
}
