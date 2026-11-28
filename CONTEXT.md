# Wallet Accountant UI

Terms that exist only in the user interface. Every other term comes from the backend's domain language: start at `../wallet-accountant/CONTEXT-MAP.md`.

## Language

**To review**:
The list of an Account's Imported transactions that are pending or Suspected duplicates: everything a User still has to Accept, Keep or Discard. It is a screen label, not a state; the rows in it keep their domain states.
_Avoid_: Inbox, queue, unreviewed, pending list

**Other party**:
The screen label for the backend's **Party**: who was on the other side of a Transaction or an Imported transaction, whichever way the money moved. Code names say `party`. "Payee" names only the bank's CSV column, next to Payer and Merchant.
_Avoid_: Payee (for the Party), counterparty (too close to Counterpart Account)
