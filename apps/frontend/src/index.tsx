/* @refresh reload */
import { render } from "solid-js/web";
import { createErrorToast } from "./utils/toast";
import { GameRecorder } from "./components/GameRecorder";
import { ErrorBoundary, JSXElement } from "solid-js";

import "@fontsource-variable/inter";
import "./index.css";
import App from "./App";
import { DraftProvider } from "./contexts/DraftContext";
import { LolClientProvider } from "./contexts/LolClientContext";
import { setupAnalytics } from "./utils/analytics";
import { TooltipProvider } from "./contexts/TooltipContext";
import { Toaster } from "solid-toast";
import { setupMobileVH } from "./utils/mobile";
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query";
import { BuildProvider } from "./contexts/BuildContext";
import { DraftViewProvider } from "./contexts/DraftViewContext";
import { UserProvider } from "./contexts/UserContext";
import { PersonalProvider } from "./contexts/PersonalContext";
import { HistorySync } from "./components/HistorySync";
import { DraftSuggestionsProvider } from "./contexts/DraftSuggestionsContext";
import { DraftAnalysisProvider } from "./contexts/DraftAnalysisContext";
import { DatasetProvider } from "./contexts/DatasetContext";
import { DraftFiltersProvider } from "./contexts/DraftFiltersContext";
import { ExtraDraftAnalysisProvider } from "./contexts/ExtraDraftAnalysisContext";
import { FocusProvider } from "./contexts/FocusContext";
import { NuzlockeProvider } from "./contexts/NuzlockeContext";
import { DuoProvider } from "./contexts/DuoContext";
import { DraftRecordsProvider } from "./contexts/DraftRecordsContext";
import { CrashScreen } from "./components/common/CrashScreen";
import { logError } from "./utils/log";
import { watchFreezes } from "./utils/timings";

watchFreezes();
setupMobileVH();
setupAnalytics();

// Failures outside any component — a rejected promise in the client polling,
// say — would otherwise only ever reach a console nobody has open
// ...and are shown, at most once a minute, so a failure is not silent
let lastErrorToastAt = 0;
const reportError = (context: string, error: unknown) => {
    logError(context, error);
    const now = Date.now();
    if (now - lastErrorToastAt < 60_000) return;
    lastErrorToastAt = now;
    createErrorToast(
        "Une erreur est survenue. Si l'app ne répond plus, recharge-la (Ctrl+R).",
    );
};
window.addEventListener("error", (event) => {
    // The browser's own notice that a layout took two passes: harmless, and
    // nothing the user can act on
    if (String(event.message).startsWith("ResizeObserver loop")) return;
    reportError("window", event.error ?? event.message);
});
window.addEventListener("unhandledrejection", (event) =>
    reportError("promise", event.reason),
);

const queryClient = new QueryClient();

/** The statistics, and what is known of you, read with them. */
const Data = (props: { children: JSXElement }) => (
    <DatasetProvider>
        <PersonalProvider>{props.children}</PersonalProvider>
    </DatasetProvider>
);

/**
 * The views fed by the League client, under its provider. Kept out of the
 * tree below: nested one level deeper, Solid's compiler emits broken code.
 */
const ClientViews = () => (
    <FocusProvider>
        <NuzlockeProvider>
            <DuoProvider>
                <DraftSuggestionsProvider>
                    <DraftRecordsProvider>
                        <App />
                        <GameRecorder />
                        <HistorySync />
                    </DraftRecordsProvider>
                </DraftSuggestionsProvider>
            </DuoProvider>
        </NuzlockeProvider>
    </FocusProvider>
);

render(
    () => (
        // Outermost, so that an error in a provider's own computations is
        // caught too, not only one in a component
        <ErrorBoundary
            fallback={(error, reset) => (
                <CrashScreen error={error} context="app" reset={reset} />
            )}
        >
            <QueryClientProvider client={queryClient}>
                <UserProvider>
                    <Data>
                        <TooltipProvider>
                            <DraftViewProvider>
                                <DraftFiltersProvider>
                                    <DraftProvider>
                                        <DraftAnalysisProvider>
                                            <ExtraDraftAnalysisProvider>
                                                <BuildProvider>
                                                    <LolClientProvider>
                                                        <ClientViews />
                                                        <Toaster
                                                            position="bottom-right"
                                                            toastOptions={{
                                                                duration:
                                                                    Infinity,
                                                            }}
                                                        />
                                                    </LolClientProvider>
                                                </BuildProvider>
                                            </ExtraDraftAnalysisProvider>
                                        </DraftAnalysisProvider>
                                    </DraftProvider>
                                </DraftFiltersProvider>
                            </DraftViewProvider>
                        </TooltipProvider>
                    </Data>
                </UserProvider>
            </QueryClientProvider>
        </ErrorBoundary>
    ),
    document.getElementById("root") as HTMLElement,
);
