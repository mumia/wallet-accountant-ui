# 06: Real-stack smoke test: a card payment's names

Status: ready-for-agent
Blocked by: 04, 05
Waits on backend: yes, v0.12.0 on the local cluster

## What to build

Extend the real-stack smoke test (`smoke/smoke.spec.ts`) so the card's statement carries the bank's names:

1. The card export gains Payer, Payee and Merchant columns, and the card's Connection maps them (Payer, Payee, Merchant pickers).
2. The card statement gains a purchase row, e.g. payee `SUMUP *CAFE LUA`, merchant `Cafe Lua`, −€10.50 in last month. Keep the later steps' balances right.
3. The mapping test shows Other party `Cafe Lua` next to the Payee and Merchant columns.
4. In the card's To review, the row shows `Cafe Lua`; its "Bank's names" popover lists `SUMUP *CAFE LUA` and `Cafe Lua`.
5. Accept it against a Category.

The Transactions tab can't show a Ledger Transaction's Party (`AccountTransaction` has none), so the test stops at To review; the backend's own tests cover the Party on Accept.

## Acceptance criteria

- [ ] `smoke.spec.ts` runs the steps above, the existing card repayment steps still pass
- [ ] `make local-smoke` passes on a fresh cluster with backend v0.12.0. Note the tag in an `## Answer`

## Spec

[spec.md](../spec.md): "Testing Decisions" (real-stack smoke test).

## Comments
