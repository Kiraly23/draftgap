/** Code de sortie d'un calcul arrêté parce qu'une partie a démarré. */
export const GAME_ON = 75;
const playing = async () => {
    if (process.platform !== "win32") return false;
    const list = Bun.spawn(
        ["tasklist", "/FI", "IMAGENAME eq League of Legends.exe", "/NH"],
        { stderr: "ignore" },
    );
    return (await new Response(list.stdout).text()).includes(
        "League of Legends",
    );
};
/**
 * Arrête ce calcul dès qu'une partie tourne : même en priorité basse, il fait
 * ralentir le jeu. `stop` coupe d'abord ce que le processus a lancé.
 */
export async function yieldToGames(stop: () => void = () => {}) {
    const check = async () => {
        if (!(await playing())) return;
        stop();
        console.log("Partie en cours : calcul arrêté.");
        process.exit(GAME_ON);
    };
    await check();
    setInterval(check, 3000).unref();
}
