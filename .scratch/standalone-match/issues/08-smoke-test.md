# 08: Real-stack smoke test: Match and Unmatch

Status: ready
Blocked by: 05
Waits on backend: yes, the release from ticket 02.

## What to build

Extend `smoke/smoke.spec.ts` after the existing steps:

1. Accept a −500.00 row on the bank Account alone as a Transfer to a second statement Account on the last day of last month, and its +500.00 row there alone on the first of this month. Both In transit.
2. Close last month on the bank Account.
3. Match the closed-month leg to the other: both show Matched; the badge opens the other leg.
4. Unmatch: both In transit again, the month still closed.
5. Match them again.
6. On the existing ATM Transfer to Wallet, check Unmatch is turned off on both legs.

## Acceptance criteria

- [ ] `smoke.spec.ts` runs the steps above
- [ ] `make local-smoke` passes on a fresh cluster with the backend at the tag from ticket 02. Note the tag in an `## Answer`

## Spec

[spec.md](../spec.md): "Testing Decisions" (real-stack smoke test).

## Comments
