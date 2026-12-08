# Spec: Matching and Unmatching Transfer legs directly (UI)

Status: ready (2026-12-08). Tickets 03 and 06–07 can start now; 04, 05 and 08 wait on the backend request in ticket 02.

This is the UI half of the backend's standalone-match work. The backend sources are:

- its spec, `../wallet-accountant/.scratch/standalone-match/spec.md`, and its `## Comments`;
- ADR-0026, the *Amended (standalone Match)* bullet;
- the hand-off, [ticket 01](issues/01-backend-hand-off.md), which lists every API change since v0.15.0.

The backend released all of it in **v0.16.0**. The UI also asks the backend for two small additions (ticket 02), see "Contract".

Domain terms come from `../wallet-accountant/internal/ledger/CONTEXT.md` and `../wallet-accountant/internal/sharedkernel/CONTEXT.md`:

- **Transfer leg** (avoid "side", "half", "mirror transaction");
- **In transit** (avoid "pending", "unmatched", "open");
- **Match** (avoid "duplicate", "merge", "reconciliation");
- **Unmatch**, the verb Occurrences already use.

"Inseparable" is the backend spec's word, not a glossary term. On screen, say what it means.

## Problem Statement

Two legs of one Transfer can end up booked but not linked, both In transit:

- each was Accepted alone and never paired;
- one leg of a Matched pair was reversed and Accepted again.

Today the only fix is to reverse one leg and Accept it again, and only while its month is open. Money that left the bank on 31 March and reached savings on 2 April can't be linked once March is closed.

A wrong Match can't be fixed in a closed month at all. And nothing on screen says a leg is Matched, or to which leg: the In transit badge just disappears.

## Solution

- **Match…** in the row's ⋯ menu on any In transit leg, in any month, opens a dialog listing the only legs the backend will accept, and Matches on confirm.
- A **Matched** badge on a Matched leg links to the other leg, highlighted on its Account.
- **Unmatch** in the row's ⋯ menu on a Matched leg, in any month, after a short confirm. For an inseparable Match it shows turned off, with the reason and a pointer to Reverse….
- The To review note after Accept as Transfer mentions Match as the second way out of In transit.
- "In transit only" works under All months, to find stragglers across months.

## User Stories

### Match

1. As a member, I want to Match an In transit leg to the other Account's leg, so that a Transfer Accepted in two halves is linked without reversing anything.
2. As a member, I want to Match legs in closed months, so that money that left on 31 March and arrived on 2 April can be linked after March is closed.
3. As a member, I want the Match dialog to list only the legs that can be Matched to this one, closest date first, so that I don't pick one the backend will refuse.
4. As a member, I want to be told why there's nothing to Match, and be taken to the other Account's In transit legs, so that I can see what's missing.
5. As a member, I want to confirm the Match even when there's only one candidate, so that a misclick doesn't link the wrong legs.
6. As a member, I want to be told when a leg was Matched or reversed elsewhere while I was choosing, so that I pick another rather than seeing a cryptic error.

### Matched legs

7. As a member, I want a Matched leg to say "Matched", so that I can tell it from an ordinary Transaction and from an In transit leg.
8. As a member, I want "Matched" to take me to the other leg, highlighted on its Account, so that I can check the pairing is right.

### Unmatch

9. As a member who paired two legs the wrong way round, I want to Unmatch them, in any month, so that I can Match them correctly without reversing anything.
10. As a member, I want to confirm an Unmatch, and be told nothing is reversed, so that I don't trip it by accident.
11. As a member, I want Unmatch turned off with the reason for a cash leg recorded with its bank row, or for cash ↔ cash, so that I know Reverse is the fix there.

### Finding legs In transit

12. As a member, I want "In transit only" under All months, so that I can find every leg still In transit on an Account without checking month by month.
13. As a member who just Accepted a row as a Transfer, I want to be told it can be Matched later, so that I know it doesn't have to wait for the other side's Accept.

## Implementation Decisions

### Contract

- **Ticket 03** pins **v0.16.0** (`make contract-update ref=v0.16.0`): `matchTransferLegs`, `unmatchTransferLegs`, `/problems/match-inseparable`, `NOT_A_TRANSFER_LEG`, `LEG_NOT_IN_TRANSIT` and `TransferProblem.transaction_id`.
- **Ticket 02** asks the backend for two additive changes, in the release after v0.16.0:
  - **`booking_date` on `MatchLeg`**, so the Matched badge can open the other leg's month. No endpoint returns a single Transaction, and the Transactions list only highlights a row in the month it shows.
  - **A per-row flag on `listAccountTransactions`**, provisionally `match_inseparable: boolean`: true when the row's Match would be refused by `unmatchTransferLegs` with 409. Meaningful only with `match_id`. The backend names it.
- **Ticket 04** re-pins to that tag.

### The row menu

- Today the ⋯ menu shows only when Reverse… applies (open month, not a reversal pair, not the Opening balance). It now also shows when Match… or Unmatch applies, in any month.
- **In transit leg** (`isInTransit`): **Match…**, then Reverse… when it applies.
- **Matched leg** (`match_id` set, not reversed): **Unmatch**, then Reverse… when it applies.
- Reverse… stays last, red, after a separator.
- A row with nothing to offer has no menu, as today.

### The Match… dialog

- **Title:** "Match this leg to {Counterpart}'s", with this leg's date, description and amount under it.
- **Candidates:** `listAccountTransactions` on the Counterpart Account with `in_transit=true` and **no `booking_month`**, keeping only rows whose `counterpart_account_id` is this Account and whose `amount` is the exact opposite (same currency). Fetched fresh when the dialog opens (`staleTime: 0`).
- **Order:** closest booking date to this leg's first; ties by booking date, earlier first.
- **Display:** a radio group named by the title; each option shows booking date, description and amount, with the lock when its month is closed on the Counterpart.
- **One candidate:** preselected. **Several:** the closest preselected. **Match** confirms; there's always a confirm click.
- **No candidates:** "No leg on {Counterpart} is In transit for {amount} to or from {Account}." with a link to {Counterpart}'s Transactions, All months, In transit only (ticket 07; until it lands, the Counterpart's Transactions in this leg's month with In transit only).
- **Request:** `matchTransferLegs` with both IDs and an `Idempotency-Key`. 201 and 200 are both success.
- **After success:** close, toast "Matched with {Counterpart}'s {date} leg.", and refetch both Accounts' Transactions and months (In transit counts), as Reverse already does for a leg's Counterpart.
- **Refusals (422 `invalid-transfer`):**
  - `LEG_NOT_IN_TRANSIT` naming the **picked** leg: keep the dialog open, refetch the candidates and both Accounts' rows, and show "That leg was just Matched or reversed elsewhere. Pick another."
  - `LEG_NOT_IN_TRANSIT` naming **this** leg: close the dialog, refetch, toast "This leg was just Matched or reversed elsewhere."
  - `NOT_A_TRANSFER_LEG` or `NOT_A_MATCHING_LEG`: the usual error toast, close, refetch. They can't happen from the filtered list except through a race.

### Matched legs in Transactions

- A Matched leg (`match_id` set, not reversed) shows a **Matched** badge in the Category cell, where In transit shows on an In transit leg. "Transfer to **Savings**" already names the Account, so the badge says only "Matched".
- **The badge is a link.** On click, `getMatch`, pick the leg whose `account_id` isn't this one, and navigate to that Account's Transactions with `booking_month` from its `booking_date` and `transaction_id` to highlight it. `getMatch` is called on click only, never per row.
- **404** on click: the Match is gone (Unmatched or reversed elsewhere). Toast "This Match was just removed." and refetch this Account's rows.
- The cash leg recorded by Accept as Transfer is Matched too, so it gets the badge.

### Unmatch

- **Turned off** when the row's `match_inseparable` is true, with the reason under it in the menu:
  - this row has `created_by_transfer`: "This cash leg was recorded with its bank row. Reverse that row instead.";
  - otherwise, when both Accounts are cash: "Cash legs are recorded together. Reverse one instead.";
  - otherwise: "Reversing either leg reverses the other. Reverse one instead." (the bank leg of an automatic cash leg).
  
  When Reverse… applies, it's right there in the same menu. In a closed month, the reason adds "{Month} is closed: reopen it first."
- **Confirm dialog:** "Unmatch these legs?" / "Both go back to In transit. Nothing is reversed, and no balance changes." / Cancel, Unmatch.
- **Request:** `unmatchTransferLegs` with the row's `match_id`.
- **204:** toast "Unmatched. Both legs are In transit again.", refetch both Accounts' Transactions and months.
- **404:** toast "This Match was already removed.", refetch.
- **409 `match-inseparable`:** the dialog's alert with the backend's reason in our words (as the turned-off text), refetch. Only a race or an old row gets here.

### Unmatch from elsewhere

A Matched leg can become In transit again without being reversed, when another member Unmatches it. Anything that assumed "In transit only changes by Accept or Reverse" refetches after Unmatch the same way. The list already reads `match_id` from each fetch, so no state is kept beyond the query cache.

### In transit only under All months

- The chip is enabled under All months; "Uncategorised only" stays turned off there ("Choose a month first" now names only it).
- It reads `listAccountTransactions?in_transit=true` without `booking_month`, through the All months list (virtual, paged).
- The chip has no count under All months: the months' counts are per month. Empty state: "Nothing on {Account} is In transit ✓".

### Wording

- `toReview.inTransitTo`: "Accepted as a Transfer to {{account}}. It waits In transit until {{account}}'s side is Accepted, or until you Match it to that side."
- `toReview.inTransitFrom`: the same with "from".
- `toReview.acceptAlone` and `transactions.record.inTransitNote` stay as they are.

### Strings and accessibility

- New strings go in `transactions.json` under `match` and `unmatch`.
- The Match dialog's radio group is named by its title; each option's accessible name is the row label (`rowLabel`) plus "closed" when locked.
- The turned-off Unmatch item is `aria-disabled` with its reason as its description, so a screen reader hears why.
- The Matched badge's accessible name is "Matched: open the other leg on {Counterpart}".

## Testing Decisions

**Same bar as the earlier slices**

Drive the UI by role, label and keyboard. Assert on what the member sees and what goes over the network. Never mock the API client.

**Mocks**

- `matchTransferLegs`: the backend's checks in its order (see ticket 01's table), 201 with `Location`, 200 for an existing pair.
- `unmatchTransferLegs`: 204, 404, 409 for inseparable legs.
- `getMatch` with `booking_date` on each leg (after ticket 04).
- `match_inseparable` on rows (after ticket 04).

**Unit tests**

- The candidate filter and order for the Match dialog.
- Which menu items a row gets (In transit, Matched, inseparable, closed month, reversal pair, Opening balance).
- The turned-off reason chosen for an inseparable leg.

**E2e (Playwright with MSW and axe)**

- **Match:** one candidate; several, closest first; none, with the link; a closed-month leg; the picked leg taken elsewhere; this leg taken elsewhere; axe on the dialog.
- **Matched badge:** opens the other Account in the other leg's month with the row highlighted; across a month end; 404.
- **Unmatch:** confirm and both legs In transit; closed month; turned off for an automatic cash leg, its bank leg and cash ↔ cash; 409; 404.
- **All months:** In transit only lists legs from several months; empty state.

**Real-stack smoke test (ticket 08)**

Accept two legs alone, Match them across a month end with the earlier month closed, Unmatch, Match again, and check the inseparable ATM pair refuses Unmatch.

## Out of Scope

- **Match from To review**, for example right after Accept alone.
- **A Match action on the Months page**: its In transit count already links to the filtered Transactions.
- **Per-leg Match suggestions** from the backend: the dialog filters the Counterpart's In transit legs itself.
- **Matching legs that don't name each other's Account, or with different amounts.** Reverse and record again, as today.
- **Unmatching inseparable legs.** Reverse stays the fix.
- **Why a Match was removed.** The API doesn't show it.
- **Transfers with loan or crypto wallet Accounts.**

## Tickets

| # | Ticket | Blocked by | Backend |
|---|---|---|---|
| 01 | [Backend hand-off](issues/01-backend-hand-off.md) | | resolved by this spec |
| 02 | [Backend request: the other leg's date, and whether a Match can be removed](issues/02-backend-request.md) | | waits for the backend |
| 03 | [Match two legs](issues/03-match-two-legs.md) | | v0.16.0 released |
| 04 | [The Matched badge](issues/04-matched-badge.md) | 02, 03 | the release from 02 |
| 05 | [Unmatch](issues/05-unmatch.md) | 04 | the release from 02 |
| 06 | [Say Match is a way out of In transit](issues/06-wording.md) | | ready |
| 07 | [In transit only under All months (optional)](issues/07-in-transit-all-months.md) | | ready |
| 08 | [Real-stack smoke test: Match and Unmatch](issues/08-smoke-test.md) | 05 | the release from 02 |

**Parallel work:**

- 03, 06 and 07 can run in parallel now.
- 04 waits on the backend release and on 03 (the menu and the contract pin).

Tickets that touch `src/mocks/` or `transactions-table.tsx` in parallel should expect merge conflicts there.

## Further Notes

**Decided in the grilling (2026-12-07/08)**

- Match… and Unmatch live in the row's ⋯ menu, which now shows in closed months too.
- The Match dialog always needs a confirm click, closest date first.
- A Matched leg gets a badge linking to the other leg, via `getMatch` on click.
- Unmatch on inseparable legs is shown turned off with the reason, not hidden; the 409 remains the safety net.
- Unmatch asks for confirmation.
- The backend is asked for `booking_date` on `MatchLeg` and a per-row inseparable flag rather than the UI predicting it from the Counterpart's rows.
- Match… is built on v0.16.0 while the backend works on ticket 02.
