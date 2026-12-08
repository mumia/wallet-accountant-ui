# 05: Unregistered and no longer admitted

Status: ready-for-agent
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
