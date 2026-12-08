# 05: Unmatch

Status: done
Blocked by: 04
Waits on backend: yes, the release from ticket 02 (the inseparable flag).

## What to build

1. **Unmatch** in the ⋯ menu of a Matched leg, in any month, above Reverse… when that applies.
2. **Turned off** when the row's inseparable flag is true, with the reason under it (automatic cash leg, cash ↔ cash, or the bank leg of an automatic cash leg), and "reopen it first" when the month is closed.
3. **A confirm dialog**, then `unmatchTransferLegs` with the row's `match_id`. 204 toasts and refetches both Accounts' Transactions and months. 404 toasts "already removed" and refetches. 409 `match-inseparable` shows the dialog's alert and refetches.
4. **Mock `unmatchTransferLegs`:** 204 clearing `match_id` on both legs, 404, 409 for inseparable legs; and the inseparable flag on rows.

## Acceptance criteria

- [x] Menu items and order as in the spec; Unmatch `aria-disabled` with its reason for inseparable legs
- [x] Unit test: the reason chosen for each inseparable case
- [x] Mock and its unit tests
- [x] E2e: Unmatch then both legs In transit (on both Accounts); in a closed month; turned off for an automatic cash leg, its bank leg and cash ↔ cash; 409; 404; axe on the dialog
- [x] E2e: fix a wrong pairing (Unmatch two, Match them the other way round)
- [x] `make check` passes

## Spec

[spec.md](../spec.md): stories 9–11; "Unmatch"; "Unmatch from elsewhere".

## Comments

- 2026-12-08: Done. Notes:
  - The 409 can't be reached from a fresh row (a Match never becomes inseparable later), so the e2e uses a new mock switch, `?mock-old-rows`, which lists rows without `match_inseparable` as a backend before v0.17.0 does. After a 409 the dialog keeps Cancel only, with the reason as its alert.
  - The fixture has only one €18 leg on Main, so "fix a wrong pairing" Unmatches Café de Jaren from the wrong Wallet leg and Matches it to the right one, rather than swapping two pairs.
  - The turned-off reason sits inside the item, `aria-hidden` and referenced by `aria-describedby`, so the item's name stays "Unmatch" (an `aria-label` failed axe's label-content-name-mismatch).
  - `noContent` moved from the Occurrence actions to `src/api/unwrap.ts`, now shared with `useUnmatch`.

