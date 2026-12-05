# 04: The Scheduled transaction's page

Status: ready-for-agent
Blocked by: 03
Waits on backend: no. v0.15.0 is tagged.

## What to build

`src/routes/households/$householdId/scheduled/$scheduledTransactionId.tsx`, from `getScheduledTransaction` and `listScheduledTransactionOccurrences`. The list's rows and the create page now lead here.

- **Header**: name (Ended badge), Account, now and the next later term in words, then "Ends {date}" / "No end" · "Matching window ±N days" · "Occurrences up to {date} are settled".
- **Terms**, by `from_date`, with tolerance and Party.
- **Occurrences**: 12 months from 6 months before today, ‹ › by 6 months (search param `from`, `YYYY-MM`). Each row: date, expected amount, state badge; Matched → "Matched to {date} · {description}" and Unmatch; Skipped → Unskip; otherwise the suggestion with Confirm, Pick a Transaction… and Skip (build these actions here as shared pieces; ticket 05 reuses them, or build them in 05 first if it lands earlier).
- **Change from a date…** dialog: From (`min` the day after the latest settled date, or the start date), the create form's term fields filled with the term in force at From and refilled when From changes, the preview line. "Nothing changed." on a no-op.
- **Edit name, window and end…** dialog (`PATCH` with only what changed; blank end sends `null`).
- **End…** dialog (default today, or after the settled date; "It stays listed, with its history.").
- **Delete…** confirmation; on 409, "can't be deleted" with **End it instead**. Disabled with the explanation while the Occurrences read show a Match or Skip.
- Errors: `SETTLED_OCCURRENCE` → From or Ends; a change's `INVALID_RECURRENCE` → From when before the start, else Repeats. 404 → "This Scheduled transaction was deleted." with a link to the list.
- Idempotency-Key on change, update and delete.

## Acceptance criteria

- [ ] Rent shows two terms after "Change from a date…" from the fixture's change month with a new amount; earlier Occurrences keep the old amount
- [ ] A change from a settled date is refused under From; the From picker greys out settled dates
- [ ] Ending Phone sets "Ends {date}" and it shows Ended once the date passes (pinned clock)
- [ ] Deleting a Matched one offers End it instead; deleting Gym (never settled) returns to the list without it
- [ ] Unmatch and Unskip return an Occurrence to its date-derived state
- [ ] axe passes on the page and each dialog (including the delete refusal)
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 8–12; "The Scheduled transaction's page (ticket 04)".

## Comments
