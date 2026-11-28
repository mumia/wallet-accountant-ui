# 01: Backend hand-off: Party and the bank's names

Status: resolved
Blocked by: —
Waits on backend: no. `v0.12.0` is tagged.

## Why

Some banks put up to three names on a statement row: a **payer**, a **payee** and a **merchant**. Until now a CSV mapping read only a payee column, and the API called the name on every Transaction its `payee`. That is often the wrong name:

- on money coming in, the payee is the member themselves (or empty), and the payer, who actually paid, was dropped;
- on a card payment, the payee is often a payment processor (`SUMUP *CAFE LUA`), while the merchant column has the shop's real name (`Cafe Lua`).

The backend now keeps all three names exactly as the bank sent them, and derives from them the one that matters, *who was on the other side*: the **Party**. "Payee" is gone from the API, except as the name of the bank's own column. Rules, the next backend feature, will match on the Party.

This note lists what changed in the API since `v0.11.0`, so the UI spec for this feature can be written from it. The backend's own spec is `../wallet-accountant/.scratch/party-names/spec.md`. There is no ADR.

## First: one breaking change

**Every `payee` the UI reads or sends is now `party`.** Same type, same meaning on output (the name to show), same optional-and-left-out-when-empty rule. It changes on:

- `Transaction` (the changeTransaction and reverseTransaction answers, and the `legs` of `listTransferSuggestions`);
- `CashTransactionCreation` (recordCashTransaction's body, cash Transfers included);
- `ImportedTransaction` (the To review list, Accept, Keep, Discard, and the `imported_transactions` of `listTransferSuggestions`);
- `ParsedStatementRow` (the mapping test's `rows` and `last_rows`).

`CsvColumns.payee` **stays**: it names the bank's column.

The UI places that read or send `payee` today:

- `src/features/to-review/review-table.tsx`: `row.payee ?? row.description` and the description shown under it;
- `src/features/transactions/record-transaction-sheet.tsx`: the form field, its validation and the request body (`payee: values.payee`);
- `src/features/connections/mapping-test.tsx`: the mapping test's payee column (`row.payee`);
- the mocks: `src/mocks/statement-files.ts`, `connection-handlers.ts`, `transaction-handlers.ts` (and its test), `db.ts` (`payee: "Shell"`, `{ payee: "Bol.com" }`, `cashRecords`); `src/mocks/csv-mapping-rules.ts` keeps `columns.payee`;
- the e2e tests: `e2e/record-cash.spec.ts` ("Payee (optional)"), `e2e/connections.spec.ts` (the mapping-test header row and the payee column picker, which stays "Payee" as the bank's column).

The UI change and the contract update (`v0.11.0` → `v0.12.0`) have to ship together. **Don't deploy backend `v0.12.0` to the local cluster ahead of that UI change**, or To review and Record a Transaction stop showing and sending the name. Production isn't running yet, so nothing else is affected.

## Tag to pin

Pin **`v0.12.0`**, the merge of the backend's party-names tickets 01 and 02 (both breaking, tagged once so the UI moves in one step): `make contract-update ref=v0.12.0`.

## Words to use

From the backend glossaries (`../wallet-accountant/internal/ingestion/CONTEXT.md`, `../wallet-accountant/internal/ledger/CONTEXT.md`):

- **Party**: the person or business on the other side of a Transaction or an Imported transaction, whichever way the money moved. On screen: **"Other party"**, wherever the UI says "Payee" for this name today (the To review column header "Payee and description", Record a Transaction's "Payee (optional)", its help text and its too-long message, the mapping test's column). Avoid "Payee" and "counterparty" for it ("counterparty" is too close to Counterpart Account).
- **Bank names**: the payer, the payee and the merchant, as the bank's file gave them. Here "payer", "payee" and "merchant" are the bank's words for its columns and stay as they are, in the mapping editor and wherever the bank names are shown.

Record a Transaction's help text ("Who was paid, or who paid.") still fits the Party.

## The rule (for explaining it, never for working it out)

The backend derives the Party from the three bank names and the amount's sign. It takes the first that isn't empty:

1. the merchant;
2. the payee when money goes out (a negative amount, **or zero**), the payer when money comes in;
3. the other of the payer and the payee;
4. nothing: `party` is left out.

**The UI shows `party` and never derives it.** The rule exists in one place in the backend so it can change (and the read model be rebuilt) without the UI changing. Use the rule only in copy, for example a tooltip saying why the Party is the merchant.

There's no way to change a Party: no override at Accept, no aliases. A cash Transaction's Party is free text, as the payee was.

## API changes since v0.11.0

### Renamed (breaking)

- **`payee` → `party`** on `Transaction`, `CashTransactionCreation`, `ImportedTransaction` and `ParsedStatementRow`, as listed above. On `ImportedTransaction` and `ParsedStatementRow` it is now the **derived** Party, not the raw payee column.

### Added

- **`CsvColumns.payer`** and **`CsvColumns.merchant`**: optional columns next to `payee`, in the same `CsvColumn` shape (`header` or `position`). Any combination of the three is valid. They're validated like `payee`: no column read twice (the 422 detail names both fields: "the payer and merchant are both read from …"), a header only when the file has a header row. Saving and reading a mapping keeps them; a mapping saved without them reads back without them.
- **`bank_names`** on `ImportedTransaction` and `ParsedStatementRow`: `{ payer?, payee?, merchant? }`, each the trimmed cell, left out when the mapping has no such column or the cell is blank. **The whole object is left out** when all three are.

Nothing else changed: no new operations, no new problem types. Suspected duplicates and Transfer suggestions still ignore every name.

### What the mapping editor needs

`columnFields` (`src/lib/csv-mapping.ts`) gains `payer` and `merchant`. Suggested order: `payer`, `payee`, `merchant` together, where `payee` is now. The editor's "also <field>" duplicate check and the mock's `csv-mapping-rules.ts` need them too. Labels: "Payer (optional)", "Payee (optional)", "Merchant (optional)", each with a short hint that the Other party is worked out from them.

## Suggestion: showing the bank names

Left to the UI spec. One option:

- **To review:** the Party where the payee is now, with the bank names as a quiet detail under it (or in a popover) only when they say more than the Party, so a member can see where the name came from (`Cafe Lua`, with "via SUMUP *CAFE LUA").
- **Mapping test:** an "Other party" column, plus one column per bank name the mapping reads, so the member checks both the raw cells and the result before saving.
- **Transactions tab:** the Ledger knows only the Party; there are no bank names to show there.

## Examples

A mapping with all three columns:

```json
{
  "encoding": "UTF_8",
  "delimiter": ";",
  "has_header_row": true,
  "date_format": "DD/MM/YYYY",
  "decimal_separator": ",",
  "thousands_separator": ".",
  "amount_layout": "SIGNED",
  "positive_amount_means": "MONEY_IN",
  "columns": {
    "booking_date": { "header": "Date" },
    "description": { "header": "Description" },
    "amount": { "header": "Amount" },
    "payer": { "header": "Payer" },
    "payee": { "header": "Payee" },
    "merchant": { "header": "Merchant" }
  }
}
```

A mapping-test row (a card payment):

```json
{
  "line": 4,
  "booking_date": "2026-01-20",
  "transaction_date": "2026-01-20",
  "description": "Coffee",
  "party": "Cafe Lua",
  "bank_names": { "payer": "Me", "payee": "SUMUP *CAFE LUA", "merchant": "Cafe Lua" },
  "amount": { "amount": "-10.50", "currency": "EUR" }
}
```

An incoming Imported transaction: the payer is the Party.

```json
{
  "imported_transaction_id": "0198f0a0-0000-7000-8000-000000000102",
  "statement_import_id": "0198f0a0-0000-7000-8000-000000000201",
  "account_id": "0198f0a0-0000-7000-8000-000000000301",
  "state": "PENDING",
  "line": 3,
  "booking_date": "2026-01-15",
  "transaction_date": "2026-01-15",
  "amount": { "amount": "3000.00", "currency": "EUR" },
  "description": "Salary",
  "party": "ACME LDA",
  "bank_names": { "payer": "ACME LDA", "payee": "Me" }
}
```

A card Imported transaction: the merchant is the Party.

```json
{
  "imported_transaction_id": "0198f0a0-0000-7000-8000-000000000103",
  "statement_import_id": "0198f0a0-0000-7000-8000-000000000201",
  "account_id": "0198f0a0-0000-7000-8000-000000000301",
  "state": "PENDING",
  "line": 4,
  "booking_date": "2026-01-20",
  "transaction_date": "2026-01-20",
  "amount": { "amount": "-10.50", "currency": "EUR" },
  "description": "Coffee",
  "party": "Cafe Lua",
  "bank_names": { "payer": "Me", "payee": "SUMUP *CAFE LUA", "merchant": "Cafe Lua" }
}
```

A row from a mapping with no name columns has neither `party` nor `bank_names`. Accepting any row gives its Ledger Transaction the same `party`.

## Comments
- 2026-11-28: resolved by [spec.md](../spec.md). `v0.12.0` is tagged; its contract matches this note (checked against `v0.11.0`). `AccountTransaction` still has no `party`, so the Transactions tab stays out of scope. One change from the suggestions above: the mapping editor has one hint for the three name fields, not one each.
