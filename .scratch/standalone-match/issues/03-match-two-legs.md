# 03: Match two legs

Status: done
Blocked by: —
Waits on backend: no. v0.16.0 is tagged.

## What to build

1. **Pin v0.16.0:** `make contract-update ref=v0.16.0`.
2. **The row menu** shows when Match…, Unmatch or Reverse… applies, in any month (Unmatch comes in ticket 05). An In transit leg gets **Match…**, then Reverse… when it applies, last and red after a separator.
3. **The Match… dialog**, as the spec describes: the Counterpart's In transit legs from every month, filtered to this Account and the exact opposite amount, closest date first, closest preselected, lock on closed months, a confirm click always. The empty state explains and links to the Counterpart's In transit legs.
4. **Request and outcomes:** `matchTransferLegs` with an `Idempotency-Key`; 201 and 200 succeed with a toast and refetch both Accounts' Transactions and months. `LEG_NOT_IN_TRANSIT` on the picked leg keeps the dialog open with an alert and refetched candidates; on this leg it closes with a toast. Other refusals toast and refetch.
5. **Mock `matchTransferLegs`** with the backend's checks in order (ticket 01's table) and `transaction_id` on the problem, plus `in_transit=true` without `booking_month` on `listAccountTransactions` if the mock doesn't do it yet.

## Acceptance criteria

- [x] Contract at v0.16.0, `make contract-check` passes
- [x] The ⋯ menu shows on a closed-month In transit leg with only Match…
- [x] The dialog's candidates, order, preselection and empty state as in the spec
- [x] Unit tests: the candidate filter and order; which items a row's menu gets
- [x] Mock and its unit tests for every refusal and the 200/201 split
- [x] E2e: one candidate; several; none; a closed-month leg; the picked leg taken elsewhere; this leg taken elsewhere; axe on the dialog
- [x] `make check` passes

## Spec

[spec.md](../spec.md): stories 1–6; "The row menu"; "The Match… dialog".

## Comments

- 2026-12-08: built on `build/match-two-legs`, from `main` after #108.
  - **Contract:** pinned at v0.16.0 (`make contract-update ref=v0.16.0`).
  - **Menu:** `rowActions` (`transactions-table.tsx`) decides what the ⋯ menu offers: Match… on an In transit leg in any month, then Reverse… under a separator when it applies. A Matched leg in a closed month still gets no menu, until Unmatch comes in ticket 05.
  - **Dialog:** `match-dialog.tsx`. The candidates come from `inTransitLegsQuery` (`lib/account-transactions.ts`: every page of `in_transit=true` without `booking_month`, `staleTime: 0`), filtered and sorted by `matchCandidates` (`lib/transfers.ts`). The exact opposite amount is checked with `areOpposite` (`lib/money.ts`). Each radio's name is the row label, plus ", closed" when locked. The empty state links to the Counterpart's Transactions in this leg's month with In transit only, the interim link until ticket 07.
  - **Request:** `useMatch` (`transactions-query.ts`) refetches both Accounts' Transactions and month reads whatever the outcome, so after `LEG_NOT_IN_TRANSIT` on the picked leg the candidates are already fresh when the alert shows.
  - **Mock:** `src/mocks/match-handlers.ts`, the backend's checks in its order with its detail strings. `MockState.matches` keeps `confirmed_by`/`confirmed_at` for Matches it records, so a 200 replay gives the same body. `matchOf` builds a Match from its legs, ready for ticket 04's `getMatch`. The mock already supported `in_transit=true` without `booking_month`.
  - **Tests:** unit tests for `matchCandidates`, `areOpposite`, `rowActions` and the mock (every refusal, the check order, 200/201, 400). Six e2e tests in `e2e/match-transfer-legs.spec.ts`, with axe on the dialog. The e2e can't read the request body behind MSW, so it checks only the `Idempotency-Key` header. `make check` passed: lint, typecheck, 1052 unit tests, build, audit, the contract check, 259 of 259 e2e, and the image test.
