# 01: Adopt the Realms contract

Status: resolved (2026-12-08)
Blocked by: —
Waits on backend: yes, for the backend release that ships Realms (PR mumia/wallet-accountant#95). That release is tagged once the PR merges into `main`. Don't start until that tag exists, and pin to the full release tag, never to a branch or commit.

## Why

The backend now puts **Realms** above Households, so several families can share one instance, each managing its own Households independently. Every Household call moves under `/realms/{realm_id}`, admission is per Realm, and the Instance administrator is gone. Read these first:

- Backend spec: `../wallet-accountant/.scratch/realms/spec.md` (user stories 1–20, "Contract")
- Decision: `../wallet-accountant/docs/adr/0030-the-realm-is-the-tenant.md`
- Glossary: `../wallet-accountant/internal/households/CONTEXT.md` (Realm, Admission, Operator, Invitation kinds, Unregistered)
- Notes from the backend tickets: `../wallet-accountant/.scratch/realms/issues/*.md`, `## Comments`

The backend spec leaves the UI to its own spec. This ticket is the handoff: write `.scratch/realms/spec.md` here from it, then break it into tickets.

## What changed in the contract

**Breaking:**
- Every `/households…` path is now `/realms/{realm_id}/households…`, with no other change to its shape. That includes `createHousehold` (`POST /realms/{realm_id}/households`) and `listHouseholds`.
- `POST /memberships` (`createMembership`) is gone. Use `POST /redemptions` (`createRedemption`), which redeems any kind of code for an existing User.
- `createRegistration` and `createRedemption` now answer `Redemption`: `{ realm, household? }`. `createRegistration` no longer returns the User, so call `getMe` after registering.
- `Me` loses `is_instance_administrator`.
- A User with no Admission in any Realm is **Unregistered**. That includes one whose every Admission was revoked. They get 403 `/problems/registration-required`, and redeem a new code through `createRegistration`.

**New operations.** Every operation under `/realms/{realm_id}` answers 404 for a Realm the caller isn't admitted to, so Realms can't be discovered. The Operator-only ones answer 403 `/problems/operator-required` to an admitted non-Operator.
- `listRealms` `GET /realms` returns `RealmList`: `{ id, name, is_operator }`, in Admission order.
- `getRealm` `GET /realms/{realm_id}`; `changeRealm` `PATCH /realms/{realm_id}` takes `{ name }` (Operators only).
- `listAdmissions` `GET /realms/{realm_id}/admissions` returns `{ user_id, display_name, admitted_at, is_operator }`. `revokeAdmission` is `DELETE …/admissions/{user_id}`. Both are Operators only.
- `promoteOperator` `PUT` and `demoteOperator` `DELETE /realms/{realm_id}/operators/{user_id}`, Operators only.
- `createRealmInvitation`, `listRealmInvitations` and `revokeRealmInvitation`, under `/realms/{realm_id}/invitations`. They are Operators only and shaped like Household Invitations: the code is shown once, with `issued_by` and `expires_at`.
- `listRealmNotifications` `GET /realms/{realm_id}/notifications` and `markRealmNotificationRead`, Operators only.

**Redeeming codes.** There are four kinds of code: bootstrap, recovery, Realm and Household.
- Both redeem operations take an optional `realm_name`. It is required for a bootstrap code: the redeemer becomes the Realm's first Operator and names it. Without it the answer is 422 `/problems/realm-name-required`, and the code stays unused. So the register and redeem screens need a "name your Realm" field, shown after that 422.
- A Household code admits the redeemer to the Realm and the Household in one step (ADR-0025).

**Notifications.** `Notification.kind` gains three values. They appear only in Realm Notifications:
- `OPERATOR_PROMOTED`, with `member` and `promoted_by`. `promoted_by` is absent when a recovery code made the promotion.
- `OPERATOR_DEMOTED`, with `member` and `demoted_by`.
- `ADMISSION_REVOKED`, with `member` and `revoked_by`.

**New problem types:**
- `/problems/realm-name-required` (422)
- `/problems/invalid-realm` (422, a blank Realm name). The backend added this one beyond its spec.
- `/problems/last-operator` (409, demoting the last Operator)
- `/problems/operator-admission` (409, revoking an Operator's Admission; demote them first)
- `/problems/last-member` (409), now also from `revokeAdmission`, with `detail` naming the Household that would be emptied
- `/problems/operator-required` (403)
- `/problems/already-admitted` (409, `createRedemption` with a Realm code for a Realm you're already admitted to). Added beyond the spec.
- `/problems/already-operator` (409, `createRedemption` with a recovery code by one of that Realm's Operators). Added beyond the spec.

## What to build

- [x] Write `.scratch/realms/spec.md` here (UI user stories, screens, testing decisions) and its tickets. Use the backend spec's user stories 2, 7–20 as input.
- [ ] Move `src/api/CONTRACT_VERSION` (ticket 02) to the full release tag with `make contract-update ref=<tag>`, for example `ref=v0.18.0`.
- [ ] Update the mocks (`src/mocks/`) (ticket 02) for the moved paths, Realms, redemptions and the new problem types.

### Done when

- [ ] The UI spec and its tickets exist, and `make check` passes with `CONTRACT_VERSION` pinned to the Realms release tag

## Answer

v0.18.0 is tagged and contains PR mumia/wallet-accountant#95. Its operations match this hand-off exactly.

The UI spec is [spec.md](../spec.md), settled in a grilling on 2026-12-08. Tickets 02–10 cover the work. Ticket 02 pins v0.18.0, moves every path and rewrites the mocks, so the last two items above and the `make check` criterion land there.

## Comments
