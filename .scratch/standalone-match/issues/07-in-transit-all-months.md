# 07: In transit only under All months (optional)

Status: ready
Blocked by: —
Waits on backend: no. `in_transit=true` without `booking_month` is already supported.

## What to build

Enable the "In transit only" chip under All months. It reads `listAccountTransactions?in_transit=true` without `booking_month` through the All months list (virtual, paged), with no count on the chip. "Uncategorised only" stays turned off there, and the hint names only it. Empty state: "Nothing on {Account} is In transit ✓".

Optional: drop it if it doesn't feel needed once 03 has landed.

## Acceptance criteria

- [ ] The chip under All months, and the URL keeps `in_transit` with `booking_month=all`
- [ ] Mock `in_transit=true` without `booking_month` returns legs from every month
- [ ] E2e: legs from several months; the empty state; axe
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): story 12; "In transit only under All months".

## Comments
