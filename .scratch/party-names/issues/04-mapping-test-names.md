# 04: Show the Other party and bank names in the mapping test

Status: ready-for-agent
Blocked by: 03
Waits on backend: no. v0.12.0 is pinned by 02.

## What to build

In the mapping test's table (`mapping-test.tsx`), for both `rows` and `last_rows`:

- **Order:** Line, Booking date, Transaction date, Value date, Description, **Other party, Payer, Payee, Merchant**, then Bank transaction ID, Amount and Balance, as today.
- **Each name column** shows only when some row has a value for it: `row.party`, `row.bank_names?.payer`, `?.payee`, `?.merchant`.
- **Headers:** "Other party", "Payer", "Payee", "Merchant".
- `columnCount` (the "more lines" row's span) counts the new columns.

## Acceptance criteria

- [ ] The columns, order and headers above
- [ ] E2e: a file with payer, payee and merchant columns shows all four name columns with the merchant as the Other party on a card row; a file with only a payee shows Other party and Payee
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): story 6; "The mapping test's columns (ticket 04)".

## Comments
