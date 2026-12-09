# 09: Realm Notifications

Status: resolved
Blocked by: 06
Waits on backend: no.

## What to build

1. **Generalise** `memberNotificationText()` (`notifications-bell.tsx`) over the actor field (`removed_by`, `promoted_by`, `demoted_by`, `revoked_by`), and add `OPERATOR_PROMOTED` (with the recovery-code text when `promoted_by` is absent), `OPERATOR_DEMOTED` and `ADMISSION_REVOKED`, each linking to Admissions.
2. **The Notifications tab:** `listRealmNotifications`, newest first, mark read (`markRealmNotificationRead`) as the bell does it, optimistic.
3. **Badge and polling:** the unread count on the Realm row's **Realm settings** entry, polling every 60 seconds while you're an Operator of the current Realm, never otherwise. Mutations from ticket 07 poll soon after.
4. **Mocks:** the two operations, `operator-required` for non-Operators, read state per Operator.

## Acceptance criteria

- [ ] Every new kind renders, with and without the actor, with "You"
- [ ] No `listRealmNotifications` request for a non-Operator
- [ ] Unit tests: the notification text for every kind
- [ ] Mock unit tests for both operations
- [ ] E2e `realm-settings`: a promotion shows with the badge, mark read clears it; axe on the tab
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): story 22; "Realm settings" (Notifications, Polling).

## Comments

**Implemented (2026-12-09).** Notes for 07, 10 and later:

- **For 07 (after merge):** call `pollRealmNotificationsSoon(queryClient, realmId)` (`src/lib/realm-notifications.ts`) in the `onSuccess` of promote, demote and revoke. It invalidates the Realm's Notifications now and again at about 3 s, so the badge and the list pick up the new one. `realmNotificationsKey(realmId)` is the query key, should a mutation want to write the cache itself. 07's mocks should prepend to `RealmRecord.realmNotifications` (newest first) with `read: false`.
- **Notification text** moved down to `src/lib/notification-text.ts`: `memberNotificationText(notification, myUserId, t)` serves the bell and Realm settings, with `t` from `useTranslation(["shell", "realms"])`. The Realm kinds' strings are in `realms` (`notifications.*`); the shared "You"/"you" stay in `shell`. The tests moved from `notifications-bell.test.ts` to `notification-text.test.ts`. Choices the spec left open: a missing or nameless actor or member reads "A User"/"a User" for a Realm kind (still "A member" for a Household one); an Operator who demoted themselves reads "{member} stepped down as an Operator" ("You stepped down…"), not "You removed you…"; a revoked Admission of the caller reads "Rui revoked your Admission to the Realm". The bell ignores Realm kinds even if it were sent one (no link to Members).
- **Polling and the badge:** `useRealmNotifications(realmId)` and `UnreadBadge` in `src/components/realm-notifications.tsx`. The query is `enabled` only when `listRealms` says the User is an Operator of that Realm, every 60 s. Both the Realm row's **Realm settings** item and the settings nav's **Notifications** link show the count (visible number, screen readers hear "Realm settings 1 unread"). A 403 `operator-required` from the poll goes through ticket 06's path: `listRealms` is refreshed, so the query turns itself off.
- **Page:** `features/realm-settings/notifications-page.tsx`, newest first as sent. Following one marks it read (optimistic, rolled back with a toast on failure, as the bell does) and opens Admissions. A kind this build doesn't know is shown as sent, with no link. `section-placeholder.tsx` still lists `notifications` in its union, left alone to avoid conflicts with 07 and 08.
- **Mocks:** `src/mocks/realm-notification-handlers.ts` (`realmNotificationHandlers`, registered after `realmHandlers` in `handlers.ts`): list and mark read, `operatorRefusal` after `realmGuard`'s 404, 404 for an unknown Notification. Seeded by `seededRealmNotifications()` in `db.ts` on The Examples in every scenario: the newest, unread, is the User's own promotion by recovery code; then Rui promoted and demoted by the User, and a nameless User's Admission revoked (all read).
- **E2e** in `e2e/realm-settings.spec.ts`: the badge on both entries, the list, axe on the tab and the open Realm row, following one clears the badge and it stays read; no `listRealmNotifications` request for `member-only`, nor on Flat in `multi-realm`, while an Operator's Household page does read it. The first test's nav assertion matches `/^Notifications/` since the link now carries the badge.
- **`?mock-demote-me` now fires on the poll:** the Realm Notifications read is Operator-only, and every page of an Operator makes it, so it's the "next Operator-only call" that the control demotes at. `lost-access`'s "demoted while in Realm settings" no longer renames first: opening General with the control is enough, the poll's 403 leaves settings with the toast. The mutation path into `handleApiError` stays covered by `api-errors.test.ts`. 07's e2e that use the control should expect the same: the demotion lands on page load, before any click.
- **`make check` under load** (07 and 08 running theirs too, load average ~20): lint, typecheck, build, audit, contract-check and image-test pass; unit tests pass (a first run had 5 s timeouts in files I didn't touch, a rerun passed all 1136). With 7 workers nearly every e2e test timed out, and one run's web server didn't start within 60 s, so I ran the whole suite with `--workers=1`. Everything passed except three in `accept-both.spec.ts` ("Accept both books both rows…", both "reversing … leg warns…"), which fail the same way on `realms` at 37a1371 without this ticket (checked with the same single-worker run). That's pre-existing, not from here.
