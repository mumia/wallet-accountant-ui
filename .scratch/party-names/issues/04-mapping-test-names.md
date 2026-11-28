# 04: Show the Other party and bank names in the mapping test

Status: done
Blocked by: 03
Waits on backend: no. v0.12.0 is pinned by 02.

## What to build

In the mapping test's table (`mapping-test.tsx`), for both `rows` and `last_rows`:

- **Order:** Line, Booking date, Transaction date, Value date, Description, **Other party, Payer, Payee, Merchant**, then Bank transaction ID, Amount and Balance, as today.
- **Each name column** shows only when some row has a value for it: `row.party`, `row.bank_names?.payer`, `?.payee`, `?.merchant`.
- **Headers:** "Other party", "Payer", "Payee", "Merchant".
- `columnCount` (the "more lines" row's span) counts the new columns.

## Acceptance criteria

- [x] The columns, order and headers above
- [x] E2e: a file with payer, payee and merchant columns shows all four name columns with the merchant as the Other party on a card row; a file with only a payee shows Other party and Payee
- [x] `make check` passes

## Spec

[spec.md](../spec.md): story 6; "The mapping test's columns (ticket 04)".

## Comments

- 2026-11-28: done. The four name columns follow Description, each shown only when some row has a value. E2e: the Dutch sample (a payee only) shows Other party and Payee; "maps the bank's three names" checks every row's Other party, Payer, Payee and Merchant.
  - With the bank's names the table is often wider than the editor and scrolls, which axe flagged (`scrollable-region-focusable`). While the table is wider than its scrolling container, that container is a region that takes focus, named by the table's caption (`aria-labelledby`); when it fits, it is neither, so it adds no Tab stop. A new hook, `useOverflowsX` (`src/lib/hooks/use-overflows-x.ts`), watches the width with a ResizeObserver. The props reach the container through a new `containerProps` on `Table` (`src/components/ui/table.tsx`), which can't replace its `data-slot`. The wrapper needs `min-w-0`: as a grid item it otherwise grows to the table's width, and the region never scrolls.
  - E2e "the bank's names show on the last rows too, and the table scrolls by keyboard" (800 px wide): name columns shown because of a last row only, the gap row spanning all 8 columns, the region scrolling while the page doesn't, Tab reaching the region and ArrowRight scrolling it, and axe. The Dutch sample, which fits, has no region.
  - `make check` (653 unit tests, 163 e2e) passes.
