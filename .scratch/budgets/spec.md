# Spec: Budgets (UI)

Status: ready-for-agent

This is the UI half of the backend's Budgets work. The backend sources are:

- its spec, `../wallet-accountant/.scratch/budgets/spec.md` (read its `## Comments` too), and ADR-0028 in `../wallet-accountant/docs/adr/` (a Budget is merged into its new root's when its Category is moved);
- the hand-off, [ticket 01](issues/01-backend-hand-off.md), which lists every API change since v0.13.0, with examples, and every rule the UI must reflect.

The backend ships all of it in **v0.14.0**, which is tagged. The UI pins v0.13.0. Everything is new, so backend v0.14.0 can run on the local cluster before any of this merges.

Domain terms come from `../wallet-accountant/internal/planning/CONTEXT.md`: **Budget**, **Recurring amount**, **Month override**. Avoid "envelope", "limit", "goal", "income plan", "default", "base amount", "exception", "adjustment". "Planned", "Actual" and "Remaining" are fine on screen.

A throwaway prototype is on branch `prototype/budgets` (`.scratch/budgets/prototype/PROTOTYPE-budgets.html`; open it in a browser, and use its walkthroughs). It is not code to reuse. It shows the agreed behaviour, and its pure `Planning` module mirrors the backend's rules closely enough to guide the mock.

## Problem Statement

A member can see every Transaction and its Category, but not whether the month went to plan. They can't say "Food: 1,000 a month" and see 870 spent, or "Car insurance: 1,200 a year" and see it paid. They also can't tell whether a month's numbers are complete while rows are still Uncategorised.

## Solution

- **A Budgets page** in the household nav, after Rules, with three tabs: **Month**, **Year** and **Plans**.
- **The Month tab**: for one month, planned, actual and remaining for each budgeted root Income and Expense Category, with the remaining amount in words, a breakdown by sub-Category, a "Not budgeted" group for what was spent outside any Budget, and notes when the numbers aren't final.
- **The Year tab**: the same for a year, with the year's net ("Planned to keep / Kept").
- **The Plans tab**: every Budget, what it plans now and next, and its full timeline of changes and Month overrides. Members add, change and end Budgets here, and set or clear a month's amount.
- **Shortcuts in the Month tab**: each root row's menu changes the Budget, sets or clears this month's amount, or ends it.
- **A warning on the Categories page** before a budgeted root is moved under another Category, because its Budget is then merged into the new root's, and that can't be undone.

## User Stories

### Seeing the month and the year

1. As a member, I want to see, for this month, what each root Category was planned to cost or bring in, what it actually did, and what's left, so that I know whether we're on plan.
2. As a member, I want "left", "over", "to come" and "above plan" instead of signed numbers, so that I don't have to work out what a minus means on each side.
3. As a member, I want to see what I spent in Categories without a Budget, so that I notice what to budget next.
4. As a member, I want to open a root and see its sub-Categories' actuals, so that I know where the money went.
5. As a member, I want to be told when a month's numbers aren't final (money still Uncategorised, or money in another currency left out).
6. As a member with a yearly Budget, I want it shown in each month without a misleading monthly plan, and to reach the year it's planned in.
7. As a member, I want to step to any month or year, past or future, and back to the current one.
8. As a member, I want the year's totals and how much we planned to keep against how much we kept.

### Planning

9. As a member, I want to add a Budget to a root Income or Expense Category, monthly or yearly, from a month on.
10. As a member, I want to change a Budget's amount or period from a month on, and have later planned changes stay.
11. As a member, I want to end a Budget from a month on, and keep its past.
12. As a member, I want to plan a different amount for one month (December's Food), and go back to the Recurring amount.
13. As a member, I want to be warned, before saving, when a change would drop Month overrides, and told afterwards which went.
14. As a member, I want to see every Budget's history of changes and overrides, ended Budgets included.
15. As a member, I want the month picker to offer only Januaries when a year must be all monthly or all yearly.
16. As a member looking at a month, I want to change that month's Budget straight from its row.

### Moving a Category

17. As a member moving a budgeted root Category under another one, I want to be told that its Budget will be merged and that moving it back won't undo it.

## Implementation Decisions

### Contract and mocks (ticket 02)

- **Move to v0.14.0** with `make contract-update ref=v0.14.0`. Nothing the UI reads or sends changes shape.
- **The mock computes Budgets,** so that editing a plan in dev changes the views and e2e can check it. In `src/mocks/` (MSW, typed by openapi-msw), it keeps a plan per Category and answers `listBudgets`, `getBudget`, `changeBudget`, `setBudgetOverride`, `clearBudgetOverride`, `getBudgetMonth` and `getBudgetYear` by the hand-off's rules:
  - only root Income and Expense Categories (`NOT_A_ROOT_CATEGORY`, `internal-category`, `invalid-category`); amounts ≥ 0 in the Base currency with its decimal places (`NEGATIVE_AMOUNT`, `INVALID_AMOUNT`);
  - a change replaces the plan from its month until the next later change; the same change again records nothing; the January rules (`NOT_FROM_JANUARY`), including the "would leave a later change switching mid-year" case; overrides only in a monthly month (`NOT_MONTHLY`); `dropped_overrides`;
  - the views from the mock's own booked Transactions (Accepted Imported transactions and cash Transactions, by Transaction date, else Booking date), rolled up under the current Category tree, with Transfer legs and Opening balances left out. Reversal pairing only as far as the fixtures need. Base-currency rows only, plus fixed fixture values for `not_converted` and Uncategorised money;
  - the yearly/monthly view differences: a yearly root has no `planned`/`remaining` in a month; month nets leave yearly roots out; year nets count them.
- **The merge on move** (ADR-0028) waits for ticket 07, which adds it to the mock's `changeCategory`.
- The prototype's `Planning` module shows the rules. The UI's own code never works out an actual, a view or a merge: it reads them from the API. It reads a plan only for display: what's in force at a month, the next change, and which overrides a draft would drop (the answer's `dropped_overrides` is the truth).
- **Fixtures** for the seeded Household: Salary monthly, Food monthly with a raised Recurring amount and a December override, Car insurance yearly, and one root with activity and no Budget. They should cover the hand-off's month and year examples closely enough for e2e.

### The Budgets page and the Plans tab (ticket 03)

- **Route:** `/households/$householdId/budgets`, a "Budgets" nav link after Rules in `household-shell.tsx`. Search params carry the view: `tab` (`month` | `year` | `plans`), `month` (`YYYY-MM`) and `year` (`YYYY`), so a view can be linked and survives a reload. It opens on **Month** for the current month. Tickets 04 and 06 fill the Month and Year tabs; until then they aren't shown and the page opens on Plans.
- **Plans tab** (`listBudgets`, every page, by Category name):
  - One row per Budget: Category name, an Income/Expense badge, and **what it plans now and next**: the current month's Recurring amount ("1,100.00 a month", "1,200.00 a year"), or "Ended from May 2027", or "Not started yet", then the next later change if there is one ("· 15,000.00 a year from January 2028", "· ends from May 2028").
  - The row expands into a **timeline**, by month: each change ("From April 2027: 1,100.00 a month", "From May 2028: no Budget") and each override ("December 2027: 1,500.00 instead of 1,100.00", with an **Override** badge and a **Back to the Recurring amount** link).
  - Actions on an expanded row: **Change Budget…**, **Set a month's amount…**, **End Budget…**.
  - **Add a Budget** at the top: a picker of root Income and Expense Categories (Income/Expense badge; "has a Budget" next to roots with one in force this month). Picking any root opens Change Budget for it; picking one that already has a Budget just changes it.
  - Empty state: "No Budgets yet. A Budget plans what a root Category should bring in or cost, per month or per year." with **Add a Budget**.
- **Change Budget dialog** (`changeBudget`): titled "Add a Budget: {Category}" when no Budget is in force at the chosen month, else "Change Budget: {Category}".
  - **Period**: Monthly / Yearly. Defaults to the period in force at the month, else Monthly.
  - **From**: defaults to the month being viewed (the Month tab's month; the Year tab's January; the current month on Plans). When Yearly is chosen, or the Budget is yearly at that month, it becomes a choice of **Januaries only**, snapping to that year's January, with "A year is either monthly or yearly, so this starts in a January."
  - **Amount** in the Base currency (`AmountInput`, with the currency's decimal places from `listCurrencies`), labelled "a month" or "a year". Defaults to the Recurring amount in force.
  - A hint: "Applies from {month} until the next later change ({month}: {amount}, which stays)."
- **End Budget dialog** (`changeBudget` without `amount`): **No Budget from** (Januaries only when the Budget is yearly at that month). Hint: "{month} and later plan nothing. Past months keep their plans."
- **Dropped overrides:** both dialogs show "This drops December 2028's 1,600.00 override." while the draft would drop any. Worked out from `getBudget`: every override from the From month up to the next later monthly change that the draft leaves without a monthly Budget. On Save, a confirmation step lists them ("This drops a Month override, and it won't come back" / "these Month overrides, and they won't come back") with **Back** and **Save** / **End Budget**. After saving, the toast reports `dropped_overrides` from the answer, which is the truth: "Food's Budget changes from January 2028. Dropped December 2028's 1,600.00 override."
- **Month override dialog** (`setBudgetOverride`): from Plans, a **Month** field plus **Amount**; from a Month-tab row (ticket 05), the month is fixed. A hint gives the Recurring amount ("The Recurring amount is 1,100.00. This month's amount stays even if that changes."), or says the month has no monthly Budget. **Back to the Recurring amount** (`clearBudgetOverride`) when the month has an override.
- **Errors** map to fields per the hand-off's table: `NOT_FROM_JANUARY` → From; `NEGATIVE_AMOUNT`, `INVALID_AMOUNT` → Amount; `NOT_MONTHLY` → the override's Month (or Amount when the month is fixed); `NOT_A_ROOT_CATEGORY`, `internal-category`, `invalid-category` → the dialog's `FormAlert`. Validate first what the form can: blank amount, negative, too many decimals.
- **No closed-month locking:** Budgets are plans, not books. Past months are editable like any other.
- **Idempotency-Key** on `changeBudget` and `clearBudgetOverride`; none on `setBudgetOverride` (a `PUT`).
- **After any Budget write,** invalidate the Budget queries (plans and both views).

### The Month tab (ticket 04)

`getBudgetMonth` for the month in the search params.

- **Toolbar:** ‹ and › step a month **without limit**; a month input picks any month; **This month** shows when elsewhere; **Add a Budget** (ticket 03's picker).
- **Notes** above the tables, only when needed:
  - `uncategorised`: "62.15 money out is still Uncategorised, so these numbers aren't final." (money in, money out, or both: "350.40 money out and 120.00 money in are still Uncategorised…"). **No link:** there's no Household-wide place to fix them.
  - `not_converted`, one per currency: "USD 19.99 out left out: not in EUR."
- **Two sections, Income then Expense,** each with the columns *Category | Planned | Actual | Remaining | (menu)*:
  - **Budgeted roots** (`period` not null), as the API sorts them.
  - **Monthly roots:** Planned, Actual and the remaining amount **in words**. Expense: "179.60 left", or "8.00 over" in the warning colour. Income: "3,000.00 to come", "200.00 above plan" in the positive colour, or "As planned" at 0. The words carry the meaning; colour only adds to it.
  - **Progress bar** under monthly **Expense** roots only: actual ÷ planned, full and in the warning colour when over (a 0 plan with spending is full).
  - **Override marker** when `overridden`: a small "Override" badge, focusable, with a tooltip "Recurring amount: 1,100.00". The Recurring amount comes from `getBudget`, fetched only when the marker is hovered or focused.
  - **Yearly roots:** Planned and Remaining read "—", with a **Yearly** badge that links to the Year tab for the month's year.
  - **Totals row:** `planned_total` and `actual_total`. **No net row in the Month tab.**
  - **Not budgeted** (`period` null), a group under the totals: the root's name and Actual, and an **Add a Budget** button that opens Change Budget for it. Then "Included in the total: 45.00 outside any Budget." (the total counts these roots).
- **Sub-Categories:** a root with `children` has a disclosure button, collapsed by default; open, it lists the children's actuals, nested as deep as the tree goes.
- **Empty month** (no roots on either side): "Nothing planned or spent in {month}." The notes still show.
- **Narrow screens:** below a breakpoint, each root becomes two lines: the name (and badges) with the remaining words and menu on the right, then "1,320.40 of 1,500.00" (or "0.00 spent · planned yearly", "45.00 spent") underneath. The header row and the Planned/Actual columns are hidden.

### Row actions in the Month tab (ticket 05)

A **⋯ menu** on each budgeted root ("Actions for {Category}"), reusing ticket 03's dialogs with the From month or override month set to the month being viewed:

- monthly root: **Change Budget…**; **Set {month}'s amount…**, or, when `overridden`, **Change {month}'s amount…** and **Back to the Recurring amount ({amount})**; **End Budget…**;
- yearly root: **Change Budget…**, **End Budget…**.

### The Year tab (ticket 06)

`getBudgetYear` for the year in the search params.

- **Switching tabs keeps the year:** Month (2027-12) → Year opens 2027; Year (2026) → Month opens the same month in 2026.
- **Toolbar:** ‹ and › step a year without limit, a year field, **This year** when elsewhere.
- **The same layout as the Month tab** (notes, Income then Expense, remaining in words, a Not budgeted group with Add a Budget, expandable children, narrow layout), except:
  - yearly and monthly roots both have Planned and Remaining; yearly roots keep a plain **Yearly** badge;
  - **Override** badge when any month has an override, with no tooltip;
  - **no progress bars, no pacing** ("by now you'd expect…"), and **no row menus**;
  - **a net row** at the bottom: "Planned to keep {planned_net} · Kept {actual_net}", with a negative net in the warning colour.

### The Category-move warning (ticket 07)

In the Categories page's Move dialog (`MoveForm` in `category-dialogs.tsx`):

- **When the dialog opens** for a **root** Category, read its Budget (`getBudget`, a non-empty `changes` means budgeted, an ended Budget included). When the member picks a destination that isn't the top level, read the destination's root's Budget too.
- **The warning**, shown next to the destination before Move is pressed:
  - both budgeted: "Food's Budget will be added to Household's. Moving it back won't undo this."
  - only the moved root: "Food's Budget will move to Household. Moving it back won't undo this."
  - an unbudgeted root, a sub-Category, or a move to the top level: no warning, as today.
- **After the move,** invalidate the Budget queries straight away and again a couple of seconds later (the merge is eventual). The toast says "Budgets are being merged." when there was a warning.
- **Mock:** `changeCategory` merges the moved root's plan into its new root's after a short delay, per ADR-0028: year by year into the new root's period (monthly → yearly adds the months; yearly → monthly divides by 12 rounded down, with the remainder as a December override), added together; carried over unchanged when the new root had no Budget; the moved Category left with an empty plan.

### Strings and accessibility

- Every string goes in the English message files. Amounts use the existing money formatting; months the existing month formatting.
- Tabs are a tablist. The disclosure buttons have `aria-expanded` and name their Category. The Override marker is focusable and its tooltip is read with it. The row menus are named "Actions for {Category}".
- Remaining is never told by colour alone: the words say it.
- **axe** runs on each tab (with notes, a yearly root, a Not budgeted group and an open breakdown), each dialog (including the drop-overrides step), and the Move dialog with a warning.

## Testing Decisions

**Same bar as the earlier slices**

Drive the UI by role, label and keyboard. Assert on what the member sees and what goes over the network. Never mock the API client.

**Unit tests**

- Remaining in words: Expense left / over / 0; Income to come / above plan / as planned.
- "What it plans now and next" for the Plans row: in force, ended, not started, with and without a next change.
- The From field: Januaries only for Yearly, for a yearly Budget, and the snap to January.
- The dropped-overrides preview from a plan and a draft: switch to yearly, end, an end before a later monthly change (only the months between).
- Problem → field mapping for every `reason`.
- The move warning's three cases.
- Mock: the hand-off's rules (replace until next change, same change again, every `NOT_FROM_JANUARY` case, `NOT_MONTHLY`, dropped overrides), the month and year views (yearly root in a month, unbudgeted roots, nets, totals, children with activity only), and the merge on move (monthly into monthly, yearly into monthly with the December remainder, into an unbudgeted root).

**E2e (Playwright with MSW and axe)**

- **02:** the app still works on v0.14.0.
- **03:** add a monthly Budget from Plans and see it listed; change it from a later month and see both changes in the timeline; set and clear a month's amount; switch to yearly with an override: the preview note, the confirmation, the toast; a refused change shows `NOT_FROM_JANUARY` on From; end a Budget.
- **04:** the month opens on the current month; arrows, picker and This month; remaining words; a yearly root's badge; the Not budgeted group; expand a root; the notes; the empty month; the narrow layout.
- **05:** from a row, set this month's amount and see the Override marker and its tooltip; back to the Recurring amount; change and end from the row.
- **06:** switching tabs keeps the year; the net row; a yearly root has Planned in the year.
- **07:** moving a budgeted root under a budgeted one warns, moves, and Household's plan shows the merge; an unbudgeted root moves without a warning.

**Real-stack smoke test** (after 06): add Budgets against backend v0.14.0, Accept some rows, see the month and year views move.

## Out of Scope

- Everything the backend leaves out: Budgets on sub-Categories, rollover, envelopes, over-budget alerts or Notifications, refunds offsetting an Expense Budget, converting foreign-currency Transactions, custom ranges, Scheduled transactions, Matching and Forecasts.
- **A funding warning** (future improvement): when a planned expense is coming up and the Account won't have enough to pay it. ⚠️ backend: a yearly Budget has no due date, so this needs Planning's Scheduled transactions / Forecasts and the Accounts' balances.
- **A Household-wide Uncategorised view** to link the "not final" note to. ⚠️ backend: Transactions are listed per Account only, with no Category filter.
- **A Budget summary on Home** ("Food: 179.60 left this month").
- **Pacing in the Year tab** (expected-by-now): wrong for yearly bills paid in one go.
- **A net in the Month tab:** it leaves yearly roots out, so it wouldn't match the totals above it.
- Row actions in the Year tab.

## Tickets

| # | Ticket | Blocked by | Backend |
|---|---|---|---|
| 01 | [Backend hand-off](issues/01-backend-hand-off.md) | | resolved by this spec |
| 02 | [Move the contract to v0.14.0 and mock Budgets](issues/02-contract-and-mock.md) | | v0.14.0 |
| 03 | [The Budgets page and the Plans tab](issues/03-plans-tab.md) | 02 | v0.14.0 |
| 04 | [The Month tab](issues/04-month-tab.md) | 03 | v0.14.0 |
| 05 | [Row actions in the Month tab](issues/05-month-row-actions.md) | 04 | v0.14.0 |
| 06 | [The Year tab](issues/06-year-tab.md) | 04 | v0.14.0 |
| 07 | [Warn before moving a budgeted Category](issues/07-move-warning.md) | 02 | v0.14.0 |

**Parallel work:** 07 can run any time after 02. After 04, tickets 05 and 06 can run in parallel. All of them touch `src/mocks/`, so expect merge conflicts there.

## Further Notes

**Decided on 2026-12-03** (grilling, then the prototype)

- Budgets is its own household page after Rules, not a panel on Home or a tab on Categories.
- It opens on the current month. The view is in the search params.
- Three tabs: Month, Year, Plans. Plans is the only place that shows a Budget's whole history, and the only place an ended Budget is visible. The Month tab has row shortcuts.
- Income first, then Expense. Progress bars on monthly Expense roots only, in the Month tab only.
- Remaining in words, coloured by side.
- Yearly roots stay in the month's list with "—" and a Yearly badge linking to the year.
- Roots without a Budget go in a separate "Not budgeted" group.
- Sub-Categories are expandable, collapsed by default.
- The "not final" notes have no link for now.
- The net shows in the Year tab only, as "Planned to keep / Kept".
- The From month defaults to the month being viewed. Januaries only when yearly.
- Changes that drop overrides are previewed in the dialog, confirmed on Save, and reported after.
- Add a Budget offers every root and marks those with a Budget.
- The Override marker's tooltip fetches the Recurring amount lazily.
- The move warning is checked when the Move dialog opens, worded for both cases.
- The mock computes the views from its own Transactions and plans.
- At phone width, rows become two lines. No horizontal scroll.

**Ticket 01** is resolved by this spec.
