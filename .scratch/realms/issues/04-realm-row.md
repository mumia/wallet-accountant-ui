# 04: The Realm row and switching Realms

Status: ready-for-agent
Blocked by: 02
Waits on backend: no.

## What to build

1. **The Realm row** in the sidebar header, above `HouseholdSwitcher`, showing the current Realm's name (from `listRealms`).
2. **With two or more Realms** it's a dropdown: every Realm, Operator ones marked, current one checked; choosing one goes to `/realms/$realmId`. With one Realm it's not interactive (ticket 06 adds the Realm settings entry for Operators).
3. **The `/realms/$realmId` empty state** shows the Realm row too, so the Realm is named before you have a Household.
4. On narrow screens the Realm row lives in the drawer.

## Acceptance criteria

- [ ] One Realm: the name shows, no dropdown
- [ ] Two Realms: switching lands in that Realm's last or first Household, and the Household switcher lists only its Households
- [ ] E2e `realms`: one Realm; two Realms and switching; the empty Realm state; axe on the open dropdown
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): stories 1–5; "The Realm row and the switcher".

## Comments
