# 08: An Account's Occurrences, from the Account

Status: ready-for-human
Waits on backend: no. `listOccurrences` is filtered in the UI.

## Question

An Account's Occurrences didn't show anywhere on the Account: To review lists only its Imported transactions, and the Occurrences tab had no Account filter. How does a member get from an Account to its Occurrences?

## Answer

Prototyped two options (branch `prototype/account-occurrences`, `?variant=A|B` on any Account tab):

- **A, chosen**: a line under the Account header linking to the Occurrences tab, filtered by a new Account select.
- **B, rejected**: an "Occurrences due" section in the Account's To review. It mixes two work lists, and the section can't act on the rows under it: an Occurrence Matches a booked Transaction, so its bank row must be Accepted first.

## What was built

- **Occurrences tab Account filter**: the `account` search param (shared with the Scheduled transactions tab), "All Accounts" or one. It keeps both sides of a Scheduled Transfer; Confirm all sends only the filtered suggestions; filtered and empty, "Nothing Overdue, Due or Upcoming on {account} until {date}."
- **Under the Account header**, on every Account tab: "Occurrences: 2 Overdue · 1 Due", linking to the filtered tab; destructive while any is Overdue; nothing while there are none. It shares the nav badge's read.
- **Account ⋯ menu**: **Occurrences**, after Scheduled transactions, opening the filtered tab.

## Acceptance criteria

- [x] Main's header shows "Occurrences: 2 Overdue · 1 Due" and opens the tab filtered by Main
- [x] Filtered by Savings, the tab lists only To Savings and offers no Confirm all
- [x] Savings' header has no count; its menu's Occurrences opens the tab filtered by Savings
