import { createApiClient } from "@trislabcompany/framework-ui";
import { sessionStore } from "@/auth/session-store";

/**
 * framework-ui's client, on /api/v1 of this origin through the dashboard's BFF (D-46): the one `SessionProvider` reads
 * the session with and module-identity's pages call the API with. The app's own pages keep `apiFetch`
 * (lib/api-client.ts), which goes the same way. A 401 ends the session as `apiFetch`'s does: the store forgets it, and
 * AuthProvider reads the session again.
 */
export const apiClient = createApiClient({
  onUnauthorized: () => sessionStore.clear(),
});
