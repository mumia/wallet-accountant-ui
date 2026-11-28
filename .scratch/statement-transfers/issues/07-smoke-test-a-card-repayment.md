# 07: Real-stack smoke test: a card repayment

Status: done
Blocked by: 05, 06
Waits on backend: yes, v0.11.0 on the local cluster

## What to build

Extend the real-stack smoke test (`smoke/`) with a card repayment:

1. Add a credit card Account "Card" with a Connection, and import a card statement with a +amount "Payment" row, besides the bank statement whose row repays it.
2. In the bank's To review, Accept the repayment row as a Transfer to Card, choosing **Accept both** with the card's Payment row.
3. Check that Card's To review no longer lists Payment, both balances moved, and neither Account has a leg In transit.
4. Reverse the card leg. Check that the bank leg is In transit and Payment is back in Card's To review.
5. Accept Payment again, Matching the bank's In transit leg, and check nothing is In transit.

## Acceptance criteria

- [x] `smoke.spec.ts` runs the steps above after the existing ones
- [x] `make local-smoke` passes on a fresh cluster with backend v0.11.0. Note the tag in an `## Answer`

## Spec

[spec.md](../spec.md): "Testing Decisions" (real-stack smoke test).

## Answer

`make local-smoke` passed on a fresh cluster on 2026-11-28 (672 s; the browser test 29 s), with backend **v0.11.0**: the `wallet-accountant` checkout was at `8fe5c26`, one commit after the tag, which changes only `.github/workflows/smoke.yaml` and a doc.

## Comments

- 2026-11-28: built on `build/statement-transfers-07-smoke-card-repayment`, from `main` after #69.
  - **Steps:** after the ATM Transfer, while the bank's last month is reopened: add the credit card Account "Smoke card" with a Connection and import its statement (Payment, +€200.00, the 28th); import the bank's repayment row (−€200.00, the 27th); Accept it as a Transfer to the card with **Accept both**; check the card's To review, both balances (read again until projected) and "In transit only (0)" on both; reverse the card leg and check the new warning, the bank leg In transit and Payment back To review; Accept Payment again Matching the bank's leg, and check nothing is In transit.
  - **Also fixed:** the ATM step still looked for the cash dialog's old title, "Did you already note this in Wallet?". Ticket 04 renamed it "Is this already in Wallet?", and the smoke test hadn't run since, so the first run failed there.
