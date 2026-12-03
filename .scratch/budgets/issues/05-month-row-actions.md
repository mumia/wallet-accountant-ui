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

- [ ] From a row, setting this month's amount shows the Override marker; Back to the Recurring amount removes it
- [ ] Change and End from a row default to the month being viewed
- [ ] A yearly root's menu has no month's-amount items
- [ ] axe passes with a menu open
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): story 16; "Row actions in the Month tab (ticket 05)".
