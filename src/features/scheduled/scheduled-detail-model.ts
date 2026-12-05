// The Scheduled transaction's page logic (spec, "The Scheduled transaction's
// page"), pure so it is unit-tested: the Occurrences range it reads, what the
// settled Occurrences in it allow, the requests its dialogs send, and where a
// refusal is shown.
import type { TFunction } from "i18next";

import { isProblem } from "../../api/problem";
import type { components } from "../../api/schema.gen";
import { absoluteForDisplay, signForDisplay } from "../../lib/money";
import { addMonths, monthOf, type Month } from "../../lib/month";
import { addDays, daysBetween } from "../../lib/recurrence";
import {
  creationOf,
  problemField,
  type ProblemField,
  type ScheduledFormValues,
} from "./scheduled-form-model";
import type { Occurrence, ScheduledTerm, ScheduledTransaction } from "./scheduled-query";

type Change = components["schemas"]["ScheduledTransactionChange"];
type Update = components["schemas"]["ScheduledTransactionUpdate"];
type AccountTransaction = components["schemas"]["AccountTransaction"];
type OccurrenceProblem = components["schemas"]["OccurrenceMatchProblem"];

/** How many months the page reads, and how far ‹ › move them. */
export const rangeMonths = 12;
export const rangeStep = 6;

/** The Occurrences range: 12 months from `from`, by default 6 months before today's. */
export function occurrenceRange(
  from: Month | undefined,
  today: string,
): { from: Month; fromDate: string; untilDate: string } {
  const first = from ?? addMonths(monthOf(today), -rangeStep);
  return {
    from: first,
    fromDate: `${first}-01`,
    untilDate: addDays(`${addMonths(first, rangeMonths)}-01`, -1),
  };
}

const isSettled = ({ state }: Pick<Occurrence, "state">) =>
  state === "MATCHED" || state === "SKIPPED";

/** The date of the latest Matched or Skipped Occurrence read, if any. */
export function latestSettled(occurrences: readonly Occurrence[]): string | undefined {
  return occurrences.filter(isSettled).at(-1)?.date;
}

/** The Scheduled transaction's start date: its first term's. */
export const startDateOf = (scheduled: Pick<ScheduledTransaction, "terms">) =>
  scheduled.terms[0]?.from_date ?? "";

const latest = (...dates: string[]) => dates.reduce((a, b) => (a > b ? a : b));

/**
 * The first date a change or an end can be on: the day after the latest
 * settled Occurrence, or the start date.
 */
export function earliestAfterSettled(
  scheduled: Pick<ScheduledTransaction, "terms">,
  settled: string | undefined,
): string {
  const start = startDateOf(scheduled);
  return settled === undefined ? start : latest(start, addDays(settled, 1));
}

/** Where From starts: the next Occurrence, or else the earliest it can be. */
export function defaultChangeFrom(
  scheduled: Pick<ScheduledTransaction, "terms" | "next_occurrence">,
  settled: string | undefined,
): string {
  const earliest = earliestAfterSettled(scheduled, settled);
  return scheduled.next_occurrence === undefined
    ? earliest
    : latest(earliest, scheduled.next_occurrence);
}

/** Where the End dialog's date starts: today, or else the earliest it can be. */
export function defaultEnd(
  scheduled: Pick<ScheduledTransaction, "terms">,
  settled: string | undefined,
  today: string,
): string {
  return latest(today, earliestAfterSettled(scheduled, settled));
}

/** The term in force on `date`: the latest that has started by then, or the first. */
export function termOn(terms: readonly ScheduledTerm[], date: string): ScheduledTerm | undefined {
  return terms.findLast((term) => term.from_date <= date) ?? terms[0];
}

/** The term after the one in force on `date`, if any. */
export function termAfter(
  terms: readonly ScheduledTerm[],
  date: string,
): ScheduledTerm | undefined {
  return terms.find((term) => term.from_date > date);
}

/**
 * The Change dialog's values: the term's fields as the create form holds
 * them, from `from`, with the name and window kept so the form's checks pass.
 */
export function changeValues(
  scheduled: Pick<ScheduledTransaction, "account_id" | "name" | "matching_window_days">,
  term: ScheduledTerm,
  from: string,
): ScheduledFormValues {
  const { recurrence } = term;
  const tolerance = term.tolerance.amount;
  return {
    accountId: scheduled.account_id,
    direction: signForDisplay(term.amount.amount) === 1 ? "IN" : "OUT",
    target: term.counterpart_account_id === undefined ? "CATEGORY" : "TRANSFER",
    categoryId: term.category_id ?? null,
    counterpartId: term.counterpart_account_id ?? "",
    amount: absoluteForDisplay(term.amount).amount,
    tolerance: signForDisplay(tolerance) === 0 ? null : tolerance,
    party: term.party ?? "",
    kind:
      recurrence.kind === "WEEKLY" || recurrence.kind === "MONTHLY" || recurrence.kind === "YEARLY"
        ? recurrence.kind
        : "ONCE",
    interval: String(recurrence.interval ?? 1),
    dayOfMonth:
      recurrence.kind === "MONTHLY" && recurrence.day_of_month !== undefined
        ? String(recurrence.day_of_month)
        : "",
    startDate: from,
    ends: "NEVER",
    endDate: "",
    occurrences: "",
    name: scheduled.name,
    matchingWindow: String(scheduled.matching_window_days),
  };
}

/** The request the Change dialog sends: a whole new term from its From. */
export function changeOf(values: ScheduledFormValues, currency: string): Change {
  const { start_date, category_id, counterpart_account_id, party, amount, tolerance, recurrence } =
    creationOf(values, currency);
  return {
    from_date: start_date,
    ...(category_id === undefined ? {} : { category_id }),
    ...(counterpart_account_id === undefined ? {} : { counterpart_account_id }),
    ...(party === undefined ? {} : { party }),
    amount,
    ...(tolerance === undefined ? {} : { tolerance }),
    recurrence,
  };
}

/** Whether two lists of terms are the same: a change that changed nothing. */
export function sameTerms(a: readonly ScheduledTerm[], b: readonly ScheduledTerm[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The Edit dialog's values; a blank end date removes the end. */
export interface EditValues {
  name: string;
  matchingWindow: string;
  endDate: string;
}

/** Only what the Edit dialog changed; a cleared end date is `null`. */
export function updateOf(
  scheduled: Pick<ScheduledTransaction, "name" | "matching_window_days" | "end_date">,
  values: EditValues,
): Update {
  const name = values.name.trim();
  const window = Number(values.matchingWindow);
  const end = values.endDate === "" ? undefined : values.endDate;
  return {
    ...(name === scheduled.name ? {} : { name }),
    ...(window === scheduled.matching_window_days ? {} : { matching_window_days: window }),
    ...(end === scheduled.end_date ? {} : { end_date: end ?? null }),
  };
}

/** A field a refusal of a change is shown under. */
export type ChangeProblemField = ProblemField | "startDate";

/**
 * Where a refused change is shown: a settled Occurrence, or a From before the
 * start, under From; the rest as on create.
 */
export function changeProblemField(
  error: unknown,
  facts: {
    currency: string;
    account: string;
    from: string;
    start: string;
    /** The start date as shown. */
    startText: string;
  },
  t: TFunction<"scheduled">,
): { field: ChangeProblemField; message: string } | undefined {
  if (isProblem(error) && error.type === "/problems/invalid-scheduled-transaction") {
    const reason = (error as { reason?: string }).reason;
    if (reason === "SETTLED_OCCURRENCE") {
      return { field: "startDate", message: t("detail.problems.settledFrom") };
    }
    if (reason === "INVALID_RECURRENCE" && facts.from < facts.start) {
      return {
        field: "startDate",
        message: t("detail.problems.beforeStart", { date: facts.startText }),
      };
    }
  }
  return problemField(error, facts, t);
}

/** A field a refusal of an edit or an end is shown under. */
export type UpdateProblemField = "name" | "endDate";

/** Where a refused edit or end is shown: a blank name under Name; an end under its date. */
export function updateProblemField(
  error: unknown,
  t: TFunction<"scheduled">,
): { field: UpdateProblemField; message: string } | undefined {
  if (!isProblem(error) || error.type !== "/problems/invalid-scheduled-transaction") {
    return undefined;
  }
  switch ((error as { reason?: string }).reason) {
    case "BLANK_NAME":
      return { field: "name", message: t("problems.BLANK_NAME") };
    case "END_BEFORE_START":
      return { field: "endDate", message: t("problems.END_BEFORE_START") };
    case "SETTLED_OCCURRENCE":
      return { field: "endDate", message: t("detail.problems.settledEnd") };
    default:
      return undefined;
  }
}

/** Whether a delete was refused because an Occurrence was ever Matched or Skipped. */
export const isSettledRefusal = (error: unknown) =>
  isProblem(error) && error.type === "/problems/scheduled-transaction-settled";

const occurrenceReasons = [
  "NOT_A_CANDIDATE",
  "NO_SUCH_OCCURRENCE",
  "OCCURRENCE_SETTLED",
  "TRANSACTION_ALREADY_MATCHED",
] as const;

/**
 * What a refused Match or Skip says (spec, "The Occurrences tab"): a reason
 * the UI knows in its words, a deleted Scheduled transaction as such, and
 * undefined for anything else.
 */
export function occurrenceProblemText(
  error: unknown,
  t: TFunction<"scheduled">,
): string | undefined {
  if (!isProblem(error)) {
    return undefined;
  }
  if (error.status === 404) {
    return t("occurrences.problems.NOT_FOUND");
  }
  if (error.type !== "/problems/invalid-occurrence-match") {
    return undefined;
  }
  const reason = (error as OccurrenceProblem).reason ?? "";
  return occurrenceReasons.find((known) => known === reason) === undefined
    ? (error.detail ?? error.title)
    : t(`occurrences.problems.${reason as (typeof occurrenceReasons)[number]}`);
}

/**
 * The Booking months to read for Transactions dated within the window of
 * `date`: those covering it, and the month after (bookings lag).
 */
export function windowMonths(date: string, window: number): Month[] {
  const first = monthOf(addDays(date, -window));
  const last = addMonths(monthOf(addDays(date, window)), 1);
  const months: Month[] = [];
  for (let month = first; month <= last; month = addMonths(month, 1)) {
    months.push(month);
  }
  return months;
}

/** Every Booking month the Matched Occurrences' Transactions can be in. */
export function matchedMonths(occurrences: readonly Occurrence[], window: number): Month[] {
  const months = new Set<Month>();
  for (const occurrence of occurrences) {
    if (occurrence.state === "MATCHED") {
      windowMonths(occurrence.date, window).forEach((month) => months.add(month));
    }
  }
  return [...months].sort();
}

/** Whether a Transaction's Transaction date is within the window of `date`. */
export const inWindow = (transaction: AccountTransaction, date: string, window: number) =>
  daysBetween(transaction.transaction_date, date) <= window;

/**
 * Whether a Transaction looks like it fits the Occurrence, for ordering only
 * (the server decides): not reversed, the same sign, the amount within the
 * tolerance, and the same Category or, for a Transfer, a leg with its
 * Counterpart Account.
 */
export function looksLikeFit(
  transaction: AccountTransaction,
  occurrence: Pick<Occurrence, "expected_amount" | "tolerance" | "counterpart_account_id">,
  categoryId: string | undefined,
): boolean {
  if (
    transaction.reversed_by_transaction_id !== undefined ||
    transaction.reversal_of_transaction_id !== undefined ||
    transaction.scheduled_match !== undefined
  ) {
    return false;
  }
  const amount = Number(transaction.amount.amount);
  const expected = Number(occurrence.expected_amount.amount);
  if (Math.sign(amount) !== Math.sign(expected)) {
    return false;
  }
  // Cents as whole numbers, so a tolerance's edge isn't lost to floating point.
  const cents = (value: number) => Math.round(value * 10_000);
  if (Math.abs(cents(amount) - cents(expected)) > cents(Number(occurrence.tolerance.amount))) {
    return false;
  }
  return occurrence.counterpart_account_id === undefined
    ? transaction.category_id === categoryId
    : transaction.counterpart_account_id === occurrence.counterpart_account_id;
}

/**
 * The Transactions to pick from: within the window of the Occurrence by
 * Transaction date, those that look like they fit first, then by date.
 */
export function pickCandidates(
  transactions: readonly AccountTransaction[],
  occurrence: Pick<Occurrence, "date" | "expected_amount" | "tolerance" | "counterpart_account_id">,
  window: number,
  categoryId: string | undefined,
): { transaction: AccountTransaction; fits: boolean }[] {
  const seen = new Set<string>();
  return transactions
    .filter((transaction) => {
      if (seen.has(transaction.transaction_id)) {
        return false;
      }
      seen.add(transaction.transaction_id);
      return inWindow(transaction, occurrence.date, window);
    })
    .map((transaction) => ({
      transaction,
      fits: looksLikeFit(transaction, occurrence, categoryId),
    }))
    .sort(
      (a, b) =>
        Number(b.fits) - Number(a.fits) ||
        a.transaction.transaction_date.localeCompare(b.transaction.transaction_date),
    );
}
