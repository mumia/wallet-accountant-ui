# 04: The Month tab

Status: ready-for-agent
Blocked by: 03
Waits on backend: no. v0.14.0 is tagged.

## What to build

The **Month** tab of the Budgets page, from `getBudgetMonth`. The page now opens on it, for the current month.

- **Toolbar:** ‹ › step a month without limit, a month input, This month when elsewhere, Add a Budget.
- **Notes:** Uncategorised money ("… is still Uncategorised, so these numbers aren't final.", no link) and each `not_converted` currency ("USD 19.99 out left out: not in EUR.").
- **Income, then Expense:** Category | Planned | Actual | Remaining; remaining in words (Expense "left" / "over"; Income "to come" / "above plan" / "As planned"), coloured by side; a progress bar on monthly Expense roots; an Override marker whose tooltip lazily reads the Recurring amount from `getBudget`; yearly roots with "—" and a Yearly badge linking to the Year tab (a plain link to `tab=year` until 06); a totals row; no net.
- **Not budgeted** group per side: name, Actual, Add a Budget, and "Included in the total: … outside any Budget."
- **Sub-Categories:** disclosure per root, collapsed by default, nested.
- **Empty month:** "Nothing planned or spent in {month}."
- **Narrow screens:** two-line rows ("1,320.40 of 1,500.00" underneath), no header row, no horizontal scroll.

## Acceptance criteria

- [x] Budgets opens on the current month; arrows, picker and This month move it and the URL keeps it
- [x] Monthly, yearly and unbudgeted roots show as the spec says, remaining in words on both sides
- [x] A root's sub-Categories expand and collapse
- [x] The notes show only when there's Uncategorised or unconverted money
- [x] The narrow layout fits a phone width
- [x] axe passes with notes, a yearly root, a Not budgeted group and an open breakdown
- [x] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 1–7; "The Month tab (ticket 04)".

## Comments

- 2026-12-03: built on `build/budgets-04-month-tab`, stacked on 03's branch.
  - `month-view.ts` reads the view for display (remaining in words and its tone, the progress bar's share, the split into budgeted and Not budgeted, the notes), unit-tested; `month-tab.tsx` draws it. The display arithmetic it needs (sign, absolute value, sum, share) is in `lib/money.ts`, with `formatMoneyWithCode` for "USD 19.99".
  - The page opens on Month. `month` is in the URL once stepped away; This month drops it, so a bookmark without it is always the current month. The route's loader reads the month view first (`loaderDeps` on `tab` and `month`). Until 06, `tab=year` shows the Month tab.
  - `year` in `budgetsSearch` is now a number: the router reads `?year=2026` as one, so the string schema dropped it, and a link wrote `year=%222026%22`.
  - Add a Budget stays in the page header, next to the title, rather than in the Month toolbar; on the Month tab it uses the month being viewed. Not budgeted rows have their own "Add a Budget" button ("Add a Budget to Transport").
  - Each side is a table; a root's row header holds the disclosure, badges, the narrow second line and the bar (decorative, `aria-hidden`: the words say it). Below `sm` the header row is visually hidden and Planned/Actual are hidden.
  - The Override marker is the tooltip's trigger button; its text is also in an `aria-describedby` span, since Base UI's tooltip isn't announced on focus. `getBudget` is enabled on first hover or focus.
  - A side with no roots isn't shown. Not budgeted rows leave Planned empty rather than "—".
  - e2e: `e2e/budgets-month.spec.ts`; ticket 03's tests now open `?tab=plans`.
