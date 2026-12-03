# 02: Move the contract to v0.14.0 and mock Budgets

Status: ready-for-agent
Blocked by: —
Waits on backend: no. v0.14.0 is tagged.

## What to build

Move `src/api/openapi.yaml` to backend **v0.14.0** with `make contract-update ref=v0.14.0`. Nothing the UI reads or sends changes shape, so no screen changes.

- **Mock Budgets** (`src/mocks/`, MSW typed by openapi-msw): a plan per Category in `db.ts`, and handlers for `listBudgets`, `getBudget`, `changeBudget`, `setBudgetOverride`, `clearBudgetOverride`, `getBudgetMonth` and `getBudgetYear`, following the hand-off's rules and problems word for word:
  - root Income and Expense Categories only (`NOT_A_ROOT_CATEGORY`, `/problems/internal-category`, `/problems/invalid-category`); amounts ≥ 0 in the Base currency with its decimal places (`NEGATIVE_AMOUNT`, `INVALID_AMOUNT`); `getBudget` answers an empty plan for a sub-Category, an Internal Category or an unbudgeted root, 404 for another Household's;
  - a change replaces the plan from its month until the next later change; the same change again records nothing; every `NOT_FROM_JANUARY` case; overrides only in a monthly month (`NOT_MONTHLY`); `dropped_overrides`; clearing a month with no override is 204;
  - the views from the mock's booked Transactions (by Transaction date, else Booking date), rolled up under the current Category tree, Transfer legs and Opening balances left out; a yearly root without `planned`/`remaining` in a month; month nets without yearly roots, year nets with them; children with activity only; Uncategorised money and `not_converted` from fixture values.
- **Fixtures** for the seeded Household: Salary monthly; Food monthly with a raised Recurring amount and a December override; Car insurance yearly; one root with activity and no Budget.
- No merge on move yet (ticket 07).

The prototype's `Planning` module (branch `prototype/budgets`) mirrors the rules.

## Acceptance criteria

- [x] `src/api/CONTRACT_VERSION` is `v0.14.0`; `make contract-check` passes
- [x] Mock unit tests cover the hand-off's rules and examples (plan changes, January rules, overrides, dropped overrides, month and year views)
- [x] `make check` and `make e2e` pass unchanged

## Spec

[spec.md](../spec.md): "Contract and mocks (ticket 02)".

## Comments

- 2026-12-03: built on `build/budgets-02-contract-and-mock`.
  - The rules are in `src/mocks/budgets.ts` (pure, after the backend's `domain/plan.go` and `app/view.go`), the handlers in `src/mocks/budget-handlers.ts`, with the backend's check order and problem details word for word.
  - `scripts/generate-api.ts` now keeps `null` on a nullable `x-extensible-enum`, so `BudgetRoot.period` is typed `… | null`.
  - Fixtures are in 2026, where the mock's Transactions are: Salary 3,200.00 a month; Food 1,000.00 from January, 1,100.00 from April, 1,500.00 for December 2026; Car insurance (a new root with a fixed ID, so the other generated IDs don't move) 1,200.00 a year, with no Transactions; Housing and Transport have activity and no Budget. November 2026 has Uncategorised money out (from the ledger) and USD 19.99 out (a `foreignActuals` fixture).
  - A Transaction counts in its Transaction date's month; the contract's AccountTransaction always has one.
