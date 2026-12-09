// The Realm's Notifications read (realms spec, "Realm settings: Polling"):
// polled every 60 s while the page is visible, and only while the User is an
// Operator of the current Realm; anyone else would get 403.
import type { QueryClient } from "@tanstack/react-query";

const path = "/realms/{realm_id}/notifications";

/** The read's key, in the shape openapi-react-query uses. */
export function realmNotificationsKey(realmId: string) {
  return ["get", path, { params: { path: { realm_id: realmId } } }] as const;
}

/** How often the badge rereads while the page is visible. */
export const realmNotificationsInterval = 60_000;

/**
 * After a change that raises a Realm Notification (promoting or demoting an
 * Operator, revoking an Admission): reread now, and again at about 3 s in
 * case the backend raises it a little after.
 */
export function pollRealmNotificationsSoon(queryClient: QueryClient, realmId: string): void {
  const reread = () => {
    void queryClient.invalidateQueries({ queryKey: realmNotificationsKey(realmId) });
  };
  reread();
  setTimeout(reread, 3_000);
}
