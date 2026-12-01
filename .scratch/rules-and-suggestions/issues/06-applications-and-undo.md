# 06: Rule applications and Undo

Status: ready-for-agent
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

- [ ] Undo from the toast after a write restores and reports the counts
- [ ] The tab lists applications, filters by Rule, shows a deleted Rule's application
- [ ] An undone application shows who and when and has no Undo
- [ ] The items page shows each outcome's text
- [ ] axe passes on the tab and an items page
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 15–16; "Applications and Undo (ticket 06)".

## Comments
