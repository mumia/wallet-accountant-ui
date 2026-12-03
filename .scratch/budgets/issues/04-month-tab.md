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

- [ ] Budgets opens on the current month; arrows, picker and This month move it and the URL keeps it
- [ ] Monthly, yearly and unbudgeted roots show as the spec says, remaining in words on both sides
- [ ] A root's sub-Categories expand and collapse
- [ ] The notes show only when there's Uncategorised or unconverted money
- [ ] The narrow layout fits a phone width
- [ ] axe passes with notes, a yearly root, a Not budgeted group and an open breakdown
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 1–7; "The Month tab (ticket 04)".
