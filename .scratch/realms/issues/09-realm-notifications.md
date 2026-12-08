# 09: Realm Notifications

Status: ready-for-agent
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
