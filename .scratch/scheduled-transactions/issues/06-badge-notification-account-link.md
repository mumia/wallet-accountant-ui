# 06: The Match badge, reversals, the Notification and the Account link

Status: ready-for-agent
Blocked by: 04, 05
Waits on backend: no. v0.15.0 is tagged.

## What to build

- **Match badge** in `TransactionsTable`'s description cell, beside Reversed: "Rent · 1 Mar" from `scheduled_match`, linking to the Scheduled transaction's page. Not in To review.
- **After reversing a Transaction**, invalidate the Occurrence queries at once and again about 3 s later (the backend Unmatches eventually; the mock does it after a short delay).
- **`MISSING_PAYMENT` Notification** in `notifications-bell.tsx`: "{name} ({expected_amount}) expected on {date} hasn't arrived", from the Notification's own `name`, linking to the Occurrences tab with `occurrence={scheduled_transaction_id}:{occurrence_date}`.
- **Account ⋯ menu** (`account-area.tsx`): **Scheduled transactions**, opening the list filtered by that Account.

## Acceptance criteria

- [ ] A Matched fixture Transaction shows "Rent · 1 {month}" and the link opens Rent's page
- [ ] Confirming a suggestion makes the badge appear on the Transaction in the Account's Transactions tab
- [ ] Reversing a Matched Transaction brings its Occurrence back to the work list without a manual reload
- [ ] The bell shows "Salary (+3,000.00) expected on … hasn't arrived" and clicking it highlights the Occurrence
- [ ] The Account menu link opens the filtered list
- [ ] axe passes on the Transactions tab with a badge and the bell with the Notification
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 19, 23; "The Match badge, reversals, the Notification and the Account link (ticket 06)".

## Comments

- 2026-12-05 (from ticket 02): `src/features/shell/notifications-bell.test.ts` skips `MISSING_PAYMENT` in its contract-drift test (`notYetShown`); drop that once the bell words it. `e2e/notifications.spec.ts` asserts it as an unknown kind: change that too.
