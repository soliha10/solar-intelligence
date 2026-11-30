import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Fragment, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/primitives";
import { AuthProvider } from "@/features/auth/AuthContext";
import { AppRoutes } from "@/routes/AppRoutes";
import { useLocale } from "@si/twin-core/i18n";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, retry: (count, err) => count < 2 && (err as { response?: { status?: number } })?.response?.status !== 404, refetchOnWindowFocus: false },
  },
});

/** Re-mounts the routed UI when the language changes, so every label map and formatter picks it up (query cache is kept). */
function LocaleKeyed({ children }: { children: React.ReactNode }) {
  return <Fragment key={useLocale()}>{children}</Fragment>;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <TooltipProvider>
            <LocaleKeyed>
              <AppRoutes />
            </LocaleKeyed>
            <Toaster theme="dark" position="bottom-right" richColors closeButton />
          </TooltipProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
