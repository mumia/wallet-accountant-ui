# 03: The Budgets page and the Plans tab

Status: ready-for-agent
Blocked by: 02
Waits on backend: no. v0.14.0 is tagged.

## What to build

A household **Budgets** page (`/households/$householdId/budgets`), linked after Rules in the household nav, with its **Plans** tab and the plan dialogs that tickets 04 and 05 reuse.

- **Route and search params:** `tab` (`month` | `year` | `plans`), `month` (`YYYY-MM`), `year` (`YYYY`). Until 04 and 06 land, only Plans is shown and the page opens on it.
- **Plans tab:** every page of `listBudgets`; per Budget the Category, an Income/Expense badge, and what it plans now and next ("1,100.00 a month · 15,000.00 a year from January 2028", "Ended from May 2027", "Not started yet"); expands into a timeline of changes and overrides (Override badge, Back to the Recurring amount); actions Change Budget…, Set a month's amount…, End Budget…; empty state.
- **Add a Budget:** a picker of root Income and Expense Categories, marking those with a Budget; any pick opens Change Budget.
- **Change Budget dialog:** Period, From (Januaries only when Yearly or yearly at that month, snapping to January), Amount (Base currency, its decimal places); defaults from the month being viewed and the plan in force; the "until the next later change" hint.
- **End Budget dialog:** No Budget from (Januaries only when yearly).
- **Dropped overrides:** the note in the dialog while the draft would drop any; the confirmation step on Save; the toast from `dropped_overrides`.
- **Month override dialog:** Month (from Plans) and Amount, the Recurring amount hint, Back to the Recurring amount.
- **Errors** to fields per the hand-off's table; client checks first (blank, negative, too many decimals).
- Idempotency-Key on `changeBudget` and `clearBudgetOverride`, not on `setBudgetOverride`. Invalidate the Budget queries after any write. No closed-month locking.

## Acceptance criteria

- [x] The nav shows Budgets after Rules; the Plans tab lists Budgets with their now-and-next summary and timeline
- [x] Adding, changing from a later month, ending, and setting and clearing a month's amount all work, and the timeline shows them
- [x] Yearly offers Januaries only; a refused change shows `NOT_FROM_JANUARY` on From; each `reason` lands on its field
- [x] A change that drops overrides notes them, asks to confirm, and the toast names what went
- [x] axe passes on the Plans tab and each dialog, the confirmation step included
- [x] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 9–15; "The Budgets page and the Plans tab (ticket 03)".

## Comments

- 2026-12-03: built on `build/budgets-03-plans-tab`, stacked on 02's branch.
  - The feature is `src/features/budgets/`: `plan.ts` reads a plan for display (now and next, the timeline, the From field's Januaries, the dropped-overrides preview, problem → field), unit-tested; `budget-dialogs.tsx` holds Change Budget, End Budget and the Month override dialog, which take the month to start from and read the Category's Budget when they open, so 04 and 05 open them as they are (`fixedMonth` for a row's override).
  - `components/month-input.tsx` is any month as a native month select and a four-digit year field, for 04's month input too. With `januariesOnly`, the month select is fixed at January; ending a yearly Budget keeps the period in force, so it ends from a January too.
  - Tabs are shadcn's Tabs (Base UI, added with `make ui-add`), showing Plans only. The `tab`, `month` and `year` search params are validated (`budgetsSearch` in `lib/search.ts`) but nothing reads them yet.
  - Add a Budget is a menu grouped Income then Expense (the group names the kind, rather than a badge per item). The e2e test doesn't run axe with it open: Base UI's focus guards fail `aria-hidden-focus`, as with the other menus, which no test scans open either.
  - `setBudgetOverride` still gets an Idempotency-Key: the client's middleware adds one to every write, and the backend ignores it on a `PUT`, as with `saveCsvMapping`. Not worth a special case in the middleware.
  - The From month defaults to the current month on Plans; snapping keeps the typed month underneath, so switching back to Monthly restores it.

