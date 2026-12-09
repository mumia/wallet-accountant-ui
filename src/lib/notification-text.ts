// What a Notification about a person says, for the Household's bell (spec,
// "Notifications") and Realm settings' Notifications (realms spec, "Realm
// settings: Notifications"). Shared, so it lives below both features.
import type { TFunction } from "i18next";

import type { components } from "../api/schema.gen";

type Notification = components["schemas"]["Notification"];
type UserRef = components["schemas"]["UserRef"];

/** The Realm's kinds, about admission (ADR-0030): listed in Realm settings, never in the bell. */
export const realmNotificationKinds = [
  "OPERATOR_PROMOTED",
  "OPERATOR_DEMOTED",
  "ADMISSION_REVOKED",
] as const;

/** Whether `kind` is one of a Realm's, which link to Admissions. */
export function isRealmNotificationKind(kind: string): boolean {
  return (realmNotificationKinds as readonly string[]).includes(kind);
}

/** The strings it reads: the bell's (`shell`) and the Realm's (`realms`). */
export type NotificationT = TFunction<["shell", "realms"]>;

/**
 * What a Notification about a person says, by kind:
 *
 * - Household: "Ana joined the Household", "Ana left the Household", "Rui removed Ana";
 * - Realm: "Rui made Ana an Operator" (without `promoted_by`, "Ana became an
 *   Operator with a recovery code"), "Rui removed Ana as an Operator" ("Ana
 *   stepped down as an Operator" when she demoted herself), "Rui revoked Ana's
 *   Admission to the Realm".
 *
 * The actor is the kind's own field (`removed_by`, `promoted_by`,
 * `demoted_by`, `revoked_by`). A User who is the caller (`myUserId`, from
 * `GET /me`) reads "You" (or "you", "your"), and one without a display name,
 * or a missing actor, "A member" in a Household and "A User" in a Realm.
 * Undefined for any other kind, and for one without `member`, which is then
 * shown as sent.
 */
export function memberNotificationText(
  notification: Notification,
  myUserId: string | undefined,
  t: NotificationT,
): string | undefined {
  const { kind, member } = notification;
  if (member === undefined) {
    return undefined;
  }
  const isMe = (user: UserRef | undefined) => myUserId !== undefined && user?.user_id === myUserId;
  const realm = isRealmNotificationKind(kind);
  const nobody = realm ? t("realms:notifications.names.aUser") : t("notifications.names.aMember");
  const nobodyObject = realm
    ? t("realms:notifications.names.aUserObject")
    : t("notifications.names.aMemberObject");
  const subject = (user: UserRef | undefined) =>
    isMe(user) ? t("notifications.names.you") : (user?.display_name ?? nobody);
  const object = (user: UserRef) =>
    isMe(user) ? t("notifications.names.youObject") : (user.display_name ?? nobodyObject);
  const possessive = (user: UserRef) =>
    isMe(user)
      ? t("realms:notifications.names.your")
      : t("realms:notifications.names.possessive", { name: user.display_name ?? nobodyObject });

  switch (kind) {
    case "MEMBER_JOINED":
      return t("notifications.memberJoined", { member: subject(member) });
    case "MEMBER_LEFT":
      return t("notifications.memberLeft", { member: subject(member) });
    case "MEMBER_REMOVED":
      return t("notifications.memberRemoved", {
        removedBy: subject(notification.removed_by),
        member: object(member),
      });
    case "OPERATOR_PROMOTED":
      return notification.promoted_by === undefined
        ? t("realms:notifications.promotedByRecovery", { member: subject(member) })
        : t("realms:notifications.promoted", {
            actor: subject(notification.promoted_by),
            member: object(member),
          });
    case "OPERATOR_DEMOTED":
      return notification.demoted_by?.user_id === member.user_id
        ? t("realms:notifications.steppedDown", { member: subject(member) })
        : t("realms:notifications.demoted", {
            actor: subject(notification.demoted_by),
            member: object(member),
          });
    case "ADMISSION_REVOKED":
      return t("realms:notifications.revoked", {
        actor: subject(notification.revoked_by),
        member: possessive(member),
      });
    default:
      return undefined;
  }
}
