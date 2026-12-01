# 05: Preview and apply a Rule to past Transactions

Status: ready-for-agent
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

- [ ] Create with the box ticked previews, loads more, confirms with `expected_count`
- [ ] Editing conditions or Category previews; a rename alone saves without
- [ ] Enable with Preview applies; Enable only doesn't
- [ ] Manual-sourced and Transfer-leg Transactions never appear in the preview (mock)
- [ ] A stale preview re-previews with the notice and saves nothing
- [ ] Count 0 saves
- [ ] axe passes on the preview step
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 11–14; "Preview and apply (ticket 05)".

## Comments
