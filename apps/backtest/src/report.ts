import { MIN_TEST_DAYS, type Verdict } from "@draftgap/core/src/backtest/temporal";

/** The verdict as a sentence, with how much it rests on. */
export function verdictText(v: {
    selected: string;
    testGames: number;
    testDays: number;
    result: Verdict;
}) {
    const base = `Test : ${v.testGames} parties sur ${v.testDays} jours. `;
    switch (v.result) {
        case "same-model":
            return base + "La validation garde les poids fixes de l'app : rien à changer.";
        case "too-few-days":
            return base + `Moins de ${MIN_TEST_DAYS} jours de test : pas de verdict sur ${v.selected}.`;
        case "better":
            return base + `${v.selected} fait mieux que les poids fixes, intervalle à 95 % entièrement sous zéro.`;
        case "worse":
            return base + `${v.selected} fait moins bien que les poids fixes, intervalle à 95 % entièrement au-dessus de zéro.`;
        case "no-difference":
            return base + `Pas de différence mesurable entre ${v.selected} et les poids fixes : l'intervalle à 95 % contient zéro.`;
    }
}
