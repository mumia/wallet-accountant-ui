# Spec: Party and the bank's names (UI)

Status: ready-for-agent

This is the UI half of the backend's party-names work. The backend sources are:

- its spec, `../wallet-accountant/.scratch/party-names/spec.md` (there is no ADR);
- the hand-off, [ticket 01](issues/01-backend-hand-off.md), which lists every API change since v0.11.0.

The backend ships all of it in **v0.12.0**, which is tagged. The UI pins v0.11.0.

Domain terms come from `../wallet-accountant/internal/ingestion/CONTEXT.md` and `../wallet-accountant/internal/ledger/CONTEXT.md`:

- **Party**: the person or business on the other side of a Transaction or an Imported transaction, whichever way the money moved. On screen: **"Other party"**. Avoid "Payee" for it, and "counterparty" (too close to Counterpart Account).
- **Bank names**: the **payer**, the **payee** and the **merchant**, as the bank's file gave them. "Payer", "Payee" and "Merchant" are the bank's words for its columns and stay as they are on screen.

## Problem Statement

Some banks put up to three names on a statement row, and a Connection could read only the payee. So the name To review shows is often the wrong one:

- on money coming in, the payee is the member themselves, or empty; the payer, who actually paid, is dropped;
- on a card payment, the payee is often a payment processor (`SUMUP *CAFE LUA`), while the shop's real name (`Cafe Lua`) sits unread in a merchant column.

Backend v0.12.0 keeps all three names and derives the Party from them. It also renames `payee` to `party` across the API, so To review, Record a Transaction and the mapping test stop showing and sending the name as soon as v0.12.0 is deployed.

## Solution

- **The Party everywhere the payee was.** To review, Record a Transaction and the mapping test read and send `party`, labelled "Other party".
- **Payer and Merchant columns** in the Connection editor, next to Payee, with one hint saying the Other party is worked out from them.
- **The mapping test shows the result and its sources:** an "Other party" column, then one column per bank name the file has.
- **To review explains the name.** When a bank name says something the Party doesn't, a small button next to the Party opens the bank's names and the rule behind the Party.

## User Stories

### Seeing the right name

1. As a member reviewing a card payment, I want to see the shop's name, not the payment processor's, so that I recognise the row at a glance.
2. As a member reviewing money coming in, I want to see who paid me, not my own name, so that I know where the money came from.
3. As a member, I want to see the names the bank gave when the Other party isn't the only one, and why that one was chosen, so that I trust the name and can recognise the row on my bank's statement.
4. As a member recording a cash Transaction, I want to note who was on the other side, as I noted the payee before.

### Setting up a Connection

5. As a member whose bank exports a payer, a payee and a merchant, I want to map all three columns, so that the Other party can be worked out from them.
6. As a member testing a mapping, I want to see the Other party next to the bank's raw names on each row, so that I can check the result before saving.
7. As a member, I want to be told when I map one column to two of payer, payee and merchant, as for any other field.

## Implementation Decisions

### Contract and the rename (ticket 02)

- **Move to v0.12.0** with `make contract-update ref=v0.12.0`.
- **The breaking change ships in the same ticket:** every `payee` the UI reads or sends becomes `party`, on `Transaction`, `CashTransactionCreation`, `ImportedTransaction` and `ParsedStatementRow`. `CsvColumns.payee` stays: it names the bank's column. Until this ticket merges, don't deploy backend v0.12.0 to the local cluster.
- **To review:** the cell shows `row.party ?? row.description`, with the description under it when there's a Party, as today. The column header reads "Other party and description".
- **Record a Transaction:** the form field and request body are `party`. Label "Other party (optional)"; help text unchanged ("Who was paid, or who paid."); too-long message "The other party has at most 200 characters". The message keys are renamed to match (`record.party`, `record.partyHelp`, `record.partyTooLong`).
- **Mapping test:** the payee column becomes "Other party", reading `row.party`. Ticket 04 adds the bank names.
- **Mocks:** the mock backend (MSW, typed by openapi-msw) answers `party` everywhere. Until ticket 03 it reads only the payee column, so the Party is the payee: the same names as today. Fixtures in `db.ts` and `statement-files.ts` rename `payee` to `party`.
- **AccountTransaction has no `party`** in v0.12.0, so the Transactions tab doesn't change.

### The mapping editor: Payer and Merchant (ticket 03)

- **`columnFields`** (`src/lib/csv-mapping.ts`) gains `payer` and `merchant`, ordered `payer`, `payee`, `merchant` where `payee` is now. Every `ColumnField` map (`fields.*` labels, the sample table's picker, the duplicate check) gains them.
- **Labels:** "Payer", "Payee", "Merchant" (shown as "Payer (optional)" and so on, as every optional field is).
- **One hint** after the three fields, not one each: "The Other party is worked out from these: the merchant if there is one, otherwise whoever was paid or who paid." Each of the three pickers points at it with `aria-describedby`.
- **Duplicates:** the "also {field}" check covers payer and merchant like any other field. The backend's 422 detail ("the payer and merchant are both read from …") is the backstop.
- **Mock:** `csv-mapping-rules.ts` validates `payer` and `merchant` like `payee`; saving and reading a mapping keeps them. The mock's parser reads the three names into `bank_names` (each trimmed, left out when blank; the whole object left out when all three are) and derives `party` by the backend's rule. The mock is a stand-in for the backend, so it may know the rule; the UI's own code never does.

### The mapping test's columns (ticket 04)

- **Order:** Line, Booking date, Transaction date, Value date, Description, **Other party, Payer, Payee, Merchant**, then Bank transaction ID, Amount and Balance, as today. `columnCount` (the "more lines" row's span) counts the new columns.
- **Each name column** shows only when some row has a value for it (`row.party`, `row.bank_names?.payer`, …), as the optional columns already do.
- **Headers:** "Other party", "Payer", "Payee", "Merchant".
- Applies to both `rows` and `last_rows`.

### Bank names in To review (ticket 05)

- **When the button shows:** a helper, `bankNamesSayMore(party, bankNames)` in `src/lib/`, is true when `bank_names` has a name that differs from the Party, compared trimmed and ignoring case. A missing Party differs from any name. So:
  - a card payment (`Cafe Lua`, via `SUMUP *CAFE LUA`): shown;
  - a salary (payer `ACME LDA` is the Party, payee `Me`): shown;
  - a row whose only bank name is the Party, or with no `bank_names`: not shown.
- **The button:** a small icon button (lucide `InfoIcon`) after the Party, named "Bank's names for {party}". It opens a popover.
- **The popover:**
  - title "Names from the bank";
  - a list of Payer, Payee and Merchant, each only when present, with the name as the bank gave it;
  - one line, the same on every row: "The Other party is the merchant if the bank gave one; otherwise who was paid for money out, or who paid for money in."
- **The UI never works out which bank name became the Party.** No per-row "from the merchant column": the rule lives in the backend alone and can change there.
- **Unchanged:** the Transfer suggestions dialog shows descriptions only, as today.

### Strings and accessibility

- **Strings:** every string goes in the English message files.
- **The popover button** has an accessible name, is reachable by keyboard, and returns focus to the button on close.
- **axe** runs on To review with a popover open, and on the Connection editor with the three name fields.

## Testing Decisions

**Same bar as the earlier slices**

Drive the UI by role, label and keyboard. Assert on what the member sees and what goes over the network. Never mock the API client.

**Unit tests**

- **`bankNamesSayMore`:** no bank names; only the Party; a different payee; a case or spacing difference only; no Party.
- **`columnFields` and the duplicate check** with payer and merchant.
- **The mock's parser:** `bank_names` (trimmed, blanks left out, whole object left out) and `party` for money in, money out, zero, and merchant present.
- **The review table:** the Party with its description, the description alone without a Party, the button only when the bank names say more.

**E2e (Playwright with MSW and axe)**

- **Rename (02):** Record a Transaction with "Other party (optional)" sends `party`; To review and the mapping test show "Other party".
- **Mapping editor (03):** map Payer, Payee and Merchant, save, and read them back; mapping one column twice shows the "also" message.
- **Mapping test (04):** a file with all three columns shows Other party, Payer, Payee and Merchant; a file with only a payee shows Other party and Payee.
- **To review (05):** a card row shows the merchant, its popover lists all three names and the rule; a salary row shows the payer; a row with only a payee has no button.

**Real-stack smoke test (ticket 06)**

A card statement with payer, payee and merchant columns against backend v0.12.0. The Transactions tab can't show a Ledger Transaction's Party (`AccountTransaction` has none), so the smoke test checks the mapping test and To review; the backend's own tests cover the Party on Accept.

## Out of Scope

- **The Other party on the Transactions tab.** `AccountTransaction` has no `party` in v0.12.0. A follow-up, likely with Rules, needs a backend change first.
- **Names in the Transfer suggestions dialog.** Transfer suggestions ignore names.
- **Changing a Party:** no override at Accept, no aliases. The backend has none.
- **Rules,** the next backend feature, which match on the Party.

## Tickets

| # | Ticket | Blocked by | Backend |
|---|---|---|---|
| 01 | [Backend hand-off](issues/01-backend-hand-off.md) | | resolved by this spec |
| 02 | [Move the contract to v0.12.0 and say Other party](issues/02-move-the-contract-to-v0.12.0.md) | | v0.12.0 |
| 03 | [Map the payer and merchant columns](issues/03-map-payer-and-merchant.md) | 02 | v0.12.0 |
| 04 | [Show the Other party and bank names in the mapping test](issues/04-mapping-test-names.md) | 03 | v0.12.0 |
| 05 | [Show the bank's names in To review](issues/05-bank-names-in-to-review.md) | 03 | v0.12.0 |
| 06 | [Real-stack smoke test: a card payment's names](issues/06-smoke-test-party-names.md) | 04, 05 | v0.12.0 |

**Parallel work:** after 03, tickets 04 and 05 can run in parallel. Both touch `src/mocks/`, so expect merge conflicts there. 04 and 05 wait on 03 only for the mock's `bank_names`.

## Further Notes

**Decided on 2026-11-28**

- The contract move and the rename are one ticket, because v0.12.0 breaks the old reads; everything else is additive and comes after.
- To review shows the bank's names in a popover behind a button, shown when any bank name differs from the Party (trimmed, ignoring case), rather than as a third line on every row.
- The popover's explanation is the same on every row. The UI doesn't say which bank name became the Party, so the rule stays in the backend alone.
- The mapping test shows Other party, then Payer, Payee and Merchant: the result first, then its sources.
- The mapping editor has one hint for the three name fields, not one each as the hand-off suggested.
- Record a Transaction's too-long message is "The other party has at most 200 characters".
- The Transactions tab keeps no Party: v0.12.0 doesn't add one to `AccountTransaction`, and it isn't worth holding the breaking change for.

**Ticket 01** is resolved by this spec.
