import {
    Style,
    TeamRead,
    WinPlan,
} from "@draftgap/core/src/draft/win-conditions";

export type Condition = { title: string; detail: string };

type Name = (key: string) => string;

/** Each column of the plan stays readable at a glance. */
export const MAX_CONDITIONS = 3;

/**
 * The measured tempo goes right after the strongest identity: it is the one
 * line read from the dataset, so it must not be the one cut.
 */
function ranked(styles: Condition[], tempo: Condition | undefined) {
    const out = tempo ? [...styles.slice(0, 1), tempo, ...styles.slice(1)] : styles;
    return out.slice(0, MAX_CONDITIONS);
}

export const STYLE_LABEL: Record<Style, string> = {
    engage: "Engage",
    pick: "Pick",
    poke: "Poke",
    dive: "Plongée",
    split: "Split push",
    protect: "Protection du carry",
};

/** "A", "A et B", "A, B et C". */
export function list(keys: string[], name: Name) {
    const names = keys.map(name);
    if (names.length <= 1) return names.join("");
    return `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}`;
}

/** A dataset game length, "25-30", as a moment: "vers 25–30 min". */
const around = (turn?: string) =>
    turn
        ? turn.endsWith("+")
            ? `après ${turn.slice(0, -1)} min`
            : `vers ${turn.replace("-", "–")} min`
        : "en milieu de partie";

/** The verb agreeing with how many champions do it. */
const verb = (keys: string[], one: string, many: string) =>
    keys.length > 1 ? many : one;

/** Who keeps the carries alive, with its verb: "Lulu garde", "L'équipe garde". */
function protectors(champions: string[], team: TeamRead, name: Name) {
    const peel = champions.filter((k) => !team.carries.includes(k));
    if (!peel.length) return "L'équipe garde";
    return `${list(peel, name)} ${verb(peel, "garde", "gardent")}`;
}

/** How your team wins, its own identity first. */
export function ourConditions(plan: WinPlan, name: Name): Condition[] {
    const { ally, enemy } = plan;
    const out: Condition[] = [];
    for (const s of ally.styles) {
        const who = list(s.champions, name);
        switch (s.style) {
            case "engage":
                out.push({
                    title: "Forcer les combats à 5",
                    detail: `${who} ${verb(s.champions, "lance", "lancent")} les combats. Jouez groupés autour des drakes et du Nashor, et engagez dès qu'ils sont à portée : vos combats à 5 valent plus que leurs escarmouches.`,
                });
                break;
            case "pick":
                out.push({
                    title: "Attraper quelqu'un avant chaque objectif",
                    detail: `${who} ${verb(s.champions, "peut", "peuvent")} isoler une cible. Posez la vision une minute avant l'objectif, attrapez un joueur qui la place, puis prenez l'objectif à 5 contre 4.`,
                });
                break;
            case "poke":
                out.push({
                    title: "User avant d'engager",
                    detail: `${who} ${verb(s.champions, "touche", "touchent")} de loin. Assiégez tours et objectifs, faites tomber leurs PV, et n'engagez qu'une fois l'écart fait. Évitez les combats au contact quand ils sont pleins de vie.`,
                });
                break;
            case "dive":
                out.push({
                    title: `Plonger sur ${enemy.carries.length ? list(enemy.carries, name) : "leur carry"}`,
                    detail: `${who} ${verb(s.champions, "atteint", "atteignent")} leur ligne arrière. Gagnez les escarmouches rapides dans la jungle et plongez ensemble, pas un par un.`,
                });
                break;
            case "split":
                out.push({
                    title: `Mettre la pression en side avec ${who}`,
                    detail: `${who} ${verb(s.champions, "gagne", "gagnent")} les 1 contre 1. En milieu de partie, envoyez-${verb(s.champions, "le", "les")} dans une lane loin de l'objectif : soit ils envoient quelqu'un et vous jouez l'objectif à 4 contre 4, soit la tour tombe.`,
                });
                break;
            case "protect":
                out.push({
                    title: `Tout jouer autour de ${list(ally.carries, name)}`,
                    detail: `${protectors(s.champions, ally, name)} ${list(ally.carries, name)} en vie. Combattez de face, sans plonger : ${verb(ally.carries, "s'il survit", "s'ils survivent")} aux premières secondes, ${verb(ally.carries, "il gagne", "ils gagnent")} le combat.`,
                });
                break;
        }
    }
    let tempo: Condition | undefined;
    if (plan.tempo.side === "early") {
        tempo = {
            title: "Gagner avant que la partie tourne",
            detail: `Vos champions gagnent plus les parties courtes. Prenez les premiers drakes et les larves, convertissez chaque avance en tours, et cherchez à finir avant que ça bascule ${around(plan.turn)}.`,
        };
    } else if (plan.tempo.side === "late") {
        tempo = {
            title: "Tenir jusqu'à votre moment",
            detail: `Les leurs gagnent plus les parties courtes. Cédez ce qui est disputé tôt, farmez, ne forcez rien : la partie bascule pour vous ${around(plan.turn)}.`,
        };
    }
    if (!out.length && !tempo) {
        out.push({
            title: "Jouer les lanes et les timings",
            detail: "Pas d'identité marquée ni d'écart de tempo : la partie se gagne sur les lanes gagnantes et les objectifs pris quand l'adversaire est mort ou loin.",
        });
    }
    return ranked(out, tempo);
}

/** How they win, and how to stop it. */
export function theirConditions(plan: WinPlan, name: Name): Condition[] {
    const { ally, enemy } = plan;
    const out: Condition[] = [];
    for (const s of enemy.styles) {
        const who = list(s.champions, name);
        switch (s.style) {
            case "engage":
                out.push({
                    title: `Ils veulent le 5 contre 5 (${who})`,
                    detail: "Jouez large, ne vous groupez pas dans les couloirs de jungle, et punissez juste après leur engage : leurs sorts clés gaspillés sont votre fenêtre.",
                });
                break;
            case "pick":
                out.push({
                    title: `Ils cherchent un joueur isolé (${who})`,
                    detail: "Déplacez-vous à plusieurs, wardez les flancs et ne vérifiez pas un buisson au visage, surtout avant un objectif. Un mort avant le drake, c'est le drake.",
                });
                break;
            case "poke":
                out.push({
                    title: `Ils veulent vous user à distance (${who})`,
                    detail: "Engagez vite ou contournez-les : ne restez pas sous la tour à encaisser. Revenez pleins de PV avant chaque objectif, sinon il est perdu avant le combat.",
                });
                break;
            case "dive":
                out.push({
                    title: `Ils plongent sur ${ally.carries.length ? list(ally.carries, name) : "votre carry"} (${who})`,
                    detail: "Restez groupés autour de votre carry, gardez vos contrôles pour la plongée, et ne combattez pas éparpillés : un plongeur seul au milieu de vous est une cible.",
                });
                break;
            case "split":
                out.push({
                    title: `${who} ${verb(s.champions, "va", "vont")} pousser en side`,
                    detail: `Ne ${verb(s.champions, "le", "les")} laissez pas sans réponse : un joueur qui tient le 1 contre 1 va en face, ou forcez l'objectif à 5 contre 4 dès ${verb(s.champions, "qu'il est loin", "que l'un d'eux est loin")}.`,
                });
                break;
            case "protect":
                out.push({
                    title: `Ils jouent autour de ${list(enemy.carries, name)}`,
                    detail: `Tuer ${list(enemy.carries, name)} revient à gagner le combat : ${verb(enemy.carries, "attrapez-le", "attrapez-les")} avant ou contournez leur ligne de front.${
                        // The measured tempo outranks the coaching rule of thumb
                        plan.tempo.side === "late"
                            ? ""
                            : ` Une partie longue joue pour ${verb(enemy.carries, "lui", "eux")}.`
                    }`,
                });
                break;
        }
    }
    let tempo: Condition | undefined;
    if (plan.tempo.side === "late") {
        tempo = {
            title: "Ils doivent gagner tôt",
            detail: `Leurs champions gagnent plus les parties courtes : attendez-vous à des invades, des ganks et des plongées avant ${around(plan.turn).replace(/^(vers|après) /, "")}.`,
        };
    } else if (plan.tempo.side === "early") {
        tempo = {
            title: "Ils veulent une partie longue",
            detail: "Leurs champions gagnent plus les parties longues : ils vont céder et farmer. Ne leur laissez pas ce temps.",
        };
    }
    if (!out.length && !tempo) {
        out.push({
            title: "Pas de plan marqué",
            detail: "Leur composition n'a pas d'identité claire : surveillez surtout leurs lanes gagnantes et leur jungler.",
        });
    }
    return ranked(out, tempo);
}
