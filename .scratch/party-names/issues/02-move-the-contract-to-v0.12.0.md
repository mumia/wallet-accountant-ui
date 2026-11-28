# 02: Move the contract to v0.12.0 and say Other party

Status: ready-for-agent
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

- [ ] `src/api/CONTRACT_VERSION` is `v0.12.0`; `make contract-check` passes
- [ ] No `payee` left in `src/` outside the contract, the generated schema and the CSV mapping's column (`grep -rn payee src`)
- [ ] Record a Transaction sends `party`, and its e2e passes with the new label
- [ ] To review and the mapping test show the Party under "Other party"
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): story 4; "Contract and the rename (ticket 02)".

## Comments
