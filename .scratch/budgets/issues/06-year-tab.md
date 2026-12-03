# 06: The Year tab

Status: ready-for-agent
Blocked by: 04
Waits on backend: no. v0.14.0 is tagged.

## What to build

The **Year** tab of the Budgets page, from `getBudgetYear`, in the Month tab's layout (ticket 04).

- **Switching tabs keeps the year** both ways; the Month tab's Yearly badge opens the month's year here.
- **Toolbar:** ‹ › step a year without limit, a year field, This year when elsewhere.
- Monthly and yearly roots both have Planned and Remaining (yearly roots keep a plain Yearly badge); an Override badge without a tooltip when any month has one; no progress bars, no pacing, no row menus; the Not budgeted group keeps Add a Budget.
- **Net row:** "Planned to keep {planned_net} · Kept {actual_net}", a negative net in the warning colour.

## Acceptance criteria

- [ ] Month → Year opens the month's year, and back opens the same month in the chosen year
- [ ] A yearly root has Planned and Remaining in the year; the net row shows both nets
- [ ] axe passes on the Year tab with notes and an open breakdown
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 6 and 8; "The Year tab (ticket 06)".
