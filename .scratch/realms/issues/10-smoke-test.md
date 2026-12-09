# 10: Real-stack smoke test: Realms

Status: resolved
Blocked by: 03, 07, 08
Waits on backend: no.

## What to build

A smoke test on the real stack, following the existing smoke pattern (see the Match and Unmatch smoke test, mumia/wallet-accountant-ui#116):

1. Create a Realm with `make local-bootstrap` and read its bootstrap code.
2. Redeem it as a new User on `/register`, through the Name your Realm step.
3. Issue a Realm Invitation in settings and redeem it as a second User.
4. Promote the second User, then demote them.
5. Revoke their Admission, and check they're sent to `/register`.

## Acceptance criteria

- [ ] The smoke test passes against the local stack at v0.18.0
- [ ] `make check` passes

## Spec

[spec.md](../spec.md): "Testing Decisions: Real-stack smoke test".

## Comments

**Implemented (2026-12-09), not yet run live.** The `wallet-accountant` k3d cluster was in use, so `make local-smoke` wasn't run here; lint, typecheck, unit tests and `make check` were.

- **`smoke/smoke.sh`:** `make local-bootstrap` at v0.18.0 (backend `internal/wiring/wiring.go`, `runBootstrap`) prints `realm: <id>`, then the code alone on an indented line. `zitadel.sh`'s `bootstrap_code` still finds the code. The script also reads the Realm ID from the `realm:` line (as the backend's own `deploy/local/smoke.sh` does) and fails if either is missing. It passes `REALM=` so a `REALM` in the environment can't make it reissue another Realm's code. The env vars are now `WA_BOOTSTRAP_CODE` (was `WA_INVITATION_CODE`) and `WA_REALM_ID`, passed to the container by name. The same two Zitadel users as before; no third is needed.
- **`smoke/smoke.spec.ts`**, still one test, now starts with the Realm:
  1. The first User signs in and goes to `/register`. Redeeming the bootstrap code shows **Name your Realm** (422 `realm-name-required`), with the code kept. Naming the Realm "Smoke realm" lands on `/realms/$WA_REALM_ID/settings/general`, with the name filled in and no Back to.
  2. Invitations: issue a Realm Invitation and read its link once. It's listed as issued by "you".
  3. The second User, in their own browser context, opens the link and goes through `/join` to `/register?invitation_code=…`. They Redeem as "Smoke joiner" and land on `/realms/$id`: "No Households yet", the Realm's name, no Realm settings.
  4. Admissions shows both Users, with the Operator badge and the last-Operator guard. Make Operator gives the badge, and the second User can now open Realm settings. Remove as Operator takes it away, and their settings URL now redirects to `/realms/$id`.
  5. Revoke Admission names the Realm in its confirm and removes the row. When the second User reloads, they're sent to `/register?reason=no-admission` with "You're no longer admitted to any Realm…".
  6. Then the existing flow under `/realms/$id/households/…`. The Household is created from the empty Realm page's **Create Household**. The Household invite dialog says "They'll also be admitted to Smoke realm." The second User, Unregistered since the revoke, joins through `/join` → `/register` as before, which also checks that a revoked User can register again (backend `createRegistration`: "giving that name to the User of one removed from every Realm"). `accountPath` and the Household URL match the Realm-nested paths.
- The test timeout went from 480 s to 600 s (two more Zitadel sign-ins and the Realm steps).

**How to run it** (it starts from no cluster and refuses to start if `wallet-accountant` exists):

1. In `../wallet-accountant`, at v0.18.0 or later: `make local-down`, once that cluster can go.
2. Here: `make local-smoke` (add `SMOKE_KEEP=1` to keep the cluster afterwards; `WA_REPO=…` if the backend isn't at `../wallet-accountant`). It needs docker, k3d, kubectl, flux, mkcert, curl, jq and openssl on the host. A failed run's traces and screenshots are in `bin/smoke-results`.

Smoke run on 2026-12-09 against wallet-accountant v0.18.0-1-g768c8e8: `make local-smoke` passed in 752s (browser test 49.8s), first try, no selector changes needed.
