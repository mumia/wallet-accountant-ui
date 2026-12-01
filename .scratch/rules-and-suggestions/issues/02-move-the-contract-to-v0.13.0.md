# 02: Move the contract to v0.13.0

Status: in-progress
Blocked by: —
Waits on backend: no. v0.13.0 is tagged.

## What to build

Move `src/api/openapi.yaml` to backend **v0.13.0** with `make contract-update ref=v0.13.0`. Nothing the UI reads or sends changes shape, so no screen changes.

- **Mocks:** pending Imported transactions in `db.ts` carry `category_suggestions` from fixture data, with no logic: one Learned (Mercadona → Groceries), one Conflict (Amazon: Household from one Rule, Shopping from two), three Similar (Cafe Lua), one Rule (salary), one single Similar, and one with `[]`. Fixture Rules exist only as IDs for now; ticket 03 adds storage. Rows in any other state carry none.
- The mock leaves `category_source` out until ticket 04.

## Acceptance criteria

- [x] `src/api/CONTRACT_VERSION` is `v0.13.0`; `make contract-check` passes
- [x] The mock's pending rows carry the fixture suggestions; other states carry none
- [x] `make check` and `make e2e` pass unchanged

## Spec

[spec.md](../spec.md): "Contract and mocks (ticket 02)".

## Comments

- 2026-12-01: built on `build/rules-and-suggestions-02-contract-v0.13.0`, from `main` at `0bf1a9a`.
  - `make contract-update ref=v0.13.0`; `make contract-check` passes.
  - **Fixtures use the mock's own Categories,** not the prototype's: Jumbo is Learned (Groceries); Bol.com is the Conflict (Groceries from two Rules, Housing from one); Café de Jaren has three Similar (Eating out, Food, Groceries); the salary is a Rule (Salary); NS Reizigers is a single Similar (Transport). Every other pending row has `[]`. They're resolved by Category name when the scenario is built (`withSuggestions` in `db.ts`), since Category IDs are generated per scenario. Rule IDs are `fixtureRuleIds`.
  - **Only the listing shows them** (`shown(…, listed)` in `imported-transaction-handlers.ts`): pending rows there carry `category_suggestions`, `[]` when none; other states and every command's answer (Keep, Accept) leave them out, as the backend does.
  - `make lint`, `make typecheck`, `make test` (664) pass. `make e2e`: 163 pass, 1 fails, also on `main`: `transactions.spec.ts` "the tab opens on the open month" expects "Next month" disabled on November 2026, but today is 2026-12-01, so December is offered. Not this ticket's; it needs its own fix.
- 2026-12-01: the failing e2e is fixed in #76 (the test pins the clock at 22 Nov 2026); this branch is built on it. `make e2e`: 164 pass.
