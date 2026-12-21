import { onMount } from "solid-js";
import { logError } from "../../utils/log";

/**
 * What replaces a part of the app that threw while rendering. Without it, an
 * error leaves the screen as it was with nothing responding — indistinguishable
 * from a freeze. Uses no context, since it may stand in for the providers.
 */
export function CrashScreen(props: {
    error: unknown;
    context: string;
    reset: () => void;
}) {
    onMount(() => logError(props.context, props.error));

    const message = () =>
        props.error instanceof Error
            ? props.error.message
            : String(props.error);

    return (
        <div class="flex flex-col gap-4 items-start p-8 font-body max-w-2xl">
            <h2 class="text-2xl uppercase font-semibold">
                Une erreur a bloqué l'affichage
            </h2>
            <p class="text-neutral-400">
                Elle est notée dans le journal de l'app. Réessayer suffit
                souvent ; sinon, recharger repart de zéro.
            </p>
            <pre class="text-sm text-yellow-500 whitespace-pre-wrap break-all">
                {message()}
            </pre>
            <div class="flex gap-3">
                <button
                    class="uppercase px-4 py-1 text-lg rounded-md bg-white text-primary hover:bg-neutral-200"
                    onClick={() => props.reset()}
                >
                    Réessayer
                </button>
                <button
                    class="uppercase px-4 py-1 text-lg rounded-md border border-neutral-700 text-neutral-300 hover:bg-neutral-800"
                    onClick={() => location.reload()}
                >
                    Recharger
                </button>
            </div>
        </div>
    );
}
