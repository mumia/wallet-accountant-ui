# 02: Move the contract to v0.15.0 and mock Scheduled transactions

Status: ready-for-agent
Blocked by: —
Waits on backend: no. v0.15.0 is tagged.

## What to build

Move `src/api/openapi.yaml` to backend **v0.15.0** with `make contract-update ref=v0.15.0`. Nothing the UI reads or sends changes shape, so no screen changes.

- **Check the Notifications bell** still shows an unknown kind (the raw kind, not clickable) and that nothing sorts or dates Notifications by ID: a `MISSING_PAYMENT` Notification's ID is a UUIDv5.
- **Mock Scheduled transactions** (`src/mocks/`, MSW typed by openapi-msw): pure rules in `scheduled.ts` (with tests), state in `db.ts`, handlers in `scheduled-handlers.ts` for every operation under the `Scheduled transactions` and `Forecast` tags, following the hand-off's rules and problems word for word, in the backend's check order (its spec's ticket 02 comment):
  - terms and recurrences (`ONCE`, `WEEKLY`, `MONTHLY` with the last-day rule, `YEARLY` with 29 February; `0` means "not given"; defaults read back filled in); `occurrences` turned into an `end_date`; a change replacing every term from `from_date`; the same change recording nothing; `SETTLED_OCCURRENCE` on a change or an end; `INVALID_RECURRENCE` for a `from_date` before the start; delete refused (409) once ever Matched or Skipped; a deleted one is 404;
  - `listScheduledTransactions` by name, with `account_id` also listing those with it as the latest term's Counterpart Account, and `next_occurrence`;
  - states against the real "today" (UTC date); suggestions ranked by date then amount distance, taken greedily over every unsettled Occurrence from its start up to today + 31 days; `listOccurrences` (Overdue and Due from any date, Upcoming up to `until`, default today + 30, 400 before today or beyond 12 months); `listScheduledTransactionOccurrences` (every state, ≤ 24 months);
  - Match, Confirm all (one outcome per item, in order, `NOT_FOUND` for a missing Scheduled transaction), Unmatch, Skip, Unskip, with the `invalid-occurrence-match` reasons and statuses (409 `OCCURRENCE_SETTLED`, `TRANSACTION_ALREADY_MATCHED`; 422 `NOT_A_CANDIDATE`, `NO_SUCH_OCCURRENCE`);
  - `scheduled_match` on Transactions in `listAccountTransactions` and the single-Transaction answers; reversing a Matched Transaction Unmatches its Occurrence after a short delay;
  - `getForecast`: per Account, the booked balance plus every Occurrence that isn't Matched, Skipped or suggested, at its expected amount on its date (Due and Overdue today), Scheduled Transfers on both Accounts; `lowest` the first lowest day; `pending` from the mock's pending Imported rows; an Account awaiting its first import with no `balance`, an empty `series`, no `lowest`; `total` over Base-currency Accounts with a balance (zero every day when none); `not_converted`.
- **Fixtures** for the seeded Household, **dated relative to today**: Rent (started 14 months ago, monthly on the 1st, tolerance 5.00, Party, a change to a higher amount two months ahead, Matched until last month, this month's bank row suggested); Salary (last month's Overdue, no suggestion); Phone (Upcoming); Gym (recorded today, Due, with a suggestion, never settled); a Scheduled Transfer to Savings; Car insurance (yearly, more than 30 days ahead); one Ended; a `MISSING_PAYMENT` Notification for the Overdue Salary. Keep the unknown-kind Notification fixture.

The prototype's `Planning` module (branch `prototype/scheduled-transactions`) mirrors the rules.

## Acceptance criteria

- [ ] `src/api/CONTRACT_VERSION` is `v0.15.0`; `make contract-check` passes
- [ ] Mock unit tests cover the hand-off's rules and examples: the two-term Rent, the refused change, the work list with a suggestion, Confirm all with one stale item, delete refused after Unmatch, the Forecast example's numbers (Overdue lands today, a suggested one left out, a Transfer moving both Accounts, a no-balance Account, `not_converted`)
- [ ] The bell shows the `MISSING_PAYMENT` fixture without crashing (as an unknown kind until ticket 06)
- [ ] `make check` and `make e2e` pass unchanged

## Spec

[spec.md](../spec.md): "Contract and mocks (ticket 02)".

## Comments
