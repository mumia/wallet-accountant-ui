// Transfers between a Household's Accounts (cash-accounts-and-transfers spec,
// "Transfer legs in Transactions"): how a leg and a Transfer choice are named.
import type { TFunction } from "i18next";

import type { components } from "../api/schema.gen";
import { isCash } from "./account-query";
import type { AmountSign } from "./categories";
import { areOpposite, type Money } from "./money";
import { monthOf, type Month } from "./month";

type AccountKind = components["schemas"]["AccountKind"];

const transferKinds: ReadonlySet<AccountKind> = new Set(["CASH", "BANK_ACCOUNT", "CREDIT_CARD"]);

/**
 * Whether an Account of this kind can be either side of a Transfer: cash,
 * bank and credit card Accounts can; loans and crypto wallets can't yet
 * (statement-transfers spec, "Which Accounts take part in Transfers"), and
 * neither can a kind this build doesn't know.
 */
export function takesPartInTransfers(account: { kind: AccountKind }) {
  return transferKinds.has(account.kind);
}

/**
 * Whether a Transfer on `date` (an ISO date) can book a leg on this Account.
 * A cash Account holds no money before its start date, so the Ledger refuses
 * a leg booked earlier (422 `invalid-transfer`, `BEFORE_START_DATE`). A
 * statement Account's leg is In transit, booked by its own import, so any
 * date fits it.
 */
export function canTakeLegOn(account: { kind: AccountKind; start_date: string }, date: string) {
  return !isCash(account) || account.start_date <= date;
}

/** A Transfer leg, recognised by its Counterpart Account. */
export function isTransferLeg(transaction: { counterpart_account_id?: string | undefined }) {
  return transaction.counterpart_account_id !== undefined;
}

/**
 * A leg In transit: not Matched to the other leg yet, and not reversed, as the
 * backend's `in_transit` filter counts it.
 */
export function isInTransit(transaction: {
  counterpart_account_id?: string | undefined;
  match_id?: string | undefined;
  reversal_of_transaction_id?: string | undefined;
  reversed_by_transaction_id?: string | undefined;
}) {
  return (
    isTransferLeg(transaction) &&
    transaction.match_id === undefined &&
    transaction.reversal_of_transaction_id === undefined &&
    transaction.reversed_by_transaction_id === undefined
  );
}

/**
 * A leg Matched to the other leg of its Transfer (standalone-match spec,
 * "Matched legs in Transactions"). Reversing a leg removes its Match, so a
 * reversal pair never is.
 */
export function isMatched(transaction: {
  counterpart_account_id?: string | undefined;
  match_id?: string | undefined;
  reversal_of_transaction_id?: string | undefined;
  reversed_by_transaction_id?: string | undefined;
}) {
  return (
    isTransferLeg(transaction) &&
    transaction.match_id !== undefined &&
    transaction.reversal_of_transaction_id === undefined &&
    transaction.reversed_by_transaction_id === undefined
  );
}

/**
 * Which way a Transfer goes, by the sign of the amount on this Account: money
 * out goes "to" the Counterpart, money in comes "from" it. No sign yet names
 * neither.
 */
export function transferWay(sign: AmountSign | undefined): "to" | "from" | "either" {
  switch (sign) {
    case "out":
      return "to";
    case "in":
      return "from";
    default:
      return "either";
  }
}

/** "Transfer to Bank", "Transfer from Bank", or "Transfer · Bank" with no sign. */
export function transferLabel(t: TFunction, sign: AmountSign | undefined, account: string): string {
  return t(`transfer.${transferWay(sign)}`, { account });
}

/**
 * What reversing a Transaction does to the other leg of its Transfer
 * (cash-accounts-and-transfers spec, "Reversing legs"), as the reverse dialog
 * warns of it:
 *
 * - `bankLeg`: a statement Account's leg with a cash Counterpart; its row goes
 *   back to To review, and the cash leg is reversed too or left In transit;
 * - `statementLeg`: a statement Account's leg with a statement Counterpart
 *   (statement-transfers spec, "Reversing a statement leg"); its row goes
 *   back to To review, and the other leg stays Accepted, In transit;
 * - `cashLeg`: a cash leg Matched to a statement Account's, which stays;
 * - `both`: either leg of a cash ↔ cash Transfer, both reversed;
 * - `none`: not a Matched leg (In transit or no leg at all), or the
 *   Counterpart isn't known yet.
 */
export type ReverseWarning =
  { kind: "none" } | { kind: "bankLeg" | "statementLeg" | "cashLeg" | "both"; counterpart: string };

export function reverseWarning(
  leg: { counterpart_account_id?: string | undefined; match_id?: string | undefined },
  account: { kind: AccountKind },
  counterpart: { kind: AccountKind; name: string } | undefined,
): ReverseWarning {
  if (!isTransferLeg(leg) || leg.match_id === undefined || counterpart === undefined) {
    return { kind: "none" };
  }
  if (!isCash(account)) {
    return {
      kind: isCash(counterpart) ? "bankLeg" : "statementLeg",
      counterpart: counterpart.name,
    };
  }
  return { kind: isCash(counterpart) ? "both" : "cashLeg", counterpart: counterpart.name };
}

/**
 * Why a Matched leg can't be Unmatched (standalone-match spec, "Unmatch"),
 * when its `match_inseparable` says so: reversing either leg reverses the
 * other, so Reverse is the fix.
 *
 * - `recordedWithBankRow`: this is the cash leg an Accept as Transfer
 *   recorded with its bank row;
 * - `cashLegs`: both legs are on cash Accounts;
 * - `reversingReverses`: otherwise, the bank leg of such a cash leg.
 *
 * Undefined when Unmatch is allowed. The Counterpart unknown yet isn't taken
 * for cash.
 */
export type UnmatchBlock = "recordedWithBankRow" | "cashLegs" | "reversingReverses";

export function unmatchBlock(
  leg: { match_inseparable?: boolean | undefined; created_by_transfer?: boolean | undefined },
  account: { kind: AccountKind } | undefined,
  counterpart: { kind: AccountKind } | undefined,
): UnmatchBlock | undefined {
  if (leg.match_inseparable !== true) {
    return undefined;
  }
  if (leg.created_by_transfer === true) {
    return "recordedWithBankRow";
  }
  return account !== undefined &&
    isCash(account) &&
    counterpart !== undefined &&
    isCash(counterpart)
    ? "cashLegs"
    : "reversingReverses";
}

/**
 * The month a pending row on another statement Account waits for before it
 * can be Accepted together with this one (statement-transfers spec, "Accept
 * both"): its Booking month, when that is after its Account's Open month;
 * undefined when it can be paired now. A pending row is never booked in a
 * closed month: uploads ignore rows there, and a month can't close with
 * pending rows.
 */
export function waitsForMonth(
  row: { booking_date: string },
  account: { open_month: string },
): Month | undefined {
  const month = monthOf(row.booking_date);
  return month > account.open_month ? month : undefined;
}

const dayMs = 24 * 60 * 60 * 1000;

/** Days between two ISO dates, either way round. */
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / dayMs;

/**
 * The legs a Match dialog offers for `leg`, a leg on `accountId`
 * (standalone-match spec, "The Match… dialog"): of its Counterpart's legs,
 * those In transit that name `accountId` with exactly the opposite amount in
 * the same currency, the only ones the backend Matches. Closest Booking date
 * to the leg's first; on a tie, the earlier first.
 */
export function matchCandidates<
  T extends {
    booking_date: string;
    amount: Money;
    counterpart_account_id?: string | undefined;
    match_id?: string | undefined;
    reversal_of_transaction_id?: string | undefined;
    reversed_by_transaction_id?: string | undefined;
  },
>(leg: { booking_date: string; amount: Money }, accountId: string, counterpartLegs: readonly T[]) {
  return counterpartLegs
    .filter(
      (other) =>
        isInTransit(other) &&
        other.counterpart_account_id === accountId &&
        areOpposite(other.amount, leg.amount),
    )
    .map((other) => ({ other, apart: daysApart(other.booking_date, leg.booking_date) }))
    .sort(
      (a, b) =>
        a.apart - b.apart ||
        (a.other.booking_date < b.other.booking_date
          ? -1
          : a.other.booking_date > b.other.booking_date
            ? 1
            : 0),
    )
    .map(({ other }) => other);
}
