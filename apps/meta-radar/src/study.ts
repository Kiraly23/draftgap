/** Repères : les plus joués sur OP.GG le 24 décembre 2026, et les builds à comparer. */
export const STUDY: Record<
    string,
    { name: string; popular: string[]; compare: string[][] }
> = {
    kaisa: {
        name: "Kai'Sa",
        popular: ["6672", "3124", "3302"],
        compare: [
            ["3032", "3036", "6676"],
            ["3032", "6672", "3036"],
            ["3032", "3124", "3036"],
        ],
    },
    kogmaw: {
        name: "Kog'Maw",
        popular: ["3124", "6675", "3302"],
        compare: [["2510", "3115", "4645"]],
    },
    jinx: { name: "Jinx", popular: ["2523", "3085", "3031"], compare: [] },
    xayah: { name: "Xayah", popular: ["3032", "6675", "3031"], compare: [] },
    vayne: { name: "Vayne", popular: ["3153", "3124", "3302"], compare: [] },
    ezreal: { name: "Ezreal", popular: ["3078", "3004", "3161"], compare: [] },
};
export const SHORT: Record<string, string> = {
    "3006": "Jambières",
    "3020": "Sorcier",
    "1086": "Arc de Doran",
    "1055": "Lame de Doran",
    "3032": "Yun Tal",
    "3036": "Dominik",
    "3124": "Guinsoo",
    "6672": "Kraken",
    "2523": "Hexoptique",
    "3115": "Nashor",
};
