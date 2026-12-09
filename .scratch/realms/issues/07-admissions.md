# 07: Admissions and Operators

Status: resolved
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

**Implemented (2026-12-09).** Notes for 09, 10 and later:

- **Page:** `features/realm-settings/admissions-page.tsx` (route `settings/admissions.tsx`; its loader reads `listAdmissions` and `/me`, redirects on `operator-required`). Which buttons a row gets is `admissionActions()` in `admission-actions.ts` (unit-tested). Buttons are named "{action}: {member}" (e.g. "Make Operator: Rui"); a disabled one is described by its visible reason. Make Operator and Remove as Operator for someone else need no confirm; a refusal (`last-operator`, 404, …) shows as an alert above the table and the list is read again. `DemoteSelfDialog` invalidates `listRealms` and `getRealm` (not the Admissions list, which would answer 403 and trigger the "no longer an Operator" toast), toasts, and goes to `/realms/$realmId`. `RevokeAdmissionDialog` shows any refusal (`last-member` with its `detail`, `operator-admission`) as the dialog's alert.
- **Mocks:** `src/mocks/admission-handlers.ts` (`admissionHandlers`, registered after `realmHandlers`): `listAdmissions`, `promoteOperator`, `demoteOperator`, `revokeAdmission`, in the backend's order (Realm 404, `operatorRefusal` 403, then the target's 404, then the 409s). The mock User's own Admission is implied (`mockAdmittedAt`, 2026-01-01T08:00Z, `realmAdmissions()`). Revoking removes the User from every known Household of the Realm they're in and raises `MEMBER_REMOVED` there.
- **For 09:** each operation raises its Realm Notification through `withRealmNotification(state, realmId, …)` (exported from `admission-handlers.ts`) into the Realm's `realmNotifications`, newest first, unread: `OPERATOR_PROMOTED` (`member`, `promoted_by`; promoting an Operator again raises nothing), `OPERATOR_DEMOTED` (`demoted_by`), `ADMISSION_REVOKED` (`revoked_by`). The seeded Realm has none.
- **Seed:** "The Examples" now also admits Ana (2026-05-20, in no Household), so a revoke can succeed; Rui (only member of Beach house) gives `last-member`.
- **E2e** is in its own file, `e2e/realm-settings-admissions.spec.ts`, so 08 and 09 editing `realm-settings.spec.ts` in parallel don't conflict.
- `SectionPlaceholder` still lists `"admissions"` in its type, untouched to avoid conflicts with 08/09; whoever removes the last placeholder can delete it.
