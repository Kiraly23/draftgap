/* @refresh reload */
import { render } from "solid-js/web";
import { ErrorBoundary } from "solid-js";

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

setupMobileVH();
setupAnalytics();

// Failures outside any component — a rejected promise in the client polling,
// say — would otherwise only ever reach a console nobody has open
window.addEventListener("error", (event) =>
    logError("window", event.error ?? event.message),
);
window.addEventListener("unhandledrejection", (event) =>
    logError("promise", event.reason),
);

const queryClient = new QueryClient();

/**
 * The views fed by the League client, under its provider. Kept out of the
 * tree below: nested one level deeper, Solid's compiler emits broken code.
 */
const ClientViews = () => (
    <FocusProvider>
        <NuzlockeProvider>
            <DuoProvider>
                <DraftRecordsProvider>
                    <App />
                </DraftRecordsProvider>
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
                    <DatasetProvider>
                        <TooltipProvider>
                            <DraftViewProvider>
                                <DraftFiltersProvider>
                                    <DraftProvider>
                                        <DraftAnalysisProvider>
                                            <ExtraDraftAnalysisProvider>
                                                <DraftSuggestionsProvider>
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
                                                </DraftSuggestionsProvider>
                                            </ExtraDraftAnalysisProvider>
                                        </DraftAnalysisProvider>
                                    </DraftProvider>
                                </DraftFiltersProvider>
                            </DraftViewProvider>
                        </TooltipProvider>
                    </DatasetProvider>
                </UserProvider>
            </QueryClientProvider>
        </ErrorBoundary>
    ),
    document.getElementById("root") as HTMLElement,
);
