# 06: Warn when reversing a statement leg

Status: done
Blocked by: 04
Waits on backend: no, once 02 is in

## What to build

`reverseWarning` (`src/lib/transfers.ts`) gains `statementLeg`: a Matched leg on a statement Account whose Counterpart is a statement Account too. The reverse dialog says: "Its row goes back to To review. {Counterpart}'s side stays Accepted, In transit." A bank leg with a cash Counterpart keeps today's `bankLeg` wording.

## Acceptance criteria

- [x] `reverseWarning` unit-tested for `statementLeg`, and the existing kinds unchanged
- [x] Mock reverse: a statement leg never cascades to the other statement leg; the Match goes, the other leg is In transit, only the reversed leg's row goes back to pending
- [x] E2e: reversing each leg of a Transfer Accepted both: the warning, then the other leg In transit and only the reversed row back in To review

## Spec

[spec.md](../spec.md): story 11; "Reversing a statement leg (ticket 06)".

## Comments

- 2026-11-28: built on `build/statement-transfers-06-reverse-statement-leg`, from `main` after #68.
  - **Warning:** `reverseWarning` returns `statementLeg` for a Matched leg on a statement Account whose Counterpart isn't cash; `bankLeg` is now only a statement leg with a cash Counterpart. The reverse dialog reads `reverse.warning.statementLeg`: "Its row goes back to To review. {Counterpart}'s side stays Accepted, In transit."
  - **Mock:** no change needed. Like the backend's `cascades` (`internal/ledger/app/corrections.go`), the mock only cascades to a leg `created_by_transfer` or between two cash Accounts, and Accept both records neither. New mock tests reverse each leg of a pair: the Match goes, the other leg stays In transit, and only the reversed leg's row is pending again.
  - **Tests:** `reverseWarning` unit tests for `statementLeg` both ways and In transit; the existing kinds unchanged. Two new e2e tests in `e2e/accept-both.spec.ts`, one per leg: the warning, axe on the dialog, the other leg In transit, and only the reversed row back in To review. `make check` passed: lint, typecheck, 633 unit tests, build, audit, the contract check, 161 of 161 e2e, and the image test.
