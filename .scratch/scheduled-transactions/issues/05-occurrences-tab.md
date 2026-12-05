# 05: The Occurrences tab

Status: ready-for-agent
Blocked by: 03
Waits on backend: no. v0.15.0 is tagged.

## What to build

The **Occurrences** tab of the Scheduled page, from `listOccurrences`. The page now opens on it.

- **Toolbar**: the period select (search param `until`: Next 30 days, Next 3 months, Next 12 months, from one list), **Confirm all (n)**, **Add a Scheduled transaction**.
- **Sections** Overdue, Due, "Upcoming, until {date}", with counts, empty ones hidden.
- **Rows**: date, name (link to its page) with state badge, Account ("Main → Savings" for a Transfer), expected amount (± tolerance when non-zero), and the suggestion line ("Suggested: 2 Mar · −850.00 · TRF LISBON LETTINGS MAR · Lisbon Lettings · Housing").
- **Confirm** and **Skip**, each with a toast offering **Undo** (Unmatch / Unskip). No confirmation dialogs.
- **Pick a Transaction…**: the Account's Transactions within ± the window by Transaction date (read the Booking months covering it and the month after), the likely fits first with a **Fits** badge; a refusal shows in the dialog.
- **Confirm all (n)**: exactly the suggestions on screen, up to 100, in one `confirmOccurrenceMatches`; then re-read; failed items keep their message on their row until the next Confirm all; toast "n Matched." / "n Matched; m didn't go through."; a 5xx toasts an error and re-reads.
- **`occurrence` search param** (`{id}:{date}`): scroll to and highlight the row, or say it's Matched or Skipped with a link to its page.
- **Empty** states.
- **Nav badge** on Scheduled: the `OVERDUE` count (default `until`), refreshed with the Notifications poll and after writes; none at zero.
- **Invalidation** after any Occurrence write: both Occurrence lists, the Scheduled transaction, the Forecast, the Account's Transactions, the nav count.

## Acceptance criteria

- [ ] With the clock pinned, the fixtures give Overdue (Salary, Rent with a suggestion), Due (Gym with a suggestion) and Upcoming sections in date order
- [ ] Confirm on Rent removes it; Undo brings it back with its suggestion
- [ ] Confirm all with one suggestion made stale (mock: its Transaction Matched elsewhere) Matches the rest and leaves the stale one with "This Transaction was just Matched to another Occurrence."
- [ ] Pick a Transaction refuses a Transaction outside the tolerance with the mock's `NOT_A_CANDIDATE` message in the dialog
- [ ] Next 3 months shows Car insurance; the choice survives a reload
- [ ] The nav badge shows the Overdue count and drops after a Match
- [ ] `?occurrence=` highlights its row
- [ ] axe passes on the tab (three sections, a suggestion, a failure message) and the Pick dialog
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 13–18; "The Occurrences tab (ticket 05)".

## Comments
