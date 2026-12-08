# Spec: Realms (UI)

Status: ready (2026-12-08). Ticket 02 can start now; everything else follows it.

This is the UI half of the backend's Realms work. The backend sources are:

- its spec, `../wallet-accountant/.scratch/realms/spec.md` (user stories 2 and 7–20, "Contract"), and its tickets' `## Comments`;
- ADR-0030, *The Realm is the tenant*, and its amendments to ADR-0005, 0014, 0017 and 0025;
- the hand-off, [ticket 01](issues/01-adopt-realms-contract.md), which lists every contract change.

The backend released all of it in **v0.18.0** (PR mumia/wallet-accountant#95).

Domain terms come from `../wallet-accountant/internal/households/CONTEXT.md`:

- **Realm** (avoid "tenant", "family", "workspace", "organisation");
- **Admission** (avoid "access", "registration", "membership": that's a Household's);
- **Operator** (avoid "admin", "owner", "Instance administrator");
- **Invitation**, of four kinds: bootstrap, recovery, to the Realm, to a Household;
- **Unregistered** (avoid "pending user", "guest").

## Problem Statement

From v0.18.0 the backend puts Realms above Households. Every Household call moves under `/realms/{realm_id}`, `POST /memberships` is gone, and admission is per Realm, controlled by the Realm's Operators. The UI pinned at v0.17.0 stops working against it.

Beyond keeping the app working, the UI has nowhere to:

- see which Realm you're in, or move between Realms;
- name a new Realm when redeeming its bootstrap Invitation;
- do any of an Operator's work: rename the Realm, see who is admitted, promote and demote Operators, issue Realm Invitations, revoke an Admission, read Realm Notifications;
- recover when your Admission or Operator role is taken away mid-session.

## Solution

- **Routes nest under the Realm:** `/realms/$realmId/households/$householdId/…`, mirroring the API.
- **The Realm row** in the sidebar header names the current Realm, above the Household switcher. With two or more Realms it is a dropdown to switch. For Operators it leads to Realm settings, with the unread Realm Notification count.
- **`/realms/$realmId`** sends you to your last Household in that Realm, or shows an empty state to create one.
- **Redeeming codes:** `/register` and `/join` stay, and accept every kind of code. A bootstrap code asks you to name the Realm. Each kind lands you somewhere sensible.
- **Realm settings** (Operators only), in the same shell: General (rename, Realm ID), Admissions (promote, demote, revoke), Invitations, Notifications.
- **Losing your place:** becoming Unregistered anywhere sends you to `/register`; a Realm you're no longer admitted to says so; losing the Operator role sends you out of Realm settings.

## User Stories

### Finding your way

1. As a User, I want to see the name of the Realm I'm in, so that I know which space I'm in (backend story 2).
2. As a User admitted to several Realms, I want to switch between them from the sidebar, so that I can choose where to go (backend story 7).
3. As a User admitted to one Realm, I don't want a Realm picker step, so that I land in my books as today.
4. As a User, I want the app to reopen my last Household, in my last Realm, so that I carry on where I left off.
5. As a User admitted to a Realm with no Households of mine, I want to be offered to create one, so that my family can keep its books (backend story 8).
6. As a User, I want links and bookmarks to carry the Realm, so that they open the same place.

### Redeeming codes

7. As someone redeeming a bootstrap Invitation, I want to be asked to name the Realm, so that everyone admitted later knows which space they're in (backend story 2).
8. As someone who already uses a Realm, I want to redeem a bootstrap or Realm Invitation with my existing identity, so that I don't need a second login (backend story 3).
9. As someone redeeming a Household Invitation, I want to land in that Household, so that sharing books still takes one code (backend story 19).
10. As someone redeeming a Realm Invitation, I want to land in that Realm, ready to create a Household.
11. As someone who became an Operator by redeeming a code, I want to land in Realm settings.
12. As someone redeeming a code for a Realm I'm already in, or a recovery code when I'm already an Operator, I want to be told so, and sent home.
13. As a Member issuing a Household Invitation, I want to be told it also admits its redeemer to the Realm.

### Operators

14. As an Operator, I want to rename my Realm (backend story 11).
15. As an Operator, I want to see and copy the Realm's ID, so that whoever runs the deployment can recover it if every Operator loses their identity.
16. As an Operator, I want to list everyone admitted to my Realm, with when they were admitted and whether they're an Operator (backend story 12).
17. As an Operator, I want to promote an admitted User to Operator (backend story 13).
18. As an Operator, I want to demote any Operator, myself included, but never the last one (backend story 14).
19. As an Operator, I want to issue, list and revoke Realm Invitations, with the code shown once (backend story 15).
20. As an Operator, I want to revoke a User's Admission, told that it removes them from every Household of theirs in the Realm (backend story 16).
21. As an Operator, I want revoking an Operator's Admission to be offered only after demoting them, and a refusal that would empty a Household to name it (backend story 17).
22. As an Operator, I want to read Realm Notifications for promotions, demotions and revoked Admissions, and see how many are unread (backend story 18).

### Losing your place

23. As a User whose last Admission was revoked, I want to be sent to redeem a new code, wherever I was, so that I can be let back in (backend story 10).
24. As a User whose Admission to one Realm was revoked, I want to be told I'm no longer admitted to it, and sent home.
25. As an Operator who was demoted, I want to be taken out of Realm settings and told why.

## Implementation Decisions

### Contract

- **Ticket 02** pins **v0.18.0** (`make contract-update ref=v0.18.0`). The pin is all-or-nothing: `schema.gen.ts` and the `openapi-msw` mocks type-check every path, so the moved paths, both redemption calls and the mock model change together in that ticket.
- `Me.is_instance_administrator` is gone. Nothing in the UI reads it; only the mock `me()` drops it.
- The 409s `already-admitted` and `already-operator` don't name the Realm. The UI links home rather than asking the backend for more.

### Routes

- Every route under `/households/$householdId` moves to `/realms/$realmId/households/$householdId`, unchanged otherwise. `/households/new` becomes `/realms/$realmId/households/new`.
- `/realms/$realmId` (index): redirects to the last Household opened in that Realm if it's still listed, else the first. With none, a Realm-level empty state: **Create Household**, and for Operators a link to Realm settings.
- `/realms/$realmId/settings/{general,admissions,invitations,notifications}`: Realm settings. `/realms/$realmId/settings` redirects to `general`.
- Old `/households/…` URLs are not redirected: the backend release empties every deployment, so no old link points at anything.
- `/`, `/auth/callback`, `/register` and `/join` stay where they are.

### Where the app sends you

- **`homeDestination`** calls `listRealms`:
  - 403 `registration-required` → `/register`;
  - else the last `(Realm, Household)` if the Realm is still listed (the Realm route checks the Household);
  - else the first Realm in Admission order, whose index route takes over.
  - An empty list can't happen: no Admission means Unregistered.
- **Last location:** `src/lib/last-household.ts` becomes a last-location store under `wallet-accountant.last-location`: `{ lastRealmId, householdByRealm: { [realmId]: householdId } }`. The old `wallet-accountant.last-household` key is read never and deleted. Every read is wrapped in try/catch and treats a malformed value as empty.

### The Realm row and the switcher

- The sidebar header gets a **Realm row** above `HouseholdSwitcher`, always showing the Realm's name.
- With two or more Realms it opens a dropdown of `listRealms`, Operator Realms marked, current one checked; choosing one goes to `/realms/$realmId`.
- For Operators it also offers **Realm settings**, with a badge for the unread Realm Notification count.
- `HouseholdSwitcher` lists only the current Realm's Households; its **Create Household** posts to that Realm.
- On narrow screens the top bar shows the Household name as today; the Realm row lives in the drawer.

### Redeeming codes

- **`/join`** calls `createRedemption` with `{ invitation_code, realm_name? }`. `/register` calls `createRegistration` with `{ invitation_code, display_name, realm_name? }`, then refetches `getMe` (the response no longer carries the User). Both keep their current hand-offs: `/join` sends the Unregistered to `/register`, `/register` sends 409 `already-registered` to `/join`.
- **Name your Realm:** on 422 `realm-name-required` the page keeps the code, reveals a required **Name your Realm** field ("You're the first to join this Realm. Give it a name everyone in it will see."), and resubmits with it. 422 `invalid-realm` shows on that field.
- **Where each code lands** (from `Redemption { realm, household? }`):
  - `household` present → that Household;
  - `realm.is_operator` true and no `household` (bootstrap or recovery) → Realm settings;
  - otherwise (a Realm Invitation) → `/realms/$realmId`.

  Each saves the last location first.
- **Refusals on `/join`:** `already-admitted` and `already-operator` show an alert with **Go to your Realms**, linking to `/`. `already-a-member` stays as today.
- **Invitation links** for both Household and Realm Invitations stay `/join?invitation_code=…`.
- **Household Invitation copy:** the invite dialog's first step adds "They'll also be admitted to {Realm name}."

### Realm settings

- **Same shell.** The sidebar header (Realm row, Household switcher, bell) stays. On settings routes the nav lists General, Admissions, Invitations and Notifications instead of the Household nav, plus **Back to {Household}** when the Realm has a last Household for you.
- **Gating.** Settings routes need `is_operator` from `listRealms`; a non-Operator who opens one is redirected to `/realms/$realmId`.
- **General:** a name form (`changeRealm`), `invalid-realm` inline; the Realm ID read-only with a copy button and a line saying it's what the deployment's `bootstrap --realm` recovery needs.
- **Admissions:** a table of `listAdmissions` (oldest first, as the backend sends them): name ("no name" when unset), admitted date, an **Operator** badge, your own row marked. Per row:
  - **Make Operator** for a non-Operator (`promoteOperator`);
  - **Remove as Operator** for an Operator, yourself included (`demoteOperator`), turned off with the reason when there's only one Operator. Demoting yourself asks for confirmation, warning you'll lose Realm settings, then goes to `/realms/$realmId`;
  - **Revoke Admission** for a non-Operator, turned off for an Operator with the hint "Remove as Operator first". Its confirm says they'll be removed from every Household of theirs in this Realm. 409 `last-member` shows the backend's `detail`, which names the Household.

  409 `last-operator` and `operator-admission` are still handled with an alert, as the safety net.
- **Invitations:** the Household Invitation components are generalised over an *invitation scope* (the list, create and revoke queries, the cache key and the copy text). Household and Realm each supply one. The code is shown once; the issuer is "you" or their name.
- **Notifications:** a list of `listRealmNotifications`, newest first, with mark read as the bell does it. Text:
  - `OPERATOR_PROMOTED`: "{actor} made {member} an Operator"; without `promoted_by`, "{member} became an Operator with a recovery code";
  - `OPERATOR_DEMOTED`: "{actor} removed {member} as an Operator";
  - `ADMISSION_REVOKED`: "{actor} revoked {member}'s Admission to the Realm".

  "You" replaces whichever side is you. Each links to Admissions. The bell's `memberNotificationText()` is generalised over the actor field (`removed_by`, `promoted_by`, `demoted_by`, `revoked_by`) and serves both.
- **Polling:** `listRealmNotifications` every 60 seconds, as the bell does, only while you're an Operator of the current Realm. Never for others, who would get 403.

### Losing your place

- **Unregistered anywhere:** a 403 `registration-required` from any query or mutation sends you to `/register` with "You're no longer admitted to any Realm. Redeem a new Invitation to get back in." Handled once, in the query and mutation error path, not per screen.
- **A Realm that answers 404:** `NotAMember` is generalised to a Realm-level screen, "You're no longer admitted to this Realm", with a link home. Its entry in the last-location store is forgotten. A Household that answers 404 inside a visible Realm keeps today's Not-a-member screen.
- **403 `operator-required`** on a Realm settings route or action: invalidate `listRealms`, redirect to `/realms/$realmId`, toast "You're no longer an Operator of this Realm."

### Strings

- A new `realms` i18n namespace for the Realm row, settings, redemption steps and Realm Notifications. Household Invitation strings stay in `members`.
- Labels use the glossary terms above: Realm, Admission, Operator, Invitation. Never "admin", "access" or "workspace".

## Testing Decisions

**Same bar as the earlier slices**

Drive the UI by role, label and keyboard. Assert on what the User sees and what goes over the network. Never mock the API client.

**Mocks**

- `MockState` becomes `realms[]`, each with `name`, `isOperator`, `admissions`, `realmInvitations`, `realmNotifications` and `households[]` keeping today's per-Household maps.
- Fixed codes, one per kind: `BOOTSTRAP-2026`, `RECOVERY-2026`, `REALM-2026`, and `WELCOME-2026` (Household).
- Scenarios: today's four, each in one Realm where you're an Operator; `multi-realm` (two Realms, Operator in one); `member-only` (admitted, not an Operator).
- URL controls: `mock-demote-me` (the next Operator-only call answers 403 `operator-required`) and `mock-revoke-me` (your Admission to the current Realm goes; with none left, every call answers 403 `registration-required`).
- Every new operation mocked with the backend's problem types and order, each with its `*.test.ts`.

**Unit tests**

- `homeDestination` and the last-location store (missing, malformed, stale Realm, stale Household).
- Where each kind of redemption lands.
- Which Admissions row actions are offered or turned off.
- The generalised notification text, for every kind, with and without the actor, with "You".

**E2e (Playwright with MSW and axe)**

- Existing specs move to the new paths.
- **`realms`:** one Realm (name, no dropdown); two (switch, Household switcher scoped); empty Realm state; axe.
- **`redeem`:** each kind of code on `/register` and `/join`; the Name your Realm step and `invalid-realm`; `already-admitted`, `already-operator`.
- **`realm-settings`:** gating; rename; promote; demote another, yourself, and the last Operator turned off; revoke, its "Remove as Operator first" hint and `last-member` naming the Household; Realm Invitations; Realm Notifications and the badge; axe on each tab.
- **`lost-access`:** demoted while in settings; revoked from one of two Realms; revoked from the last Realm.

**Real-stack smoke test (ticket 10)**

Redeem a bootstrap code and name the Realm, issue a Realm Invitation, redeem it as a second User, promote and demote them, revoke their Admission.

## Out of Scope

- **Creating, deleting or archiving a Realm** from the UI. Realms are created by the deployment's `bootstrap` (ADR-0030).
- **Leaving a Realm yourself.** The backend has no operation for it.
- **Moving a Household between Realms.**
- **Per-Realm display names.**
- **Showing who is an Operator on a Household's Members page.** `listAdmissions` is Operator-only.
- **Redirecting old `/households/…` URLs.**
- **Notifications for Admissions granted.** The backend doesn't raise them.

## Tickets

| # | Ticket | Blocked by | Backend |
|---|---|---|---|
| 01 | [Adopt the Realms contract (hand-off)](issues/01-adopt-realms-contract.md) | | resolved by this spec |
| 02 | [Adopt v0.18.0](issues/02-adopt-v0-18-0.md) | | v0.18.0 released |
| 03 | [Redeem every kind of code](issues/03-redeem-every-kind-of-code.md) | 02 | v0.18.0 |
| 04 | [The Realm row and switching Realms](issues/04-realm-row.md) | 02 | v0.18.0 |
| 05 | [Unregistered and no longer admitted](issues/05-losing-your-place.md) | 02 | v0.18.0 |
| 06 | [The Realm settings shell and General](issues/06-realm-settings-general.md) | 04 | v0.18.0 |
| 07 | [Admissions and Operators](issues/07-admissions.md) | 06 | v0.18.0 |
| 08 | [Realm Invitations](issues/08-realm-invitations.md) | 06 | v0.18.0 |
| 09 | [Realm Notifications](issues/09-realm-notifications.md) | 06 | v0.18.0 |
| 10 | [Real-stack smoke test: Realms](issues/10-smoke-test.md) | 03, 07, 08 | v0.18.0 |

**Parallel work:**

- 03, 04 and 05 can run in parallel after 02.
- 07, 08 and 09 can run in parallel after 06.

Tickets that touch `src/mocks/handlers.ts`, `src/mocks/db.ts` or `household-shell.tsx` in parallel should expect merge conflicts there.

## Further Notes

**Decided in the grilling (2026-12-08)**

- One spec; the contract pin ships first, as one all-or-nothing ticket.
- The Realm name always shows; a Realm dropdown only with two or more Realms; no picker page.
- Realm settings is its own area in the same shell, Operators only.
- Realm Notifications have their own list in settings and a badge on the Realm row, not a second bell nor a merged bell.
- Every admitted User may create Households, as the backend allows.
- Routes nest under `/realms/$realmId`.
- Unregistered is handled app-wide.
- `/register` and `/join` stay separate; Name your Realm appears only after the 422.
- Demoting yourself is allowed (the backend allows it); Revoke Admission is turned off for Operators.
- The Invitation components and the notification text are generalised, not copied.
- The Realm ID is shown to Operators for recovery.
- Labels use "Admission", not the "access" first said in the grilling, following the glossary.
