# 03: Redeem every kind of code

Status: ready-for-agent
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
