import {
    HISTORY_QUEUES,
    type HistoryQueue,
    type HistoryUse,
    type PersonalHistory,
    type SkipReason,
    type UnusedReason,
} from "@draftgap/core/src/draft/personal-history";
import { displayNameByRole, ROLES } from "@draftgap/core/src/models/Role";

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
    { games, skipped = {}, complete, syncedAt }: PersonalHistory,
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
                    complete === "end"
                        ? "complète, jusqu'à la plus ancienne partie du client"
                        : complete === "limit"
                          ? "le client refuse d'aller plus loin"
                          : "incomplète, la suite sera redemandée",
                ],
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
