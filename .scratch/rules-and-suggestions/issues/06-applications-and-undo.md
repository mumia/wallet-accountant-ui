# 06: Rule applications and Undo

Status: in-progress
Blocked by: 05
Waits on backend: no. v0.13.0 is tagged.

## What to build

The Rules page's **Applications** tab, each application's items, and Undo. See the prototype on branch `prototype/rules-and-suggestions`.

- **Tab:** `listRuleApplications`, newest first, paginated; a Rule filter (deleted Rules as "a deleted Rule"). Columns Rule, Applied (when, by whom), Transactions, Status (Applied / Undone when, by whom), Undo while not undone. Members by name; unknown IDs "a former member".
- **Items page:** heading, who and when, Undo while not undone; `listRuleApplicationItems` with Booking date, Other party and Amount (read from the Transaction), Was (with source), Became, Outcome ("Applied", "Restored", "Left as is: changed since", "Left as is: no longer Accepted", "Left as is: its month is closed").
- **Undo:** confirm, `undoRuleApplication`, toast "Restored {restored}, left {skipped} as they are." with See why when `skipped > 0`. A 409 `rule-application-undone` refreshes and hides Undo.
- **Undo toast after a write:** ticket 05's toast gains Undo when the answer has `rule_application_id`.
- **Mock:** list, items, undo with outcomes and the 409.

## Acceptance criteria

- [x] Undo from the toast after a write restores and reports the counts
- [x] The tab lists applications, filters by Rule, shows a deleted Rule's application
- [x] An undone application shows who and when and has no Undo
- [x] The items page shows each outcome's text
- [x] axe passes on the tab and an items page
- [x] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 15–16; "Applications and Undo (ticket 06)".

## Comments

- 2026-12-01: built on `build/rules-and-suggestions-06-applications-and-undo`, from ticket 05's branch at `c80256b` (PR #80, merged into 04's branch; #81 lands the stack on main), so this branch's PR shows 03–05's commits until #81 merges.
  - **Decided with the user:** items carry no date, amount or party and the contract reads no Transaction or Imported transaction by ID, so the items page reads every Imported transaction of the Household's statement Accounts (any state, every page) and looks each item up (`application-rows.ts`); not found shows "—". A backend field on `RuleApplicationItem` would make this cheaper later (⚠️ backend, not asked for).
  - **Every application in one query** (`ruleApplicationsQuery` in `components/rules.ts`, every page): the filter needs every Rule with an application, and the items page finds its own among them, as there is no read by ID. Filtered client-side by `?rule_id=`. Members apply Rules by hand, so there are few.
  - **Routes:** `rules/applications` (the tab, `?rule_id=`) and `rules/applications/$ruleApplicationId` (items), under `rules/` so the nav's Rules stays current. `RulesArea` holds the heading, New Rule and the Rules / Applications tabs.
  - **Filter:** live Rules by name, then deleted ones as "a deleted Rule, applied {date}" so two can be told apart.
  - **Undo** (`undo-rule-application.tsx`): one function for the tab, the items page and the toast after a write; no mutation hook, so it still runs from a toast whose form has gone. The tab and items page confirm first; the toast's Undo doesn't (it is the immediate undo of what was just done). The 409 shows "This Rule application was already undone"; every outcome refreshes every read of the Household.
  - **Labels** (`rule-labels.ts`): Category paths, Rule names, sources (now with "By hand" for Manual) and members ("a member" with no name, "a former member" when gone); the preview step uses them too. `preview.source` and `preview.deletedRule` moved to top-level `source` and `deletedRule`.
  - **Mock:** `listRuleApplications` (newest first, `rule_id`, cursor), `listRuleApplicationItems`, `undoRuleApplication` with `domain.UndoOutcome`'s order and the 409. Home now seeds one undone application by Ana (a former member) of a deleted Rule, with an item for each skip and a restore.
  - `make check` passes: lint, typecheck, `make test` (744), `make e2e` (188), audit, contract check, image test.

