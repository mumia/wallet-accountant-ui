# 07: Admissions and Operators

Status: ready-for-agent
Blocked by: 06
Waits on backend: no.

## What to build

1. **The Admissions tab:** `listAdmissions`, oldest first: name ("no name" when unset), admitted date, an **Operator** badge, your own row marked.
2. **Make Operator** (`promoteOperator`) on a non-Operator's row.
3. **Remove as Operator** (`demoteOperator`) on an Operator's row, yourself included; turned off with the reason when there's only one Operator. Demoting yourself confirms first, warns you'll lose Realm settings, then goes to `/realms/$realmId` with `listRealms` refetched.
4. **Revoke Admission** (`revokeAdmission`) on a non-Operator's row, turned off for an Operator with "Remove as Operator first". The confirm says they'll be removed from every Household of theirs in this Realm. 409 `last-member` shows the backend's `detail`. 409 `last-operator` and `operator-admission` show an alert as a safety net.
5. **Mocks:** the three operations with the backend's checks in its order, `last-member` naming the Household in `detail`, and the Realm Notifications each one raises (for ticket 09).

## Acceptance criteria

- [ ] Every row action is offered, turned off, or absent as the spec says
- [ ] Unit tests: which actions a row gets (Operator, non-Operator, yourself, the only Operator)
- [ ] Mock unit tests for each operation and refusal
- [ ] E2e `realm-settings`: promote; demote another; demote yourself; last Operator turned off; revoke; "Remove as Operator first"; `last-member` naming the Household; axe on the tab and each dialog
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): stories 16–18, 20–21; "Realm settings" (Admissions).

## Comments
