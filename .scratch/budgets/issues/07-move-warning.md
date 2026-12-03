# 07: Warn before moving a budgeted Category

Status: ready-for-agent
Blocked by: 02
Waits on backend: no. v0.14.0 is tagged.

## What to build

In the Categories page's Move dialog (`MoveForm` in `src/features/categories/category-dialogs.tsx`), warn before a budgeted root Category is moved under another Category, since its Budget is then merged into the new root's (ADR-0028), and that can't be undone.

- When the dialog opens for a root, read its Budget (`getBudget`; non-empty `changes`, an ended Budget included, means budgeted). On picking a destination other than the top level, read the destination's root's Budget.
- Warning next to the destination: "Food's Budget will be added to Household's. Moving it back won't undo this." or, when the destination's root has none, "Food's Budget will move to Household. Moving it back won't undo this." No warning for an unbudgeted root, a sub-Category, or a move to the top level.
- After the move: invalidate the Budget queries straight away and again a couple of seconds later; the toast adds "Budgets are being merged." when there was a warning.
- **Mock:** `changeCategory` merges the moved root's plan into its new root's after a short delay (year by year into the new root's period; yearly → monthly divides by 12 rounded down, remainder as a December override; carried over unchanged into an unbudgeted root), and leaves the moved Category with an empty plan.

## Acceptance criteria

- [ ] Moving a budgeted root under a budgeted root shows the "added to" warning; under an unbudgeted one, the "will move to" warning
- [ ] Unbudgeted roots, sub-Categories and moves to the top level show no warning
- [ ] After the move, the new root's plan shows the merged amounts without a reload
- [ ] Mock unit tests cover the merge cases
- [ ] axe passes on the Move dialog with a warning
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): story 17; "The Category-move warning (ticket 07)".
