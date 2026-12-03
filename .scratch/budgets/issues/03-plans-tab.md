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

- [ ] The nav shows Budgets after Rules; the Plans tab lists Budgets with their now-and-next summary and timeline
- [ ] Adding, changing from a later month, ending, and setting and clearing a month's amount all work, and the timeline shows them
- [ ] Yearly offers Januaries only; a refused change shows `NOT_FROM_JANUARY` on From; each `reason` lands on its field
- [ ] A change that drops overrides notes them, asks to confirm, and the toast names what went
- [ ] axe passes on the Plans tab and each dialog, the confirmation step included
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 9–15; "The Budgets page and the Plans tab (ticket 03)".
