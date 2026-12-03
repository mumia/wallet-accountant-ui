# 01: Backend hand-off: Budgets

Status: resolved
Blocked by: —
Waits on backend: no. `v0.14.0` is tagged.

## Why

A member can see every Transaction and its Category, but not whether the month went to plan. They can't say "Food: 1,000 a month" and see 870 spent, or "Car insurance: 1,200 a year" and see it paid. They also can't tell whether a month's numbers are complete while rows are still Uncategorised.

The backend now:

- keeps a **Budget** per root Income or Expense Category: monthly or yearly, set as **Recurring amounts** from a month on, with **Month overrides** for single months;
- collects **actuals** from the Ledger's booked Transactions, rolled up to each root;
- serves a **month view** and a **year view**: planned, actual and remaining per root, with a sub-Category breakdown, unbudgeted roots that had activity, totals, and notes on what's still Uncategorised or in another currency;
- **merges** a root's Budget into its new root's when the root is moved under another Category.

This note lists what the API adds since `v0.13.0`, so the UI spec for this feature can be written from it. The backend's own spec is `../wallet-accountant/.scratch/budgets/spec.md` (read its `## Comments` too: they record what was decided while building). The merge on move is ADR-0028 in `../wallet-accountant/docs/adr/`.

## First: nothing breaks

Every addition is new: new operations, new schemas and one new problem type. Nothing the UI reads or sends today changes shape or meaning. **Backend `v0.14.0` can be deployed to the local cluster ahead of the UI change.**

One behaviour is new under the UI's feet: **moving a root Category that has a Budget** (`changeCategory` with a non-null `parent_id`) still succeeds as before, but a moment later its Budget is merged into its new root's (see "Moving a budgeted root"). The Categories screen should warn before such a move.

## Tag to pin

Pin **`v0.14.0`** (the merge of backend ticket 04): `make contract-update ref=v0.14.0`.

## Words to use

From the backend glossary (`../wallet-accountant/internal/planning/CONTEXT.md`):

- **Budget**: the plan for one root Income or Expense Category, compared against what actually happened. Monthly or yearly in any year. _Avoid_ "envelope", "limit", "goal", "income plan".
- **Recurring amount**: what a Budget plans per month, or per year, from a given month on, until a later change takes over ("Food 1,000 a month from 2027-01", then "1,100 from 2027-04"). _Avoid_ "default", "base amount".
- **Month override**: the amount a monthly Budget plans for one single month instead of its Recurring amount (December's Food at 1,500). _Avoid_ "exception", "adjustment".

"Actual", "planned" and "remaining" are the API's field names; nothing in the glossary forbids them on screen.

## Rules the UI must reflect

### Which Categories have a Budget

- **Only root Income and Expense Categories.** Sub-Categories never have one: their actuals count toward their root's Budget and show as its breakdown. Internal Categories (Uncategorised, Transfers, Opening balance) never have one. Offer only root Income and Expense Categories when picking a Category to budget.
- **Any member** may set, change and end Budgets and overrides (no admin check).
- **Amounts are in the Household's Base currency** (`getHousehold` → `base_currency`), ≥ 0, with no more than the currency's decimal places (`listCurrencies` → `decimal_places`). 0 is a valid amount, and is not the same as no Budget: a 0 Budget plans nothing and shows a remaining of minus the actual.

### Plans: Recurring amounts, from a month on

- **A Budget is a plan**: `{ category_id, changes: [{ from_month, period, amount? }], overrides: [{ month, amount }] }`, both lists by month. Each change applies from its `from_month` until the next later change. A change with no `amount` ends the Budget from that month. An empty plan (`changes: []`) is no Budget.
- **`changeBudget` replaces the plan from its month until the next later change, which stays.** Raising Food from April when a July change exists changes April–June only. The same change again records nothing (and still answers 200).
- **Any month, past ones included.** Budgets are plans, not books: Month close doesn't lock them. The UI shouldn't grey out closed months when editing a plan.
- **Monthly or yearly, never both in one year.** A Budget switches period only from a January:
  - a `YEARLY` change, a switch between `MONTHLY` and `YEARLY`, and ending a yearly Budget must all have a January `from_month`;
  - a change from a January is also refused when it would leave a later change switching period mid-year (a `YEARLY` change from 2027-01 over a plan that has a `MONTHLY` change from 2027-07).

  All three answer `NOT_FROM_JANUARY`. A month picker that offers only Januaries when `YEARLY` is chosen, or when the current period is yearly, avoids the first two.
- **A yearly Budget is never split into months.** It appears in the month view with its actual only, and is planned in the year view.
- **To show "Food's Budget now"**, the UI works it out from `changes`: the latest change whose `from_month` is on or before the month in question, then the override for that month if there is one. The month view does this for the month it shows (`period`, `planned`, `overridden`).

### Month overrides

- **`setBudgetOverride`** sets a monthly Budget's amount for one month. It wins over the Recurring amount, can be 0, survives later changes to the Recurring amount, and stays until cleared. Any month, past included. Setting the same amount again records nothing.
- **Only in a month with a monthly Budget**: a month with no Budget, or in a yearly year, is 422 `NOT_MONTHLY`.
- **`clearBudgetOverride`** goes back to the Recurring amount. Clearing a month that has no override is also 204, so no need to check first.
- **A change can drop overrides.** A switch to yearly, or an end, drops the overrides in every month it leaves without a monthly Budget. `changeBudget` answers `{ budget, dropped_overrides }`. Overrides never come back, even if a later change resumes a monthly Budget. **Worth a confirmation** before sending a change that ends a Budget or switches it to yearly while the plan has overrides from that month on: "This drops December's 1,500 override". After the change, `dropped_overrides` says what actually went.
  - Overrides after a later monthly change survive: ending from 2027-05 when a monthly change from 2027-09 exists drops the 2027-05 to 2027-08 overrides only.

### The month view

`getBudgetMonth` (`GET …/budget-months/{YYYY-MM}`) answers `BudgetMonth`:

- **`income` and `expense`**, each `{ planned_total, actual_total, categories }`. `categories` holds the roots with a Budget in force in the month **or** with activity in it, by name. Each root is `BudgetRoot`:
  - `period`: `MONTHLY`, `YEARLY`, or `null` for a root with no Budget in force (an unbudgeted root with activity);
  - `planned` and `remaining`: present only for a monthly root. **A yearly root has neither**: show its actual alone, perhaps with a "yearly" tag linking to the year view;
  - `overridden`: whether `planned` is that month's override;
  - `actual`: the whole sub-tree's actual;
  - `children`: the sub-Categories with activity, by name, each `{ category_id, name, actual, children }`, as deep as the tree goes. Branches with no activity are left out.
- **Signs:** an Expense actual is **money out shown as a positive amount**; an Income actual is money in. `remaining` is `planned − actual` on both sides, and can be negative:
  - Expense: negative means overspent (bad);
  - Income: negative means more came in than planned (good).

  So colour `remaining` by side, not by sign alone.
- **"Activity"** means some Transaction in the sub-tree that isn't cancelled by its reversal. A root whose Transactions were all reversed doesn't appear (unless budgeted).
- **Totals and nets:**
  - `planned_total` adds up `planned` (monthly roots only, since yearly roots have none in a month);
  - `actual_total` adds up **every** root's `actual`, yearly and unbudgeted roots included;
  - `planned_net` and `actual_net` are money in less money out, **counting monthly-budgeted and unbudgeted roots only: yearly roots are left out of both**. So `actual_net` isn't `income.actual_total − expense.actual_total` in a month where a yearly root had activity. Show the nets as "net of monthly plans", or leave them out and show the totals; the UI spec decides.
- **What counts:** booked Transactions only (Accepted Imported transactions and cash Transactions), by **Transaction date** (a row with no Transaction date counts in its Booking date's month). Pending rows don't count. A reversal cancels its original. Transfer legs and Opening balances never count. Actuals roll up under the Category tree **as it stands now**, so after a Category move its past actuals count under its new root in every period.
- **`uncategorised`** `{ money_in, money_out }`: the month's money still in Uncategorised, both as positive amounts, in the Base currency. **The actuals aren't final until both are zero**: worth a note linking to To review or the Transactions tab ("62.15 is still Uncategorised").
- **`not_converted`** `[{ currency, money_in, money_out }]`, by currency code: money in other currencies, left out of every number above (Income, Expense and Uncategorised rows). Empty when there's none. Worth a note ("19.99 USD left out: not in EUR").

### The year view

`getBudgetYear` (`GET …/budget-years/{YYYY}`) answers `BudgetYear`, in the same shape, with `year` an **integer** (`2027`):

- `categories` holds the roots with a Budget in force in **some** month of the year, or activity in it.
- **`planned`**: the yearly amount for a yearly root; for a monthly root, the sum of its months' plans, overrides included. A monthly Budget that starts or ends mid-year adds up only the months it covers. So monthly and yearly roots have `planned` and `remaining` alike.
- **`period`**: the period in force in the year (a year never has both). `null` without a Budget in any month.
- **`overridden`**: true when some month of the year has an override.
- **`actual`**: every booked row dated in the year (no cut-off at today; in practice that's the year so far).
- **Nets count monthly and yearly roots alike** here, unlike the month view.
- `uncategorised` and `not_converted` are the year's.

### Moving a budgeted root

- **When:** a root Category that appears in `listBudgets` (its plan has any change, an ended Budget included) is moved under another Category with `changeCategory` and a non-null `parent_id`.
- **What happens:** the move succeeds as before and is never refused because of Budgets. **A moment later**, Planning merges the moved Category's Budget into its new root's (the top of the branch it moved into), across its whole history:
  - year by year, the moved plan is converted into the new root's period (monthly → yearly adds up its twelve months; yearly → monthly divides by 12, rounded down, with the remainder added to December as an override), then the two are added up;
  - if the new root had no Budget, the moved plan carries over unchanged;
  - the moved Category is left with an **empty plan** and drops out of `listBudgets`.
- **It is irreversible.** Moving the Category back to the root leaves it unbudgeted, and the new root keeps the merged amounts. **The UI should warn before such a move**, naming both Budgets: "Food's Budget will be added to Household's. Moving it back won't undo this."
- **Eventual:** reading the new root's Budget straight after the move may still show the old plan. Re-read after a short delay, or just say "Budgets are being merged".
- Actuals need nothing: they always roll up under the current tree.

### Validation, mapped to field errors

| Answer | `reason` | Field |
| --- | --- | --- |
| 422 `/problems/invalid-budget` | `NOT_A_ROOT_CATEGORY` | the Category (shouldn't happen if the picker offers roots only) |
| | `NEGATIVE_AMOUNT` | `amount` |
| | `INVALID_AMOUNT` | `amount`: not in the Base currency, or too many decimal places |
| | `NOT_FROM_JANUARY` | `from_month` (with `period`) |
| | `NOT_MONTHLY` | the override's month ("this month has no monthly Budget") |
| 422 `/problems/internal-category` | — | the Category |
| 422 `/problems/invalid-category` | — | the Category (not the Household's) |
| 400 | — | an unknown `period`, or a malformed month or amount: shouldn't happen from the UI |

`getBudget` answers 404 for a Category that isn't the Household's. For a sub-Category, an Internal Category or an unbudgeted root it answers an empty plan.

## API changes since v0.13.0

### Changed

Nothing.

### New operations (tag `Budgets`)

| Operation | Method and path | Body | Answer |
| --- | --- | --- | --- |
| `listBudgets` | `GET /households/{h}/budgets?cursor&limit` | — | `BudgetPage` `{ items: Budget[], next_cursor? }`, by Category name; only Categories whose plan isn't empty |
| `getBudget` | `GET /households/{h}/budgets/{category_id}` | — | `Budget` (empty plan without one) |
| `changeBudget` | `POST /households/{h}/budgets/{category_id}/changes` | `BudgetChange` `{ from_month, period, amount? }` | 200 `BudgetChanged` `{ budget, dropped_overrides }` |
| `setBudgetOverride` | `PUT /households/{h}/budgets/{category_id}/overrides/{month}` | `BudgetOverrideSetting` `{ amount }` | 200 `Budget` |
| `clearBudgetOverride` | `DELETE /households/{h}/budgets/{category_id}/overrides/{month}` | — | 204 |
| `getBudgetMonth` | `GET /households/{h}/budget-months/{YYYY-MM}` | — | `BudgetMonth` |
| `getBudgetYear` | `GET /households/{h}/budget-years/{YYYY}` | — | `BudgetYear` |

`changeBudget` and `clearBudgetOverride` take an Idempotency-Key, as other commands do. **`setBudgetOverride` doesn't**: it's a `PUT`, and the middleware only honours the key on `POST`, `PATCH` and `DELETE` (as with `saveCsvMapping`); setting the same amount again records nothing anyway.

Amounts are the existing `Money` (`{ amount, currency }`); months are `MonthText` (`YYYY-MM`).

### New problem type

- `/problems/invalid-budget` (422, `BudgetProblem` with `reason`: `NOT_A_ROOT_CATEGORY`, `NEGATIVE_AMOUNT`, `INVALID_AMOUNT`, `NOT_FROM_JANUARY`, `NOT_MONTHLY`).

`changeBudget`, `setBudgetOverride` and `clearBudgetOverride` also give the existing `/problems/internal-category` and `/problems/invalid-category` (422), in the same `BudgetProblem` shape without `reason`.

## Examples

IDs are shortened to `{name}`. The Household's Base currency is EUR.

### A plan with a change and an override

```http
GET /api/households/{h}/budgets/{food}

200 {
  "category_id": "{food}",
  "changes": [
    { "from_month": "2027-01", "period": "MONTHLY", "amount": { "amount": "1000.00", "currency": "EUR" } },
    { "from_month": "2027-04", "period": "MONTHLY", "amount": { "amount": "1100.00", "currency": "EUR" } }
  ],
  "overrides": [
    { "month": "2027-12", "amount": { "amount": "1500.00", "currency": "EUR" } }
  ]
}
```

Food plans 1,000 a month from January 2027, 1,100 from April, and 1,500 for December. It was built with:

```http
POST /api/households/{h}/budgets/{food}/changes
Idempotency-Key: 0198…
{"from_month": "2027-01", "period": "MONTHLY", "amount": {"amount": "1000.00", "currency": "EUR"}}

POST /api/households/{h}/budgets/{food}/changes
Idempotency-Key: 0198…
{"from_month": "2027-04", "period": "MONTHLY", "amount": {"amount": "1100.00", "currency": "EUR"}}

PUT /api/households/{h}/budgets/{food}/overrides/2027-12
{"amount": {"amount": "1500.00", "currency": "EUR"}}
```

### A switch to yearly that drops an override

With a 2028-12 override of 1,600 on top of the plan above:

```http
POST /api/households/{h}/budgets/{food}/changes
Idempotency-Key: 0198…
{"from_month": "2028-01", "period": "YEARLY", "amount": {"amount": "15000.00", "currency": "EUR"}}

200 {
  "budget": {
    "category_id": "{food}",
    "changes": [
      { "from_month": "2027-01", "period": "MONTHLY", "amount": { "amount": "1000.00", "currency": "EUR" } },
      { "from_month": "2027-04", "period": "MONTHLY", "amount": { "amount": "1100.00", "currency": "EUR" } },
      { "from_month": "2028-01", "period": "YEARLY", "amount": { "amount": "15000.00", "currency": "EUR" } }
    ],
    "overrides": [
      { "month": "2027-12", "amount": { "amount": "1500.00", "currency": "EUR" } }
    ]
  },
  "dropped_overrides": [
    { "month": "2028-12", "amount": { "amount": "1600.00", "currency": "EUR" } }
  ]
}
```

Ending instead is the same call without `amount` (and, for a yearly Budget, from a January).

### A refused change

```http
POST /api/households/{h}/budgets/{car-insurance}/changes
{"from_month": "2027-07", "period": "YEARLY", "amount": {"amount": "1200.00", "currency": "EUR"}}

422 {"type": "/problems/invalid-budget", "title": "Invalid Budget", "status": 422,
     "detail": "A yearly Budget, or a switch between monthly and yearly, starts in a January: a year is either monthly or yearly.",
     "reason": "NOT_FROM_JANUARY"}
```

### A month view

Salary is monthly at 3,000, Food as above, Car insurance yearly at 1,200 (paid in March), and Health has no Budget.

```http
GET /api/households/{h}/budget-months/2027-12

200 {
  "month": "2027-12",
  "currency": "EUR",
  "income": {
    "planned_total": { "amount": "3000.00", "currency": "EUR" },
    "actual_total": { "amount": "3000.00", "currency": "EUR" },
    "categories": [
      {
        "category_id": "{salary}", "name": "Salary", "period": "MONTHLY",
        "planned": { "amount": "3000.00", "currency": "EUR" }, "overridden": false,
        "actual": { "amount": "3000.00", "currency": "EUR" },
        "remaining": { "amount": "0.00", "currency": "EUR" },
        "children": []
      }
    ]
  },
  "expense": {
    "planned_total": { "amount": "1500.00", "currency": "EUR" },
    "actual_total": { "amount": "1365.40", "currency": "EUR" },
    "categories": [
      {
        "category_id": "{car-insurance}", "name": "Car insurance", "period": "YEARLY",
        "overridden": false,
        "actual": { "amount": "0.00", "currency": "EUR" },
        "children": []
      },
      {
        "category_id": "{food}", "name": "Food", "period": "MONTHLY",
        "planned": { "amount": "1500.00", "currency": "EUR" }, "overridden": true,
        "actual": { "amount": "1320.40", "currency": "EUR" },
        "remaining": { "amount": "179.60", "currency": "EUR" },
        "children": [
          { "category_id": "{eating-out}", "name": "Eating out", "actual": { "amount": "340.00", "currency": "EUR" }, "children": [] },
          { "category_id": "{groceries}", "name": "Groceries", "actual": { "amount": "980.40", "currency": "EUR" }, "children": [] }
        ]
      },
      {
        "category_id": "{health}", "name": "Health", "period": null,
        "overridden": false,
        "actual": { "amount": "45.00", "currency": "EUR" },
        "children": []
      }
    ]
  },
  "planned_net": { "amount": "1500.00", "currency": "EUR" },
  "actual_net": { "amount": "1634.60", "currency": "EUR" },
  "uncategorised": {
    "money_in": { "amount": "0.00", "currency": "EUR" },
    "money_out": { "amount": "62.15", "currency": "EUR" }
  },
  "not_converted": [
    { "currency": "USD", "money_in": { "amount": "0.00", "currency": "USD" }, "money_out": { "amount": "19.99", "currency": "USD" } }
  ]
}
```

Car insurance is listed because its yearly Budget is in force, with no `planned`. Food's `planned` is December's override. Health shows its actual with no plan. The 62.15 still in Uncategorised means the month isn't final.

### A year view

```http
GET /api/households/{h}/budget-years/2027

200 {
  "year": 2027,
  "currency": "EUR",
  "income": {
    "planned_total": { "amount": "36000.00", "currency": "EUR" },
    "actual_total": { "amount": "33000.00", "currency": "EUR" },
    "categories": [
      {
        "category_id": "{salary}", "name": "Salary", "period": "MONTHLY",
        "planned": { "amount": "36000.00", "currency": "EUR" }, "overridden": false,
        "actual": { "amount": "33000.00", "currency": "EUR" },
        "remaining": { "amount": "3000.00", "currency": "EUR" },
        "children": []
      }
    ]
  },
  "expense": {
    "planned_total": { "amount": "14500.00", "currency": "EUR" },
    "actual_total": { "amount": "14445.70", "currency": "EUR" },
    "categories": [
      {
        "category_id": "{car-insurance}", "name": "Car insurance", "period": "YEARLY",
        "planned": { "amount": "1200.00", "currency": "EUR" }, "overridden": false,
        "actual": { "amount": "1185.00", "currency": "EUR" },
        "remaining": { "amount": "15.00", "currency": "EUR" },
        "children": []
      },
      {
        "category_id": "{food}", "name": "Food", "period": "MONTHLY",
        "planned": { "amount": "13300.00", "currency": "EUR" }, "overridden": true,
        "actual": { "amount": "12950.70", "currency": "EUR" },
        "remaining": { "amount": "349.30", "currency": "EUR" },
        "children": [
          { "category_id": "{eating-out}", "name": "Eating out", "actual": { "amount": "3850.40", "currency": "EUR" }, "children": [] },
          { "category_id": "{groceries}", "name": "Groceries", "actual": { "amount": "9100.30", "currency": "EUR" }, "children": [] }
        ]
      },
      {
        "category_id": "{health}", "name": "Health", "period": null,
        "overridden": false,
        "actual": { "amount": "310.00", "currency": "EUR" },
        "children": []
      }
    ]
  },
  "planned_net": { "amount": "21500.00", "currency": "EUR" },
  "actual_net": { "amount": "18554.30", "currency": "EUR" },
  "uncategorised": {
    "money_in": { "amount": "120.00", "currency": "EUR" },
    "money_out": { "amount": "412.55", "currency": "EUR" }
  },
  "not_converted": [
    { "currency": "USD", "money_in": { "amount": "0.00", "currency": "USD" }, "money_out": { "amount": "241.88", "currency": "USD" } }
  ]
}
```

Food's 13,300 is 3 × 1,000 + 8 × 1,100 + December's 1,500, and `overridden` says some month has an override. Car insurance now has `planned`, and counts in the nets.

## Not in this release

- Budgets on sub-Categories, rollover between periods, envelopes.
- Over-budget alerts or Notifications.
- Refund Categories offsetting an Expense Budget (refunds stay Income).
- Converting foreign-currency Transactions (they're only reported in `not_converted`).
- A view over a custom range (only one month or one year).
- Scheduled transactions, Matching and Forecasts: Planning's second spec, not built yet.

## Comments

- 2026-12-03: resolved by [spec.md](../spec.md), from the grilling and the prototype on branch `prototype/budgets`. Tickets 02–07.
