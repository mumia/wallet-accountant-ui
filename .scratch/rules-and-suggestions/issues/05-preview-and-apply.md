# 05: Preview and apply a Rule to past Transactions

Status: in-progress
Blocked by: 03
Waits on backend: no. v0.13.0 is tagged.

## What to build

Every write that applies a Rule to past Transactions goes through a preview step on the Rule's page, then a confirm.

- **Create:** checkbox "Also recategorise past Transactions", off by default; ticked, the button reads "Preview".
- **Edit:** conditions and Category become editable; when they differ from the saved Rule, the button reads "Preview changes", else "Save".
- **Enable** from the list: dialog "Also recategorise past Transactions?" with Enable only / Preview.
- **Preview step:** `previewRule`; "{count} past Transactions will be recategorised"; table (Booking date, Account, Other party and description, Amount, Now with its source, Becomes, "Also matched by: {names}" from `overlapping_rule_ids`); Load more; Confirm sends `expected_count: count` (plus `apply_retroactively: true` for create/enable); Back to edit.
- **Count 0:** "No past Transactions change." and Save (an edit sends `expected_count: 0`).
- **Stale (409 `rule-preview-stale`):** preview again automatically with "Transactions changed since you previewed: now {count} instead of {expected_count}. Check again and confirm."
- **After the write:** toast "Rule saved. {count} Transactions recategorised." (ticket 06 adds Undo).
- **Mock:** `previewRule` and apply on create, change and enable, with `expected_count` and the 409; record Rule applications with items for ticket 06.

## Acceptance criteria

- [x] Create with the box ticked previews, loads more, confirms with `expected_count`
- [x] Editing conditions or Category previews; a rename alone saves without
- [x] Enable with Preview applies; Enable only doesn't
- [x] Manual-sourced and Transfer-leg Transactions never appear in the preview (mock)
- [x] A stale preview re-previews with the notice and saves nothing
- [x] Count 0 saves
- [x] axe passes on the preview step
- [x] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 11–14; "Preview and apply (ticket 05)".

## Comments

- 2026-12-01: built on `build/rules-and-suggestions-05-preview-and-apply`, from ticket 04's branch at `0a3b212` (PR #79, still open), so this branch's PR shows 03's and 04's commits until they merge.
  - **Model** (`rule-form-model.ts`): `changesDefinition` (conditions or Category differ, unchanged ones don't count), `enablesWithApply`, `previewRequest`, `isPreviewStale`; `ruleCreation` and `ruleChange` take the preview's count: a create or enable with 0 sends no apply, a definition change sends `expected_count: 0`.
  - **Form** (`rule-form.tsx`): conditions and Category editable on edit; "Also recategorise past Transactions" on create; the button reads Preview / Preview changes / Create / Save. The preview step (`rule-preview-step.tsx`, 50 a page, Load more) replaces the form, which stays mounted and hidden, so Back to edit keeps it. A stale 409 bumps the preview's generation (reads it again) with the notice; it never resends. A field problem goes back to the form.
  - **Enable from the list:** a dialog with Enable only (immediate) and Preview, which opens `rules/$ruleId?enable=true` on the preview step with the form enabled.
  - **After an apply:** `refreshAfterRuleApplication` invalidates every read of the Household (Categories changed in any Account), and a toast "Rule saved. {count} Transactions recategorised." (ticket 06 adds Undo).
  - **Mock** (`src/mocks/rule-applications.ts`): the backend's set (Accepted, not a Transfer leg, not Manual, matches and fits, other Category; latest first; overlapping enabled Rules other than self), `previewRule`, the apply on create/change/enable with the 409, recording `ruleApplications` with items. `changeTransaction` now marks the row Manual (none in Uncategorised). `?mock-history=<n>` adds n Accepted Albert Heijn rows to Main's October, for Load more.
  - e2e: the write recorder moved to `e2e/rule-writes.ts`; `rules.spec.ts` enables through the dialog's Enable only, and its rename test now checks the editable conditions.
  - `make check` passes: lint, typecheck, `make test` (736), `make e2e` (183), image test.
