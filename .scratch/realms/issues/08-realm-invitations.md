# 08: Realm Invitations

Status: ready-for-agent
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
