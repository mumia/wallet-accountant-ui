# 04: Category suggestions in To review

Status: ready-for-agent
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

- [ ] Learned, single Rule and single Similar rows start on their Category with the right badge
- [ ] A Conflict shows the note and chips with Rule names; a chip picks; nothing pre-selected
- [ ] Three Similar suggestions show as chips, nothing pre-selected
- [ ] Select all, Accept with "Each row's Category": each Accept sends its row's Category
- [ ] Creating a Rule changes a matching pending row's suggestion; a member's pick on another row survives
- [ ] axe passes on To review with suggestions and a Conflict
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 1–5; "Suggestions in To review (ticket 04)".

## Comments
