# 08: Real-stack smoke test: Match and Unmatch

Status: done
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

- [x] `smoke.spec.ts` runs the steps above
- [x] `make local-smoke` passes on a fresh cluster with the backend at the tag from ticket 02. Note the tag in an `## Answer`

## Spec

[spec.md](../spec.md): "Testing Decisions" (real-stack smoke test).

## Answer

`make local-smoke` passes (2026-12-08) on a fresh cluster with the backend at **v0.17.0** (a detached worktree of the tag as `WA_REPO`; this checkout was on `realms`, past it). The browser test took 56 s, the whole run 829 s.

## Comments

- 2026-12-08: Two departures from "What to build", both forced by the existing steps:
  - Step 6's ATM pair can't be the inseparable one: its Wallet leg was noted by hand (separable), and its bank leg is reversed and back To review by the end of the existing steps. So the old ATM row is Accepted again, Matching Wallet's hand-noted leg in its closed month (the bank's last month can't close with it To review), and the inseparable check uses a second ATM row, this month, whose Accept records Wallet's leg: Unmatch is turned off on both legs, each with its reason.
  - The "second statement Account" is the existing card. Its last month is closed before its +500.00 row (1st of this month) is imported, since a row after the Open month waits; the Accept dialog suggests the bank's leg, and "Accept alone" is picked.
- 2026-12-08: Two steps already there broke with tickets 03–04 and are fixed: the link to Wallet's Counterpart is now matched exactly (the Matched badge's name contains the Account's name), and a closed month's leg now has a ⋯ menu offering only Unmatch. Accepts with no dialog now wait for their answer (`accepted()`): To review hides the row first, and a `page.goto` straight after cancelled the request, leaving the card's purchase To review.
- 2026-12-08: Not passed yet. The run against v0.17.0 (a detached worktree, `WA_REPO=… ENV_REPO=… make local-smoke`) reached "Accept the card's side alone": that Accept stalled 20 s in the backend's idempotency reservation and answered 500. The next run failed in `local-up` with the k3d API timing out, and Docker stopped responding, so the stall is likely resource starvation, not a backend bug. To do: rerun on a healthy Docker.
- 2026-12-08: Passed on a healthy Docker, with no change to the test: the earlier stall was the machine. `make local-down` left the k3d server container `k3d-wallet-accountant-server-0` running both times; once `k3d cluster delete` removed it, once Docker couldn't kill it ("did not receive an exit event"), so a restart of Docker clears it.
