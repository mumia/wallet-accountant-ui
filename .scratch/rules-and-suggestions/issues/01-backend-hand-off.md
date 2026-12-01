# 01: Backend hand-off: Rules and Category suggestions

Status: resolved
Blocked by: —
Waits on backend: yes. `v0.13.0` isn't tagged yet (see "Tag to pin").

## Why

Every pending row reaches To review in Uncategorised today, so a member picks a Category for every row, every month, though most rows are the same shops, salaries and bills as last month. When they decide a Party belongs somewhere else ("Amazon is Household, not Shopping"), they fix past Transactions one at a time.

The backend now:

- **suggests Categories** on every pending row: from the Household's **Rules**, else **learned** from the last time the same Party was Accepted, else from **similar** Parties;
- records a **Category source** on every Accepted row: why its Category is there;
- lets members manage **Rules** ("Party contains MERCADONA → Groceries");
- lets a Rule be **applied to past Transactions**, after a paginated preview, and undone.

The member still Accepts every row. Nothing is Accepted automatically.

This note lists what the API adds since `v0.12.0`, so the UI spec for this feature can be written from it. The backend's own spec is `../wallet-accountant/.scratch/rules-and-suggestions/spec.md` (read its `## Comments` too: they record what changed while building). The decision about where the source is kept is ADR-0027 in `../wallet-accountant/docs/adr/`.

## First: nothing breaks

Every addition is optional to read. Nothing the UI reads or sends today changes shape or meaning. **Backend `v0.13.0` can be deployed to the local cluster ahead of the UI change**: rows simply carry fields the UI ignores, and Accepts keep working (an Accept with no suggestion chosen records a source the UI doesn't show yet).

One behaviour does change under the UI's feet: **recategorising a Transaction in the Transactions tab (`changeTransaction`) now marks its Category Manual**, which protects it from every later Rule application. That's the intent, but the Transactions tab may want to say so (see "Rules the UI must reflect").

## Tag to pin

Pin **`v0.13.0`**: the backend spec tags the merge of its ticket 04 (retroactive apply and undo) with it. **It isn't tagged yet**: backend tickets 03 (Rules), 04 and 05 (docs) are open as chained branches, and the last tag is `v0.12.0`. When it exists: `make contract-update ref=v0.13.0`.

## Words to use

From the backend glossary (`../wallet-accountant/internal/ingestion/CONTEXT.md`):

- **Rule**: a Household's named instruction that suggests a Category for the pending rows it matches. Enabled or disabled. _Avoid_ "filter", "automation", "mapping" (mapping is the CSV mapping).
- **Category suggestion**: a Category offered for a pending row. _Avoid_ "prediction", "auto-category", "guess".
- **Conflict**: two or more Rules suggesting **different** Categories for one row. The member picks; no Rule wins. Not a Suspected duplicate. _Avoid_ "clash", "tie".
- **Category source**: where an Accepted row's Category came from: **Rule**, **Learned** or **Manual**. _Avoid_ "origin", "provenance", "reason".
- **Rule application**: one retroactive apply of a Rule to past Accepted Transactions, undoable once. _Avoid_ "run", "batch", "bulk edit".

On screen, label each suggestion by its source: **"Rule: <name>"** (several names when several Rules agree), **"Learned"**, **"Similar"**. In the API both learned and similar suggestions record the source `LEARNED` once Accepted, so an Accepted row shows "Learned" for either.

## Rules the UI must reflect

### Suggestions on pending rows

- **Where:** `category_suggestions` on every `PENDING` row that `listImportedTransactions` returns. It's absent on any other state, and an **empty array** when nothing is suggested. Only the listing works them out: a row Kept from Suspected duplicate comes back from `keepImportedTransaction` without them, so re-read the list to get its suggestions.
- **How they're worked out** (for explaining, never for working out): each step runs only when the one before found nothing:
  1. **Rules:** every enabled Rule that matches and whose Category fits the row's direction. Rules agreeing on a Category give **one** suggestion naming all of them (`rule_ids`). Two or more suggestions here are a **Conflict**. Rule suggestions are sorted by Category name.
  2. **Learned:** the current Category of the latest Accepted row with the same Party and direction (with no Party: the same description, digits ignored). At most one.
  3. **Similar:** up to 3 Categories of Accepted rows with a similar Party (or description), best first.

  So a list never mixes sources: it's all `RULE`, or one `LEARNED`, or up to three `SIMILAR`.
- **Pre-select one suggestion.** When the list has exactly one entry, the row's picker starts on it instead of Uncategorised (`categoryOf` in `src/features/to-review/to-review-tab.tsx` falls back to `uncategorised` today). The member can still change it before Accepting.
- **Show a Conflict as a choice.** Two or more `RULE` suggestions: pre-select **nothing** (leave the row in Uncategorised, or block Accept until one is picked; the spec decides) and show every suggested Category with the Rules behind it. Never silently pick one.
- **Two or three `SIMILAR` suggestions** aren't a Conflict, just alternatives. Whether to pre-select the first (the best match) is left to the UI spec.
- **Label each by source**, with the Rule names read from `listRules` (a suggestion only ever names live, enabled Rules).
- **The source is recorded from what's sent.** Accept is unchanged: it still sends `category_id`. The backend compares it with the row's suggestions at that moment: one of them → `RULE` (with its Rule IDs) or `LEARNED`; Uncategorised or none → no source; any other Category → `MANUAL`. The UI never sends a source.
- **Transfers are untouched.** Rules suggest only Categories, never a Transfer, and an Accept as Transfer records no source.

### Category source on Accepted rows

- **Where:** `category_source` `{ kind, rule_ids? }` on `ACCEPTED` `ImportedTransaction`s that aren't Transfer legs and aren't in Uncategorised. `rule_ids` only for `RULE`.
- **Where the UI can read it:** only on Imported transactions. Ledger `Transaction` gains nothing, so the Transactions tab doesn't see it directly. To show it there, read `listImportedTransactions?state=ACCEPTED&booking_month=…` for the Account and join on `Transaction.imported_transaction_id`. Whether that's worth it is left to the UI spec; the backend can add a field to `Transaction` later if it is.
- **A Rule named in a source may be deleted.** `getRule` gives 404 then, and `listRules` doesn't list it. Show it as "a deleted Rule".
- **Manual means protected.** A Category the member chose by hand at Accept, or changed later in the Transactions tab, is `MANUAL`, and no Rule application ever overwrites it. Worth a hint on the Transactions tab's Category change ("Rules won't change this Category again").
- **Reversal clears it**, with the Category, when the row goes back to pending.

### Rules management

- **Any member** may list, create, change, enable, disable and delete the Household's Rules.
- **A Rule** is `{ rule_id, name, enabled, conditions, category_id, created_at, updated_at }`.
  - `name`: required, trimmed, 1–100 characters, unique in the Household ignoring case and accents.
  - `conditions`: **every** condition given must hold, and **at least one of `party` and `description`** is required:
    - `party`, `description`: `{ operator: EQUALS | CONTAINS | STARTS_WITH, value }`, compared ignoring case, accents and repeated spaces; `value` up to 200 characters, not blank. A row with no Party never meets a `party` condition.
    - `account_id`: only rows on this Account.
    - `direction`: `IN` (positive amounts) or `OUT` (negative or zero).
  - `category_id`: an Income or Expense Category (not Internal).
- **A Rule whose Category doesn't fit a row's direction is skipped for it**: an Expense Rule never suggests on a refund, so a refund from a matching shop falls through to learned suggestions. The UI doesn't need to do anything about this; it explains why a Rule "didn't fire".
- **Rules have no order** and there are no priorities.
- **Disabling or deleting** a Rule never touches Accepted Transactions. Disabled Rules suggest nothing. A deleted Rule's name can be reused.
- **Validation, mapped to field errors:**

  | Answer | `reason` | Field |
  | --- | --- | --- |
  | 422 `/problems/invalid-rule` | `NO_TEXT_CONDITION` | the conditions as a whole ("Add a Party or description condition") |
  | | `EMPTY_VALUE` | the blank `value` (`party` or `description`) |
  | | `DIRECTION_CATEGORY_KIND` | `direction` and `category_id` (`IN` with Expense, `OUT` with Income) |
  | | `UNKNOWN_ACCOUNT` | `account_id` |
  | | `INVALID_NAME` | `name` (blank once trimmed) |
  | | `UNKNOWN_OPERATOR`, `UNKNOWN_DIRECTION` | shouldn't happen from the UI |
  | 422 `/problems/internal-category` | — | `category_id` |
  | 422 `/problems/invalid-category` | — | `category_id` |
  | 409 `/problems/rule-name-taken` | — | `name` |

  The UI can prevent most of these before sending: leave Internal Categories out of the picker, and with a `direction` chosen offer only Income Categories for `IN` and only Expense ones for `OUT`.

### Applying a Rule to past Transactions

- **What it touches:** every Accepted row (closed months included) that:
  - isn't a Transfer leg;
  - has a source other than `MANUAL` (so `RULE`, `LEARNED` or none);
  - the Rule matches and its Category fits;
  - has a different Category now.

  It **does overwrite** Categories set by other Rules; each preview item flags those in `overlapping_rule_ids`.
- **When it happens:**

  | Command | Applies? |
  | --- | --- |
  | `createRule` | only with `apply_retroactively: true` (allowed even for a disabled new Rule) |
  | `changeRule` changing `conditions` or `category_id` (sending them unchanged doesn't count) | **always** |
  | `changeRule` with `enabled: true` on a disabled Rule | only with `apply_retroactively: true` |
  | rename, disable, or enable without the flag | never |
  | `deleteRule` | never |

- **The flow is always preview, then confirm:**
  1. `previewRule` with the definition as it will be (and `rule_id` when changing or enabling an existing Rule). It answers `count` plus a page of items, latest Booking date first, `next_cursor` for more. Each item shows the row (date, amount, Party, description, Account), its current Category and source, and the new Category.
  2. The member confirms. The write (`createRule` or `changeRule`) sends **`expected_count: count`**.
  3. If the set changed in between (a row Accepted, reversed or recategorised), the write is refused with **409 `/problems/rule-preview-stale`** (`expected_count`, `count`) and **nothing is saved, not even the Rule's other changes**. Meaning: "preview again".
- **`expected_count` rules (400 otherwise):** required whenever the write applies, refused when it doesn't (a rename with `expected_count` is a 400). `apply_retroactively` on `changeRule` is only accepted with `enabled: true` on a currently disabled Rule.
- **A count of 0** still needs `expected_count: 0` on a change to conditions or Category; it records no Rule application, and `rule_application_id` is absent from the answer.
- **The answer** to a write is `RuleWritten` `{ rule, rule_application_id? }`: link to the new Rule application, so the member can undo it straight away (a toast with "Undo" fits).
- **For a create**, offering the apply is optional: a checkbox like "Also recategorise past Transactions" that triggers the preview. For a change to conditions or Category it isn't optional: the save button previews first.

### Rule applications and undo

- **History:** `listRuleApplications` (all, or `?rule_id=` for one Rule's), newest first. Each is `{ rule_application_id, rule_id, applied_at, applied_by, count, undone_at?, undone_by? }`. It stays listed after its Rule is deleted. `applied_by` / `undone_by` are User IDs, to resolve against the Household's members.
- **Items:** `listRuleApplicationItems` lists each recategorised Transaction: `previous_category_id` and `previous_source?`, `applied_category_id`, and `outcome`. It carries no date, amount or description; read the Transaction (or the Imported transaction) if the screen needs them. `previous_category_id` is the Uncategorised Category's ID when the row had none.
- **Outcomes:** `APPLIED` until undone, then `RESTORED`, or skipped and left as is: `SKIPPED_CHANGED` (its Category or source changed since, or its previous Category no longer exists), `SKIPPED_REVERSED` (no longer Accepted), `SKIPPED_CLOSED_MONTH` (its previous Category is Uncategorised and its month is closed now).
- **Undo:** `undoRuleApplication`, once, at any time, even after the Rule changed or was deleted. It answers `{ rule_application, restored, skipped }`; show "Restored N, left M as they are" and link to the items for why. A second undo is **409 `/problems/rule-application-undone`**: hide Undo when `undone_at` is set. The Rule itself isn't changed.

### "Create a Rule from this row" (a suggestion)

Left to the UI's spec. On a pending row, or right after Accepting one, a shortcut could open the Rule form pre-filled with:

- `party`: `EQUALS` the row's `party` (or `description` `EQUALS` its description when it has no Party);
- `direction`: the row's (`IN` for a positive amount, `OUT` otherwise);
- `category_id`: the Category chosen for the row;
- a name such as the Party.

Since a new Rule's apply is optional, the shortcut can skip the preview by default.

## API changes since v0.12.0

### Changed

- **`ImportedTransaction`** gains two optional fields:
  - `category_suggestions`: `CategorySuggestion[]` `{ category_id, source: RULE | LEARNED | SIMILAR, rule_ids? }`, on `PENDING` rows only;
  - `category_source`: `CategorySource` `{ kind: RULE | LEARNED | MANUAL, rule_ids? }`, on `ACCEPTED` non-Transfer rows outside Uncategorised.
- **`acceptImportedTransaction`** and **`changeTransaction`**: no change to the request or answer; they now record the Category source (above).
- **Idempotency-Key** is now honoured on `PATCH` and `DELETE` too, for every operation, not only on `POST`.

### New operations (tag `Rules`)

| Operation | Method and path | Body | Answer |
| --- | --- | --- | --- |
| `listRules` | `GET /households/{h}/rules?cursor&limit` | — | `RulePage` `{ items: Rule[], next_cursor? }`, by name |
| `createRule` | `POST /households/{h}/rules` | `RuleCreation` `{ name, enabled, conditions, category_id, apply_retroactively?, expected_count? }` | 201 `RuleWritten` |
| `getRule` | `GET /households/{h}/rules/{rule_id}` | — | `Rule`; 404 once deleted |
| `changeRule` | `PATCH /households/{h}/rules/{rule_id}` | `RuleChange` (every field optional; `conditions` replaces them all) | 200 `RuleWritten` |
| `deleteRule` | `DELETE /households/{h}/rules/{rule_id}` | — | 204 |
| `previewRule` | `POST /households/{h}/rule-previews?cursor&limit` | `RulePreviewRequest` `{ rule_id?, conditions, category_id }` | `RulePreview` `{ count, items, next_cursor? }` |
| `listRuleApplications` | `GET /households/{h}/rule-applications?rule_id&cursor&limit` | — | `RuleApplicationPage` |
| `listRuleApplicationItems` | `GET /households/{h}/rule-applications/{id}/items?cursor&limit` | — | `RuleApplicationItemPage` |
| `undoRuleApplication` | `POST /households/{h}/rule-applications/{id}/undo` | — | `RuleApplicationUndo` |

`createRule`, `changeRule`, `deleteRule`, `undoRuleApplication` and `previewRule` take an Idempotency-Key, as other commands do (a preview records nothing, but takes one like every POST).

### New problem types

- `/problems/invalid-rule` (422, `RuleProblem` with `reason`);
- `/problems/rule-name-taken` (409, `RuleConflictProblem`);
- `/problems/rule-preview-stale` (409, `RuleConflictProblem` with `expected_count` and `count`);
- `/problems/rule-application-undone` (409).

`createRule` and `changeRule` also give the existing `/problems/internal-category` and `/problems/invalid-category` (422), and a plain 400 for the `apply_retroactively` / `expected_count` misuses above.

## Examples

IDs are shortened to `{name}`. Responses are trimmed to the new or relevant fields.

### A pending row with a learned suggestion

```json
{
  "imported_transaction_id": "{row}",
  "account_id": "{bank}",
  "state": "PENDING",
  "booking_date": "2026-12-03",
  "amount": { "amount": "-42.10", "currency": "EUR" },
  "description": "COMPRA 4532 MERCADONA",
  "party": "MERCADONA",
  "category_suggestions": [
    { "category_id": "{groceries}", "source": "LEARNED" }
  ]
}
```

Pre-select Groceries, labelled "Learned". With `"source": "SIMILAR"` there may be up to three entries.

### A pending row with a Conflict

```json
{
  "imported_transaction_id": "{row}",
  "state": "PENDING",
  "amount": { "amount": "-25.00", "currency": "EUR" },
  "description": "AMAZON EU",
  "party": "AMAZON",
  "category_suggestions": [
    { "category_id": "{household}", "source": "RULE", "rule_ids": ["{rule-amazon-home}"] },
    { "category_id": "{shopping}", "source": "RULE", "rule_ids": ["{rule-amazon}", "{rule-online}"] }
  ]
}
```

Two Categories from Rules: the member picks. Shopping is suggested by two agreeing Rules ("Rule: Amazon, Online shops").

### An Accepted row's source

```json
{
  "imported_transaction_id": "{row}",
  "state": "ACCEPTED",
  "transaction_id": "{tx}",
  "category_source": { "kind": "RULE", "rule_ids": ["{rule-amazon}", "{rule-online}"] }
}
```

`{ "kind": "LEARNED" }` and `{ "kind": "MANUAL" }` carry no `rule_ids`. A Transfer leg, or a row in Uncategorised, has no `category_source`.

### Creating a Rule

```http
POST /api/households/{h}/rules
Idempotency-Key: 0198…

{
  "name": "Supermarket",
  "enabled": true,
  "conditions": {
    "party": { "operator": "CONTAINS", "value": "mercadona" },
    "direction": "OUT"
  },
  "category_id": "{groceries}"
}

201 {
  "rule": {
    "rule_id": "{rule}",
    "name": "Supermarket",
    "enabled": true,
    "conditions": { "party": { "operator": "CONTAINS", "value": "mercadona" }, "direction": "OUT" },
    "category_id": "{groceries}",
    "created_at": "2026-12-01T10:00:00Z",
    "updated_at": "2026-12-01T10:00:00Z"
  }
}
```

A refused one:

```http
422 {"type": "/problems/invalid-rule", "title": "Invalid Rule", "status": 422,
     "detail": "A Rule needs a party or a description condition.",
     "reason": "NO_TEXT_CONDITION"}
```

### A preview page

```http
POST /api/households/{h}/rule-previews?limit=2
{"rule_id": "{rule}", "conditions": {"party": {"operator": "CONTAINS", "value": "mercadona"}}, "category_id": "{groceries}"}

200 {
  "count": 12,
  "items": [
    {
      "imported_transaction_id": "{row-1}",
      "transaction_id": "{tx-1}",
      "account_id": "{bank}",
      "booking_date": "2026-11-28",
      "amount": { "amount": "-31.40", "currency": "EUR" },
      "party": "MERCADONA",
      "description": "COMPRA 1187 MERCADONA",
      "current_category_id": "{uncategorised}",
      "new_category_id": "{groceries}",
      "overlapping_rule_ids": []
    },
    {
      "imported_transaction_id": "{row-2}",
      "transaction_id": "{tx-2}",
      "account_id": "{card}",
      "booking_date": "2026-11-20",
      "amount": { "amount": "-8.90", "currency": "EUR" },
      "party": "MERCADONA SA",
      "description": "MERCADONA SA",
      "current_category_id": "{shopping}",
      "current_source": { "kind": "RULE", "rule_ids": ["{rule-shops}"] },
      "new_category_id": "{groceries}",
      "overlapping_rule_ids": ["{rule-shops}"]
    }
  ],
  "next_cursor": "eyJ…"
}
```

The second item is currently from another Rule, which also still matches it: worth flagging ("Also matched by: Shops").

### Confirming the change, and a stale preview

```http
PATCH /api/households/{h}/rules/{rule}
Idempotency-Key: 0198…
{"conditions": {"party": {"operator": "CONTAINS", "value": "mercadona"}}, "expected_count": 12}

200 {"rule": {…}, "rule_application_id": "{application}"}
```

If a row matching it was Accepted in between:

```http
409 {"type": "/problems/rule-preview-stale", "title": "Rule preview out of date", "status": 409,
     "detail": "Applying the Rule now changes 13 Transactions, not 12: preview it again.",
     "expected_count": 12, "count": 13}
```

Nothing was saved. Preview again.

### Undoing

```http
POST /api/households/{h}/rule-applications/{application}/undo
Idempotency-Key: 0198…

200 {
  "rule_application": {
    "rule_application_id": "{application}",
    "rule_id": "{rule}",
    "applied_at": "2026-12-01T10:05:00Z",
    "applied_by": "{user}",
    "count": 12,
    "undone_at": "2026-12-01T10:20:00Z",
    "undone_by": "{user}"
  },
  "restored": 11,
  "skipped": 1
}
```

`listRuleApplicationItems` then shows eleven `RESTORED` and one `SKIPPED_CHANGED` (say, recategorised by hand in between).

## Not in this release

- Auto-Accept at import, or a bulk "Accept every suggested row".
- Rules suggesting a Transfer.
- Suggestions for hand-entered (cash) Transactions, or while typing.
- Amount or date conditions, regex, OR between conditions, Rule order and priorities.
- Rule statistics (how many Transactions a Rule categorised).
- Bulk recategorising without a Rule.
- Party aliases ("AMZN MKTP ES*2K4" → "Amazon").
- `category_source` on Ledger `Transaction`s (read it from the Imported transaction).

## Comments

- 2026-12-01: `v0.13.0` is tagged now; "Tag to pin" above is out of date. Resolved by [spec.md](../spec.md) (tickets 02–08), after grilling with a prototype on branch `prototype/rules-and-suggestions`.
