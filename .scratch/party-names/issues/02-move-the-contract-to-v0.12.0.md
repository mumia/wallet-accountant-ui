# 02: Move the contract to v0.12.0 and say Other party

Status: done
Blocked by: —
Waits on backend: no. v0.12.0 is tagged.

## What to build

Move `src/api/openapi.yaml` to backend **v0.12.0** with `make contract-update ref=v0.12.0`, and rename every `payee` the UI reads or sends to `party`. `CsvColumns.payee` stays: it names the bank's column.

- **To review** (`review-table.tsx`): `row.party ?? row.description`, the description under it when there's a Party. Column header "Other party and description".
- **Record a Transaction** (`record-transaction-sheet.tsx`): the form field, its validation and the request body are `party`. Label "Other party (optional)"; help text unchanged; too-long message "The other party has at most 200 characters". Message keys `record.party`, `record.partyHelp`, `record.partyTooLong`.
- **Mapping test** (`mapping-test.tsx`): the payee column becomes "Other party", reading `row.party`.
- **Mocks:** `party` everywhere the mock answers or accepts a name (`db.ts`, `statement-files.ts`, `connection-handlers.ts`, `transaction-handlers.ts` and its test). The mock still reads only the payee column, so the Party is the payee until ticket 03. `csv-mapping-rules.ts` keeps `columns.payee`.
- **E2e:** `record-cash.spec.ts` fills "Other party (optional)"; `connections.spec.ts`'s mapping-test header reads "…DescriptionOther party…". The mapping editor's "Payee (optional)" picker stays.

Ship the contract move and the rename together. Don't deploy backend v0.12.0 to the local cluster before this merges.

## Acceptance criteria

- [x] `src/api/CONTRACT_VERSION` is `v0.12.0`; `make contract-check` passes
- [x] No `payee` left in `src/` outside the contract, the generated schema and the CSV mapping's column (`grep -rn payee src`)
- [x] Record a Transaction sends `party`, and its e2e passes with the new label
- [x] To review and the mapping test show the Party under "Other party"
- [x] `make check` passes

## Spec

[spec.md](../spec.md): story 4; "Contract and the rename (ticket 02)".

## Comments

- 2026-11-28: built on `build/party-names-02-contract-v0.12.0`, from `main` after #71.
  - `make contract-update ref=v0.12.0`, then renamed `payee` to `party` in To review, Record a Transaction, the mapping test, the mocks and the two e2e specs. The `payee` left in `src/` is the CSV mapping's column (`csv-mapping.ts`, `csv-mapping-rules.ts`, the statement parser's `columns.payee`, the editor's "Payee" label and their tests).
  - `make check` (633 unit tests, contract check, image test) and `make e2e` (161) pass.
- 2026-11-28: fixed after review.
  - **Mock imports:** the mock's Statement import dropped the parsed name, so in mock mode To review never showed an Other party (true before this ticket too). It now carries `party` onto each Imported transaction; `statement-import-handlers.test.ts` covers it.
  - **Glossary:** `CONTEXT.md` defines "Other party" as the screen label for the backend's Party.
  - Left for ticket 03: the editor drops `payer` and `merchant` from a mapping on save, because `columnFields` doesn't list them yet.
  - `make check` passes (634 unit tests).
- 2026-11-28: fixed after the PR review.
  - **The mock keeps the Party on its Transactions** (`StoredTransaction` in `db.ts`): Accept, the three Transfer legs, a recorded cash Transaction and both its legs, and a reversal all carry it. So a change, a reversal, a replay and a Transfer suggestion's legs answer with it, as the contract says. The Account's Transactions list leaves it out: `AccountTransaction` has none in v0.12.0. The cash-record replay reads it from the stored Transaction instead of keeping its own copy.
  - Tests in `transaction-handlers.test.ts` and `imported-transaction-handlers.test.ts`.
  - `make check` (641 unit tests) and `make e2e` (161) pass.
- 2026-11-28: brought ticket 03's mock backend part in, after the PR review.
  - `withColumns` in `statement-import-handlers.test.ts` takes the contract's `CsvColumns`.
  - **Mapping rules:** `csv-mapping-rules.ts` checks `payer` and `merchant` like every column, in the backend's order.
  - **Party derivation:** the parser reads the three names into `bank_names` and derives `party` by the contract's rule; Imported transactions and mapping-test rows carry both.
  - `make check` passes (649 unit tests, e2e included).
- 2026-11-28: the editor dropped `payer` and `merchant` on save; fixed by doing ticket 03's editor work here, which closes ticket 03 (see its comments). `make check` (653) and `make e2e` (162) pass.
