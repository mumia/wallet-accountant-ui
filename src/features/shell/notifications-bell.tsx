import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { BellIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import type { components } from "../../api/schema.gen";
import { errorText, useErrorText } from "../../components/error-text";
import { useMe } from "../../components/me";
import { useErrorToast } from "../../components/toaster";
import { Button } from "../../components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "../../components/ui/popover";
import { useSidebar } from "../../components/ui/sidebar";
import { formatDateShort, type IsoDate } from "../../lib/date";
import { formatSignedMoney } from "../../lib/money";
import { notificationsInterval, notificationsKey } from "../../lib/notifications";
import { occurrenceKey } from "../../lib/search";
import { useRealmId } from "../../lib/realm-id";

type Notification = components["schemas"]["Notification"];
type NotificationList = components["schemas"]["NotificationList"];
type UserRef = components["schemas"]["UserRef"];

/** The kinds this build knows. `kind` is an extensible enum: others are shown as sent, with no link. */
export const notificationKinds = [
  "SUSPECTED_DUPLICATES_FOUND",
  "MEMBER_JOINED",
  "MEMBER_LEFT",
  "MEMBER_REMOVED",
  "MISSING_PAYMENT",
] as const;
const [suspectedDuplicatesFound, memberJoined, memberLeft, memberRemoved, missingPaymentKind] =
  notificationKinds;

/**
 * What a Suspected duplicates Notification points at. Its fields are present
 * only on that kind, so any other kind (or one missing them) gives undefined.
 */
function suspectedDuplicates(notification: Notification) {
  const { kind, account_id: accountId, suspected_duplicates: count } = notification;
  return kind === suspectedDuplicatesFound && accountId !== undefined && count !== undefined
    ? { accountId, count }
    : undefined;
}

/**
 * What a Missing payment Notification says and where it goes (scheduled-transactions
 * spec, "The Match badge, reversals, the Notification and the Account link"):
 * "Salary (+3,000.00) expected on 25 Feb hasn't arrived", from the
 * Notification's own `name`, and the Occurrence's key for the Occurrences tab.
 * Undefined for any other kind, or one missing its fields, which is then shown
 * as sent.
 */
export function missingPayment(
  notification: Notification,
  t: TFunction<"shell">,
  currentYear: number = new Date().getFullYear(),
): { text: string; occurrence: string } | undefined {
  const {
    kind,
    name,
    expected_amount: expected,
    occurrence_date: date,
    scheduled_transaction_id: scheduledTransactionId,
  } = notification;
  if (
    kind !== missingPaymentKind ||
    name === undefined ||
    expected === undefined ||
    date === undefined ||
    scheduledTransactionId === undefined
  ) {
    return undefined;
  }
  return {
    text: t("notifications.missingPayment", {
      name,
      amount: formatSignedMoney(expected),
      date: formatDateShort(date as IsoDate, currentYear),
    }),
    occurrence: occurrenceKey({ scheduled_transaction_id: scheduledTransactionId, date }),
  };
}

/**
 * What a member Notification says (spec, "Notifications"): "Ana joined the
 * Household", "Ana left the Household" or "Rui removed Ana". A User who is the
 * caller (`myUserId`, from `GET /me`) reads "You", or "you" when removed, and
 * one without a display name "A member". Undefined for any other kind, and for
 * a member kind without `member`, which is then shown as sent.
 */
export function memberNotificationText(
  notification: Notification,
  myUserId: string | undefined,
  t: TFunction<"shell">,
): string | undefined {
  const { kind, member, removed_by: removedBy } = notification;
  if (member === undefined) {
    return undefined;
  }
  const isMe = (user: UserRef | undefined) => myUserId !== undefined && user?.user_id === myUserId;
  // A MEMBER_REMOVED one without `removed_by` reads "A member removed …".
  const subject = (user: UserRef | undefined) =>
    isMe(user)
      ? t("notifications.names.you")
      : (user?.display_name ?? t("notifications.names.aMember"));
  const object = (user: UserRef) =>
    isMe(user)
      ? t("notifications.names.youObject")
      : (user.display_name ?? t("notifications.names.aMemberObject"));
  switch (kind) {
    case memberJoined:
      return t("notifications.memberJoined", { member: subject(member) });
    case memberLeft:
      return t("notifications.memberLeft", { member: subject(member) });
    case memberRemoved:
      return t("notifications.memberRemoved", {
        removedBy: subject(removedBy),
        member: object(member),
      });
    default:
      return undefined;
  }
}

/** Where following a Notification goes. */
type Destination =
  | { to: "suspected-duplicates"; accountId: string }
  | { to: "members" }
  | { to: "occurrence"; occurrence: string };

const when = (dateTime: string) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(dateTime),
  );

/**
 * The Notifications bell (spec, "Notifications"): an unread count worked out
 * from the list, and a panel listing them. A Suspected duplicates one marks
 * itself read and opens that Account's Suspected duplicates; a member one marks
 * itself read and opens Members; a Missing payment one marks itself read and
 * highlights its Occurrence in the Occurrences tab.
 */
export function NotificationsBell({ householdId }: { householdId: string }) {
  const realmId = useRealmId();
  const { t } = useTranslation("shell");
  const { t: tCommon } = useTranslation();
  const { api } = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useErrorToast();
  const { setOpenMobile } = useSidebar();
  const [open, setOpen] = useState(false);
  const household = { params: { path: { realm_id: realmId, household_id: householdId } } };
  const notifications = api.useQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/notifications",
    household,
    {
      // Paused while the page is hidden; refetched on focus too.
      refetchInterval: notificationsInterval,
    },
  );
  const accounts = api.useQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/accounts",
    household,
  );
  const myUserId = useMe()?.user_id;
  const key = notificationsKey(realmId, householdId);

  const markRead = api.useMutation(
    "post",
    "/realms/{realm_id}/households/{household_id}/notifications/{notification_id}/read",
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
        const { title, detail } = errorText(error, tCommon);
        toast(t("notifications.markFailed"), detail === undefined ? title : `${title}: ${detail}`);
      },
      onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
    },
  );

  const items = notifications.data?.items ?? [];
  const unread = items.filter(({ read }) => !read).length;
  const accountName = (accountId: string) =>
    accounts.data?.items.find(({ account_id }) => account_id === accountId)?.name ??
    t("notifications.unknownAccount");

  const follow = (notification: Notification, destination: Destination) => {
    setOpen(false);
    setOpenMobile(false);
    if (!notification.read) {
      markRead.mutate({
        params: {
          path: {
            realm_id: realmId,
            household_id: householdId,
            notification_id: notification.notification_id,
          },
        },
      });
    }
    if (destination.to === "members") {
      void navigate({
        to: "/realms/$realmId/households/$householdId/members",
        params: { realmId, householdId },
      });
    } else if (destination.to === "occurrence") {
      void navigate({
        to: "/realms/$realmId/households/$householdId/scheduled",
        params: { realmId, householdId },
        search: { tab: "occurrences", occurrence: destination.occurrence },
      });
    } else {
      void navigate({
        to: "/realms/$realmId/households/$householdId/accounts/$accountId/to-review",
        params: { realmId, householdId, accountId: destination.accountId },
        search: { state: "SUSPECTED_DUPLICATE" },
      });
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative shrink-0"
            aria-label={
              unread === 0
                ? t("notifications.bell")
                : t("notifications.bellUnread", { count: unread })
            }
          />
        }
      >
        <BellIcon aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[0.625rem] leading-none font-semibold text-primary-foreground tabular-nums"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 gap-2 p-2">
        <PopoverTitle className="px-2 pt-1">{t("notifications.title")}</PopoverTitle>
        {notifications.isPending ? (
          <p className="px-2 py-1 text-sm text-muted-foreground">{t("notifications.loading")}</p>
        ) : notifications.isError ? (
          <LoadFailed error={notifications.error} onRetry={() => void notifications.refetch()} />
        ) : items.length === 0 ? (
          <p className="px-2 py-1 text-sm text-muted-foreground">{t("notifications.empty")}</p>
        ) : (
          <ul className="grid max-h-96 gap-0.5 overflow-y-auto">
            {items.map((notification) => (
              <li key={notification.notification_id}>
                <Item
                  notification={notification}
                  myUserId={myUserId}
                  accountName={accountName}
                  onFollow={follow}
                />
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

function Item({
  notification,
  myUserId,
  accountName,
  onFollow,
}: {
  notification: Notification;
  myUserId: string | undefined;
  accountName: (accountId: string) => string;
  onFollow: (notification: Notification, destination: Destination) => void;
}) {
  const { t } = useTranslation("shell");
  const suspected = suspectedDuplicates(notification);
  const memberText = memberNotificationText(notification, myUserId, t);
  const missing = missingPayment(notification, t);
  const [text, destination]: [string, Destination | undefined] =
    missing !== undefined
      ? [missing.text, { to: "occurrence", occurrence: missing.occurrence }]
      : suspected !== undefined
        ? [
            t("notifications.suspected", {
              count: suspected.count,
              account: accountName(suspected.accountId),
            }),
            { to: "suspected-duplicates", accountId: suspected.accountId },
          ]
        : memberText !== undefined
          ? [memberText, { to: "members" }]
          : [notification.kind, undefined];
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
  const itemClass = "flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-sm";
  return destination !== undefined ? (
    <button
      type="button"
      className={`${itemClass} outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50`}
      onClick={() => {
        onFollow(notification, destination);
      }}
    >
      {body}
    </button>
  ) : (
    <div className={itemClass}>{body}</div>
  );
}

function LoadFailed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation();
  const { title, detail } = useErrorText(error);
  return (
    <div className="grid justify-items-start gap-2 px-2 py-1 text-sm">
      <div role="alert">
        <p className="font-medium">{title}</p>
        {detail !== undefined && <p className="text-muted-foreground">{detail}</p>}
      </div>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {t("errors.tryAgain")}
      </Button>
    </div>
  );
}
