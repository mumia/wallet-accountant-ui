# 03: Match two legs

Status: ready
Blocked by: —
Waits on backend: no. v0.16.0 is tagged.

## What to build

1. **Pin v0.16.0:** `make contract-update ref=v0.16.0`.
2. **The row menu** shows when Match…, Unmatch or Reverse… applies, in any month (Unmatch comes in ticket 05). An In transit leg gets **Match…**, then Reverse… when it applies, last and red after a separator.
3. **The Match… dialog**, as the spec describes: the Counterpart's In transit legs from every month, filtered to this Account and the exact opposite amount, closest date first, closest preselected, lock on closed months, a confirm click always. The empty state explains and links to the Counterpart's In transit legs.
4. **Request and outcomes:** `matchTransferLegs` with an `Idempotency-Key`; 201 and 200 succeed with a toast and refetch both Accounts' Transactions and months. `LEG_NOT_IN_TRANSIT` on the picked leg keeps the dialog open with an alert and refetched candidates; on this leg it closes with a toast. Other refusals toast and refetch.
5. **Mock `matchTransferLegs`** with the backend's checks in order (ticket 01's table) and `transaction_id` on the problem, plus `in_transit=true` without `booking_month` on `listAccountTransactions` if the mock doesn't do it yet.

## Acceptance criteria

- [ ] Contract at v0.16.0, `make contract-check` passes
- [ ] The ⋯ menu shows on a closed-month In transit leg with only Match…
- [ ] The dialog's candidates, order, preselection and empty state as in the spec
- [ ] Unit tests: the candidate filter and order; which items a row's menu gets
- [ ] Mock and its unit tests for every refusal and the 200/201 split
- [ ] E2e: one candidate; several; none; a closed-month leg; the picked leg taken elsewhere; this leg taken elsewhere; axe on the dialog
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): stories 1–6; "The row menu"; "The Match… dialog".

## Comments
