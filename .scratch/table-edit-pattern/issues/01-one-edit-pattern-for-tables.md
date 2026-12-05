# 01: One pattern for editing a row, in every table

Status: needs-triage
Waits on backend: no. This is UI only.

## Why

Each table offers editing a different way. Users who learned one table can't find edit on the next. It came up on the Scheduled transactions list (2026-12-05): the only way into editing is the name, which looks like plain text until you hover, and the row has no action. One user concluded editing didn't exist.

## Where things stand (survey on 2026-12-05)

Four patterns are in use, plus one table with no row actions:

- **⋯ menu on the row → dialog or page:** Rules ([rules-page.tsx](../../../src/features/rules/rules-page.tsx)), Categories ([categories-page.tsx](../../../src/features/categories/categories-page.tsx)), Budgets ([month-tab.tsx](../../../src/features/budgets/month-tab.tsx)). Transactions and To review use one too, but only for Reverse and Make rule.
- **Text buttons in an Actions column:** Connections ("Edit" goes to the detail page), Members, Open invitations, Rule applications, Occurrences, Statement imports.
- **Name link → detail page, underlined only on hover:** Accounts, Months, Scheduled transactions, Rule applications, Occurrences. The link doesn't look clickable.
- **Inline cell editing:** the Category picker in Transactions and To review.
- **No row action at all:** Scheduled transactions has no button or menu; you have to know the name is a link. Rules is the opposite: its name is plain text, and Edit sits in the ⋯ menu.

The Account page header also has a ⋯ menu (Rename, Correct opening count, Scheduled transactions).

## What to decide

1. **The single pattern for "edit or manage this row":** an always-visible ⋯ menu in the last column, an Actions column of text buttons, or a mix? Possible rule: a row's main action (Accept, Confirm) is a visible button, and everything else goes in the ⋯ menu.
2. **When the entity has a detail page:** does the name link there, styled so it looks like a link? Does the ⋯ menu also get an "Open" item, so the menu alone is enough?
3. **Edit in a dialog or on the detail page:** for example, Scheduled transactions edits on its page, while Categories edits in a dialog from the row.
4. **Inline cell editing:** keep it as the one exception (the Category picker in fast review), or remove it?
5. **Link styling:** if a link inside a table looks like a link only on hover, is that acceptable?

## Then

- Write the rule in [docs/architecture/conventions.md](../../../docs/architecture/conventions.md), or as an ADR if it's a real trade-off.
- Bring every table listed above in line, one ticket per table or per feature.
- Use a shared row-actions component if it pays for itself.
