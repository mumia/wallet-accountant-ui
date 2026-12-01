# 07: Make a Rule from a row

Status: ready-for-agent
Blocked by: 03, 04
Waits on backend: no. v0.13.0 is tagged.

## What to build

Two shortcuts to `rules/new`, pre-filled from a row.

- **Pending row:** a "More actions" menu after Discard with "Make a Rule…".
- **Accept toast:** after a single Accept with a Category the member chose (not among the row's suggestions, or any Category on a row with none; not Uncategorised, not a Transfer), the toast gets "Make a Rule".
- **Pre-fill:** Other party **is** the Party (or Description **is** the description without one); direction from the amount's sign; the Category; name = Party or description, cut to 100 characters; "Also recategorise past Transactions" unticked.

## Acceptance criteria

- [ ] The row menu opens a pre-filled form, with and without a Party
- [ ] Accepting with a hand-picked Category offers Make a Rule; accepting a suggestion doesn't
- [ ] axe passes on To review with the menu open
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): story 6; "Make a Rule from a row (ticket 07)".

## Comments
