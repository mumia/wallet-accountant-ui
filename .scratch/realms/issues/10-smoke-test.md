# 10: Real-stack smoke test: Realms

Status: ready-for-agent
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
