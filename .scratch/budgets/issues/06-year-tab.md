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

- [x] Month → Year opens the month's year, and back opens the same month in the chosen year
- [x] A yearly root has Planned and Remaining in the year; the net row shows both nets
- [x] axe passes on the Year tab with notes and an open breakdown
- [x] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 6 and 8; "The Year tab (ticket 06)".

## Comments

- 2026-12-03: built on `build/budgets-06-year-tab`, from main after 05 merged.
  - The Month tab's tables moved to `budget-view.tsx` (`BudgetView`), shared by both tabs; each tab passes its badges, row menu (none in the Year tab, so no Actions column) and whether to draw bars.
  - Switching tabs: `view-search.ts` (`searchForTab`). Month → Year takes the month's year; Year → Month takes the same month in the chosen year; going to or from Plans keeps both. The current month and year stay out of the URL.
  - The Month tab's Yearly badge link now carries the month as well (`?tab=year&year=2026&month=2026-12`), so going back to Month returns to the same month.
  - Year toolbar: ‹ ›, a four-digit "Year shown" field, This year. Add a Budget opens Change Budget from the year's January.
  - Net row: "Planned to keep … · Kept …", with a negative net in the warning colour (the minus sign shows it too).
  - e2e: `e2e/budgets-year.spec.ts`; unit: `view-search.test.ts`.
