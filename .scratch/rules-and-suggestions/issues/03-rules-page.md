# 03: The Rules page: list and form

Status: in-progress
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

- [x] The nav shows Rules after Categories; the page lists Rules with the conditions summary
- [x] Creating a Rule shows it in the list; a taken name shows its error on Name; each `invalid-rule` reason lands on its field
- [x] The Category picker leaves out Internal Categories and filters by direction; a misfit clears it
- [x] Disable, enable, rename and delete work; delete says past Transactions keep their Categories
- [x] axe passes on the list and the form
- [x] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 7–10; "The Rules page: list and form (ticket 03)".

## Comments

- 2026-12-01: built on `build/rules-and-suggestions-03-rules-page`, from `main` at `a2a4ad6`.
  - **List** (`features/rules/rules-page.tsx`): every page of `listRules` read into one query (`components/rules.ts`, `useRules`/`rulesQuery`, key prefix `rulesKey`), so ticket 04 can name a suggestion's Rules from the same cache. The router context gains `fetchClient` so the loader can read every page.
  - **Form** (`rule-form.tsx`, model in `rule-form-model.ts`): each text condition is an operator select whose first choice is **Any** (no condition) plus its text; a new Rule starts on Other party contains. Direction is a radio group; changing it clears a Category it doesn't take. On edit, the conditions and Category show as read-only text (the same summary as the list) with "can't be changed yet"; Save sends only a changed name or Enabled, and nothing at all when neither changed.
  - **Errors:** `problemFields` maps every `reason` and problem type to its fields (`DIRECTION_CATEGORY_KIND` on both Direction and Category; `EMPTY_VALUE` on the blank condition, Other party first), with the backend's text; anything else is the form's `FormAlert`.
  - **Mock** (`src/mocks/rule-handlers.ts`): storage in `db.rules`, Home seeded with the four Rules ticket 02's fixture suggestions name (Bol.com, Bol.com household, Online shops, Salary). The backend's checks in its order and problems word for word. A valid apply (create with `apply_retroactively`, or a change to conditions or Category with `expected_count`) answers 501 until ticket 05.
  - Added shadcn's `switch` part (unchanged).
  - e2e (`e2e/rules.spec.ts`) records the page's Rule writes with an init script: the mock answers in a service worker, where Playwright doesn't see request bodies.
  - `make check` passes: lint, typecheck, `make test` (696), `make e2e` (173), image test.
