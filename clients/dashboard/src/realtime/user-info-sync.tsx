import { useAuth } from "@/auth/use-auth";
import { useRealtimeEvent } from "@/realtime/realtime-context";

/**
 * Fetches who the user is and their permissions again when the server says they changed (the realtime event
 * UserInfoChanged: a role, group, membership or profile change). Renders nothing; mounted inside RealtimeProvider.
 */
export function UserInfoSync() {
  const { refreshPermissions } = useAuth();
  useRealtimeEvent("UserInfoChanged", () => {
    void refreshPermissions();
  }, [refreshPermissions]);
  return null;
}
