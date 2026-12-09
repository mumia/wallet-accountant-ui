# 05: Unregistered and no longer admitted

Status: resolved
Blocked by: 02
Waits on backend: no.

## What to build

1. **Unregistered anywhere:** a 403 `registration-required` from any query or mutation sends you to `/register` with "You're no longer admitted to any Realm. Redeem a new Invitation to get back in." One handler in the query and mutation error path, built on `isRegistrationRequired`; the per-screen checks in `home-destination.ts`, `routes/join.tsx` and `join-page.tsx` stay only where they already redirect the same way.
2. **A Realm that answers 404:** generalise `NotAMember` into a Realm-level "You're no longer admitted to this Realm" with a link home, and forget that Realm in the last-location store. A Household 404 inside a visible Realm keeps today's screen.
3. **Mock control `mock-revoke-me`:** drops your Admission to the current Realm; with none left, every call answers 403 `registration-required`.

## Acceptance criteria

- [ ] Revoked from the last Realm while on any page → `/register` with the message
- [ ] Revoked from one of two Realms → the Realm screen, then home lands in the other Realm
- [ ] Unit tests: the global handler redirects only on `registration-required`
- [ ] E2e `lost-access`: revoked from one of two Realms; revoked from the last Realm
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): stories 23–24; "Losing your place".

## Comments

**Implemented (2026-12-09).** Notes for 06 and later:

- **Global error path:** `createQueryClient({ onApiError })` (`src/app/query-client.ts`) hands every failed query and mutation (after retries, besides the screen's own `onError`) to `handleApiError(error, actions)` in `src/app/api-errors.ts`, wired to the router in `src/app/app.tsx`. `ApiErrorActions` is `{ pathname(), toRegister() }`; 06 adds what `operator-required` needs (e.g. `toRealm(realmId)`, invalidating `listRealms`, a toast) to the interface and a branch to `handleApiError`, with cases in `api-errors.test.ts`. Router loaders that use `queryClient.query` go through it too.
- **registration-required** sends to `/register?reason=no-admission`, which shows the message above the form (`firstRun.register.noAdmission`). It is skipped on `/`, `/register` and `/join`, which handle it themselves (a first-timer on `/` is not someone who lost their place; `/join` keeps its code).
- **Realm 404:** `HouseholdError` shows `NoLongerAdmitted` (strings `shell.noLongerAdmitted`, "Go to your Realms") for a `NotAMemberError` without a Household. It forgets the Realm and reads `listRealms` again (staleTime 0), so with no Realm left that read's 403 sends to `/register`; this covers `/realms/$realmId` alone, where nothing else is read.
- **`?mock-revoke-me`** (`src/mocks/browser.ts`, `withoutAdmission` in `db.ts`) revokes, at page load, the Admission to the Realm in the page's path. With none left the mock answers 403 `registration-required` to `/realms`, `/me` and everything under a Realm, but 404 to `GET /realms/{id}` itself, as the backend does.
- **E2e `lost-access`:** revoked from one of two Realms (Realm screen, last location forgotten, home lands in the other Realm); revoked from the last Realm on a Household, its Budgets and the Realm's index.
