# 06: The Realm settings shell and General

Status: resolved
Blocked by: 04
Waits on backend: no.

## What to build

1. **Routes:** `/realms/$realmId/settings/{general,admissions,invitations,notifications}`, `/settings` redirecting to `general`. Admissions, Invitations and Notifications are placeholders until tickets 07–09.
2. **Shell:** the same sidebar; on settings routes the nav lists the four sections, plus **Back to {Household}** when there's a last Household in this Realm.
3. **Entry points:** **Realm settings** in the Realm row for Operators (with or without the dropdown), and the Operator link on the `/realms/$realmId` empty state.
4. **Gating:** a non-Operator (per `listRealms`) is redirected to `/realms/$realmId`. 403 `operator-required` from any settings call invalidates `listRealms`, redirects there, and toasts "You're no longer an Operator of this Realm."
5. **General:** rename with `changeRealm` (`invalid-realm` inline; `listRealms` and `getRealm` refetched); the Realm ID read-only with a copy button and the line about `bootstrap --realm` recovery.
6. **Landing after bootstrap or recovery** (ticket 03's interim) now goes to Realm settings.
7. **Mocks:** `changeRealm` with `invalid-realm` and `operator-required`; the `mock-demote-me` control.

## Acceptance criteria

- [ ] Operators reach settings from the Realm row and the empty state; non-Operators can't, even by URL
- [ ] Renaming updates the Realm row
- [ ] Mock unit tests for `changeRealm`
- [ ] E2e `realm-settings`: gating; rename and `invalid-realm`; copy the Realm ID; axe on General. E2e `lost-access`: demoted while in settings
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): stories 11, 14, 15, 25; "Realm settings" (Same shell, Gating, General); "Losing your place".

## Comments

**Implemented (2026-12-09).** Notes for 07, 08, 09 and later:

- **Routes:** `src/routes/realms/$realmId/settings/` — `route.tsx` (gating in `beforeLoad` on `listRealms`; the loader reads the Realm's Households for the shell), `index.tsx` (redirects to `general`), `general.tsx`, and placeholders `admissions.tsx`, `invitations.tsx`, `notifications.tsx`. Each placeholder renders `SectionPlaceholder`; replace the component with your page.
- **Pages** live in a new feature, `features/realm-settings/`. Wrap a section in `RealmSettingsPage({ title })` (the h1 and the column). The shell is `features/shell/realm-settings-shell.tsx` (`RealmSettingsShell`), so it can share `ShellFrame` (`features/shell/shell-frame.tsx`) with `HouseholdShell`: the Realm row, a header slot, a nav slot, the User menu and the narrow top bar. Features can't import each other, so 08's generalised Invitation components and 09's generalised notification text have to move down into `components/` or `lib/`.
- **Header and Back to:** the settings shell uses the Realm's last Household if it's still listed, else the first (as the Realm's index picks). With one, the header shows its Household switcher and bell, and the nav ends with **Back to {Household}**. With none, neither shows. Settings saves the Realm as the last location.
- **For 09:** `SectionLink` in the settings shell takes a `badge` (the Notifications link is marked). The Realm row's **Realm settings** item (`src/components/realm-row.tsx`) has a comment where the badge goes. The row opens when `switchable || operator`, and shows the Realms radio group only when `switchable`.
- **`operator-required`:** `handleApiError` (`src/app/api-errors.ts`) calls `refreshRealms()` (invalidates `listRealms` and `getRealm`) for any 403 `operator-required`. Only on a path under `/realms/{id}/settings` does it also call `leaveRealmSettings(realmId)`, which redirects to `/realms/$realmId` and toasts "You're no longer an Operator of this Realm." So 09's polling from a Household page won't redirect. A screen showing its own alert should skip it for `isOperatorRequired(error)` (`src/api/problem.ts`), as General does. The toast comes from a Base UI toast manager the app creates (`createToastManager` in `components/toaster.tsx`, passed to `Toaster`'s `manager`).
- **Mocks:** `operatorRefusal(db, realmId)` in `src/mocks/realm-handlers.ts` returns the `operator-required` problem (or undefined for an Operator). Call it in every Operator-only handler after `realmGuard`'s 404: it applies `?mock-demote-me` (`withDemotion` in `db.ts`, `MockState.demotion`), demoting the User at that call. `changeRealm` checks in the backend's order: body schema (400), Realm (404), Operator (403), blank name (422 `invalid-realm`), and stores the name trimmed.
- **`CopyField`** moved from `features/members/invite-dialog.tsx` to `src/components/copy-field.tsx`, with an optional `description`, and `useCopiedStatus()` for the "Copied." status line. Its test moved too.
- **Landing:** `landAfterRedemption` sends a bootstrap or recovery code (Operator, no Household) to `/realms/$realmId/settings/general`. `e2e/redeem.spec.ts` follows.
- **E2e:** `e2e/realm-settings.spec.ts` (the Realm row entry with one Realm and two, the shell and its nav, Back to, `/settings` redirect, the empty-Realm link, gating by address for a non-Operator and a Realm you're not admitted to, rename and `invalid-realm`, copying the Realm ID, axe on General and the open row). `e2e/lost-access.spec.ts` gains "demoted while in Realm settings". `e2e/realms.spec.ts`: the one-Realm test uses `member-only`, since an Operator's row now opens.
- **`make check` under load:** 21 e2e tests in 11 specs I didn't touch (to-review, transactions, transfer-legs, …) timed out with 7 workers. All 79 tests in those specs pass with `--workers=1`. Everything else in `make check` passed, `make image-test` included.
