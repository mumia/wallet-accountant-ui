# 04: Accept as a Transfer to a bank or card Account

Status: done
Blocked by: 03
Waits on backend: no. v0.11.0 is pinned by 02.

## What to build

**The per-row picker** in To review: the Transfer group lists every other cash, bank and credit card Account in the row's currency, "Transfer to Card" or "Transfer from Card" by the row's sign. `canTakeLegOn` still drops a cash Account started after the row's Transaction date; bank and card Accounts are always offered. Cash first, then bank and card, each by name. Bulk "Accept as" still has no Transfer group.

**Accepting with a bank or card Transfer chosen**

1. Fetch `transfer-suggestions?account_id={card}`.
2. **Nothing suggested:** Accept with `{transfer_account_id}`. Toast: "Accepted as a Transfer to Card. It waits In transit until Card's side is Accepted."
3. **Legs suggested:** the dialog.

**The dialog**, one component for every counterpart kind:

- title "Is this already in {Account}?" (replacing "Did you already note this in Wallet?");
- the In transit legs as radios, closest first; confirming one sends `match_transaction_id`;
- the last choice: "No, record it in Wallet now" for cash, "Accept alone. It waits In transit until Card's side is Accepted." for bank or card;
- a leg in a closed month is offered like any other;
- 422 `NOT_A_MATCHING_LEG`: alert and refetch, as today.

**After Accept:** the counterpart's Transactions, balance and months are invalidated, for every kind.

## Acceptance criteria

- [x] The picker's Transfer group, as above, unit-tested (kinds, currency, cash start dates, order)
- [x] The Accept flow and dialog wording, as above
- [x] Mock suggestions: In transit legs on any eligible counterpart (cash, bank or card)
- [x] Mock Accept with a bank or card counterpart: records only the row's leg, In transit; `match_transaction_id` Matches a statement leg; no start-date check
- [x] E2e: Accepted alone with the In transit toast and leg; a suggested leg picked, both legs Matched; Accept alone despite a suggestion; a card started after the row is offered; axe on the dialog
- [x] The cash flow's e2e still passes with the new title

## Spec

[spec.md](../spec.md): stories 1–4, 7, 10; "Accept as Transfer to a bank or card Account (ticket 04)".

## Comments

- 2026-11-28: built on `build/statement-transfers-04-transfer-to-a-statement-account`, from ticket 02's branch after #65 (ticket 03) merged into it; #66 lands both on `main`.
  - **Picker:** `transfersByCurrency` (`to-review-tab.tsx`) lists every other cash, bank and credit card Account in the row's currency, cash first then bank and card, each by name. Cash start dates still filter (`canTakeLegOn`); a leading `""` start gives rows before every cash start date the bank and card Accounts alone. `TransferChoice` (now in `to-review-query.ts`) carries the Account's kind.
  - **Accept alone:** with nothing suggested for a bank or card Account, `run` Accepts the row and `report` shows "Accepted as a Transfer to/from {Account}. It waits In transit until {Account}'s side is Accepted.", by the row's sign. The dialog's "Accept alone" choice reports the same way.
  - **Dialog:** one component for every kind, retitled "Is this already in {Account}?"; the description and the last choice (`matchNothing`) depend on whether the counterpart is cash. The query helpers' `cash…` names became `counterpart…`.
  - **Mock:** `counterpartCheck` replaces `cashCounterpart`; `bookTransfer` records only the row's leg for a bank or card counterpart, with no month or start-date check, and Matches a given leg on any counterpart. Suggestions look on cash, bank and card Accounts. `COUNTERPART_NOT_CASH` is gone.
  - **Tests:** mock unit tests for a bank or card counterpart (alone, Matching with no date window, suggestions, no start-date check); the cash e2e follows the new title and order; new `e2e/statement-transfer.spec.ts` (Accept alone, Match the card's leg, Accept alone despite a suggestion, a card started after the row).
  - Docker stopped responding while this was written, so the PR opened before any check had run; results follow on the PR.
- 2026-11-28: the first `make check` failed 3 of the new e2e tests: Main's seed has other Café de Jaren Transactions, so the locator matched four rows. Fixed by finding the leg by the Transfer it names (`f9d508b`). Then `make check` passed: lint, typecheck, 618 unit tests, build, audit, the contract check against v0.11.0, 157 of 157 e2e, and the image test. PR #67.

