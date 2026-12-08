# 02: Backend request: the other leg's date, and whether a Match can be removed

Status: ready
Blocked by: —
Waits on backend: yes. Filed as `../wallet-accountant/.scratch/match-leg-details/issues/01-request-from-the-ui.md`.

## What to build

Nothing in this repo. Get the backend to release two additive contract changes, then note the tag here so tickets 04, 05 and 08 can pin it.

1. **`booking_date` on `MatchLeg`** (`getMatch`, and the `Match` that `matchTransferLegs` answers). The Matched badge needs it to open the other leg's month.
2. **A per-row flag on `listAccountTransactions`**, provisionally `match_inseparable: boolean`: true when `unmatchTransferLegs` on the row's `match_id` would answer 409 `/problems/match-inseparable`. Absent or false without a `match_id`. The backend names it.

## Acceptance criteria

- [ ] The request is filed in the backend repo (done with this spec)
- [ ] The backend releases both changes; the tag is recorded in an `## Answer` here

## Spec

[spec.md](../spec.md): "Contract".

## Comments
