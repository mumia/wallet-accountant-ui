# Spec: Scheduled transactions (UI)

Status: ready-for-agent

This is the UI half of the backend's Scheduled transactions work. The backend sources are:

- its spec, `../wallet-accountant/.scratch/scheduled-transactions/spec.md` (read its `## Comments` too: which Occurrences compete for suggestions, the 409/422 split, the optional `lowest`), and ADR-0029 in `../wallet-accountant/docs/adr/` (the hourly missing-payment sweep);
- the hand-off, [ticket 01](issues/01-backend-hand-off.md), which lists every API change since v0.14.0, with examples, and every rule the UI must reflect.

The backend ships all of it in **v0.15.0**, which is tagged. The UI pins v0.14.0. Everything is new or an optional field, so backend v0.15.0 can run on the local cluster before any of this merges.

Domain terms come from `../wallet-accountant/internal/planning/CONTEXT.md`: **Scheduled transaction**, **Occurrence**, **Skipped**, **Scheduled Transfer**, **Overdue**, **Forecast**, **Match**. Avoid "recurring payment", "standing order", "instance", "installment", "cancelled", "ignored", "late", "missed", "projection", "prediction", "reconciliation". "Upcoming" and "Due" are fine on screen.

A throwaway prototype is on branch `prototype/scheduled-transactions` (`.scratch/scheduled-transactions/prototype/PROTOTYPE-scheduled-transactions.html`; open it in a browser and use its walkthroughs). It is not code to reuse. It shows the agreed behaviour of the form, the detail page and the work list, and its pure `Planning` module mirrors the backend's rules closely enough to guide the mock. It has no Forecast.

## Problem Statement

A member can see what happened and how it compares to the Budget, but not what's coming. They can't say "Salary, 3,000 on the 25th" or "Rent, 850 on the 1st" and then see whether this month's rent was paid, which expected payments are Overdue, or how low the current account will get before payday.

## Solution

- **A Scheduled page** in the household nav, after Budgets, with a count of Overdue Occurrences. It has three tabs: **Occurrences** (the work list, and the default), **Scheduled transactions** and **Forecast**.
- **The Occurrences tab**: every Overdue and Due Occurrence and the Upcoming ones ahead, each with the Transaction suggested to Match it. Members Confirm one, Confirm all, Pick another Transaction, or Skip, with Undo.
- **The Scheduled transactions tab**: the list, a page to add one, and a page per Scheduled transaction with its terms history and Occurrences, where members change it from a date, edit its name, window and end, end it, or delete it.
- **The Forecast tab**: each Account's and the Household's daily balance for 12 months on a chart, with the lowest point and notes on what the Forecast leaves out.
- **Elsewhere**: a Match badge on Transactions ("Rent · 1 Mar"), the missing-payment Notification linking to its Occurrence, and a link from each Account to its Scheduled transactions.

## User Stories

### Setting them up

1. As a member, I want to say "Rent, −850.00 a month on the 1st, from Lisbon Lettings" once, so that the app knows what to expect.
2. As a member, I want to choose money in or money out and see only the Categories that fit, so that I can't plan income in an Expense Category.
3. As a member, I want to plan a monthly transfer to savings as a Scheduled Transfer, so that both Accounts show it.
4. As a member, I want to allow a small difference in amount, and give the Party, so that a payment that's a few cents off, or booked to another Category, still Matches.
5. As a member, I want weekly, monthly (every n months on a day), yearly and one-off schedules, ending never, on a date, or after n Occurrences.
6. As a member, I want to start from a past date and be told that past Occurrences show as Overdue but raise no Notifications.
7. As a member, I want to see the first few dates before saving, so that "day 31" and "every 2 months" do what I think.

### Changing them

8. As a member, I want to change the amount, Category, Party or schedule from a date on, keeping the past ("Rent is 900 from July").
9. As a member, I want to see every term a Scheduled transaction has had.
10. As a member, I want to rename one, change its matching window or its end, without dating it.
11. As a member, I want to end one and keep its history, and to delete one only when it was a mistake, and be offered to end it when it can't be deleted.
12. As a member, I want dates that are already settled greyed out, so that I don't try to change the past.

### Working the list

13. As a member, I want one list of what's Overdue, Due and coming up, with the Transaction that probably paid each one.
14. As a member, I want to confirm a suggestion, or all of them at once, and see which ones didn't go through and why.
15. As a member, I want to pick another Transaction when the suggestion is wrong or missing.
16. As a member, I want to Skip an Occurrence that won't happen, and undo a Skip or a Match I got wrong.
17. As a member, I want to look further ahead than 30 days.
18. As a member, I want to see how many Occurrences are Overdue from anywhere in the app.
19. As a member, I want a missing-payment Notification to take me to the Occurrence, where I can Match or Skip it.

### Seeing the future

20. As a member, I want to see how low each Account and the Household total will get in the next 12 months, and when.
21. As a member, I want to be told when a balance goes below zero, and on which day first.
22. As a member, I want to know what the Forecast leaves out: pending rows, Accounts in other currencies, Accounts with no balance yet.

### On Transactions

23. As a member, I want to see on a Transaction which Occurrence it paid, and get to its Scheduled transaction.

## Implementation Decisions

### Contract and mocks (ticket 02)

- **Move to v0.15.0** with `make contract-update ref=v0.15.0`. Nothing the UI reads or sends changes shape. Check that the Notifications bell still shows an unknown kind (it does today: the raw kind, not clickable) and that nothing sorts Notifications by ID (nothing does): a `MISSING_PAYMENT` Notification's ID is a UUIDv5.
- **The mock computes everything**, so that dev and e2e show real effects (a Match takes an Occurrence out of the Forecast). In `src/mocks/` (MSW, typed by openapi-msw), pure rules in a `scheduled.ts` (with tests) and handlers in `scheduled-handlers.ts`, by the hand-off's rules and problems word for word:
  - Scheduled transactions with terms; recurrence expansion (`ONCE`, `WEEKLY`, `MONTHLY` with the last-day rule, `YEARLY` with 29 February); `0` meaning "not given"; `occurrences` turned into an `end_date`; changes replacing every term from `from_date`; the same change recording nothing; `SETTLED_OCCURRENCE`; delete refused once ever Matched or Skipped;
  - states against the real "today" (UTC); suggestions ranked by date then amount distance, taken greedily over every unsettled Occurrence from its start up to today + 31 days; Match, Confirm all (outcomes in order), Unmatch, Skip, Unskip, with their `invalid-occurrence-match` reasons and statuses (409 for `OCCURRENCE_SETTLED` and `TRANSACTION_ALREADY_MATCHED`, 422 otherwise);
  - `scheduled_match` on the mock's Transactions in `listAccountTransactions` and the single-Transaction answers;
  - reversing a Matched Transaction Unmatches its Occurrence **after a short delay**, as the backend does eventually;
  - the Forecast: each Account's series from its booked balance, unsettled and unsuggested Occurrences at their expected amount on their date (Due and Overdue ones today), Scheduled Transfers on both Accounts, `pending` from the mock's pending Imported rows, an Account awaiting its first import with no `balance`, an empty `series` and no `lowest`, the total over Base-currency Accounts with a balance, and `not_converted`.
- **Fixtures for the seeded Household, dated relative to today**, so `dev:mock` always looks alive: Rent (started 14 months ago, monthly on the 1st, a change two months ahead, Matched until last month, this month's bank row suggested), Salary (last month's Overdue with no suggestion), Phone (Upcoming), Gym (created today, Due with a suggestion, deletable), a Scheduled Transfer to Savings, Car insurance (yearly, beyond 30 days), one Ended, and a `MISSING_PAYMENT` Notification for the Overdue Salary. Keep the existing unknown-kind Notification fixture. e2e pins the clock per test as today and asserts against the dates the fixtures give for that clock.

### The Scheduled page, its list and the create page (ticket 03)

- **Routes** under `src/routes/households/$householdId/scheduled/`: `index.tsx` (the page with tabs), `new.tsx`, `$scheduledTransactionId.tsx` (ticket 04). A **Scheduled** nav link after Budgets in `household-shell.tsx` (add it to the `NavLink` `to` union too). The nav label is "Scheduled".
- **Search params** on the page: `tab` (`occurrences` | `scheduled-transactions` | `forecast`), `until` (ticket 05), `account` (the list's filter), `occurrence` (ticket 05), `forecast_account` (ticket 07). It opens on **Occurrences**. Until tickets 05 and 07, those tabs aren't shown and it opens on Scheduled transactions.
- **The Scheduled transactions tab** (`listScheduledTransactions`, every page, by name):
  - One row per Scheduled transaction: name (an **Ended** badge when its `end_date` is before today), Account, what it expects now in words, and the next Occurrence (`next_occurrence`, "—" when absent). The row links to the detail page.
  - **In words**: "−850.00 a month on the 1st · Housing", "+3,000.00 every 2 months on the 25th · Salary", "−20.00 a week on Friday", "−310.00 a year on 15 Apr", "+50.00 once on 3 Mar 2027", "−200.00 a month on the 26th → Savings" (money out of a Scheduled Transfer) or "← Main" (money in). The amount in the positive colour when money in.
  - **Account filter** (search param `account`): "All Accounts" or one. Filtered, it passes `account_id`, so it also lists the Scheduled Transfers into that Account.
  - **Add a Scheduled transaction** at the top, opening `new` (with `account` when filtered).
  - Empty state: "No Scheduled transactions yet. A Scheduled transaction is money you expect on known dates: a salary, the rent, a monthly transfer to savings." with **Add a Scheduled transaction**.
- **The create page** (`createScheduledTransaction`), one column, in this order:
  - **Account** (pre-filled from `account`).
  - **Money in / Money out** (radio). It filters the Category picker to Income or Expense Categories (never Internal), and the amount is typed unsigned with the sign from this choice. Switching it clears a Category that no longer fits.
  - **For: A Category / A Transfer** (radio). Transfer replaces the Category picker with **To account** (money out) or **From account** (money in), listing the Household's other Accounts in the same currency that aren't loans or crypto wallets, with the hint "{Account} sees the amount; the other Account sees the opposite." When the Account is a loan or crypto wallet, Transfer is disabled: "{Account} is a loan, which can't take Transfers."
  - **Amount** (`AmountInput`, the Account currency's decimal places from `listCurrencies`).
  - **Allow a difference of ±** (tolerance; blank means exact): "A booked Transaction within the amount ± this can Match."
  - **Party** (optional, ≤ 200): "Used only to recognise the payment: a Transaction from this Party can Match even with another Category."
  - **Repeats**: Once / Weekly / Monthly / Yearly. Weekly: "every [n] weeks, on the start date's weekday". Monthly: "every [n] months on day [d]", d's placeholder the start date's day (sent as `0`, "not given", when left blank), with "In shorter months, the last day." when d > 28. Yearly: "every year on the start date's day and month", with "29 February falls on 28 February in other years."
  - **Starts on** (`DateInput`, past dates allowed). A past date shows "Past Occurrences show as Overdue until you Match or Skip them. They won't raise Notifications."
  - **Ends**: Never / On [date] ("The last date an Occurrence can fall on.") / After [n] Occurrences (1–999).
  - **Name** (1–100). Until the member types one, it fills itself from the Party, else the Category, else "To {Account}" / "From {Account}" for a Transfer.
  - **Advanced** (a disclosure, closed): **Matching window** in days (0–31, default 5): "Due for N days after its date, then Overdue; Matching looks N days either side."
  - **A preview line**: "First Occurrences: 1 Apr 2027, 1 May 2027, …" (up to six), computed in the UI from the draft for display only.
  - **Add** goes to the new Scheduled transaction's page with a toast; **Cancel** goes back to the list.
- **Errors** map to fields per the hand-off's table (`BLANK_NAME` → Name; `ZERO_AMOUNT`, `INVALID_AMOUNT` → Amount; `INVALID_TOLERANCE` → the difference; `NO_CATEGORY_OR_TRANSFER`, `CATEGORY_AND_TRANSFER` → For; `DIRECTION_MISMATCH`, `/problems/invalid-category`, `/problems/internal-category` → Category; `INVALID_RECURRENCE` → Repeats; `END_BEFORE_START`, `END_AND_COUNT` → Ends; `UNKNOWN_ACCOUNT`, `SAME_ACCOUNT`, `CURRENCY_MISMATCH`, `ACCOUNT_KIND_NOT_SUPPORTED` → To/From account; `/problems/invalid-account` → Account). Validate first what the form can: blank name or amount, too many decimals, a negative difference, an interval or count out of range. The form never sends what would be a 400.
- **Idempotency-Key** on create (a `POST`).

### The Scheduled transaction's page (ticket 04)

`getScheduledTransaction` and `listScheduledTransactionOccurrences`.

- **Header**: name (Ended badge), Account, what it expects now in words, then the next later term if any ("· then −900.00 a month on the 1st from 1 Jul 2027"), and a muted line: "Ends 31 Dec 2027" or "No end" · "Matching window ±5 days" · "Occurrences up to 1 Mar 2027 are settled" (the latest `MATCHED` or `SKIPPED` date in the range read).
- **Terms**: one line per term, by `from_date`: "From 1 Jan 2026: −850.00 a month on the 1st · Housing (± 5.00) · Party Lisbon Lettings".
- **Occurrences**: a 12-month range starting 6 months before today, with ‹ › moving it 6 months (search param `from`, `YYYY-MM`; the API allows 24 months). One row per Occurrence: date, expected amount, state badge, then:
  - `MATCHED`: "Matched to 2 Mar · TRF LISBON LETTINGS MAR" and **Unmatch**;
  - `SKIPPED`: **Unskip**;
  - otherwise the suggestion with **Confirm**, **Pick a Transaction…** and **Skip** (ticket 05's actions, shared).
- **Actions**:
  - **Change from a date…** (`changeScheduledTransaction`), a dialog: **From** (`DateInput` with `min` the day after the latest settled date, or the start date; hint "Occurrences up to {date} are settled, so a change starts after that. Replaces every term from this date on; earlier Occurrences keep theirs.") and the term fields of the create form (Money in/out, For, Amount, difference, Party, Repeats), with the preview line. From defaults to the next Occurrence (or the day after the latest settled date). The fields are **filled with the term in force at From, and refilled when From changes** ("Filled with the term in force on {date}."). A 200 with nothing changed toasts "Nothing changed."
  - **Edit name, window and end…** (`updateScheduledTransaction`), a dialog: Name, Matching window, Ends on (blank removes the end, `end_date: null`), its `min` past the settled date. Sends only what changed.
  - **End…**, a dialog: "Last date an Occurrence can fall on", defaulting to today (or the day after the latest settled date), `min` likewise. Hint: "It stays listed, with its history."
  - **Delete…**: a confirmation, "Delete {name}? Use this for a mistake. To stop it, End it instead." On 409 `/problems/scheduled-transaction-settled` the dialog becomes "{name} has Matched or Skipped Occurrences, so it can't be deleted. End it instead: it stops, and keeps its history." with **End it instead** (opening End). While the Occurrences read show a Match or Skip, Delete is disabled with that explanation. After deleting, back to the list with a toast.
- **Errors**: `SETTLED_OCCURRENCE` → From or Ends; `INVALID_RECURRENCE` on a change → From when it's before the start, else Repeats; the rest as on create. A 404 shows "This Scheduled transaction was deleted." with a link to the list.
- **Idempotency-Key** on change (`POST`), update (`PATCH`) and delete.

### The Occurrences tab (ticket 05)

`listOccurrences` with `until`.

- **Toolbar**: a **period** select (search param `until`): **Next 30 days** (default), **Next 3 months**, **Next 12 months**. The periods are one list in one place, so a longer one is a one-line change once the backend's 12-month cap is raised. Then **Confirm all (n)** and **Add a Scheduled transaction**.
- **Sections**: **Overdue**, **Due**, **Upcoming, until {date}**, each with its count and in the API's order. Empty sections aren't shown.
- **A row**: date, name (linking to its page) with its state badge, the Account ("Main → Savings" for a Scheduled Transfer, from `counterpart_account_id`), the expected amount (with "± 5.00" when the tolerance isn't zero), and the actions. When there's a `suggestion`, a second line: "Suggested: 2 Mar · −850.00 · TRF LISBON LETTINGS MAR · Lisbon Lettings · Housing" ("· Transfer" for a Transfer leg).
- **Actions**:
  - **Confirm** (when suggested): `matchOccurrence` with the suggestion. Toast "{name} on {date} is Matched." with **Undo** (`unmatchOccurrence`).
  - **Pick a Transaction…**: a dialog listing the Account's Transactions dated (Transaction date) within ± the window of the Occurrence. The UI reads the Booking months covering the window and the month after (bookings lag), keeps those in the window, and lists first the ones that look like they fit (same sign, amount ± tolerance, same Category or Party, or the Transfer pair), with a **Fits** badge. Picking one calls `matchOccurrence`; a refusal (`NOT_A_CANDIDATE`, …) shows in the dialog. The ordering is cosmetic: the server decides.
  - **Skip**: `skipOccurrence`. Toast "{name} on {date} is Skipped." with **Undo** (`unskipOccurrence`).
  - No confirmation dialogs: Undo covers mistakes. The lasting effects (no delete, no change reaching back) show where they matter (ticket 04).
- **Confirm all (n)** sends exactly the suggestions on screen, up to 100, in one `confirmOccurrenceMatches` call, then re-reads the list. Items whose outcome isn't `MATCHED` keep a message on their row until the next Confirm all:
  - `NOT_A_CANDIDATE`: "This Transaction doesn't fit the Occurrence any more."
  - `NO_SUCH_OCCURRENCE`: "This Occurrence no longer exists: its Scheduled transaction was changed."
  - `OCCURRENCE_SETTLED`: "This Occurrence was already Matched or Skipped."
  - `TRANSACTION_ALREADY_MATCHED`: "This Transaction was just Matched to another Occurrence."
  - `NOT_FOUND`: "Its Scheduled transaction was deleted."

  The toast says "3 Matched." or "2 Matched; 1 didn't go through." A 5xx toasts an error and re-reads the list (items before it may be confirmed). No checkboxes.
- **The same messages** answer a single Confirm or Skip that fails, on its row.
- **`occurrence` search param** (`{scheduled_transaction_id}:{date}`): scrolls to that row and highlights it. When it isn't in the list (since Matched or Skipped, or beyond the period), a note says "{name} on {date} isn't in this list: it's Matched or Skipped." with a link to its page.
- **Empty**: "Nothing Overdue, Due or Upcoming until {date}." With no Scheduled transactions at all: the list's empty text and **Add a Scheduled transaction**.
- **The nav badge**: the number of `OVERDUE` Occurrences from `listOccurrences` (default `until`), refreshed with the Notifications poll (60 s) and after any Occurrence or Scheduled transaction write. No badge at zero. Due ones don't count.
- **After any Occurrence write**, invalidate the Occurrence lists (both), the Scheduled transaction's page, the Forecast, the Account's Transactions (the badge) and the nav count.
- No Idempotency-Key on `matchOccurrence` and `skipOccurrence` (`PUT`); one on `confirmOccurrenceMatches` and the `DELETE`s.

### The Match badge, reversals, the Notification and the Account link (ticket 06)

- **Match badge**: in the description cell of `TransactionsTable` (beside Reversed), "Rent · 1 Mar" from `scheduled_match`, linking to the Scheduled transaction's page. Not in To review.
- **After reversing a Transaction**, invalidate the Occurrence queries at once and again about 3 s later: the backend Unmatches its Occurrence eventually.
- **`MISSING_PAYMENT` Notification** in the bell: "{name} ({expected_amount}) expected on {date} hasn't arrived" ("Salary (+3,000.00) expected on 25 Feb hasn't arrived"), using the Notification's own `name`. Clicking it goes to the Occurrences tab with `occurrence` set.
- **The Account's ⋯ menu** gets **Scheduled transactions**, opening the list filtered by that Account.

### The Forecast tab (ticket 07)

`getForecast`.

- **Showing** (search param `forecast_account`): "Household total ({Base currency})" (default) or any Account.
- **Headline** above the chart, read from the shown series: "Lowest: 4,220.00 on 12 Mar 2027", or, when any day is below zero, "Goes below zero on 23 Mar 2027 (lowest −310.00 on 25 Mar 2027)", the first such day found in the series. No headline for an Account without a balance.
- **The chart**, hand-drawn SVG (no chart library), in `src/features/forecast/`:
  - a step line of the daily balances, from `from` to `until`; month ticks on the x-axis; amounts in the series' currency on the y-axis;
  - a zero line when the range crosses or nears zero, with the area below zero tinted in the warning colour;
  - a marker on `lowest`, labelled with its date and amount;
  - a crosshair moved by the pointer or, with the chart focused, ←/→ (a day) and PageUp/PageDown (a month), showing "12 Mar 2027 · 4,220.00", announced in a polite live region;
  - always the full 12 months, no zoom;
  - a visually hidden table of the first of each month and the lowest point, for screen readers;
  - the scale, step-path and "first below zero" maths as pure functions, unit-tested.
- **An Account awaiting its first import**: "No balance yet. Import a Statement to see its Forecast." instead of a chart (never a flat line at zero).
- **The table under the chart**: the total first, then each Account in the API's order. Columns: Account | Today | Lowest (amount and date) | In 12 months | Notes. Clicking a row shows it in the chart. Notes, only when needed:
  - pending: "3 pending rows (−212.40) aren't in this Forecast" (both parts when there's money in and out: "(+500.00, −1,310.80)");
  - `not_converted`: "Not in the total: {currency}";
  - no balance yet: "No balance yet".
- **Below the table**: "The Forecast counts every Occurrence that isn't Matched, Skipped or suggested a Match, at its expected amount. Due and Overdue ones count today."

### Strings and accessibility

- Every string goes in a new English message file, `src/locales/en/scheduled.json` (the Notification text in `shell.json`). Amounts use the existing money formatting; dates the existing date formatting ("1 Mar" in the current year where noted, else with the year).
- "Today" is the UTC date: compute the default `until`, the date pickers' `min` and "Ended" with `todayUtc()`. Nothing on screen explains UTC.
- Tabs are a tablist. State is never told by colour alone: the badge says Overdue, Due, Upcoming, Matched or Skipped. Money in and out are told by the sign.
- The crosshair value is announced; the chart has an accessible name ("Forecast of {Account}, {from} to {until}") and the hidden table.
- **axe** runs on each tab (the work list with all three sections, a suggestion and a failure message; the list; the Forecast with a note and a no-balance Account), the create page (with errors), the detail page, and each dialog (Pick, Change, Edit, End, Delete and its refusal).

## Testing Decisions

- Test behaviour through the screen, as the existing feature tests do: Vitest + Testing Library against the MSW mock for components, Playwright e2e against `dev:mock` with the clock pinned.
- The mock's rules (`src/mocks/scheduled.ts`) get unit tests from the hand-off's examples: the two-term Rent, the refused change, the work list with a suggestion, Confirm all with one stale item, the Forecast example's numbers.
- The Forecast chart's maths (scales, step path, first day below zero) gets unit tests; the drawing is checked by e2e and axe, not snapshots.
- Prior art: Budgets (`src/features/budgets/`, `e2e/budgets*.spec.ts`) for tabs in search params, dialogs and mapped problems; To review for the bulk flow and toasts.

## Out of Scope

- Editing a single Occurrence's amount or date (Skip it, or change from a date and back).
- Partial payments; Matching against pending Imported transactions.
- Business-day shifting, "last working day", "every 2nd Tuesday".
- Forecast warnings, Budget remainders in the Forecast, converting other currencies into the total, zooming the chart.
- A Household time zone.
- A Scheduled tab in the Account area (the Account's ⋯ menu links to the filtered list).

## Backend follow-ups

- ⚠️ backend: raise `listOccurrences`' 12-month cap on `until`, together with a longer Forecast, before offering a longer period.
- ⚠️ backend: a `listOccurrenceCandidates` operation, so Pick a Transaction lists what the server would accept instead of the UI guessing the order.

## Further Notes

- Grilled on 2026-12-04/05: one spec for all of it; a Scheduled page with three tabs; pages (not dialogs) for create and detail, as Rules; a mock that computes, with fixtures relative to today; hand-drawn SVG for the chart.
- The prototype's choices kept here: the name filling itself from the Party/Category/Account; the Change dialog refilling on From; Delete disabled only while a settled Occurrence is in view; Pick a Transaction saying why a row doesn't fit is **not** kept (it would repeat the server's rules beyond ordering).
