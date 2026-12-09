# 04: The Realm row and switching Realms

Status: resolved
Blocked by: 02
Waits on backend: no.

## What to build

1. **The Realm row** in the sidebar header, above `HouseholdSwitcher`, showing the current Realm's name (from `listRealms`).
2. **With two or more Realms** it's a dropdown: every Realm, Operator ones marked, current one checked; choosing one goes to `/realms/$realmId`. With one Realm it's not interactive (ticket 06 adds the Realm settings entry for Operators).
3. **The `/realms/$realmId` empty state** shows the Realm row too, so the Realm is named before you have a Household.
4. On narrow screens the Realm row lives in the drawer.

## Acceptance criteria

- [x] One Realm: the name shows, no dropdown
- [x] Two Realms: switching lands in that Realm's last or first Household, and the Household switcher lists only its Households
- [x] E2e `realms`: one Realm; two Realms and switching; the empty Realm state; axe on the open dropdown
- [x] `make check` passes

## Spec

[spec.md](../spec.md): stories 1–5; "The Realm row and the switcher".

## Comments

**Implemented (2026-12-09).** Notes for 05, 06, 09 and later:

- **`RealmRow`** is `src/components/realm-row.tsx` (a component, not under `features/shell`, because the empty Realm page in `features/first-run` uses it too and features can't import each other). It reads `listRealms` (prefetched by the Realm layout route alongside `getRealm`, its failure swallowed there so the Realm's 404 wins) and falls back on `getRealm` if the list doesn't have the Realm yet. Props: `onSwitch` (the sidebar closes the drawer) and `className`.
- **For 06:** the row is interactive when `switchable` (two or more Realms). Add `|| current.is_operator` there and a Realm settings item (with 09's badge) after the Realms radio group, behind a separator; with one Realm the dropdown would then hold only that entry, so render the radio group only when `switchable`.
- **Sidebar:** `household-shell.tsx` puts `SidebarRealmRow` (closes the drawer on switch) first in `SidebarHeader`, above the Household switcher and the bell. On narrow screens it's in the drawer with the rest.
- **Empty Realm page:** `FirstRunCard` takes an optional `above` node, rendered over the card at its width; the empty Realm page passes `<RealmRow />`.
- **Strings:** the `realms` i18n namespace now exists (`src/locales/en/realms.json`, `row.*`); 03, 06–09 add to it.
- Base UI's `Menu.RadioItem` doesn't close the menu on click by default, and the shell stays mounted across Realms, so the Realm items set `closeOnClick`. `HouseholdSwitcher`'s items didn't, so its menu stayed open after a switch (hidden from axe until the Realm row moved the trigger, below); they set it now too.
- **axe and open menus:** moving the Household switcher down under the Realm row made `shell.spec`'s axe scan of its open menu fail `aria-hidden-focus` on Base UI's focus guards. axe excuses them only when its modal guess holds (five viewport points all on the menu's backdrop), and the trigger now sits under the top-left point, in the backdrop's hole. `e2e/axe.ts` gains `menuOpen` (that rule off, with the reason), used for that scan. Use it for any open-menu scan that trips the same way (06's Realm settings entry may).
- E2e: `e2e/realms.spec.ts` (one Realm; two Realms, switching to first and last Household, Household switcher scoped; empty Realm with one Realm and with two, switching from it; the drawer; axe on the open dropdown).
