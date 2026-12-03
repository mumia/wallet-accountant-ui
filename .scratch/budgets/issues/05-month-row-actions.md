# 05: Row actions in the Month tab

Status: ready-for-agent
Blocked by: 04
Waits on backend: no. v0.14.0 is tagged.

## What to build

A **⋯ menu** ("Actions for {Category}") on each budgeted root in the Month tab, opening ticket 03's dialogs with the month being viewed:

- monthly root: Change Budget…; Set {month}'s amount…, or when overridden, Change {month}'s amount… and Back to the Recurring amount ({amount}); End Budget…;
- yearly root: Change Budget…, End Budget….

The override dialog's month is fixed here (`NOT_MONTHLY` lands on Amount).

## Acceptance criteria

- [x] From a row, setting this month's amount shows the Override marker; Back to the Recurring amount removes it
- [x] Change and End from a row default to the month being viewed
- [x] A yearly root's menu has no month's-amount items
- [x] axe passes with a menu open
- [x] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): story 16; "Row actions in the Month tab (ticket 05)".

## Comments

- 2026-12-03: built on `build/budgets-05-month-row-actions`, stacked on 04's branch.
  - Each side's table has a fifth column, "Actions" (visually hidden header), holding the ⋯ menu on budgeted roots; Not budgeted and sub-Category rows leave it empty.
  - The menu opens ticket 03's dialogs with the month viewed; the override dialog with `fixedMonth`. When the month already has an override, that dialog is titled "Change {month}'s amount: {Category}".
  - Back to the Recurring amount clears the override from the menu itself (toast, error toast on failure), no dialog. Its "({amount})" comes from `getBudget`, read when the menu first opens on an overridden root; it shares the Override marker's query (`useRecurringAmount`), and shows without the amount until loaded.
  - e2e: `e2e/budgets-month-actions.spec.ts`; `budgets-month.spec.ts`'s cell lists gained the empty Actions cell.
