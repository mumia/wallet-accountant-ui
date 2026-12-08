# 04: The Matched badge

Status: ready
Blocked by: 02, 03
Waits on backend: yes, the release from ticket 02.

## What to build

1. **Re-pin** to the tag recorded in ticket 02.
2. **A Matched badge** in the Category cell of a Matched leg (`match_id` set, not reversed), where In transit shows on an In transit leg. It's a link: on click, `getMatch`, take the leg on the other Account, and navigate to that Account's Transactions with `booking_month` from its `booking_date` and `transaction_id` to highlight it. A 404 toasts "This Match was just removed." and refetches.
3. **Mock `getMatch`** with `booking_date` on each leg, and 404 for a removed Match.

## Acceptance criteria

- [ ] Contract at the new tag
- [ ] The badge on Matched legs, including an automatic cash leg; none on In transit or reversed legs
- [ ] `getMatch` on click only, never per row
- [ ] E2e: opens the other leg highlighted in its month; a Transfer across a month end lands in the other month; 404; axe
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): stories 7–8; "Matched legs in Transactions".

## Comments
