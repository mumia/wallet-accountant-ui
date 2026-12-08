# 06: Say Match is a way out of In transit

Status: ready
Blocked by: —
Waits on backend: no

## What to build

Change `toReview.inTransitTo` and `toReview.inTransitFrom` to "…It waits In transit until {{account}}'s side is Accepted, or until you Match it to that side." Leave `toReview.acceptAlone` and `transactions.record.inTransitNote` as they are.

## Acceptance criteria

- [ ] The two strings changed; any e2e asserting the old text updated
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): story 13; "Wording".

## Comments
