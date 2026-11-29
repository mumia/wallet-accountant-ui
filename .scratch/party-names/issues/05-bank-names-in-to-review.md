# 05: Show the bank's names in To review

Status: done
Blocked by: 03
Waits on backend: no. v0.12.0 is pinned by 02.

## What to build

**When:** `bankNamesSayMore(party, bankNames)` in `src/lib/` is true when `bank_names` has a name that differs from the Party, compared trimmed and ignoring case. A missing Party differs from any name.

**The button:** after the Party in the To review cell (`review-table.tsx`), a small icon button (lucide `InfoIcon`) named "Bank's names for {party}", shown only when `bankNamesSayMore` is true. It opens a popover (`components/ui/popover`):

- title "Names from the bank";
- Payer, Payee and Merchant, each only when present, with the name as the bank gave it;
- one line, the same on every row: "The Other party is the merchant if the bank gave one; otherwise who was paid for money out, or who paid for money in."

**Never** say which bank name became the Party: the rule lives in the backend alone.

The mock's fixtures (`db.ts`) gain a card row (`Cafe Lua` via `SUMUP *CAFE LUA`), a salary row (payer `ACME LDA`, payee `Me`) and a row with only a payee, for the tests below.

## Acceptance criteria

- [x] `bankNamesSayMore` unit-tested: no bank names; only the Party; a different payee; a case or spacing difference only; no Party
- [x] Review table tests: the button only when the bank names say more; the popover's names and rule
- [x] E2e: the card row shows "Cafe Lua" and its popover lists all three names; the salary row shows "ACME LDA"; the payee-only row has no button; the popover opens and closes by keyboard, focus back on the button; axe with the popover open
- [x] `make check` passes

## Spec

[spec.md](../spec.md): stories 1–3; "Bank names in To review (ticket 05)".

## Comments

- 2026-11-29: done. `bankNamesSayMore` in `src/lib/bank-names.ts`; the button and popover in `src/features/to-review/bank-names-popover.tsx`, after the Party in `review-table.tsx`. The popover lists the names in a `<dl>` (Payer, Payee, Merchant) with the rule as its description; base-ui returns focus to the button on close.
  - Fixtures: Main gains three Pending rows in November: Card payment 2111 (Party Cafe Lua; payer SAM, payee SUMUP *CAFE LUA, merchant Cafe Lua), Salary November (ACME LDA; payer ACME LDA, payee Me) and Direct debit 88412 (Vattenfall, payee only). The card row has a payer so its popover lists all three names, as the e2e asks. Main's To review count goes from 7 to 10, so the counts in `to-review.spec.ts` and `shell.spec.ts` follow.
  - `make check` (661 unit tests, 164 e2e) passes.
