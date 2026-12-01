# 03: The Rules page: list and form

Status: ready-for-agent
Blocked by: 02
Waits on backend: no. v0.13.0 is tagged.

## What to build

A household **Rules** page (`/households/$householdId/rules`), linked after Categories in the household nav, where any member lists, creates, renames, enables, disables and deletes Rules. No applying to past Transactions yet (ticket 05).

- **List:** `listRules`, paginated, by name. Columns Name; Conditions summary ("Other party contains *mercadona* · money out · Bank"; operators read is / contains / starts with); Category; an Enabled switch; a row menu with Edit and Delete. Empty state: "No Rules yet. Rules suggest a Category for rows in To review."
- **Enable / disable:** immediate `changeRule` with `enabled`.
- **Delete:** confirm "Delete the Rule {name}? Past Transactions keep their Categories.", then `deleteRule`.
- **Form pages** `rules/new` and `rules/$ruleId`: Name; Other party and Description (operator + value, at least one); Only on Account (optional); Direction (Either, Money in, Money out); Category (no Internal; filtered by direction; cleared when the direction stops fitting it); Enabled (on by default).
- **Edit** in this ticket: name and Enabled only; conditions and Category read-only until ticket 05.
- **Errors** to fields per the hand-off's table; client-side checks first for blank name, no text condition, blank value, lengths.
- Leave room for an Applications tab (ticket 06); don't show it yet.
- **Mock:** Rule storage, `listRules`/`getRule`/`createRule`/`changeRule`/`deleteRule`, and the backend's validation (unique name ignoring case and accents, text condition, direction/Category kind, unknown Account, Internal Category).

## Acceptance criteria

- [ ] The nav shows Rules after Categories; the page lists Rules with the conditions summary
- [ ] Creating a Rule shows it in the list; a taken name shows its error on Name; each `invalid-rule` reason lands on its field
- [ ] The Category picker leaves out Internal Categories and filters by direction; a misfit clears it
- [ ] Disable, enable, rename and delete work; delete says past Transactions keep their Categories
- [ ] axe passes on the list and the form
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 7–10; "The Rules page: list and form (ticket 03)".

## Comments
