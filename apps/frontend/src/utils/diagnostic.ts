import {
    HISTORY_QUEUES,
    type HistoryQueue,
    type HistoryUse,
    type PersonalHistory,
    type SkipReason,
    type UnusedReason,
} from "@draftgap/core/src/draft/personal-history";
import {
    displayNameByRole,
    type Role,
    ROLES,
} from "@draftgap/core/src/models/Role";
import type { HistoryEnd } from "@draftgap/core/src/draft/personal-history";
import { MOMENTS, type Moment, type Timings } from "./timings";

export type Section = { title: string; rows: [label: string, value: string][] };

const QUEUE_NAMES: Record<HistoryQueue, string> = {
    solo: "Solo/duo",
    flex: "Flex",
    normal: "Normales",
};
const SKIPPED: Record<SkipReason, string> = {
    queue: "autre mode (ARAM, Arena, perso…)",
    remake: "partie annulée (moins de 5 min)",
    unreadable: "réponse incomplète du client",
};
const ENDS: Record<HistoryEnd, string> = {
    oldest: "complète, jusqu'à la plus ancienne partie du client",
    limit: "le client refuse d'aller plus loin",
    repeat: "le client redonne toujours les mêmes parties : il peut en exister de plus anciennes, rien ne permet de le savoir",
    full: "limite de stockage atteinte, les plus anciennes ne sont pas gardées",
};
const UNUSED: Record<UnusedReason, string> = {
    queue: "file décochée",
    waiting: "rôle pas encore lu",
    role: "rôle impossible à établir avec certitude",
    strength: "champion trop rare à ce rôle pour savoir quoi en attendre",
};
const date = (at: number) =>
    new Date(at).toLocaleString("fr-FR", {
        dateStyle: "short",
        timeStyle: "short",
    });

/** What was read of an account and what became of it. Names nobody. */
export function describeHistory(
    { games, skipped = {}, complete, failedAt, syncedAt }: PersonalHistory,
    use: HistoryUse | undefined,
): Section[] {
    const reasons = Object.values(skipped);
    const count = (reason: SkipReason) =>
        reasons.filter((r) => r === reason).length;
    const row = (label: string, of: typeof games): [string, string] => [
        label,
        [
            ...ROLES.map(
                (role) =>
                    `${displayNameByRole[role]} ${of.filter((g) => g.role === role).length}`,
            ),
            `sans rôle ${of.filter((g) => g.role === undefined).length}`,
        ].join(" · "),
    ];
    return [
        {
            title: "Récupération",
            rows: [
                [
                    "Parties lues dans le client",
                    `${games.length + reasons.length}`,
                ],
                ["Gardées (Faille de l'invocateur)", `${games.length}`],
                ...(Object.keys(SKIPPED) as SkipReason[])
                    .filter(count)
                    .map((r): [string, string] => [
                        `Écartées : ${SKIPPED[r]}`,
                        `${count(r)}`,
                    ]),
                [
                    "Liste",
                    complete
                        ? ENDS[complete]
                        : failedAt
                          ? "incomplète après une erreur du client, la suite sera redemandée"
                          : "incomplète, la suite sera redemandée",
                ],
                ...(failedAt
                    ? [
                          ["Dernière erreur du client", date(failedAt)] as [
                              string,
                              string,
                          ],
                      ]
                    : []),
                [
                    "Plus ancienne partie",
                    games.length ? date(games.at(-1)!.playedAt) : "aucune",
                ],
                [
                    "Dernière mise à jour complète",
                    syncedAt ? date(syncedAt) : "jamais",
                ],
            ],
        },
        {
            title: "Utilisation",
            rows: use
                ? [
                      ["Comptées dans ta performance", `${use.used}`],
                      [
                          "Comptées dans ta familiarité",
                          `${games.filter((g) => g.role !== undefined).length}`,
                      ],
                      ...(Object.keys(UNUSED) as UnusedReason[])
                          .filter((r) => use.unused[r])
                          .map((r): [string, string] => [
                              `Hors performance : ${UNUSED[r]}`,
                              `${use.unused[r]}`,
                          ]),
                  ]
                : [["Statistiques", "pas encore chargées"]],
        },
        {
            title: "Par file et par rôle",
            rows: (Object.keys(HISTORY_QUEUES) as HistoryQueue[]).map(
                (queue) => {
                    const ids: readonly number[] = HISTORY_QUEUES[queue];
                    const of = games.filter((g) => ids.includes(g.queueId));
                    return row(`${QUEUE_NAMES[queue]} (${of.length})`, of);
                },
            ),
        },
    ];
}

const CHAMPIONS_SHOWN = 8;
/**
 * What is known of each champion in a role: that you played it, wherever,
 * and what it gave in each queue, counted in the performance or not.
 */
export function describeChampions(
    { byQueue }: HistoryUse,
    role: Role,
    nameOf: (championKey: string) => string,
): Section {
    const rows = Object.entries(byQueue)
        .filter(([key]) => key.endsWith(`:${role}`))
        .map(([key, queues]) => ({
            name: nameOf(key.split(":")[0]),
            queues,
            total: Object.values(queues).reduce((n, q) => n + q.games, 0),
        }))
        .sort((a, b) => b.total - a.total)
        .slice(0, CHAMPIONS_SHOWN)
        .map(({ name, queues, total }): [string, string] => [
            `${name}, connu par ${total} partie${total > 1 ? "s" : ""}`,
            (Object.keys(HISTORY_QUEUES) as HistoryQueue[])
                .map((queue) => {
                    const record = queues[queue];
                    return `${QUEUE_NAMES[queue]} ${record ? `${record.wins} V ${record.games - record.wins} D` : "aucune"}`;
                })
                .join(" · "),
        ]);
    return {
        title: `Familiarité et résultats par file, ${displayNameByRole[role]}`,
        rows: rows.length ? rows : [["Parties à ce rôle", "aucune"]],
    };
}

const MOMENT_NAMES: Record<Moment, string> = {
    start: "Démarrage",
    data: "Chargement des données",
    enter: "Entrée en draft",
    pick: "Pick",
    ban: "Ban",
    role: "Changement de rôle",
    mode: "Changement de mode",
    sync: "Synchronisation de l'historique",
    other: "Blocages hors de ces moments",
};
/** From how many measures a median, then a 95th percentile, mean something. */
const FOR_MEDIAN = 5;
const FOR_P95 = 20;
const ms = (value: number) =>
    value >= 10_000
        ? `${Math.round(value / 1000)} s`
        : `${Math.round(value)} ms`;
/** The value that `share` of the measures do not go past. */
export const percentile = (values: number[], share: number) =>
    [...values].sort((a, b) => a - b)[
        Math.max(0, Math.ceil(values.length * share) - 1)
    ];

/** How long each moment took, and what froze the page the longest. */
export function describeTimings(timings: Timings, watched: boolean): Section {
    const rows = MOMENTS.map((moment): [string, string] => {
        const list = timings[moment] ?? [];
        if (!list.length)
            return [MOMENT_NAMES[moment], "pas encore mesuré"];
        const times = list.map((t) => t.ms);
        const worst = list.reduce((a, b) => (b.freeze > a.freeze ? b : a));
        return [
            `${MOMENT_NAMES[moment]} (${list.length})`,
            [
                ...(times.length >= FOR_MEDIAN
                    ? [`médiane ${ms(percentile(times, 0.5))}`]
                    : []),
                times.length >= FOR_P95
                    ? `95 % sous ${ms(percentile(times, 0.95))}`
                    : `le plus long ${ms(Math.max(...times))}`,
                !watched
                    ? "blocages non mesurables ici"
                    : worst.freeze
                      ? `blocage maximal ${ms(worst.freeze)} (${worst.cause ?? "affichage ou navigateur"})`
                      : "aucun blocage de plus de 50 ms",
            ].join(" · "),
        ];
    });
    return { title: "Fluidité, mesurée toute seule", rows };
}

/** The report as text, to paste somewhere. */
export const reportText = (sections: Section[]) =>
    sections
        .map(({ title, rows }) =>
            [
                title,
                ...rows.map(([label, value]) => `  ${label} : ${value}`),
            ].join("\n"),
        )
        .join("\n\n");
