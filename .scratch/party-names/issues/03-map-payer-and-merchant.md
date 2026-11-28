# 03: Map the payer and merchant columns

Status: done
Blocked by: 02
Waits on backend: no. v0.12.0 is pinned by 02.

## What to build

**The Connection editor**

- `columnFields` (`src/lib/csv-mapping.ts`) gains `payer` and `merchant`, ordered `payer`, `payee`, `merchant` where `payee` is now.
- Labels (`fields.*`): "Payer", "Payee", "Merchant", shown "(optional)" like every optional field. The sample table's column picker offers them too.
- **One hint** after the three fields: "The Other party is worked out from these: the merchant if there is one, otherwise whoever was paid or who paid." Each of the three pickers points at it with `aria-describedby`.
- The "also {field}" duplicate check covers both new fields.
- Saving sends `columns.payer` and `columns.merchant`; reading a mapping back fills them; a mapping without them reads back without them.

**The mock backend**

- `csv-mapping-rules.ts` validates `payer` and `merchant` like `payee`: no column read twice, a header only with a header row.
- The parser (`statement-files.ts`) reads the three names into `bank_names`: each trimmed, left out when blank or not mapped, the whole object left out when all three are. It derives `party` by the backend's rule: the merchant; then the payee for money out (a zero amount included) or the payer for money in; then the other of the two; else none.
- Imported transactions and mapping-test rows carry both.

## Acceptance criteria

- [x] The editor lists Payer, Payee, Merchant together, with the one hint, and saves and reads them back
- [x] Mapping one column to two name fields shows the "also" message
- [x] Unit tests: `columnFields` and the duplicate check with the new fields; the mock parser's `bank_names` and `party` for money in, money out, zero, and merchant present
- [x] E2e (`connections.spec.ts`): map all three, save, reopen; axe on the editor
- [x] `make check` passes

## Spec

[spec.md](../spec.md): stories 5, 7; "The mapping editor: Payer and Merchant (ticket 03)".

## Comments

- 2026-11-28: **the mock backend part is done, in ticket 02** (PR #72), after its review: `csv-mapping-rules.ts` checks `payer` and `merchant`; the parser reads `bank_names` and derives `party` by the rule above; Imported transactions and mapping-test rows carry both. Tests are in `csv-mapping-rules.test.ts`, `statement-files.test.ts` and `statement-import-handlers.test.ts`. This ticket is left with the Connection editor and its tests.
- 2026-11-28: **the Connection editor done too, in ticket 02** (PR #72): its review found that saving a mapping dropped `payer` and `merchant`, and the fix chosen was this ticket's editor work.
  - `columnFields` has `payer`, `payee`, `merchant` together; the labels, the sample table's picker and the duplicate check follow. The one hint follows Merchant, and each name picker points at it with `aria-describedby`.
  - A unit test checks `columnFields` against the contract's `CsvColumns` (new `schemaProperties` in `src/test/contract.ts`), so a column the backend adds can't be dropped on save unnoticed again.
  - E2e "maps the bank's three names, which share one hint, and reads them back": the hint on each picker, axe, the mock's Other party in the mapping test, the duplicate message, save and reopen.
  - `make check` (653 unit tests) and `make e2e` (162) pass.
