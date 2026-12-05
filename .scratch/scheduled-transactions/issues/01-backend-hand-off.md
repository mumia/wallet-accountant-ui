# 01: Backend hand-off: Scheduled transactions, Matching and the Forecast

Status: resolved
Blocked by: —
Waits on backend: no. `v0.15.0` is tagged.

## Why

A member can see what happened and how it compares to the Budget, but not what's coming. They can't say "Salary, 3,000 on the 25th" or "Rent, 850 on the 1st" and see:

- whether this month's rent was paid;
- which expected payments are late;
- how low the current account will get before payday.

The backend now:

- keeps **Scheduled transactions**: money expected on known dates on one Account, for a Category or, as a **Scheduled Transfer**, to or from another Account. Each has a signed amount, an optional tolerance, a recurrence and an optional end. It can be changed from a date onward;
- works out their **Occurrences** when read: `UPCOMING`, `DUE` or `OVERDUE` by date, or `MATCHED` / `SKIPPED` when a member said so;
- **suggests a Match** between each Occurrence and a booked Transaction that fits it. A member confirms one, confirms all, Unmatches, or Skips an Occurrence that won't happen;
- shows a **Match badge** on Transactions Matched to an Occurrence;
- serves a **12-month Forecast**: each Account's daily balance and the Household total, with the lowest point and a note on pending rows;
- raises a **missing-payment Notification** per Overdue Occurrence that still has no suggested Match, from an hourly sweep.

This note lists what the API adds since `v0.14.0`, so the UI spec for this feature can be written from it. Read these in the backend repo:

- **The spec:** `../wallet-accountant/.scratch/scheduled-transactions/spec.md`. Read its `## Comments` too: they record what was decided while building.
- **The hourly sweep:** ADR-0029 in `../wallet-accountant/docs/adr/`.
- **The glossary:** `../wallet-accountant/internal/planning/CONTEXT.md`.

## First: nothing breaks

Every addition is new, or an optional field on an existing schema:

- new operations under two new tags, `Scheduled transactions` and `Forecast`;
- three new problem types;
- an optional `scheduled_match` on `Transaction` and `AccountTransaction`;
- a new `MISSING_PAYMENT` Notification kind with its fields.

Nothing the UI reads or sends today changes shape or meaning. **Backend `v0.15.0` can be deployed to the local cluster ahead of the UI change.**

Two things are new under the UI's feet:

- **The Notifications list can hold `MISSING_PAYMENT` Notifications.** `kind` is an extensible enum, so a UI that only knows the earlier kinds must already show or skip unknown ones. Check that it does.
- **A `MISSING_PAYMENT` Notification's `notification_id` is a UUIDv5**, not a UUIDv7. Don't sort or date Notifications by ID. The list is already newest first (by when each was raised), and `created_at` is the time.

## Tag to pin

Pin **`v0.15.0`** (the merge of backend ticket 05) once it's tagged: `make contract-update ref=v0.15.0`. Until then, the contract on the backend branch `scheduled-transactions-05-missing-payment-notifications` is the same as the one `v0.15.0` will carry.

## Words to use

From the backend glossary (`../wallet-accountant/internal/planning/CONTEXT.md`):

- **Scheduled transaction**: a named template for money expected on known dates on one Account. _Avoid_ "recurring payment", "standing order", "forecast entry".
- **Occurrence**: one date a Scheduled transaction expects money on. _Avoid_ "instance", "installment".
- **Skipped**: an Occurrence a member said won't happen. _Avoid_ "cancelled", "ignored".
- **Scheduled Transfer**: a Scheduled transaction between two of the Household's Accounts instead of a Category. _Avoid_ "standing order", "recurring transfer".
- **Overdue**: an Occurrence past its matching window that is neither Matched nor Skipped. _Avoid_ "late", "missed".
- **Forecast**: each Account's projected daily balance for 12 months, and the Household total. _Avoid_ "projection", "prediction", "cash-flow plan".
- **Match** (shared kernel): the confirmed link between an Occurrence and the booked Transaction that paid it. _Avoid_ "duplicate", "merge", "reconciliation".

"Upcoming" and "Due" are state names in the API; nothing in the glossary forbids them on screen.

## Rules the UI must reflect

### Scheduled transactions

- **Any member** may create, change, update and delete them (no admin check).
- **What one expects:**
  - an Account (`account_id`);
  - **exactly one of** a Category (`category_id`, Income or Expense, not Internal) **or** a Counterpart Account (`counterpart_account_id`, which makes it a Scheduled Transfer);
  - a **signed** `amount` (positive is money in, as on `Transaction`), never zero, in the Account currency, with no more than its decimal places (`listCurrencies` → `decimal_places`);
  - an optional `tolerance`, ≥ 0, in the same currency (exact when absent; read back as `0.00`);
  - an optional `party` (≤ 200 characters, trimmed), used only for Matching;
  - a `name`: 1–100 characters, trimmed, not blank. Names don't have to be unique.
- **The Category's kind must agree with the sign** (ADR-0004): an Income Category takes money in, an Expense Category money out (`DIRECTION_MISMATCH`). Offering an "in / out" toggle that filters the Category picker avoids this.
- **A Scheduled Transfer:**
  - The Counterpart Account must be another Account of the Household, in the same currency.
  - Neither Account may be a `LOAN` or `CRYPTO_WALLET`, as for Transfers.
  - Its `amount` is what its Account sees, and the Counterpart Account sees the opposite: −200 on the current account is +200 on savings.
  - A Category Scheduled transaction *may* be on a loan or crypto wallet Account; only Transfers check the kinds.
- **Recurrences** (`recurrence: { kind, interval?, day_of_month? }`), anchored at the start date, or at a change's `from_date`:
  - `ONCE`: on that date. It takes neither `interval` nor `day_of_month`.
  - `WEEKLY`: every `interval` weeks (1–99, default 1) on that date's weekday. No `day_of_month`.
  - `MONTHLY`: every `interval` months (1–99, default 1) on `day_of_month` (1–31, default the date's day). A day after the month's last falls on the last day: the 31st is 30 April and 28 February. The first Occurrence is the first such day on or after the date.
  - `YEARLY`: every year on that date's month and day. 29 February falls on 28 February in other years. No `interval` nor `day_of_month`.
  - There's no shifting to business days.
  - **Sending `0` for `interval` or `day_of_month` means "not given"** (the default), not an error. Read back, both are filled in for the kinds that take them.
- **The end:** `end_date` (the last date an Occurrence can fall on, included), **or** `occurrences` (1–999), never both (`END_AND_COUNT`), or neither, for ever. `occurrences` is turned into an end date when recorded, so it's never read back. Only `end_date` is, and a later change of recurrence can change how many Occurrences there are.
- **`start_date` can be in the past.** Its past Occurrences then show as `OVERDUE` (or Matched, once confirmed), but they **never raise a missing-payment Notification**: only Occurrences dated on or after the day their term was recorded do.
- **`matching_window_days`** (N, 0–31, default 5) sets both:
  - how long an Occurrence stays `DUE` after its date before it is `OVERDUE`;
  - how far (± N days) Matching looks for a Transaction.

### Changes from a date onward

- **`changeScheduledTransaction`** gives a whole new term from `from_date`: amount, tolerance, Category or Counterpart Account, Party and recurrence, re-anchored at `from_date`.
  - It **replaces every term from that date on** and keeps the Occurrences before it: "Rent is 900 from 2027-07" leaves January–June at 850.
  - The body is the whole term, not a patch, so pre-fill the form with the term in force at `from_date`.
  - It can switch between a Category and a Counterpart Account.
  - Changing nothing records nothing (still 200).
- **There's no editing a single Occurrence.** To move or change one payment, Skip it, or change from a date and change back from the next.
- **The past is settled.** A `from_date`, or an `end_date` (on `updateScheduledTransaction`), **on or before the latest Matched or Skipped Occurrence** is refused (`SETTLED_OCCURRENCE`). A date picker can grey those dates out: the latest `MATCHED` or `SKIPPED` date is in `listScheduledTransactionOccurrences`. A `from_date` before the start date is `INVALID_RECURRENCE`.
- **`getScheduledTransaction` returns every term** (`terms`, by `from_date`; each applies until the next), so the UI can show the history: "850 a month from 2026-01-01, 900 from 2027-07-01".
- **`updateScheduledTransaction`** (`PATCH`) changes the name, the window and the end. None of these is dated: each applies to the whole Scheduled transaction. Leave out what doesn't change. `end_date: null` removes the end.

### Ending and deleting

- **To stop a Scheduled transaction, set its `end_date`.** That's what "end" means. It stays listed, with its history.
- **Delete is for mistakes.** It is refused once any Occurrence was ever Matched or Skipped, **even if that was undone later** (409 `/problems/scheduled-transaction-settled`). Offer "End it instead" on that answer. A deleted one isn't listed and reads as 404.

### Listing Scheduled transactions

- `listScheduledTransactions`: by name (ignoring case), cursor-paginated.
  - With `account_id`, it lists those on that Account **or with it as their Counterpart Account**: a savings Account lists the Scheduled Transfers into it. "Counterpart Account" here means the latest term's.
  - Each item has `next_occurrence`: its first Occurrence on or after today, whatever its state. It's absent when there's none, for example after the end.

### The Occurrences list (the work list)

`listOccurrences` (`GET …/occurrences?until=`) is the Household's list to work through:

- every `OVERDUE` and `DUE` Occurrence, from any date;
- the `UPCOMING` ones up to `until`: today + 30 days by default, not before today and at most 12 months ahead (400 otherwise);
- sorted by date, then name. `MATCHED` and `SKIPPED` ones aren't in it.

Each item is an `Occurrence`:

- `{ scheduled_transaction_id, name, account_id, counterpart_account_id?, date, expected_amount, tolerance, state, suggestion? }`;
- `counterpart_account_id` is set for an Occurrence of a Scheduled Transfer: the term's Counterpart Account.

**States**, worked out when read, today being the **UTC date**:

| State | When |
| --- | --- |
| `UPCOMING` | dated after today |
| `DUE` | dated from today back to N days ago |
| `OVERDUE` | dated more than N days ago, and neither Matched nor Skipped |
| `MATCHED` | Matched to a Transaction (`transaction_id`) |
| `SKIPPED` | Skipped |

A Household east of UTC sees "today" change a few hours after its midnight, as for closing a month.

**Suggestions** are worked out when read and never stored:

- **What can be suggested:** a booked Transaction (never a pending Imported transaction) on the Occurrence's Account that:
  - isn't reversed or a reversal;
  - isn't Matched to another Occurrence;
  - is dated (Transaction date) within ± N days of the Occurrence;
  - has the same sign as the expected amount and is within `amount ± tolerance`;
  - for a Category Occurrence, has the same Category **or**, when the Scheduled transaction has a Party, the same Party (trimmed, ignoring case);
  - for a Scheduled Transfer, is a Transfer leg between the two Accounts (on either side).
- **Which one:** pairs are ranked by date distance, then amount distance, and taken greedily. No Transaction is suggested twice, and an Occurrence gets at most one.
- **`suggestion`** is the whole `Transaction`: show its date, amount, description, Party and Category so the member can judge it.
- **A suggested Match already takes the Occurrence out of the Forecast** (its money is in the booked balance) and stops its missing-payment Notification. So a suggestion the member hasn't confirmed already counts.

### Confirming, Unmatching, Skipping

- **Confirm** (`matchOccurrence`, `PUT …/scheduled-transactions/{id}/occurrences/{date}/match` with `{ transaction_id }`):
  - **Any** candidate can be confirmed, not only the suggested one: a "pick another Transaction" flow can offer the Account's Transactions in the window.
  - A closed month doesn't matter.
  - Confirming the same Transaction again changes nothing.
  - Answers the `Occurrence`, `MATCHED`.
- **Confirm all** (`confirmOccurrenceMatches`, `POST …/occurrence-matches`): send the `(scheduled_transaction_id, date, transaction_id)` triples **the member saw**, 1–100 of them.
  - Each is confirmed on its own, so one stale suggestion doesn't block the rest.
  - The answer has one `outcome` per item, in the order sent: `MATCHED`, `NOT_FOUND` (the Scheduled transaction was deleted, or isn't the Household's), or the reason a single confirm would give.
  - Show the ones that didn't go through, and re-read the list: their suggestion probably changed.
  - An unexpected server error fails the whole request with no outcomes, but the items confirmed before it stay confirmed. Re-read the list before retrying.
- **Unmatch** (`DELETE …/match`): the Occurrence goes back to its date-derived state and its Transaction can be Matched again. 204, also when it wasn't Matched.
- **Skip** (`PUT …/skip`): the Occurrence won't happen. It leaves the work list and the Forecast, and raises no Notification.
  - A Matched one is refused (409 `OCCURRENCE_SETTLED`): Unmatch it first.
  - Skipping again changes nothing.
  - Answers the `Occurrence`, `SKIPPED`.
- **Unskip** (`DELETE …/skip`): undoes a mistaken Skip. 204, also when it wasn't Skipped.
- **Side effects worth a confirmation or a hint:**
  - After a Match or a Skip, the Scheduled transaction can never be deleted (only ended), even after Unmatching or Unskipping.
  - Changes and ends can no longer reach back to that date.

### A Scheduled transaction's own Occurrences

`listScheduledTransactionOccurrences` (`GET …/scheduled-transactions/{id}/occurrences?from=&until=`, both required, at most 24 months apart) lists every Occurrence in the range in **every** state:

- `MATCHED` ones carry `transaction_id`;
- unsettled ones carry `suggestion`, the same as in the work list.

It's the history and calendar view of one Scheduled transaction.

### The Match badge on Transactions

- **`Transaction` and `AccountTransaction` get an optional `scheduled_match`**: `{ scheduled_transaction_id, name, occurrence_date }`. It's in `listAccountTransactions` and in the single-Transaction answers (record cash, change, reverse). Show it as "Rent · 1 Mar", linking to the Scheduled transaction.
- **Unmatching after a reversal is eventual.** Reversing a Matched Transaction succeeds as before. **A moment later** a background handler Unmatches its Occurrence, which goes back to `DUE` or `OVERDUE`. Reading the Occurrences straight after a reversal may still show it `MATCHED`. Re-read after a short delay.
- **A Transfer between two statement Accounts:** reversing one leg reverses only that leg. The other leg stays, In transit, and **an Occurrence Matched to that other leg stays Matched**. Only the reversed leg's Occurrence is Unmatched. (Between a cash leg and the bank leg that created it, or cash ↔ cash, both legs are reversed, and both Occurrences are Unmatched.)

### The Forecast

`getForecast` (`GET …/forecast`, tag `Forecast`) answers `Forecast`, worked out when read:

- **`from`** is today (UTC). **`until`** is the same day 12 months later. **`currency`** is the Base currency.
- **`accounts`**: every Account of the Household, in the order they were added. Each is `AccountForecast`:
  - `currency`: its own currency;
  - `balance`: today's booked balance, the starting point;
  - `series`: one `{ date, balance }` per day from `from` to `until`, each the balance at the end of that day;
  - `lowest`: the **first** day with the lowest balance;
  - `pending`: `{ count, money_in, money_out }`, the Account's pending Imported transactions, which **the Forecast leaves out** until they're booked. Both amounts are positive. Worth a note: "3 pending rows (−212.40) aren't in this Forecast".
- **An Account awaiting its first Statement import** has **no `balance`, an empty `series` and no `lowest`**. Show "No balance yet" rather than a flat line at zero.
- **`total`**: `{ series, lowest }`, the Base-currency Accounts' series added up day by day.
  - **Every Account kind counts**, loans and credit cards included, with their own sign: a credit card's balance is usually negative.
  - It's always present: zero every day when no Base-currency Account has a balance.
- **`not_converted`**: the IDs of the Accounts in other currencies, left out of `total`. Each still has its own series in its own currency. Worth a note: "Revolut USD isn't in the total".
- **What moves a series:** every Occurrence that isn't Matched, Skipped, or suggested a Match adds its **expected** amount on its date. The tolerance never widens it.
  - `DUE` and `OVERDUE` ones land **today**, so an overdue rent drops today's balance.
  - A Scheduled Transfer moves both Accounts: its amount on its Account, the opposite on the Counterpart Account. It still moves its own Account when the Counterpart Account has no balance yet.
  - Occurrences after `until` don't count.
- **No warnings** are computed: "goes below zero on 23 March" is for the UI to read from `lowest` or the series. Budget remainders aren't in it either.
- **Size:** 366 or 367 points per Account plus the total. Fine for a chart; downsample for sparklines if needed.

### The missing-payment Notification

- **Raised by an hourly background sweep**, not by any request: once per Overdue Occurrence with no suggested Match, for every member, unread. It can appear up to an hour after the Occurrence turns `OVERDUE`.
- **Never twice for one Occurrence**, even if it's Matched or Skipped and then Unmatched or Unskipped. Matching or Skipping it later doesn't remove or mark the Notification read: the member marks it read as usual.
- **None for history:** Occurrences dated before the day their term was recorded never raise one, so creating a Scheduled transaction from a past date, or changing one from a past date, doesn't flood the Household.
- **Its fields**, on `Notification` with `kind: "MISSING_PAYMENT"`:
  - `scheduled_transaction_id`;
  - `account_id`;
  - `occurrence_date`;
  - `expected_amount` (a `Money`, signed: negative is money out);
  - `name`: the Scheduled transaction's name **when it was raised**, so it doesn't follow a later rename.

  Suggested copy: "Rent (−850.00) expected on 1 Mar hasn't arrived". Link to the Occurrence in the work list, where the member can Match, Skip, or see that a suggestion has turned up since.

### Validation, mapped to field errors

**422 `/problems/invalid-scheduled-transaction`** (`ScheduledTransactionProblem`, with a `reason`):

| `reason` | Field |
| --- | --- |
| `BLANK_NAME` | `name` |
| `ZERO_AMOUNT` | `amount` |
| `INVALID_AMOUNT` | `amount`: not in the Account currency, or too many decimal places |
| `INVALID_TOLERANCE` | `tolerance`: negative, or not in the Account currency with its decimal places |
| `NO_CATEGORY_OR_TRANSFER` | the Category / Counterpart Account choice: neither given |
| `CATEGORY_AND_TRANSFER` | the same: both given |
| `DIRECTION_MISMATCH` | the Category, or the in / out toggle |
| `INVALID_RECURRENCE` | `recurrence` (an interval or day out of range, or one given to a kind that doesn't take it), or a change's `from_date` before the start date |
| `END_BEFORE_START` | `end_date` |
| `END_AND_COUNT` | `end_date` / `occurrences` |
| `SETTLED_OCCURRENCE` | a change's `from_date`, or `end_date` |
| `UNKNOWN_ACCOUNT` | `counterpart_account_id` (not the Household's) |
| `SAME_ACCOUNT` | `counterpart_account_id` (the Account itself) |
| `CURRENCY_MISMATCH` | `counterpart_account_id` |
| `ACCOUNT_KIND_NOT_SUPPORTED` | the Account or the Counterpart Account (a loan or crypto wallet) |

**Other answers from the Scheduled transaction commands:**

| Answer | Field or meaning |
| --- | --- |
| 422 `/problems/invalid-account` | `account_id` (not the Household's) |
| 422 `/problems/invalid-category` | `category_id` (not the Household's) |
| 422 `/problems/internal-category` | `category_id` (an Internal Category) |
| 409 `/problems/scheduled-transaction-settled` | delete refused: offer to end it instead |
| 404 | a Scheduled transaction that was deleted or isn't the Household's |
| 400 | a window out of 0–31, `occurrences` out of 1–999, a name over 100 characters, a Party over 200, or a malformed date or amount. A form shouldn't send these |

**`/problems/invalid-occurrence-match`** (`OccurrenceMatchProblem`, with a `reason`), from Match, Unmatch, Skip and Unskip:

| Status | `reason` | Meaning |
| --- | --- | --- |
| 422 | `NOT_A_CANDIDATE` | the Transaction doesn't fit the Occurrence (any rule above): re-read the suggestions |
| 422 | `NO_SUCH_OCCURRENCE` | the Scheduled transaction produces no Occurrence on that date: usually a stale list after a change |
| 409 | `OCCURRENCE_SETTLED` | already Matched to another Transaction, or Skipped (Skip: already Matched) |
| 409 | `TRANSACTION_ALREADY_MATCHED` | the Transaction is Matched to another Occurrence, maybe by someone else a moment ago |

## API changes since v0.14.0

### Changed (additive)

- `Transaction` and `AccountTransaction`: optional `scheduled_match` (`ScheduledMatch`).
- `Notification`: the `MISSING_PAYMENT` kind, with the optional `scheduled_transaction_id`, `occurrence_date`, `expected_amount` and `name`, and `account_id` reused. `notification_id` may be a UUIDv5.

### New operations

Tag `Scheduled transactions`:

| Operation | Method and path | Body | Answer |
| --- | --- | --- | --- |
| `listScheduledTransactions` | `GET /households/{h}/scheduled-transactions?account_id&cursor&limit` | — | `ScheduledTransactionPage` `{ items, next_cursor? }` |
| `createScheduledTransaction` | `POST /households/{h}/scheduled-transactions` | `ScheduledTransactionCreation` | 201 `ScheduledTransaction` |
| `getScheduledTransaction` | `GET /households/{h}/scheduled-transactions/{id}` | — | `ScheduledTransaction` |
| `updateScheduledTransaction` | `PATCH /households/{h}/scheduled-transactions/{id}` | `ScheduledTransactionUpdate` `{ name?, matching_window_days?, end_date? }` | 200 `ScheduledTransaction` |
| `deleteScheduledTransaction` | `DELETE /households/{h}/scheduled-transactions/{id}` | — | 204 |
| `changeScheduledTransaction` | `POST /households/{h}/scheduled-transactions/{id}/changes` | `ScheduledTransactionChange` | 200 `ScheduledTransaction` |
| `listScheduledTransactionOccurrences` | `GET /households/{h}/scheduled-transactions/{id}/occurrences?from&until` | — | `OccurrenceList` `{ items }` |
| `matchOccurrence` | `PUT /households/{h}/scheduled-transactions/{id}/occurrences/{date}/match` | `{ transaction_id }` | 200 `Occurrence` |
| `unmatchOccurrence` | `DELETE …/occurrences/{date}/match` | — | 204 |
| `skipOccurrence` | `PUT …/occurrences/{date}/skip` | — | 200 `Occurrence` |
| `unskipOccurrence` | `DELETE …/occurrences/{date}/skip` | — | 204 |
| `confirmOccurrenceMatches` | `POST /households/{h}/occurrence-matches` | `{ items: [{ scheduled_transaction_id, date, transaction_id }] }` (1–100) | 200 `{ items: [{ scheduled_transaction_id, date, transaction_id, outcome }] }` |
| `listOccurrences` | `GET /households/{h}/occurrences?until` | — | `OccurrenceList` |

Tag `Forecast`:

| Operation | Method and path | Answer |
| --- | --- | --- |
| `getForecast` | `GET /households/{h}/forecast` | `Forecast` |

**Idempotency-Key:** the contract lists it on every write, but the middleware only honours it on `POST`, `PATCH` and `DELETE`, as with `setBudgetOverride`. So `matchOccurrence` and `skipOccurrence` (`PUT`) ignore it. They're safe to repeat anyway: the same Match or Skip again records nothing.

Dates are `YYYY-MM-DD`; amounts are the existing `Money` (`{ amount, currency }`).

### New problem types

- `/problems/invalid-scheduled-transaction` (422, `ScheduledTransactionProblem` with `reason`).
- `/problems/invalid-occurrence-match` (422 or 409, `OccurrenceMatchProblem` with `reason`).
- `/problems/scheduled-transaction-settled` (409).

## Examples

IDs are shortened to `{name}`. The Household's Base currency is EUR. Today is 2027-03-10.

### A Scheduled transaction with two terms

Rent: 850 a month on the 1st from January 2026, then 900 from July 2027.

```http
POST /api/households/{h}/scheduled-transactions
Idempotency-Key: 0198…
{"name": "Rent", "account_id": "{current}", "category_id": "{housing}", "party": "Lisbon Lettings",
 "amount": {"amount": "-850.00", "currency": "EUR"}, "tolerance": {"amount": "5.00", "currency": "EUR"},
 "recurrence": {"kind": "MONTHLY"}, "start_date": "2026-01-01"}

201 { …the Scheduled transaction with one term… }

POST /api/households/{h}/scheduled-transactions/{rent}/changes
Idempotency-Key: 0198…
{"from_date": "2027-07-01", "category_id": "{housing}", "party": "Lisbon Lettings",
 "amount": {"amount": "-900.00", "currency": "EUR"}, "tolerance": {"amount": "5.00", "currency": "EUR"},
 "recurrence": {"kind": "MONTHLY"}}

200 {
  "scheduled_transaction_id": "{rent}",
  "name": "Rent",
  "account_id": "{current}",
  "matching_window_days": 5,
  "terms": [
    {
      "from_date": "2026-01-01", "category_id": "{housing}", "party": "Lisbon Lettings",
      "amount": { "amount": "-850.00", "currency": "EUR" }, "tolerance": { "amount": "5.00", "currency": "EUR" },
      "recurrence": { "kind": "MONTHLY", "interval": 1, "day_of_month": 1 }
    },
    {
      "from_date": "2027-07-01", "category_id": "{housing}", "party": "Lisbon Lettings",
      "amount": { "amount": "-900.00", "currency": "EUR" }, "tolerance": { "amount": "5.00", "currency": "EUR" },
      "recurrence": { "kind": "MONTHLY", "interval": 1, "day_of_month": 1 }
    }
  ],
  "next_occurrence": "2027-04-01"
}
```

No `end_date`: it runs for ever. A Scheduled Transfer has `counterpart_account_id` instead of `category_id` in its terms.

### A refused change

Once March 2027 is Matched (as confirmed below), nothing can change from 1 March:

```http
POST /api/households/{h}/scheduled-transactions/{rent}/changes
{"from_date": "2027-03-01", "category_id": "{housing}", "amount": {"amount": "-900.00", "currency": "EUR"},
 "recurrence": {"kind": "MONTHLY"}}

422 {"type": "/problems/invalid-scheduled-transaction", "title": "Invalid Scheduled transaction", "status": 422,
     "detail": "…", "reason": "SETTLED_OCCURRENCE"}
```

### The work list, with a suggestion

Salary (+3,000 on the 25th, window 5) is Overdue for February with no suggestion. Rent for March is Overdue too, but the bank row of 2 March is suggested for it, so it raises no Notification and the Forecast leaves it out. Phone is Upcoming.

```http
GET /api/households/{h}/occurrences?until=2027-03-31

200 {
  "items": [
    {
      "scheduled_transaction_id": "{salary}", "name": "Salary", "account_id": "{current}",
      "date": "2027-02-25", "expected_amount": { "amount": "3000.00", "currency": "EUR" },
      "tolerance": { "amount": "0.00", "currency": "EUR" }, "state": "OVERDUE"
    },
    {
      "scheduled_transaction_id": "{rent}", "name": "Rent", "account_id": "{current}",
      "date": "2027-03-01", "expected_amount": { "amount": "-850.00", "currency": "EUR" },
      "tolerance": { "amount": "5.00", "currency": "EUR" }, "state": "OVERDUE",
      "suggestion": {
        "transaction_id": "{bank-row}", "account_id": "{current}",
        "amount": { "amount": "-850.00", "currency": "EUR" },
        "booking_date": "2027-03-02", "transaction_date": "2027-03-02",
        "description": "TRF LISBON LETTINGS MAR", "party": "Lisbon Lettings",
        "category_id": "{housing}", "category_name": "Housing",
        "imported_transaction_id": "{imported}"
      }
    },
    {
      "scheduled_transaction_id": "{phone}", "name": "Phone", "account_id": "{current}",
      "date": "2027-03-12", "expected_amount": { "amount": "-20.00", "currency": "EUR" },
      "tolerance": { "amount": "0.00", "currency": "EUR" }, "state": "UPCOMING"
    }
  ]
}
```

Confirming the suggestion, alone or with others:

```http
POST /api/households/{h}/occurrence-matches
Idempotency-Key: 0198…
{"items": [{"scheduled_transaction_id": "{rent}", "date": "2027-03-01", "transaction_id": "{bank-row}"}]}

200 {"items": [{"scheduled_transaction_id": "{rent}", "date": "2027-03-01", "transaction_id": "{bank-row}",
                "outcome": "MATCHED"}]}
```

The bank row now reads with `"scheduled_match": {"scheduled_transaction_id": "{rent}", "name": "Rent", "occurrence_date": "2027-03-01"}`.

### A missing-payment Notification

```http
GET /api/households/{h}/notifications

200 {
  "items": [
    {
      "notification_id": "b841d7c6-433e-5012-bdea-319917c1920f",
      "kind": "MISSING_PAYMENT",
      "scheduled_transaction_id": "{salary}",
      "account_id": "{current}",
      "occurrence_date": "2027-02-25",
      "expected_amount": { "amount": "3000.00", "currency": "EUR" },
      "name": "Salary",
      "created_at": "2027-03-03T00:12:09Z",
      "read": false
    }
  ]
}
```

### A Forecast

A current account (EUR, booked 1,240.00, with the Salary, Rent and Phone above, and a Scheduled Transfer of −200 to savings on the 26th), a savings Account (EUR, 8,000.00), a USD card, and a new bank Account awaiting its first import. Series shortened to a few points.

```http
GET /api/households/{h}/forecast

200 {
  "from": "2027-03-10",
  "until": "2028-03-10",
  "currency": "EUR",
  "total": {
    "series": [
      { "date": "2027-03-10", "balance": { "amount": "12240.00", "currency": "EUR" } },
      { "date": "2027-03-12", "balance": { "amount": "12220.00", "currency": "EUR" } },
      { "date": "2027-03-25", "balance": { "amount": "15220.00", "currency": "EUR" } },
      { "date": "2027-03-26", "balance": { "amount": "15220.00", "currency": "EUR" } },
      …
    ],
    "lowest": { "date": "2027-03-12", "balance": { "amount": "12220.00", "currency": "EUR" } }
  },
  "accounts": [
    {
      "account_id": "{current}", "currency": "EUR",
      "balance": { "amount": "1240.00", "currency": "EUR" },
      "series": [
        { "date": "2027-03-10", "balance": { "amount": "4240.00", "currency": "EUR" } },
        { "date": "2027-03-12", "balance": { "amount": "4220.00", "currency": "EUR" } },
        { "date": "2027-03-25", "balance": { "amount": "7220.00", "currency": "EUR" } },
        { "date": "2027-03-26", "balance": { "amount": "7020.00", "currency": "EUR" } },
        …
      ],
      "lowest": { "date": "2027-03-12", "balance": { "amount": "4220.00", "currency": "EUR" } },
      "pending": { "count": 3, "money_in": { "amount": "0.00", "currency": "EUR" },
                   "money_out": { "amount": "212.40", "currency": "EUR" } }
    },
    {
      "account_id": "{savings}", "currency": "EUR",
      "balance": { "amount": "8000.00", "currency": "EUR" },
      "series": [
        { "date": "2027-03-10", "balance": { "amount": "8000.00", "currency": "EUR" } },
        { "date": "2027-03-26", "balance": { "amount": "8200.00", "currency": "EUR" } },
        …
      ],
      "lowest": { "date": "2027-03-10", "balance": { "amount": "8000.00", "currency": "EUR" } },
      "pending": { "count": 0, "money_in": { "amount": "0.00", "currency": "EUR" },
                   "money_out": { "amount": "0.00", "currency": "EUR" } }
    },
    {
      "account_id": "{usd-card}", "currency": "USD",
      "balance": { "amount": "-310.25", "currency": "USD" },
      "series": [ { "date": "2027-03-10", "balance": { "amount": "-310.25", "currency": "USD" } }, … ],
      "lowest": { "date": "2027-03-10", "balance": { "amount": "-310.25", "currency": "USD" } },
      "pending": { "count": 0, "money_in": { "amount": "0.00", "currency": "USD" },
                   "money_out": { "amount": "0.00", "currency": "USD" } }
    },
    {
      "account_id": "{new-bank}", "currency": "EUR",
      "series": [],
      "pending": { "count": 12, "money_in": { "amount": "500.00", "currency": "EUR" },
                   "money_out": { "amount": "1310.80", "currency": "EUR" } }
    }
  ],
  "not_converted": ["{usd-card}"]
}
```

What the example shows:

- **Today's balance on the current account** is 4,240.00, not 1,240.00: February's Overdue Salary lands today.
- **Rent isn't subtracted** because it has a suggested Match.
- **The Transfer on the 26th** takes 200 from the current account and adds it to savings, so the total doesn't move that day.
- **Each lowest point is 12 March**, Phone's day: from then on each month brings in more than it takes out.
- **The new bank Account** has no `balance`, no `lowest` and an empty `series`, and isn't in the total.
- **The USD card** keeps its own series and is named in `not_converted`.

## Not in this release

- Business-day shifting, "last working day" or "every 2nd Tuesday" recurrences.
- Editing one Occurrence's amount or date (Skip it, or change from a date).
- Partial payments: one Occurrence, one Transaction.
- Matching against pending Imported transactions (only booked Transactions are candidates).
- Forecast warnings, Budget remainders in the Forecast, converting other currencies into the total.
- A Household time zone: "today" is the UTC date.
- Transfers, and Scheduled Transfers, involving loan or crypto wallet Accounts.

## Comments

- 2026-12-05: grilled into [spec.md](../spec.md) and tickets 02–07. `v0.15.0` is tagged. Prototype on branch `prototype/scheduled-transactions`.
