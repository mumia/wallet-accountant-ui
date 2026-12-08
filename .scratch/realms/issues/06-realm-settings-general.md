# 06: The Realm settings shell and General

Status: ready-for-agent
Blocked by: 04
Waits on backend: no.

## What to build

1. **Routes:** `/realms/$realmId/settings/{general,admissions,invitations,notifications}`, `/settings` redirecting to `general`. Admissions, Invitations and Notifications are placeholders until tickets 07–09.
2. **Shell:** the same sidebar; on settings routes the nav lists the four sections, plus **Back to {Household}** when there's a last Household in this Realm.
3. **Entry points:** **Realm settings** in the Realm row for Operators (with or without the dropdown), and the Operator link on the `/realms/$realmId` empty state.
4. **Gating:** a non-Operator (per `listRealms`) is redirected to `/realms/$realmId`. 403 `operator-required` from any settings call invalidates `listRealms`, redirects there, and toasts "You're no longer an Operator of this Realm."
5. **General:** rename with `changeRealm` (`invalid-realm` inline; `listRealms` and `getRealm` refetched); the Realm ID read-only with a copy button and the line about `bootstrap --realm` recovery.
6. **Landing after bootstrap or recovery** (ticket 03's interim) now goes to Realm settings.
7. **Mocks:** `changeRealm` with `invalid-realm` and `operator-required`; the `mock-demote-me` control.

## Acceptance criteria

- [ ] Operators reach settings from the Realm row and the empty state; non-Operators can't, even by URL
- [ ] Renaming updates the Realm row
- [ ] Mock unit tests for `changeRealm`
- [ ] E2e `realm-settings`: gating; rename and `invalid-realm`; copy the Realm ID; axe on General. E2e `lost-access`: demoted while in settings
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): stories 11, 14, 15, 25; "Realm settings" (Same shell, Gating, General); "Losing your place".

## Comments
