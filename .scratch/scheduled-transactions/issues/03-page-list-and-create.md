# 03: The Scheduled page, its list and the create page

Status: ready-for-agent
Blocked by: 02
Waits on backend: no. v0.15.0 is tagged.

## What to build

- **Routes** under `src/routes/households/$householdId/scheduled/`: `index.tsx` and `new.tsx` (ticket 04 adds `$scheduledTransactionId.tsx`; until then a row links nowhere or to a placeholder). A **Scheduled** nav link after Budgets in `household-shell.tsx`, added to the `NavLink` `to` union.
- **Search params**: `tab` (`occurrences` | `scheduled-transactions` | `forecast`) and `account`. Until tickets 05 and 07, only the Scheduled transactions tab shows and the page opens on it.
- **The Scheduled transactions tab** (`listScheduledTransactions`, every page): name with an **Ended** badge, Account, what it expects now in words ("−850.00 a month on the 1st · Housing", "every 2 weeks on Friday", "a year on 15 Apr", "once on 3 Mar 2027", "→ Savings" / "← Main" for a Scheduled Transfer), next Occurrence or "—". The **Account filter** passes `account_id`. **Add a Scheduled transaction**. The empty state.
- **The create page** (`createScheduledTransaction`): Account; Money in / Money out (filters the Category picker, signs the amount); For: A Category / A Transfer (To/From account, same currency, no loans or crypto wallets; disabled with a hint on a loan or crypto wallet Account); Amount; Allow a difference of ±; Party; Repeats (Once, Weekly every n weeks, Monthly every n months on day d, Yearly) with its hints; Starts on (past allowed, with the hint); Ends (Never / On / After n); Name (fills itself from the Party, Category or "To/From {Account}" until typed); Advanced → Matching window; the preview line of the first six dates. Add goes to the new one's page (or the list until ticket 04) with a toast.
- **Errors** mapped to fields per the spec's table; client-side checks for what the form can know; never send a 400.
- Idempotency-Key on create.

## Acceptance criteria

- [ ] The nav shows Scheduled after Budgets; the page opens on Scheduled transactions with the mock's fixtures listed by name, Ended badge on the ended one
- [ ] Filtering by Savings lists the Scheduled Transfer into it
- [ ] Money in shows only Income Categories; switching to Money out clears an Income Category
- [ ] A Scheduled Transfer to Savings is created with the right sign and its name filled in
- [ ] Monthly on day 31 previews the last day of shorter months
- [ ] An end before the start shows "It must end on or after its start." under Ends (from the mock's `END_BEFORE_START`)
- [ ] axe passes on the list, the empty state and the create page with errors
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 1–7; "The Scheduled page, its list and the create page (ticket 03)".

## Comments
