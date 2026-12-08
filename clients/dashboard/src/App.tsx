import { RouterProvider } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
} from "lucide-react";
import { SessionProvider } from "@trislabcompany/framework-ui";
import { IdentityProvider } from "@trislabcompany/module-identity";
import { PartiesProvider } from "@trislabcompany/module-parties"; // [module:Parties]
import { queryClient } from "@/lib/query-client";
import { apiClient } from "@/lib/api";
import { env } from "@/env";
import { AuthProvider } from "@/auth/auth-provider";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { useTheme } from "@/components/theme/theme-context";
import { CommandPaletteProvider } from "@/components/command-palette/command-palette";
import { router } from "@/routes";

/** The providers' names on module-identity's buttons ("Sign in with Microsoft"), as on the sign-in page. */
const SSO_LABELS: Record<string, string> = { entra: "Microsoft", google: "Google" };

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        {/* One session for the app and module-identity's pages (D-46): framework-ui reads it through the BFF. */}
        <SessionProvider client={apiClient}>
          <AuthProvider>
            <IdentityProvider
              client={apiClient}
              queryClient={queryClient}
              basePath="/identity"
              ssoProviders={env.ssoProviders.map((name) => ({ name, label: SSO_LABELS[name] ?? name }))}
            >
              <PartiesProvider client={apiClient} queryClient={queryClient} basePath="/parties"> {/* [module:Parties] */}
                <CommandPaletteProvider>
                  <RouterProvider router={router} />
                  <TrislabToaster />
                </CommandPaletteProvider>
              </PartiesProvider> {/* [module:Parties] */}
            </IdentityProvider>
          </AuthProvider>
        </SessionProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

/**
 * Trislab toaster — calm warm-paper card with per-type tone-tinted icon.
 *
 * Per-type Lucide icon, a tone-tinted disc on the left, a plain
 * `bg-card border border-border` surface that matches the rest of the
 * dos vocabulary. `theme` is sourced from the app's ThemeProvider
 * (light/dark) rather than sonner's "system" default — otherwise the
 * toast follows the OS prefers-color-scheme instead of the in-app
 * theme toggle.
 */
function TrislabToaster() {
  const { resolved } = useTheme();
  return (
    <Toaster
      position="top-right"
      closeButton
      theme={resolved}
      gap={10}
      expand
      visibleToasts={4}
      icons={{
        success: <CheckCircle2 className="tl-toast-glyph" strokeWidth={2.25} />,
        error: <AlertCircle className="tl-toast-glyph" strokeWidth={2.25} />,
        warning: <AlertTriangle className="tl-toast-glyph" strokeWidth={2.25} />,
        info: <Info className="tl-toast-glyph" strokeWidth={2.25} />,
        loading: <Loader2 className="tl-toast-glyph tl-toast-glyph-spin" strokeWidth={2.25} />,
      }}
      toastOptions={{
        duration: 4200,
        classNames: {
          toast: "tl-toast",
          title: "tl-toast-title",
          description: "tl-toast-description",
          closeButton: "tl-toast-close",
          actionButton: "tl-toast-action",
          cancelButton: "tl-toast-cancel",
        },
      }}
    />
  );
}
