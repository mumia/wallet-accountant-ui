# 03: Redeem every kind of code

Status: resolved
Blocked by: 02
Waits on backend: no.

## What to build

1. **Name your Realm** on `/register` and `/join`: on 422 `realm-name-required`, keep the code, reveal the required field with its explanation, resubmit with `realm_name`. 422 `invalid-realm` shows on the field.
2. **Landing:** a bootstrap or recovery redemption (Operator, no Household) lands in Realm settings once ticket 06 exists; until then `/realms/$realmId`. Save the last location first.
3. **Refusals on `/join`:** `already-admitted` and `already-operator` show an alert with **Go to your Realms** (`/`).
4. **Household Invitation copy:** the invite dialog's first step adds "They'll also be admitted to {Realm name}."
5. **Mocks:** `BOOTSTRAP-2026` answers 422 `realm-name-required` without `realm_name` and stays unused; `invalid-realm` for a blank name; `already-admitted` for `REALM-2026` in a Realm you're in; `already-operator` for `RECOVERY-2026` when you're an Operator. Redeeming the bootstrap code creates the Realm with you as its Operator.

## Acceptance criteria

- [ ] Every kind of code works on both pages, and lands as the spec says
- [ ] The Name your Realm field appears only after the 422, and the code isn't asked for again
- [ ] Unit tests: where each redemption lands
- [ ] Mock unit tests for each problem above
- [ ] E2e `redeem`: each kind of code on `/register` and `/join`; Name your Realm and `invalid-realm`; `already-admitted`; `already-operator`; axe on the Name your Realm step
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): stories 7–13; "Redeeming codes".

## Comments

**Implemented (2026-12-09).** Notes for later tickets:

- **Name your Realm** lives in `features/first-run/realm-name-step.tsx`: `useRealmNameStep()` (whether it was asked, the `realmName` schema, `realm_name` for the body, `handle(error, form)` for `realm-name-required` and `invalid-realm`) and `RealmNameField`, shared by `/register` and `/join`. The field is required (1–200 characters) but not trimmed client-side, so a blank name reaches the backend and its `invalid-realm` shows on the field.
- **Strings** went into `firstRun` (`realmName.*`, `join.yourRealms`) and `members` (`invitations.inviteDialog.admitted`), not a new `realms` namespace: 04 and 05 run in parallel and would each add the same new file. Whoever creates `realms` can move them.
- **Landing:** `landAfterRedemption` is unchanged; the Operator branch still lands on `/realms/$realmId`. Ticket 06 points it at Realm settings (one test in `redemption-destination.test.ts` to flip).
- **Refusals on `/join`** map the problem type to its link (`refusalLinks` in `join-page.tsx`): `already-a-member` keeps Go to your Households, `already-admitted` and `already-operator` get Go to your Realms; both link to `/`.
- The mocks already had every problem from ticket 02; this ticket only added assertions (the refusals leave the code unused and admit to nothing; `invalid-realm` on `/registrations`).
- E2e: `e2e/redeem.spec.ts`; the invite dialog's Realm line is asserted in `e2e/invitations.spec.ts`.
