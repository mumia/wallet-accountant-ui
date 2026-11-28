# 05: Accept both rows of a Transfer

Status: done
Blocked by: 04
Waits on backend: no. v0.11.0 is pinned by 02.

## What to build

**Pending rows in the dialog:** the suggestions' `imported_transactions`, after the legs and before the last choice, under "Pending in {Account}". Each reads description, date, amount. Confirming one sends `{transfer_account_id, match_imported_transaction_id}`; the button reads **"Accept both"** while a row is picked. The dialog now opens when there are legs or rows.

**Rows that can't be paired yet:** a row booked after the counterpart's `open_month` (from the Accounts list) is a disabled radio with its reason, tied by `aria-describedby`: "Card's February 2026 isn't open yet. Accept alone now, and Match it when that month opens." The default pick skips disabled rows; with nothing else choosable, Accept alone is picked.

**Refusals**, each the dialog's alert with the suggestions refetched:

- 422 `NOT_A_MATCHING_ROW`: the row was taken first;
- 409 `month-not-open-yet` or `month-closed` with `account_id`: the Accounts list was stale. Name the Account.

**After Accept both:** toast "Accepted both: {row} and {Account}'s {other row}". Invalidate this Account's reads and the counterpart's To review, Transactions, balance and months.

## Acceptance criteria

- [x] Rows in the dialog, the "Accept both" button, and the disabled rows, as above
- [x] Unit test: a row's pairing state from its Booking month and the counterpart's Open month
- [x] Mock suggestions: pending rows on bank and card counterparts, opposite amount, ±7 days, closest first, each with `account_id`; Suspected duplicates left out; rows in a month not open yet included
- [x] Mock Accept with `match_imported_transaction_id`: both rows Accepted, both legs Matched; `NOT_A_MATCHING_ROW` (another Account, not pending, the row itself, another amount); `month-not-open-yet` naming the paired row's Account
- [x] E2e: Accept both, then the card's To review no longer lists its row and nothing is In transit; a disabled row with its reason; the row taken first; axe with legs, rows and a disabled row

## Spec

[spec.md](../spec.md): stories 5, 6, 9; "Accept both (ticket 05)".

## Comments

- 2026-11-28: built on `build/statement-transfers-05-accept-both`, from ticket 04's branch (#67, merged into `main`).
  - **Dialog:** the suggestions' `imported_transactions` follow the legs under "Pending in {Account}". Radio values are `leg:<id>`, `row:<id>` and Match nothing. The default pick is the first leg, else the first row that can be paired, else Match nothing; the button reads "Accept both" while a row is picked.
  - **Rows that can't be paired yet:** `waitsForMonth(row, account)` (`src/lib/transfers.ts`) is the row's Booking month when it's after the counterpart's Open month. `TransferChoice` now carries `open_month` from the Accounts list. Such a row is a disabled radio whose reason is its `aria-describedby`.
  - **Refusals:** `NOT_A_MATCHING_ROW` (and `NOT_A_MATCHING_LEG`) show as the dialog's alert and reload the suggestions. A `month-not-open-yet` or `month-closed` naming the counterpart is reworded to name it ("Credit card's December 2026 isn't open yet"), and reloads the suggestions and the Accounts list, whose Open month was stale.
  - **After Accept both:** `AcceptNote` tells the toast what happened ("Accepted both: {row} and {Account}'s {other row}."); the refetch now also invalidates the counterpart's To review.
  - **Mock:** suggestions list pending rows on bank and card counterparts (opposite amount, ±7 days, closest then ID, Suspected duplicates left out, rows in a month not open yet included). Accept takes `match_imported_transaction_id`: `MATCH_WITHOUT_TRANSFER` for either match field, `MATCH_LEG_AND_ROW`, `NOT_A_MATCHING_ROW`, the paired row's month naming its Account, then both legs booked and Matched and the paired row Accepted. `save()` keeps the changes' `importedRows`, which it used to overwrite.
  - **Tests:** `waitsForMonth` unit tests; mock tests for suggested rows, the pair Accept and each refusal; new `e2e/accept-both.spec.ts` (Accept both with a disabled row and axe; a row taken first).

- 2026-11-28: CI's e2e failed 3 tests: the mock gave every pending row its Booking date as Transaction date, so Late payment was never suggested, and the card's Payment, now suggested, opened the dialog in the "nothing on the card" test. Fixed in the mock and both e2e files. Then lint, typecheck, unit tests and 159 of 159 e2e passed locally. PR #68.
