import { useTranslation } from "react-i18next";

import { cn } from "cn";
import { useApi } from "../api/context";
import { realmNotificationsInterval } from "../lib/realm-notifications";

/**
 * The Realm's Notifications (`listRealmNotifications`), polled every 60 s,
 * and how many are unread. Read only while `listRealms` says the User is an
 * Operator of `realmId`: never for anyone else, who would get 403.
 */
export function useRealmNotifications(realmId: string) {
  const { api } = useApi();
  const realms = api.useQuery("get", "/realms");
  const operator = realms.data?.items.find(({ id }) => id === realmId)?.is_operator === true;
  const notifications = api.useQuery(
    "get",
    "/realms/{realm_id}/notifications",
    { params: { path: { realm_id: realmId } } },
    // Paused while the page is hidden; refetched on focus too.
    { enabled: operator, refetchInterval: realmNotificationsInterval },
  );
  const unread = operator ? (notifications.data?.items.filter(({ read }) => !read).length ?? 0) : 0;
  return { notifications, unread };
}

/**
 * The unread Realm Notification count at the end of a link or menu item:
 * nothing when there are none. Screen readers hear "3 unread".
 */
export function UnreadBadge({ count, className }: { count: number; className?: string }) {
  const { t } = useTranslation("realms");
  if (count === 0) {
    return null;
  }
  return (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs leading-none font-semibold text-primary-foreground tabular-nums",
          className,
        )}
      >
        {count > 99 ? "99+" : count}
      </span>
      <span className="sr-only"> {t("notifications.unreadCount", { count })}</span>
    </>
  );
}
