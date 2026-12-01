# 04: Category suggestions in To review

Status: in-progress
Blocked by: 03
Waits on backend: no. v0.13.0 is tagged.

## What to build

Show each pending row's `category_suggestions` in To review. See the prototype on branch `prototype/rules-and-suggestions` for the behaviour.

- **Exactly one suggestion:** the row's picker starts on it (`categoryOf` in `to-review-tab.tsx`), with a badge "Rule: {names}" / "Learned" / "Similar". Picking another Category removes the badge.
- **Two or more:** a chip per suggestion under the picker (Category name + label, `aria-pressed`), nothing pre-selected.
- **Conflict** (two or more `RULE`): while in Uncategorised, "Rules disagree: pick one." Accept not blocked.
- **Bulk:** the bulk Category picker's first, default option is "Each row's Category": Accept each selected row with its own picker's Category. A specific Category behaves as today.
- **Rule names** from `listRules`.
- **Refresh:** invalidate the To review listings after any Rule write and after Keep; the member's picks survive.
- **Mock:** work suggestions out (Rules → Learned → Similar, per the hand-off), replacing ticket 02's fixtures; record `category_source` on Accept by comparing the Category sent with the row's suggestions.

## Acceptance criteria

- [x] Learned, single Rule and single Similar rows start on their Category with the right badge
- [x] A Conflict shows the note and chips with Rule names; a chip picks; nothing pre-selected
- [x] Three Similar suggestions show as chips, nothing pre-selected
- [x] Select all, Accept with "Each row's Category": each Accept sends its row's Category
- [x] Creating a Rule changes a matching pending row's suggestion; a member's pick on another row survives
- [x] axe passes on To review with suggestions and a Conflict
- [x] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 1–5; "Suggestions in To review (ticket 04)".

## Comments

- 2026-12-01: built on `build/rules-and-suggestions-04-suggestions-in-to-review`, from ticket 03's branch at `b60fc49` (PR #78, still open), so this branch's PR shows 03's commit until #78 merges.
  - **Model** (`features/to-review/category-suggestions.ts`): `shownCategory` (the member's pick, else the single suggestion, else Uncategorised) is `categoryOf`; `suggestionHint` decides badge or chips and the Conflict note. Shown by `suggestion-hint.tsx` in the row's Category cell; the badge is the picker's `aria-describedby`, the chips are `aria-pressed` buttons in a group "Suggested Categories for {row}".
  - **Rule names** from `rulesQuery` (ticket 03's), not suspended: while it loads a Rule's label reads "Rule"; an ID it doesn't list reads "a deleted Rule".
  - **Bulk:** the picker's `topLevel` option is "Each row's Category", the default; a specific Category that stops fitting the selection's sign goes back to it.
  - **Refresh:** `refreshAfterRuleWrite` (`components/rules.ts`) invalidates the Rules and the Household's To review listings; every Rule write uses it. Keep already refetched the listings. A pick survives a refetch, but not leaving the tab (it never did).
  - **Mock** (`src/mocks/category-suggestions.ts`): the backend's steps, with pg_trgm's similarity (0.4, up to three). It learns from Accepted Imported transactions whose Transaction has a non-Internal Category. Ticket 02's fixtures are gone: five Accepted rows of Main's October import (`mainHistory` in `db.ts`) give Jumbo Learned, Café de Jaren three Similar and NS Reizigers one Similar; the Rules give the Bol.com Conflict and the salary. Accept records `category_source`; a reversal clears it.
  - **Knock-on in other e2e:** Main has 274 Transactions (five more in October); October's import now has Accepted rows in a closed month, so it can't be voided after November's; Jumbo starts on Groceries; the bulk picker starts on "Each row's Category".
