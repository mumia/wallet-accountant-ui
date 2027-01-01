# 01: Backend hand-off: creating an account from an Invitation

Status: needs-triage
Blocked by: —
Waits on backend: partly. The contract is in `v0.19.0`, so the spec, the mocks and the screens can be built against it. The new operations answer 501 until the backend's tickets 02 and 04 are released, so the smoke test on the real stack, and releasing the page, wait for those.

## Why

An invited person needs a Zitadel account before they can redeem their Invitation, and today someone has to create it for them by hand. With this feature the invite page creates it: the person types their email and name, Zitadel emails them a link to set a password, and they sign in and join.

This note lists what the API adds since `v0.18.0`, so the UI spec for this feature can be written from it. Read these in the backend repo:

- **The decision:** `../wallet-accountant/docs/adr/0031-*.md`
- **The spec:** `../wallet-accountant/.scratch/invite-creates-account/spec.md`, and its ticket 06, which this note is based on
- **The glossary:** `../wallet-accountant/internal/households/CONTEXT.md` (Invitation, Claim, Unregistered)

## First: nothing breaks

- Two new operations, `createInvitationLookup` and `createInvitationAccount`.
- Four new problem types.
- `invitation_code` becomes optional in `createRegistration` and `createRedemption`. A request that sends it works exactly as before.

**Backend `v0.19.0` can be deployed ahead of the UI change.** Don't ship UI that calls the new operations, or leaves out the code, until the backend release that implements them: until then both answer 501 `/problems/not-implemented`.

## Tag to pin

Pin **`v0.19.0`**: `make contract-update ref=v0.19.0`.

## The flow

1. The person opens `/invite#<code>`. The page calls `createInvitationLookup`.
2. **I have an account:** sign in, then redeem with the code, as today.
3. **Create an account:** they type an email and a display name, and the page calls `createInvitationAccount`. The backend **claims** the Invitation for the new identity, and Zitadel emails the link. The page says to check the email.
4. They open the link and set a password on Zitadel's page, which then sends them to the UI's `/invite/done`.
5. `/invite/done` starts the ordinary sign-in, where Zitadel makes them enroll TOTP or a security key. After the callback, `createRegistration` **without** `invitation_code` redeems the Invitation their account claimed.

The link may open in another tab or on another device, where the UI no longer has the code. That's why step 5 doesn't need it.

## When the code is required

Registering and redeeming always use up an Invitation. The code can be left out only by an account that `createInvitationAccount` created, because that account already claimed its Invitation with the code.

| Who | Operation | `invitation_code` |
|---|---|---|
| Account created from the Invitation | `createRegistration` | Leave it out |
| Has a Zitadel account but is Unregistered | `createRegistration` | Required |
| Already a User, with no claim | `createRedemption` | Required |
| Already a User whose account claimed an Invitation | `createRedemption` | Leave it out |
| Anyone, when account creation is off | `createRegistration` | Required |

With no code and no claimed Invitation the answer is 422 `/problems/invalid-invitation`, the same as for a bad code.

## API changes since v0.18.0

### New operations

Both are under the `Invitations` tag. They are the first operations that need **no token**, and they take no `Idempotency-Key`. Repeating either is safe.

- **`createInvitationLookup`**: `POST /invitation-lookups`
  - body: `{ "code": "…" }`;
  - **200** `InvitationLookup`: `{ "state": "OPEN", "account_creation_available": true }`;
  - **422** `/problems/invalid-invitation` for an unknown, expired, superseded, revoked or used code;
  - **503** `/problems/identity-provider-unavailable` for a claimed code while Zitadel is down. The contract has it only as the default response, so the generated types don't list it.

  It never names the Realm or the Household, so the page can't say what the Invitation is to.
- **`createInvitationAccount`**: `POST /invitation-accounts`
  - body: `{ "code", "email", "display_name" }`. `email` is at most 200 characters, `display_name` at most 64;
  - **202** with no body: the email is on its way. The link is never returned;
  - **409** `/problems/login-name-taken`, `/problems/invitation-claimed` or `/problems/account-creation-unavailable`;
  - **422** `/problems/invalid-invitation`, or `/problems/invalid-user` for a display name of only spaces;
  - **503** `/problems/identity-provider-unavailable`.

### What to offer for each `state`

| `state` | Means | Offer |
|---|---|---|
| `OPEN` | Nobody claimed it | "I have an account" and, if `account_creation_available`, "Create an account" |
| `CLAIMED_PENDING` | An account was created from it and has no password yet | "Sign in" and, if `account_creation_available`, "Send the email again" |
| `CLAIMED_ACTIVE` | That account has a password | "Sign in" only |
| (422) | The code can't be used | The existing invalid-Invitation message |
| (503) | Zitadel is down | Retry |

With account creation off, every claimed Invitation reads as `CLAIMED_PENDING`, even if its account has a password. Sending the email again would answer 409 `/problems/account-creation-unavailable`.

`state` is an extensible enum, so handle a value you don't know.

### New problem types

| Type | Status | What to do |
|---|---|---|
| `/problems/login-name-taken` | 409 | The email already has an account, and nothing was claimed. Say to sign in and redeem the code instead |
| `/problems/invitation-claimed` | 409 | An account already claimed it, and usually has a password. But of two people claiming at once, the loser gets this while that account may have none. Run the lookup again and offer what its `state` says |
| `/problems/account-creation-unavailable` | 409 | This instance doesn't create accounts. Offer sign-in |
| `/problems/identity-provider-unavailable` | 503 | Zitadel failed. Any claim stands, so offer to retry the same request |

## Rules the UI must reflect

- **Keep the code out of URLs that reach a server.** Read it from the fragment, take it out of the address bar once read, and send it only in request bodies.
- **Sending the email again** is the same `createInvitationAccount` call. The email goes to the address given **first**, whatever this request says, unless the account was never created. A new email makes the previous link stop working.
- **One email a minute** per Invitation at most. A call within that minute also answers 202 and sends nothing, so the page can't tell. It could hold "send it again" back for a minute.
- **After a reload, sending the email again needs the form.** The request still requires `email` and `display_name`, which the page no longer has, so ask for both. Don't say the email went to the address just typed: it goes to the first one.
- **A mistyped address can't be corrected.** Show the address they typed, and say that a wrong one needs a new Invitation.
- **`/invite/done` must not depend on a stored code**, because it may open on another device.
- **Someone Unregistered who signs in without coming through `/invite/done`** may still have a claimed Invitation. Let them continue without a code, and ask for one on 422 `/problems/invalid-invitation`.
- **Reissuing a bootstrap or recovery Invitation ends its claim.** An account made from the old code then gets 422 `/problems/invalid-invitation` without a code, and can redeem with the new one. Asking for the code, as above, covers it.
- **A claimant who is already a User** gets 409 `/problems/already-registered` from `createRegistration`. `/invite/done` should then call `createRedemption`, also without a code.
- **Display name:** the register screen can fill it in from userinfo's `name` (`profile` scope). Zitadel doesn't put it in the ID token.
- **Realm name:** a claimed bootstrap Invitation still needs `realm_name`. Without a code the UI can't tell that it's one, so keep asking on 422 `/problems/realm-name-required`.

## What the UI does today

- Invitation links are `/register?invitation_code=…` and `/join?invitation_code=…`, with the code in the query string. The spec needs to decide whether new links become `/invite#<code>`, and how long the old ones keep working.
- `RegisterPage` requires a code before it can be submitted. It has to allow none.

## Not in this release

- **The behaviour itself.** The backend's ticket 02 builds the claim and redeeming without a code, and ticket 04 the Zitadel side.
- **Zitadel redirecting to `/invite/done`.** That's a setting made in the deploy repo and the local cluster (backend tickets 04 and 05). Tell the backend if the route gets another name.
- **Correcting the email** on a claimed Invitation.

## Comments

- 2027-01-01: updated from the backend's ticket 02 (PR mumia/wallet-accountant#104), which builds the claim and redeeming without a code. The contract is unchanged, so `v0.19.0` stays the tag to pin. Account creation stays off in production until the backend's ticket 04.
