import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { isOperatorRequired } from "../../api/problem";
import type { components } from "../../api/schema.gen";
import { errorText } from "../../components/error-text";
import { FormAlert } from "../../components/form-alert";
import { Button } from "../../components/ui/button";
import { useMe } from "../../components/me";
import { useRealmNotifications } from "../../components/realm-notifications";
import { useErrorToast } from "../../components/toaster";
import { Card, CardContent } from "../../components/ui/card";
import { memberNotificationText } from "../../lib/notification-text";
import { realmNotificationsKey } from "../../lib/realm-notifications";
import { useRealmId } from "../../lib/realm-id";
import { RealmSettingsPage } from "./realm-settings-page";

type Notification = components["schemas"]["Notification"];
type NotificationList = components["schemas"]["NotificationList"];

const when = (dateTime: string) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(dateTime),
  );

/**
 * Realm settings' Notifications (realms spec, "Realm settings:
 * Notifications"): the Realm's Notifications, newest first, as the backend
 * sends them. Following one marks it read (optimistically, as the bell does)
 * and opens Admissions. A kind this build doesn't know is shown as sent, with
 * no link.
 */
export function NotificationsPage() {
  const realmId = useRealmId();
  const { t } = useTranslation("realms");
  const { t: tCommon } = useTranslation();
  const { t: tText } = useTranslation(["shell", "realms"]);
  const { api } = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useErrorToast();
  const myUserId = useMe()?.user_id;
  const { notifications } = useRealmNotifications(realmId);
  const key = realmNotificationsKey(realmId);

  const markRead = api.useMutation(
    "post",
    "/realms/{realm_id}/notifications/{notification_id}/read",
    {
      onMutate: async ({ params }) => {
        await queryClient.cancelQueries({ queryKey: key });
        const before = queryClient.getQueryData<NotificationList>(key);
        queryClient.setQueryData<NotificationList>(key, (list) =>
          list === undefined
            ? list
            : {
                items: list.items.map((item) =>
                  item.notification_id === params.path.notification_id
                    ? { ...item, read: true }
                    : item,
                ),
              },
        );
        return { before };
      },
      onError: (error, _variables, context) => {
        queryClient.setQueryData(key, context?.before);
        // `operator-required` leaves Realm settings with its own toast.
        if (isOperatorRequired(error)) {
          return;
        }
        const { title, detail } = errorText(error, tCommon);
        toast(t("notifications.markFailed"), detail === undefined ? title : `${title}: ${detail}`);
      },
      onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
    },
  );

  const follow = (notification: Notification) => {
    if (!notification.read) {
      markRead.mutate({
        params: {
          path: { realm_id: realmId, notification_id: notification.notification_id },
        },
      });
    }
    void navigate({ to: "/realms/$realmId/settings/admissions", params: { realmId } });
  };

  const items = notifications.data?.items ?? [];

  return (
    <RealmSettingsPage title={t("notifications.title")}>
      {notifications.isError ? (
        // `operator-required` leaves Realm settings.
        isOperatorRequired(notifications.error) ? null : (
          <div className="grid justify-items-start gap-3">
            <FormAlert error={notifications.error} />
            <Button variant="outline" onClick={() => void notifications.refetch()}>
              {tCommon("errors.tryAgain")}
            </Button>
          </div>
        )
      ) : notifications.isPending ? (
        <p className="text-muted-foreground">{t("notifications.loading")}</p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground">{t("notifications.empty")}</p>
      ) : (
        <Card className="py-2">
          <CardContent className="px-2">
            <ul className="grid gap-0.5">
              {items.map((notification) => {
                const text = memberNotificationText(notification, myUserId, tText);
                return (
                  <li key={notification.notification_id}>
                    <Item
                      notification={notification}
                      text={text ?? notification.kind}
                      onFollow={
                        text === undefined
                          ? undefined
                          : () => {
                              follow(notification);
                            }
                      }
                    />
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </RealmSettingsPage>
  );
}

function Item({
  notification,
  text,
  onFollow,
}: {
  notification: Notification;
  text: string;
  onFollow: (() => void) | undefined;
}) {
  const { t } = useTranslation("realms");
  const body = (
    <>
      <span
        aria-hidden="true"
        className={`mt-1.5 size-2 shrink-0 rounded-full ${notification.read ? "" : "bg-primary"}`}
      />
      <span className="grid gap-0.5">
        <span className={notification.read ? undefined : "font-medium"}>
          {!notification.read && <span className="sr-only">{t("notifications.unread")} </span>}
          {text}
        </span>
        <span className="text-xs text-muted-foreground">{when(notification.created_at)}</span>
      </span>
    </>
  );
  const itemClass = "flex w-full items-start gap-2 rounded-md px-3 py-2 text-left text-sm";
  return onFollow !== undefined ? (
    <button
      type="button"
      className={`${itemClass} outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50`}
      onClick={onFollow}
    >
      {body}
    </button>
  ) : (
    <div className={itemClass}>{body}</div>
  );
}
