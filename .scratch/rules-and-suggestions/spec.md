# Spec: Rules and Category suggestions (UI)

Status: ready-for-agent

This is the UI half of the backend's rules-and-suggestions work. The backend sources are:

- its spec, `../wallet-accountant/.scratch/rules-and-suggestions/spec.md` (read its `## Comments` too), and ADR-0027 in `../wallet-accountant/docs/adr/`;
- the hand-off, [ticket 01](issues/01-backend-hand-off.md), which lists every API change since v0.12.0, with examples.

The backend ships all of it in **v0.13.0**, which is tagged. The UI pins v0.12.0. Every addition is optional to read, so backend v0.13.0 can run on the local cluster before any of this merges.

Domain terms come from `../wallet-accountant/internal/ingestion/CONTEXT.md`: **Rule**, **Category suggestion**, **Conflict**, **Category source** (Rule, Learned, Manual), **Rule application**. Avoid "filter", "automation", "prediction", "auto-category", "origin", "run", "batch". "Other party" is the screen label for the Party (party-names spec).

A throwaway prototype of the To review rows and the Applications tab is on branch `prototype/rules-and-suggestions` (`.scratch/rules-and-suggestions/prototype/PROTOTYPE-suggestions-and-applications.html`; open it in a browser). It is not code to reuse; it shows the agreed behaviour.

## Problem Statement

Every pending row reaches To review in Uncategorised, so a member picks a Category for every row, every month, though most rows are the same shops, salaries and bills as last month. When they decide a Party belongs somewhere else ("Amazon is Household, not Shopping"), they fix past Transactions one at a time.

## Solution

- **Suggestions in To review.** A pending row with one suggestion starts on that Category, with a badge saying why ("Rule: Supermarket", "Learned", "Similar"). A row with several shows them as chips to pick from. A Conflict (Rules disagreeing) says so and pre-selects nothing. The bulk bar can Accept each selected row with its own Category.
- **A Rules page** in the household nav, next to Categories, where any member lists, creates, edits, enables, disables and deletes Rules.
- **Applying a Rule to past Transactions**, always after a paginated preview and a confirm, with a stale preview handled by previewing again.
- **An Applications tab** on the Rules page: every Rule application, its items and their outcomes, and Undo.
- **"Make a Rule"** from a pending row, or from the toast after Accepting one with a Category the member chose.
- **The Transactions tab** says, after a Category change, that Rules won't change it again.

The member still Accepts every row. Nothing is Accepted automatically.

## User Stories

### Reviewing

1. As a member reviewing this month's rows, I want each row I've categorised before to start on that Category, so that I only confirm instead of picking again.
2. As a member, I want to see why a Category was suggested (a Rule by name, Learned, Similar), so that I know how much to trust it.
3. As a member, when two Rules suggest different Categories for a row, I want to be told and to pick between them, so that no Rule silently wins.
4. As a member, when only similar Parties gave suggestions, I want them offered but not pre-selected, so that I don't rubber-stamp a weak guess.
5. As a member, I want to select many rows and Accept each with its own suggested Category in one go.
6. As a member who just picked a Category by hand, I want a shortcut to turn that choice into a Rule.

### Managing Rules

7. As a member, I want to list the Household's Rules with their conditions, Category and whether they're enabled.
8. As a member, I want to create a Rule from an Other party and/or description condition, optionally limited to an Account and a direction, suggesting a Category.
9. As a member, I want to rename, disable, enable and delete a Rule without touching past Transactions.
10. As a member, I want the form to stop me from choosing a Category that can't fit the direction.

### Applying to past Transactions

11. As a member, when I create a Rule, I want to choose to also recategorise past Transactions it matches.
12. As a member changing a Rule's conditions or Category, I want to see which past Transactions will change, and confirm, before anything is saved.
13. As a member, I want to see in the preview which Transactions another Rule also matches, and what each currently is and why.
14. As a member, if Transactions change between my preview and my confirm, I want to be shown the new preview rather than a surprise.
15. As a member, I want to undo a Rule application straight after it, and later from its history.
16. As a member, I want to see every Rule application, by whom and when, what each item became, and why an undo left some as they are.

### Transactions tab

17. As a member changing a Transaction's Category by hand, I want to know Rules won't change it again.

## Implementation Decisions

### Contract and mocks (ticket 02)

- **Move to v0.13.0** with `make contract-update ref=v0.13.0`. Nothing the UI reads or sends changes shape.
- **The mock answers `category_suggestions`** on pending Imported transactions from fixture data only (`db.ts`), with no logic yet: the fixtures cover one Learned, one Conflict, three Similar, one Rule, one single Similar and none, as in the prototype.
- **Mock work is sliced by ticket:** each ticket adds the part of the mock backend it needs (MSW, typed by openapi-msw). The mock is a stand-in for the backend, so it may know the rules; the UI's own code never works out a suggestion, a match or a source.

### The Rules page: list and form (ticket 03)

- **Route:** `/households/$householdId/rules`, a "Rules" nav link after Categories in `household-shell.tsx`. Two tabs: **Rules** and **Applications** (ticket 06 fills the second; until then it isn't shown).
- **List** (`listRules`, by name, paginated): columns Name; Conditions summary; Category; an **Enabled** switch; a row menu with **Edit** and **Delete**.
  - Conditions summary, joined with " · ": "Other party contains *mercadona*", "Description starts with *trf*", "money out" / "money in", the Account's name. Operators read **is**, **contains**, **starts with**.
  - Empty state: "No Rules yet. Rules suggest a Category for rows in To review."
- **Disable** is immediate (`changeRule` `enabled: false`). **Enable** in this ticket is immediate too; ticket 05 adds the "also recategorise" question.
- **Delete** confirms: "Delete the Rule {name}? Past Transactions keep their Categories." `deleteRule`.
- **Form:** full pages `rules/new` and `rules/$ruleId`.
  - **Name**, required, up to 100 characters.
  - **Other party** and **Description**: each an operator (is / contains / starts with) and a value up to 200 characters; each optional, but at least one is required ("Add an Other party or description condition").
  - **Only on Account** (optional): any of the Household's Accounts.
  - **Direction**: Either (default), Money in, Money out.
  - **Category**: the `CategoryPicker` without Internal Categories; with a direction, only Income Categories for money in, only Expense for money out. Changing the direction to one the chosen Category doesn't fit clears the Category. Neither field sets the other.
  - **Enabled**, on by default for a new Rule.
- **Saving in this ticket** sends no apply: a create without `apply_retroactively`; an edit that only renames or toggles. An edit that changes conditions or Category needs ticket 05; until then the form's conditions and Category are read-only on edit.
- **Errors** map to fields as the hand-off's table says (`/problems/invalid-rule` by `reason`, `rule-name-taken` → Name, `internal-category` / `invalid-category` → Category). Validate in the form first what can be: blank name, no text condition, blank value, lengths.
- **Idempotency-Key** on every write, as other commands.
- **Mock:** Rule storage and validation (the hand-off's rules: trimmed name unique ignoring case and accents, text condition required, direction/Category kind, unknown Account).

### Suggestions in To review (ticket 04)

- **Pre-select only with exactly one suggestion.** `categoryOf` (`to-review-tab.tsx`) falls back to that suggestion's Category, else Uncategorised. Any Category the member picked wins.
- **Badge:** when the picker shows the single suggestion's Category, a small badge after it: "Rule: {names}" (the Rules' names from `listRules`, joined with ", "), "Learned" or "Similar". Picking another Category removes it.
- **Chips:** with two or more suggestions, one chip per suggestion under the picker: the Category's name and its label. Pressing one picks that Category (`aria-pressed` on the chosen one). No pre-selection: two or three Similar, or a Conflict.
- **Conflict** (two or more `RULE` suggestions): while the row is in Uncategorised, a note "Rules disagree: pick one." Accept is not blocked.
- **Bulk:** the bulk Category picker's first and default option is **"Each row's Category"**: Accept each selected row with what its own picker shows. Picking a specific Category behaves as today, sign rule included; the sign rule doesn't limit "Each row's Category".
- **The UI never sends a source.** Accept is unchanged.
- **Refreshing:** after any Rule write (create, change, enable, disable, delete) and after Keep from Suspected duplicate, invalidate the To review listings. Picks the member made survive; only pre-selections move.
- **Transfers** are untouched: no suggestion ever offers one.
- **Mock:** works suggestions out by the hand-off's steps (Rules, else Learned, else Similar), replacing ticket 02's fixtures: matching ignores case, accents and repeated spaces; a Rule whose Category doesn't fit the direction is skipped; agreeing Rules give one suggestion with all their IDs, sorted by Category name. Similar may be crude (for example, a shared first word of the Party), up to three. Accept records `category_source` by comparing the sent Category with the row's suggestions.

### Preview and apply (ticket 05)

- **When the form previews:**
  - **Create:** a checkbox "Also recategorise past Transactions", off by default. Ticked, the button reads "Preview"; unticked, "Create".
  - **Edit:** when conditions or Category differ from the saved Rule, the button reads **"Preview changes"**; otherwise "Save". Sending them unchanged doesn't count (the backend agrees).
  - **Enable** from the list switch: a dialog "Also recategorise past Transactions?" with **Enable only** and **Preview**. Preview goes to the Rule's page in the preview step with `apply_retroactively: true` pending.
- **The preview step** (same page, the form kept behind it): `previewRule` with the definition as it will be (and `rule_id` when it exists).
  - Heading "{count} past Transactions will be recategorised".
  - Table, latest Booking date first: Booking date, Account, Other party and description, Amount, Now (Category and its source: "Rule: {names}", "Learned", or nothing), Becomes. When `overlapping_rule_ids` isn't empty, "Also matched by: {names}" under Now. A Rule named in a source that `listRules` doesn't list reads "a deleted Rule".
  - **Load more** with `next_cursor`.
  - **Confirm** sends the write with `expected_count: count` (and `apply_retroactively: true` for a create or an enable); **Back to edit** returns to the form unchanged.
  - **Count 0:** "No past Transactions change." and a plain **Save** (an edit still sends `expected_count: 0`; a create or enable then sends no apply).
- **Stale preview** (409 `/problems/rule-preview-stale`): nothing was saved. Preview again automatically and show "Transactions changed since you previewed: now {count} instead of {expected_count}. Check again and confirm." Never retry the write on its own.
- **400s** for `expected_count` / `apply_retroactively` misuse shouldn't happen; treat as an unexpected error.
- **After a write** with a `rule_application_id`, ticket 06's Undo toast. Until 06, a plain "Rule saved. {count} Transactions recategorised." toast.
- **Mock:** `previewRule` (the hand-off's set: Accepted, not a Transfer leg, source not Manual, matches and fits, different Category now; paginated), the apply on create, change and enable with the `expected_count` check and 409, recording a Rule application with items.

### Applications and Undo (ticket 06)

- **Applications tab** on the Rules page: `listRuleApplications`, newest first, paginated. A **Rule** filter (every Rule that has an application, including deleted ones, as "a deleted Rule"; `?rule_id=`). Columns: Rule; Applied (date and time, "by {member}"); Transactions (`count`); Status ("Applied", or "Undone {date}" "by {member}"); **Undo** while `undone_at` is unset.
- **Members** by name from the Household's member list; an unknown User ID reads "a former member".
- **Items page** (`rule-applications/$ruleApplicationId`): heading "{Rule}: applied {date}", by whom, the count, undone when and by whom; **Undo** while not undone. Table from `listRuleApplicationItems`: Booking date, Other party, Amount (read from the Transaction, which items don't carry), Was (Category and `previous_source`), Became, Outcome:
  - `APPLIED` "Applied", `RESTORED` "Restored";
  - `SKIPPED_CHANGED` "Left as is: changed since", `SKIPPED_REVERSED` "Left as is: no longer Accepted", `SKIPPED_CLOSED_MONTH` "Left as is: its month is closed".
- **Undo** (`undoRuleApplication`): confirm "Undo this Rule application? Transactions changed since keep their Category." Answer toast "Restored {restored}, left {skipped} as they are.", with **See why** (to the items) when `skipped > 0`. A 409 `/problems/rule-application-undone` refreshes the list and hides Undo.
- **Undo toast after a write:** ticket 05's writes that answer `rule_application_id` show "Rule saved. {count} Transactions recategorised." with **Undo**, which undoes as above.
- **Mock:** `listRuleApplications`, `listRuleApplicationItems`, `undoRuleApplication` with the outcomes and the 409.

### Make a Rule from a row (ticket 07)

- **On a pending row:** a "More actions" menu after Discard with **Make a Rule…**.
- **In the Accept toast:** after a single Accept whose recorded source is Manual (a Category not among the row's suggestions, or any Category on a row with none; not Uncategorised, not a Transfer), the toast gets **Make a Rule**. The UI decides this from the row's suggestions it already has; it doesn't read the source back.
- **Both open `rules/new` pre-filled:** Other party **is** the row's Party (or Description **is** its description when it has no Party); direction from the amount's sign (money in for positive, money out otherwise); the Category chosen (the row's picker, or the Accepted Category); name = the Party (or description), cut to 100 characters. "Also recategorise past Transactions" unticked.

### The Manual hint (ticket 08)

- After a Category change on the Transactions tab saves, an info toast: "Category changed. Rules won't change it again."

### Strings and accessibility

- Every string goes in the English message files.
- Chips are buttons with `aria-pressed`; the badge's text is read with the picker (`aria-describedby`).
- The Enabled switch is named "Enabled: {Rule name}".
- **axe** runs on To review with suggestions and a Conflict, the Rules list, the form, the preview step, the Applications tab and an items page.

## Testing Decisions

**Same bar as the earlier slices**

Drive the UI by role, label and keyboard. Assert on what the member sees and what goes over the network. Never mock the API client.

**Unit tests**

- `categoryOf` and the badge/chips choice: none, one of each source, a Conflict, three Similar, a member's pick over a pre-selection.
- The conditions summary.
- The form's direction/Category filtering and clearing; client-side validation.
- Bulk "Each row's Category" sends each row's own Category.
- Problem → field mapping for every `reason`.
- The Make a Rule pre-fill: with and without a Party; money in and out.
- Mock: suggestion steps (normalised matching, direction fit, agreeing Rules merged, Learned, Similar), preview set (Manual excluded, Transfer legs excluded, already that Category excluded), stale 409, undo outcomes.

**E2e (Playwright with MSW and axe)**

- **02:** To review still works on v0.13.0.
- **03:** create a Rule, see it listed; a taken name shows on Name; disable and enable; delete.
- **04:** single suggestions pre-fill with badges; a Conflict shows the note and chips, a chip picks; Similar chips pre-select nothing; select all and Accept with "Each row's Category" sends each row's Category; a new Rule changes a pending row's suggestion.
- **05:** create with apply: preview, Load more, confirm sends `expected_count`; edit conditions: "Preview changes"; a stale preview re-previews with the notice; count 0 saves; enable with Preview.
- **06:** Undo from the toast; the Applications tab lists it as undone, Undo hidden; items show outcomes; filter by Rule; a deleted Rule's application.
- **07:** Make a Rule from the row menu and from the Accept toast opens a pre-filled form.
- **08:** a Category change shows the toast.

**Real-stack smoke test** (later, after 06): create a Rule against backend v0.13.0, import a statement, see its suggestion in To review, Accept, apply a changed Rule, undo.

## Out of Scope

- The Category source on the Transactions tab (it needs a join per month, or a backend field on `Transaction` ⚠️ backend).
- Auto-Accept, or a backend bulk "Accept every suggested row".
- Rules suggesting a Transfer; suggestions for cash Transactions or while typing.
- Amount or date conditions, regex, OR, Rule order or priorities, Rule statistics, Party aliases.
- Previewing which **pending** rows a Rule would match while editing (`previewRule` covers Accepted rows only).

## Tickets

| # | Ticket | Blocked by | Backend |
|---|---|---|---|
| 01 | [Backend hand-off](issues/01-backend-hand-off.md) | | resolved by this spec |
| 02 | [Move the contract to v0.13.0](issues/02-move-the-contract-to-v0.13.0.md) | | v0.13.0 |
| 03 | [The Rules page: list and form](issues/03-rules-page.md) | 02 | v0.13.0 |
| 04 | [Category suggestions in To review](issues/04-suggestions-in-to-review.md) | 03 | v0.13.0 |
| 05 | [Preview and apply a Rule to past Transactions](issues/05-preview-and-apply.md) | 03 | v0.13.0 |
| 06 | [Rule applications and Undo](issues/06-applications-and-undo.md) | 05 | v0.13.0 |
| 07 | [Make a Rule from a row](issues/07-make-a-rule-from-a-row.md) | 03, 04 | v0.13.0 |
| 08 | [Say Rules won't change a hand-picked Category](issues/08-manual-hint.md) | 02 | v0.13.0 |

**Parallel work:** after 03, tickets 04 and 05 can run in parallel; 08 can run any time after 02. All but 08 touch `src/mocks/`, so expect merge conflicts there.

## Further Notes

**Decided on 2026-12-01** (grilling, with the prototype)

- All of the hand-off's UI is in this release except showing the Category source on the Transactions tab; that tab gets only the Manual hint.
- Rules live on a household page next to Categories; the form is a full page, the preview a step on it.
- Pre-select only with exactly one suggestion; several show as chips; three Similar pre-select nothing.
- A Conflict leaves the row in Uncategorised with a note and doesn't block Accept.
- The bulk picker defaults to "Each row's Category" (per-row Accepts; no backend change).
- Make a Rule: from the row menu and from the Accept toast after a hand-picked Category.
- Applications: one tab for all Rules, deleted ones included, plus an Undo toast after a write.
- Direction and Category don't set each other; the Category picker filters by direction and clears on misfit.
- A stale preview re-previews automatically with a notice; nothing retries the write.
- The Manual hint is a toast after a Category change, not a permanent hint.
- To review refreshes after any Rule write; the member's own picks survive.
- Each ticket brings its own part of the mock.

**Ticket 01** is resolved by this spec.
