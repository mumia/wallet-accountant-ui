# 01: Backend hand-off: Matching and Unmatching Transfer legs directly

Status: needs-triage
Blocked by: —
Waits on backend: yes. `v0.16.0` isn't tagged yet (see "Tag to pin").

## Why

Two legs of one Transfer can end up booked but not linked, both In transit. It happens when:

- the two rows were each Accepted alone and never paired;
- one leg of a Matched pair was reversed and Accepted again.

Until now the only fix was to reverse one leg and Accept it again, and only while its month is open. Money that left the bank on 31 March and reached savings on 2 April couldn't be linked once March was closed.

A **wrong** Match couldn't be fixed in a closed month at all. Say two −500 transfers in one week were paired the wrong way round: undoing that meant reversing a leg, and a closed month refuses that.

The backend now has two commands on the Match itself:

- **Match Transfer legs** links two In transit legs directly, in any month, with no date window.
- **Unmatch Transfer legs** removes a Match without reversing anything. Both legs go back to In transit. It's refused when the legs are **inseparable**, where reversing stays the fix.

This note lists what the API adds since `v0.15.0`, so the UI spec for this feature can be written from it. Read these in the backend repo:

- **The spec:** `../wallet-accountant/.scratch/standalone-match/spec.md`. Read its `## Comments` too.
- **The decision:** ADR-0026 in `../wallet-accountant/docs/adr/`, the *Amended (standalone Match)* bullet.
- **The glossary:** `../wallet-accountant/internal/ledger/CONTEXT.md` and `../wallet-accountant/internal/sharedkernel/CONTEXT.md`.

## First: nothing breaks

Every addition is new, or optional on an existing schema:

- two new operations, `matchTransferLegs` and `unmatchTransferLegs`;
- one new problem type, `/problems/match-inseparable`;
- two new `invalid-transfer` reasons, `NOT_A_TRANSFER_LEG` and `LEG_NOT_IN_TRANSIT`;
- an optional `transaction_id` on `TransferProblem`.

Nothing the UI reads or sends today changes shape or meaning. **Backend `v0.16.0` can be deployed to the local cluster ahead of the UI change.**

One thing changes under the UI's feet: **a Matched leg can become In transit again without being reversed**, when a member Unmatches it (from another tab or device). Its `match_id` disappears and nothing else on the row changes. Anything that assumed "In transit only changes by Accept or Reverse" must refetch the same way after Unmatch.

## Tag to pin

Pin **`v0.16.0`** once it's tagged: `make contract-update ref=v0.16.0`.

The spec planned the tag on backend ticket 01's merge, but it wasn't made, and tickets 02 and 03 are merged now. The contract on backend `main` from `8b3e477` (the merge of #83) on is the one `v0.16.0` will carry. Backend #84 (docs) doesn't touch it.

## Words to use

From the backend glossary:

- **Transfer leg**: one side of a Transfer, a Transaction on one Account against Account transfer, naming the other Account. _Avoid_ "side", "half", "mirror transaction".
- **In transit**: a leg with no Match that isn't reversed. It never stops a Month close. _Avoid_ "pending" (that's an Imported transaction's word), "unmatched", "open".
- **Match** (shared kernel): the confirmed link between the two legs. _Avoid_ "duplicate", "merge", "reconciliation".
- **Unmatch**: already the word for removing an Occurrence's Match, so the same verb works here. It isn't a glossary term of its own.

"Inseparable" is the spec's word, not a glossary term; on screen, say what it means ("this cash leg was recorded with the bank row").

## Rules the UI must reflect

### Match two legs

- **Any member** may Match (no admin check). The caller becomes the Match's `confirmed_by`.
- **Which legs:** two In transit legs (`counterpart_account_id` set, no `match_id`, not reversed, not a reversal) that **name each other's Account** and have **exactly opposite amounts** in one currency. Bank, credit card and cash legs all qualify, a manual cash leg included.
- **No date window and no month check.** Either leg may be in a closed month, or both. Don't limit Match to the open month the way Reverse is limited.
- **Finding the other leg:** there's no suggestions read. From a leg on Account A naming Account B, list B's In transit legs with `listAccountTransactions?in_transit=true` **without `booking_month`**, so legs from every month come back. Keep the ones whose `counterpart_account_id` is A and whose `amount` is the exact opposite. Those are the only legs the backend will accept; showing others only invites `NOT_A_MATCHING_LEG`.
- **Order doesn't matter.** Send the two IDs in any order. The stored Match is the same either way.
- **A retry is harmless.** Two legs already Matched to each other answer **200** with that Match and record nothing. A new Match answers **201** with a `Location`. Treat both as success.
- **Racing:** if two members Match one leg to different legs at once, only one wins. The backend retries the other, which then gets `LEG_NOT_IN_TRANSIT` naming that leg.

### Unmatch

- **Any member** may Unmatch. The leg's `match_id` is what to send.
- **What happens:** both legs go back to In transit. Nothing is reversed or booked, no balance changes, and the legs' Imported transactions stay Accepted (nothing returns to To review).
- **Allowed in closed months.** The month stays closed. A leg left In transit there doesn't reopen or block anything; it only adds to that month's In transit count.
- **Occurrence Matches are untouched.** A leg with a `scheduled_match` keeps it.
- **Refused for inseparable legs** (409 `/problems/match-inseparable`), where reversing one reverses the other:
  - one leg is the cash leg an Accept as Transfer recorded automatically (`created_by_transfer: true`), or
  - both legs are on cash Accounts (`CASH`).

  Reverse a leg instead, in its open month. The UI can predict this and offer Reverse instead of Unmatch:
  - from the cash leg, `created_by_transfer` is on the row;
  - from the bank leg, it's on the **other** leg, so read the Match (`getMatch` gives both legs' `transaction_id` and `account_id`) and look at the other leg, or check both Accounts' kinds for cash ↔ cash.

  Still handle the 409: the rule is the backend's.
- **404** for an unknown Match, another Household's, or one already removed (for example by a Reverse in another tab). Refetch the rows: the leg is probably In transit or reversed already.

### Where it might go

These are only pointers for the spec. Nothing here is decided for the UI.

- The **"In transit only"** filter on an Account's Transactions and the month page's **In transit count** already lead to the legs that need a Match.
- The row menu that offers **Reverse** could offer **Match…** on an In transit leg and **Unmatch** on a Matched one. Unlike Reverse, neither depends on the open month.
- Several messages say a leg "waits In transit until {{account}}'s side is Accepted" (`toReview.json`, `transactions.json`). Matching is now a second way out, so the spec may want to change that wording.
- After a Match or Unmatch, refetch both Accounts' Transactions and their months' In transit counts, as Reverse already does for a Transfer leg's counterpart.

## API changes since v0.15.0

### New operations

Both are under the `Transactions` tag, next to `getMatch`, and both take an `Idempotency-Key`.

- **`matchTransferLegs`**: `POST /households/{household_id}/matches`
  - body **`TransferLegsMatching`**: `{ "transaction_ids": [uuid, uuid] }`, exactly two (any other count gets 400);
  - **201** `Match` with `Location: /households/{household_id}/matches/{match_id}`, a new Match;
  - **200** `Match`, the two legs were already Matched to each other;
  - **422** `TransferProblem` (`/problems/invalid-transfer`), see below;
  - 400, 401, and `default`.
- **`unmatchTransferLegs`**: `DELETE /households/{household_id}/matches/{match_id}`
  - **204**, both legs are In transit;
  - **404**, as `getMatch`;
  - **409** `Problem` (`/problems/match-inseparable`, title "Match can't be removed");
  - 401, and `default`.

### Changed (additive)

- **`TransferProblem.transaction_id`** (uuid, optional): the leg a Match is refused for, with `NOT_A_TRANSFER_LEG` and `LEG_NOT_IN_TRANSIT`. When both legs fail for the same reason, it's the first one sent.
- **`TransferProblem.reason`** gains two values. `matchTransferLegs` checks in this order and answers the first that fails:

  | Order | `reason` | `transaction_id` | Means |
  |---|---|---|---|
  | 1 | `NOT_A_MATCHING_LEG` | — | the same ID sent twice |
  | 2 | `NOT_A_TRANSFER_LEG` | the leg | not one of the Household's Transactions, or not a Transfer leg (it has a Category, it's the Opening balance Transaction, or it's a reversal) |
  | 3 | (none) | — | the two are already Matched to each other: 200 |
  | 4 | `LEG_NOT_IN_TRANSIT` | the leg | Matched to another leg, or reversed |
  | 5 | `NOT_A_MATCHING_LEG` | — | the legs don't name each other's Account, or their amounts aren't exactly opposite in one currency |

  `NOT_A_MATCHING_LEG` keeps its earlier meaning for Accept with `match_transaction_id` too.
- **`getMatch`**: a Match removed by `unmatchTransferLegs` gets 404, as one removed by reversing a leg already did.

### New problem type

- **`/problems/match-inseparable`**, 409, a plain `Problem`: the Match can't be removed because reversing one leg reverses the other. Offer Reverse.

## Examples

Account IDs in braces. `{bank}` is a `BANK_ACCOUNT`, `{savings}` a `BANK_ACCOUNT`, `{wallet}` a `CASH` Account.

### Matching across a closed month end

March is closed on `{bank}`. Its leg of −500.00 on 31 March names `{savings}`, and `{savings}`'s leg of +500.00 on 2 April names `{bank}`. Both are In transit.

The member opens the March leg and picks "Match…". The UI lists `{savings}`'s In transit legs:

```http
GET /households/{h}/accounts/{savings}/transactions?in_transit=true
```

It keeps the +500.00 leg naming `{bank}` and sends:

```http
POST /households/{h}/matches
Idempotency-Key: 7c1e…

{ "transaction_ids": ["{march-leg}", "{april-leg}"] }
```

```http
201 Created
Location: /households/{h}/matches/{m}

{
  "match_id": "{m}",
  "kind": "ACCOUNT_TRANSFER",
  "legs": [
    { "transaction_id": "{march-leg}", "account_id": "{bank}" },
    { "transaction_id": "{april-leg}", "account_id": "{savings}" }
  ],
  "confirmed_by": "{user}",
  "confirmed_at": "2026-12-06T10:15:00Z"
}
```

March stays closed. Both rows now carry `match_id: "{m}"`, and March's In transit count drops by one.

The same request again (a double click, or a retry) answers `200 OK` with the same body.

### A refused Match

The member picks a leg that a Reverse in another tab already reversed:

```http
422 Unprocessable Content
Content-Type: application/problem+json

{
  "type": "/problems/invalid-transfer",
  "title": "Invalid Transfer",
  "status": 422,
  "reason": "LEG_NOT_IN_TRANSIT",
  "transaction_id": "{april-leg}"
}
```

Point at the leg named in `transaction_id` and refresh the list it came from.

### Fixing a wrong pairing

Two −500.00 transfers from `{bank}` to `{savings}` in one week, A and B, were Matched the wrong way round to `{savings}`'s +500.00 legs X and Y. The member Unmatches both:

```http
DELETE /households/{h}/matches/{m1}
→ 204 No Content
DELETE /households/{h}/matches/{m2}
→ 204 No Content
```

and Matches A–X and B–Y. Nothing was reversed, the statement rows stay Accepted, and it works with the week's month closed.

### An inseparable Match

An ATM withdrawal on `{bank}` was Accepted as a Transfer to `{wallet}`, which recorded the cash leg automatically (`created_by_transfer: true`):

```http
DELETE /households/{h}/matches/{m3}
→ 409 Conflict

{
  "type": "/problems/match-inseparable",
  "title": "Match can't be removed",
  "status": 409,
  "detail": "Reversing either leg reverses the other: one is a cash leg recorded by an Accept as Transfer, or both are on cash Accounts. Reverse a leg instead."
}
```

Offer Reverse on the bank leg instead. That reverses both legs and returns the row to To review, in the open month only.

## Not in this release

- **Per-leg Match suggestions.** Find the other leg with `in_transit=true` on its Account.
- **Matching legs that don't name each other's Account,** or whose amounts differ. A leg with the wrong counterpart is reversed and recorded again while its month is open.
- **Unmatching inseparable legs.** Reverse stays the fix.
- **Why a Match was removed.** The backend records it (`reversed` or `user`) but the API doesn't show it.
- **Transfers with loan or crypto wallet Accounts.**

## Comments
