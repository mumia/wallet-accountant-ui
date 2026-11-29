# 06: Real-stack smoke test: a card payment's names

Status: done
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

- [x] `smoke.spec.ts` runs the steps above, the existing card repayment steps still pass
- [x] `make local-smoke` passes on a fresh cluster with backend v0.12.0. Note the tag in an `## Answer`

## Answer

`make local-smoke` passed (691 s, browser test 31 s) on a fresh cluster with backend **v0.12.0** (commit 7bbd132), run from a worktree of `wallet-accountant` at that tag (`WA_REPO=<worktree> ENV_REPO=../wallet-accountant-deploy`).

## Spec

[spec.md](../spec.md): "Testing Decisions" (real-stack smoke test).

## Comments

- 2026-11-29: done. The card export is now `Date,Description,Amount,Reference,Payer,Payee,Merchant`, with a purchase (day 15, `Card purchase`, −€10.50, payee `SUMUP *CAFE LUA`, merchant `Cafe Lua`) before Payment, whose names are empty. The card's Connection maps the three names; the mapping test's headers are Line, Booking date, Description, Other party, Payee, Merchant, Bank transaction ID, Amount (no Payer: no row has one), and the purchase reads Other party `Cafe Lua`. A new step after the card's import finds the row To review as `Cafe Lua` + `Card purchase`, opens "Bank's names for Cafe Lua" (Payee `SUMUP *CAFE LUA`, Merchant `Cafe Lua`), and Accepts it as Groceries. The card's Export balance stays €100.00, so its Opening balance moves; the repayment steps compare balances before and after, so they're unchanged.
  - Running from a backend worktree needs `ENV_REPO` set as well: `local-up` looks for `../wallet-accountant-deploy` beside the backend's checkout.
