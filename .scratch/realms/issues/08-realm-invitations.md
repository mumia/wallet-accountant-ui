# 08: Realm Invitations

Status: resolved
Blocked by: 06
Waits on backend: no.

## What to build

1. **Generalise** `InviteDialog`, `OpenInvitations` and `RevokeInvitationDialog` (`src/features/members/`) over an *invitation scope*: the list, create and revoke queries, the cache key, and the copy text. The Household scope keeps today's behaviour and strings.
2. **The Invitations tab** uses a Realm scope over `createRealmInvitation`, `listRealmInvitations` and `revokeRealmInvitation`. The code is shown once; the link is `/join?invitation_code=…`.
3. **Mocks:** the three operations, shaped like the Household ones, `operator-required` for non-Operators; redeeming a Realm code admits to the Realm and no Household.

## Acceptance criteria

- [ ] Household Invitations behave exactly as before (existing e2e unchanged)
- [ ] Issue, list and revoke Realm Invitations; the code shows once
- [ ] Mock unit tests for the three operations
- [ ] E2e `realm-settings`: issue, copy, revoke; axe on the tab and dialogs
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): story 19; "Realm settings" (Invitations).

## Comments

**Implemented (2026-12-09).** Notes for 10 and later:

- **Invitation scope:** `src/components/invitation-scope.ts` (`InvitationScope`: `list` query options, whose key issuing and revoking invalidate; `issue()`; `revoke(invitationId)`; `text`, every string already translated). `invitationScope(...)` types a scope with its own query key. `InviteDialog`, `OpenInvitations`, `RevokeInvitationDialog` and `dateAndTime` moved from `features/members/` to `src/components/` and take a `scope`; mutations call the fetch client (`unwrap` / `noContent`), so the Idempotency-Key middleware and the global error path still apply.
- **Scopes:** `useHouseholdInvitations(householdId)` in `features/members/household-invitations.ts` (strings stay in `members`, the "also admitted to {Realm}" line included); the Realm's in `features/realm-settings/invitations-page.tsx` (`InvitationsPage`, strings in `realms.invitations.*`). The route `settings/invitations.tsx` renders it; `SectionPlaceholder` still accepts `"invitations"`, unused now.
- **Mocks:** `src/mocks/realm-invitation-handlers.ts` (create, list, revoke; 404 for a Realm you're not admitted to, then `operatorRefusal`). Realm Invitations live in a top-level `MockState.realmInvitations` keyed by Realm ID, like the Households' `invitations`, not in `RealmRecord` (its unused `realmInvitations` field is gone): a code must survive `withoutAdmission` to be redeemable by the mock User. `createRedemption`/`createRegistration` redeem an issued Realm code as kind `REALM` (admitted, no Household; `already-admitted` if admitted, code unused). `realm-handlers.ts` and `realm-invitation-handlers.ts` import each other (functions only).
- **Tests:** `src/mocks/realm-invitation-handlers.test.ts`; e2e `realm-settings.spec.ts` "an Operator issues a Realm Invitation…" (issue, link and code shown once, copy both, listed as "you" without the code, revoke; axe on the tab, both dialog steps and the revoke dialog). `invitations.spec.ts` unchanged and passing.
