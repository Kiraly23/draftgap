export function formatDay(time: number) {
    return new Date(time).toLocaleDateString("fr-FR", {
        day: "numeric",
        month: "short",
    });
}

export function formatMoment(time: number) {
    return new Date(time).toLocaleString("fr-FR", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
    });
}
