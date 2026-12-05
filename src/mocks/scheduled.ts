// The mock API's Scheduled transaction rules (the backend's internal/planning:
// domain/recurrence.go, schedule.go, scheduled_transaction.go, matching.go,
// forecast.go, and app/scheduled.go, matching.go, forecast.go): terms changed
// from a date on, Occurrences worked out when read against "today" (the UTC
// date), suggested Matches, Match, Skip and the Forecast. Pure functions over
// the mock state; `today` is always a parameter, so tests can pin it.
import type { components, Decimal } from "../api/schema.gen";
import type { MockState, StoredTransaction } from "./db";
import { exactUnits } from "./budgets";
import { currencyPlaces, fromUnits, toUnits } from "./statement-files";

type Account = components["schemas"]["Account"];
type Category = components["schemas"]["Category"];
type Money = components["schemas"]["Money"];
type Recurrence = components["schemas"]["Recurrence"];
type ScheduledTransaction = components["schemas"]["ScheduledTransaction"];
type ScheduledTerm = components["schemas"]["ScheduledTerm"];
type ScheduledTransactionCreation = components["schemas"]["ScheduledTransactionCreation"];
type ScheduledTransactionChange = components["schemas"]["ScheduledTransactionChange"];
type ScheduledTransactionUpdate = components["schemas"]["ScheduledTransactionUpdate"];
type Occurrence = components["schemas"]["Occurrence"];
type OccurrenceMatchItem = components["schemas"]["OccurrenceMatchItem"];
type OccurrenceMatchResult = components["schemas"]["OccurrenceMatchResult"];
type ScheduledMatch = components["schemas"]["ScheduledMatch"];
type Forecast = components["schemas"]["Forecast"];
type ForecastPoint = components["schemas"]["ForecastPoint"];
type Transaction = components["schemas"]["Transaction"];

export type ScheduledReason = NonNullable<
  components["schemas"]["ScheduledTransactionProblem"]["reason"]
>;
export type MatchReason = NonNullable<components["schemas"]["OccurrenceMatchProblem"]["reason"]>;
type RecurrenceKind = "ONCE" | "WEEKLY" | "MONTHLY" | "YEARLY";

/** A term as recorded: amounts in the Account currency's places, the recurrence filled in. */
export interface StoredTerm {
  from_date: string;
  amount: Decimal;
  tolerance: Decimal;
  category_id?: string;
  counterpart_account_id?: string;
  party?: string;
  recurrence: { kind: RecurrenceKind; interval?: number; day_of_month?: number };
}

/** What is stored for one settled Occurrence. */
export interface Settlement {
  date: string;
  kind: "MATCHED" | "SKIPPED";
  transaction_id?: string;
}

/**
 * A live Scheduled transaction as the mock keeps it; a deleted one is gone.
 * `ever_settled` stays true once any Occurrence was Matched or Skipped, even
 * if that was undone.
 */
export interface ScheduledRecord {
  scheduled_transaction_id: string;
  name: string;
  account_id: string;
  /** The Account's currency, which every amount is in. */
  currency: string;
  matching_window_days: number;
  end_date?: string;
  /** By `from_date`, at most one from each date. */
  terms: StoredTerm[];
  /** By date. */
  settlements: Settlement[];
  ever_settled: boolean;
}

/** Why a command or read is refused; the handlers turn it into the backend's answer. */
export type Refusal =
  | { problem: "invalid-scheduled-transaction"; reason: ScheduledReason }
  | { problem: "invalid-occurrence-match"; reason: MatchReason }
  | {
      problem:
        | "invalid-account"
        | "invalid-category"
        | "internal-category"
        | "not-found"
        | "scheduled-transaction-settled";
    }
  | { problem: "bad-request"; detail: string };

export const isRefusal = (value: unknown): value is Refusal =>
  typeof value === "object" && value !== null && "problem" in value;

const refusedScheduled = (reason: ScheduledReason): Refusal => ({
  problem: "invalid-scheduled-transaction",
  reason,
});
const refusedMatch = (reason: MatchReason): Refusal => ({
  problem: "invalid-occurrence-match",
  reason,
});
const notFound: Refusal = { problem: "not-found" };

// ---- Dates: ISO "YYYY-MM-DD" text, which compares as text ----

const dayMs = 24 * 60 * 60 * 1000;
const parseDate = (date: string) =>
  Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
const isoOf = (time: number) => new Date(time).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, "0");
const dateOf = (year: number, month: number, day: number) =>
  `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;

/** The UTC date of `now`: the backend's "today". */
export const todayUtc = (now: Date = new Date()) => now.toISOString().slice(0, 10);

export const addDays = (date: string, days: number) => isoOf(parseDate(date) + days * dayMs);

/** Go's `AddDate(0, months, 0)`: a day past the month's end spills into the next. */
export const addMonths = (date: string, months: number) =>
  isoOf(
    Date.UTC(
      Number(date.slice(0, 4)),
      Number(date.slice(5, 7)) - 1 + months,
      Number(date.slice(8, 10)),
    ),
  );

const daysBetween = (a: string, b: string) =>
  Math.abs(Math.round((parseDate(a) - parseDate(b)) / dayMs));

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Day `day` of the month counted from year 0, or that month's last day when it is shorter. */
function dayIn(monthIndex: number, day: number): string {
  const year = Math.floor(monthIndex / 12);
  const month = (monthIndex % 12) + 1;
  return dateOf(year, month, Math.min(day, daysIn(year, month)));
}

/** A date written YYYY-MM-DD that exists. */
export const isDate = (text: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) && isoOf(parseDate(text)) === text;

// ---- Recurrences (domain/recurrence.go) ----

/**
 * The recurrence as recorded from its anchor: `0` or absent is "not given",
 * an interval of 1 and a MONTHLY day of the anchor's by default; undefined
 * for one that is invalid (Recurrence.Normalised).
 */
export function normalisedRecurrence(
  recurrence: Recurrence,
  anchor: string,
): StoredTerm["recurrence"] | undefined {
  const interval = recurrence.interval ?? 0;
  let day = recurrence.day_of_month ?? 0;
  switch (recurrence.kind) {
    case "ONCE":
    case "YEARLY":
      return interval === 0 && day === 0 ? { kind: recurrence.kind } : undefined;
    case "WEEKLY":
      if (day !== 0) {
        return undefined;
      }
      break;
    case "MONTHLY":
      if (day === 0) {
        day = Number(anchor.slice(8, 10));
      }
      if (day < 1 || day > 31) {
        return undefined;
      }
      break;
    default:
      return undefined;
  }
  const every = interval === 0 ? 1 : interval;
  if (every < 1 || every > 99) {
    return undefined;
  }
  return recurrence.kind === "WEEKLY"
    ? { kind: "WEEKLY", interval: every }
    : { kind: "MONTHLY", interval: every, day_of_month: day };
}

/**
 * The dates a recorded recurrence produces from its anchor, in order; all but
 * ONCE go on for ever, so the caller stops (Recurrence.Dates).
 */
export function* recurrenceDates(
  recurrence: StoredTerm["recurrence"],
  anchor: string,
): Generator<string> {
  const year = Number(anchor.slice(0, 4));
  const month = Number(anchor.slice(5, 7));
  const day = Number(anchor.slice(8, 10));
  const interval = recurrence.interval ?? 1;
  switch (recurrence.kind) {
    case "ONCE":
      yield anchor;
      return;
    case "WEEKLY":
      for (let date = anchor; ; date = addDays(date, 7 * interval)) {
        yield date;
      }
    case "MONTHLY": {
      const dayOfMonth = recurrence.day_of_month ?? day;
      let index = year * 12 + month - 1;
      if (dayIn(index, dayOfMonth) < anchor) {
        index += 1;
      }
      for (; ; index += interval) {
        yield dayIn(index, dayOfMonth);
      }
    }
    case "YEARLY":
      for (let y = year; ; y += 1) {
        yield dateOf(y, month, Math.min(day, daysIn(y, month)));
      }
  }
}

// ---- Schedules (domain/schedule.go) ----

export interface ScheduledOccurrence {
  date: string;
  term: StoredTerm;
}

/**
 * Every Occurrence of the terms from `from` on, in order: each term's dates
 * up to, not including, the next term's `from_date`, none after `end`.
 */
function* occurrencesFrom(
  terms: readonly StoredTerm[],
  end: string | undefined,
  from: string,
): Generator<ScheduledOccurrence> {
  for (const [i, term] of terms.entries()) {
    const next = terms[i + 1];
    if (next !== undefined && next.from_date <= from) {
      continue;
    }
    for (const date of recurrenceDates(term.recurrence, term.from_date)) {
      if (next !== undefined && date >= next.from_date) {
        break;
      }
      if (end !== undefined && date > end) {
        return;
      }
      if (date >= from) {
        yield { date, term };
      }
    }
  }
}

/** Every Occurrence dated from `from` to `to`, both included. */
export function occurrencesBetween(
  record: Pick<ScheduledRecord, "terms" | "end_date">,
  from: string,
  to: string,
): ScheduledOccurrence[] {
  const out: ScheduledOccurrence[] = [];
  for (const occurrence of occurrencesFrom(record.terms, record.end_date, from)) {
    if (occurrence.date > to) {
      break;
    }
    out.push(occurrence);
  }
  return out;
}

const startOf = (record: { terms: readonly StoredTerm[] }) => record.terms[0]?.from_date ?? "";

/** The first Occurrence on or after `date`, whatever its state. */
export function nextFrom(
  record: Pick<ScheduledRecord, "terms" | "end_date">,
  date: string,
): string | undefined {
  for (const occurrence of occurrencesFrom(record.terms, record.end_date, date)) {
    return occurrence.date;
  }
  return undefined;
}

/** The date of the `count`-th Occurrence from the start, ignoring any end (Schedule.EndAfter). */
export function endAfter(terms: readonly StoredTerm[], count: number): string {
  let last = "";
  let n = 0;
  for (const occurrence of occurrencesFrom(terms, undefined, startOf({ terms }))) {
    last = occurrence.date;
    n += 1;
    if (n >= count) {
      break;
    }
  }
  return last;
}

const sameRecurrence = (a: StoredTerm["recurrence"], b: StoredTerm["recurrence"]) =>
  a.kind === b.kind && a.interval === b.interval && a.day_of_month === b.day_of_month;

/** Whether both terms expect the same; their dates aren't compared. */
const sameDefinition = (a: StoredTerm, b: StoredTerm) =>
  a.amount === b.amount &&
  a.tolerance === b.tolerance &&
  a.category_id === b.category_id &&
  a.counterpart_account_id === b.counterpart_account_id &&
  a.party === b.party &&
  sameRecurrence(a.recurrence, b.recurrence);

/** Whether both expect the same from `from` on: the first few dates settle it. */
function sameFrom(a: readonly StoredTerm[], b: readonly StoredTerm[], from: string): boolean {
  const enough = 3;
  const collect = (terms: readonly StoredTerm[]) => {
    const out: ScheduledOccurrence[] = [];
    for (const occurrence of occurrencesFrom(terms, undefined, from)) {
      out.push(occurrence);
      if (out.length >= enough) {
        break;
      }
    }
    return out;
  };
  const left = collect(a);
  const right = collect(b);
  return (
    left.length === right.length &&
    left.every((x, i) => {
      const y = right[i];
      return y === undefined ? false : x.date === y.date && sameDefinition(x.term, y.term);
    })
  );
}

/**
 * The terms with `term` from its date on, replacing every term from that
 * date; undefined when it changes nothing (Schedule.With).
 */
export function withTerm(terms: readonly StoredTerm[], term: StoredTerm): StoredTerm[] | undefined {
  let i = terms.findIndex(({ from_date }) => from_date >= term.from_date);
  if (i === -1) {
    i = terms.length;
  }
  const next = [...terms.slice(0, i), term];
  const last = terms.length - 1;
  if (
    (i === terms.length || (i === last && terms[i]?.from_date === term.from_date)) &&
    sameFrom(terms, next, term.from_date)
  ) {
    return undefined;
  }
  return next;
}

// ---- States ----

/** An unsettled Occurrence's state on `today` (DateState). */
export function dateState(date: string, today: string, window: number): Occurrence["state"] {
  if (date > today) {
    return "UPCOMING";
  }
  return date >= addDays(today, -window) ? "DUE" : "OVERDUE";
}

const settlementOf = (record: ScheduledRecord, date: string) =>
  record.settlements.find((settlement) => settlement.date === date);

export function stateOf(record: ScheduledRecord, date: string, today: string): Occurrence["state"] {
  const settled = settlementOf(record, date);
  if (settled !== undefined) {
    return settled.kind;
  }
  return dateState(date, today, record.matching_window_days);
}

const latestSettled = (record: ScheduledRecord) =>
  record.settlements.reduce<string | undefined>(
    (latest, { date }) => (latest === undefined || date > latest ? date : latest),
    undefined,
  );

// ---- Reading the mock state ----

export const scheduledOf = (state: MockState, householdId: string): ScheduledRecord[] =>
  state.scheduled?.[householdId] ?? [];

const withScheduled = (
  state: MockState,
  householdId: string,
  list: ScheduledRecord[],
): MockState => ({ ...state, scheduled: { ...state.scheduled, [householdId]: list } });

const replaced = (state: MockState, householdId: string, record: ScheduledRecord) =>
  withScheduled(
    state,
    householdId,
    scheduledOf(state, householdId).map((candidate) =>
      candidate.scheduled_transaction_id === record.scheduled_transaction_id ? record : candidate,
    ),
  );

export const scheduledById = (state: MockState, householdId: string, id: string) =>
  scheduledOf(state, householdId).find(
    ({ scheduled_transaction_id }) => scheduled_transaction_id === id,
  );

const accountsOf = (state: MockState, householdId: string): Account[] =>
  state.accounts[householdId] ?? [];

const money = (units: bigint, currency: string): Money => ({
  amount: fromUnits(units, currencyPlaces(currency)) as Decimal,
  currency,
});

const unitsOf = (amount: string, currency: string) => toUnits(amount, currencyPlaces(currency));

// ---- Shown as the API gives them ----

function termOut(term: StoredTerm, currency: string): ScheduledTerm {
  return {
    from_date: term.from_date,
    ...(term.category_id === undefined ? {} : { category_id: term.category_id }),
    ...(term.counterpart_account_id === undefined
      ? {}
      : { counterpart_account_id: term.counterpart_account_id }),
    ...(term.party === undefined ? {} : { party: term.party }),
    amount: { amount: term.amount, currency },
    tolerance: { amount: term.tolerance, currency },
    recurrence: term.recurrence,
  };
}

/** The Scheduled transaction as the API gives it, with its next Occurrence on or after `today`. */
export function scheduledOut(record: ScheduledRecord, today: string): ScheduledTransaction {
  const next = nextFrom(record, today);
  return {
    scheduled_transaction_id: record.scheduled_transaction_id,
    name: record.name,
    account_id: record.account_id,
    matching_window_days: record.matching_window_days,
    ...(record.end_date === undefined ? {} : { end_date: record.end_date }),
    terms: record.terms.map((term) => termOut(term, record.currency)),
    ...(next === undefined ? {} : { next_occurrence: next }),
  };
}

/** A booked Transaction's Posting, with its Account. */
interface Candidate {
  accountId: string;
  transaction: StoredTransaction;
}

/** The whole Transaction, as a suggestion shows it. */
const transactionOut = ({ accountId, transaction }: Candidate): Transaction => ({
  ...transaction,
  account_id: accountId,
});

function occurrenceOut(
  record: ScheduledRecord,
  occurrence: ScheduledOccurrence,
  today: string,
  suggestion?: Candidate,
): Occurrence {
  const settled = settlementOf(record, occurrence.date);
  const { term } = occurrence;
  return {
    scheduled_transaction_id: record.scheduled_transaction_id,
    name: record.name,
    account_id: record.account_id,
    ...(term.counterpart_account_id === undefined
      ? {}
      : { counterpart_account_id: term.counterpart_account_id }),
    date: occurrence.date,
    expected_amount: { amount: term.amount, currency: record.currency },
    tolerance: { amount: term.tolerance, currency: record.currency },
    state: stateOf(record, occurrence.date, today),
    ...(settled?.transaction_id === undefined ? {} : { transaction_id: settled.transaction_id }),
    ...(suggestion === undefined ? {} : { suggestion: transactionOut(suggestion) }),
  };
}

// ---- Matching (domain/matching.go, app/matching.go) ----

/** The widest matching window: how far after today suggestions look. */
const maxWindow = 31;

const occurrenceKey = (id: string, date: string) => `${id}|${date}`;

const isBooked = (transaction: StoredTransaction) =>
  transaction.reversed_by_transaction_id === undefined &&
  transaction.reversal_of_transaction_id === undefined;

/**
 * How far the Posting is from the Occurrence, in days and in money, when it
 * is a candidate for it (Expected.distance); undefined when it isn't.
 * Whether it is Matched elsewhere is the caller's to know.
 */
function distance(
  record: ScheduledRecord,
  occurrence: ScheduledOccurrence,
  { accountId, transaction }: Candidate,
): { days: number; off: bigint } | undefined {
  const { term } = occurrence;
  const amount = unitsOf(term.amount, record.currency);
  let expected: bigint;
  if (term.counterpart_account_id !== undefined) {
    const counterpart = term.counterpart_account_id;
    if (accountId === record.account_id && transaction.counterpart_account_id === counterpart) {
      expected = amount;
    } else if (
      accountId === counterpart &&
      transaction.counterpart_account_id === record.account_id
    ) {
      expected = -amount;
    } else {
      return undefined;
    }
  } else {
    if (accountId !== record.account_id) {
      return undefined;
    }
    const sameCategory = transaction.category_id === term.category_id;
    const sameParty = term.party?.toLowerCase() === (transaction.party ?? "").trim().toLowerCase();
    if (!sameCategory && !sameParty) {
      return undefined;
    }
    expected = amount;
  }
  const actual = unitsOf(transaction.amount.amount, record.currency);
  const days = daysBetween(transaction.transaction_date, occurrence.date);
  const off = actual > expected ? actual - expected : expected - actual;
  const sign = (n: bigint) => (n > 0n ? 1 : n < 0n ? -1 : 0);
  if (
    days > record.matching_window_days ||
    sign(actual) !== sign(expected) ||
    off > unitsOf(term.tolerance, record.currency)
  ) {
    return undefined;
  }
  return { days, off };
}

/** The Accounts a candidate for the term can be on. */
const accountsFor = (record: ScheduledRecord, term: StoredTerm) =>
  term.counterpart_account_id === undefined
    ? [record.account_id]
    : [record.account_id, term.counterpart_account_id];

/** The Transaction each Transaction ID is Matched to an Occurrence of, by Transaction ID. */
function matchedTransactions(list: readonly ScheduledRecord[]) {
  const matched = new Map<string, { record: ScheduledRecord; date: string }>();
  for (const record of list) {
    for (const { date, transaction_id } of record.settlements) {
      if (transaction_id !== undefined) {
        matched.set(transaction_id, { record, date });
      }
    }
  }
  return matched;
}

/**
 * The suggested Match of every unsettled Occurrence of the Household, by
 * `occurrenceKey`: every one dated from its start up to today + 31 days
 * competes; every pair of an Occurrence and a booked Posting not Matched yet
 * is ranked by date distance, then amount distance, then IDs, and pairs are
 * taken greedily, no Transaction twice (suggestionsFor, Suggest).
 */
export function suggestions(
  state: MockState,
  householdId: string,
  today: string,
): Map<string, Candidate> {
  const list = scheduledOf(state, householdId);
  const horizon = addDays(today, maxWindow);
  const matched = matchedTransactions(list);
  const candidates: Candidate[] = accountsOf(state, householdId).flatMap(({ account_id }) =>
    (state.transactions[account_id] ?? [])
      .filter((transaction) => isBooked(transaction) && !matched.has(transaction.transaction_id))
      .map((transaction) => ({ accountId: account_id, transaction })),
  );
  interface Pair {
    key: string;
    id: string;
    date: string;
    candidate: Candidate;
    days: number;
    off: bigint;
  }
  const pairs: Pair[] = [];
  for (const record of list) {
    for (const occurrence of occurrencesBetween(record, startOf(record), horizon)) {
      if (settlementOf(record, occurrence.date) !== undefined) {
        continue;
      }
      for (const candidate of candidates) {
        const found = distance(record, occurrence, candidate);
        if (found !== undefined) {
          pairs.push({
            key: occurrenceKey(record.scheduled_transaction_id, occurrence.date),
            id: record.scheduled_transaction_id,
            date: occurrence.date,
            candidate,
            ...found,
          });
        }
      }
    }
  }
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  pairs.sort(
    (a, b) =>
      a.days - b.days ||
      (a.off < b.off ? -1 : a.off > b.off ? 1 : 0) ||
      compare(a.candidate.transaction.transaction_id, b.candidate.transaction.transaction_id) ||
      compare(a.id, b.id) ||
      compare(a.date, b.date),
  );
  const out = new Map<string, Candidate>();
  const used = new Set<string>();
  for (const pair of pairs) {
    const transactionId = pair.candidate.transaction.transaction_id;
    if (!out.has(pair.key) && !used.has(transactionId)) {
      out.set(pair.key, pair.candidate);
      used.add(transactionId);
    }
  }
  return out;
}

const defaultUpcomingDays = 30;

/**
 * `listOccurrences`: every OVERDUE and DUE Occurrence, and the UPCOMING ones
 * up to `until` (today + 30 days when absent; not before today, at most 12
 * months ahead), with their suggestions, by date, then name, then ID.
 */
export function listOccurrences(
  state: MockState,
  householdId: string,
  until: string | undefined,
  today: string,
): Occurrence[] | Refusal {
  const last = until ?? addDays(today, defaultUpcomingDays);
  if (last < today || last > addMonths(today, 12)) {
    return {
      problem: "bad-request",
      detail: "until can't be before today, nor more than 12 months ahead.",
    };
  }
  const suggested = suggestions(state, householdId, today);
  const out: Occurrence[] = [];
  for (const record of scheduledOf(state, householdId)) {
    for (const occurrence of occurrencesBetween(record, startOf(record), last)) {
      const view = occurrenceOut(
        record,
        occurrence,
        today,
        suggested.get(occurrenceKey(record.scheduled_transaction_id, occurrence.date)),
      );
      if (view.state !== "MATCHED" && view.state !== "SKIPPED") {
        out.push(view);
      }
    }
  }
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return out.sort(
    (a, b) =>
      compare(a.date, b.date) ||
      compare(a.name.toLowerCase(), b.name.toLowerCase()) ||
      compare(a.scheduled_transaction_id, b.scheduled_transaction_id),
  );
}

/**
 * `listScheduledTransactionOccurrences`: every Occurrence of one Scheduled
 * transaction from `from` to `until`, in every state, at most 24 months apart.
 */
export function scheduledOccurrences(
  state: MockState,
  householdId: string,
  id: string,
  from: string,
  until: string,
  today: string,
): Occurrence[] | Refusal {
  if (until < from || until > addMonths(from, 24)) {
    return {
      problem: "bad-request",
      detail: "until can't be before from, nor more than 24 months after it.",
    };
  }
  const record = scheduledById(state, householdId, id);
  if (record === undefined) {
    return notFound;
  }
  const suggested = suggestions(state, householdId, today);
  return occurrencesBetween(record, from, until).map((occurrence) =>
    occurrenceOut(record, occurrence, today, suggested.get(occurrenceKey(id, occurrence.date))),
  );
}

// ---- Scheduled transaction commands (domain/scheduled_transaction.go, app/scheduled.go) ----

/** A term as a request gives it: a creation's start date or a change's `from_date`. */
type TermInput = Pick<
  ScheduledTransactionChange,
  "category_id" | "counterpart_account_id" | "party" | "amount" | "tolerance" | "recurrence"
> & { from_date: string };

interface TermFacts {
  category?: Category;
  counterpart?: Account;
}

/**
 * Reads the term's Category, which must be one of the Household's Income or
 * Expense Categories, or its Counterpart Account, which must be one of its
 * Accounts (UNKNOWN_ACCOUNT). Given both, neither is read (app term()).
 */
function readTerm(
  state: MockState,
  householdId: string,
  input: TermInput,
  account: Account,
): TermFacts | Refusal {
  if (input.category_id !== undefined && input.counterpart_account_id !== undefined) {
    return {};
  }
  if (input.counterpart_account_id !== undefined) {
    if (input.counterpart_account_id === account.account_id) {
      return { counterpart: account };
    }
    const counterpart = accountsOf(state, householdId).find(
      ({ account_id }) => account_id === input.counterpart_account_id,
    );
    return counterpart === undefined ? refusedScheduled("UNKNOWN_ACCOUNT") : { counterpart };
  }
  if (input.category_id === undefined) {
    return {};
  }
  const category = (state.categories[householdId] ?? []).find(
    ({ category_id }) => category_id === input.category_id,
  );
  if (category === undefined) {
    return { problem: "invalid-category" };
  }
  return category.kind === "INTERNAL" ? { problem: "internal-category" } : { category };
}

const isZero = (amount: string) => !/[1-9]/.test(amount);
const inCurrency = (value: Money, currency: string) =>
  value.currency === currency && exactUnits(value.amount, currencyPlaces(currency)) !== undefined;
const canTransfer = (account: Account) =>
  account.kind !== "LOAN" && account.kind !== "CRYPTO_WALLET";

/** Checks a term on the Account and returns it as recorded (checkTerm). */
function checkTerm(input: TermInput, account: Account, facts: TermFacts): StoredTerm | Refusal {
  const currency = account.currency;
  const given = (id: string | undefined) => id !== undefined;
  if (!given(input.category_id) && !given(input.counterpart_account_id)) {
    return refusedScheduled("NO_CATEGORY_OR_TRANSFER");
  }
  if (given(input.category_id) && given(input.counterpart_account_id)) {
    return refusedScheduled("CATEGORY_AND_TRANSFER");
  }
  if (isZero(input.amount.amount)) {
    return refusedScheduled("ZERO_AMOUNT");
  }
  if (!inCurrency(input.amount, currency)) {
    return refusedScheduled("INVALID_AMOUNT");
  }
  let tolerance = 0n;
  if (input.tolerance !== undefined) {
    const negative = input.tolerance.amount.startsWith("-") && !isZero(input.tolerance.amount);
    if (negative || !inCurrency(input.tolerance, currency)) {
      return refusedScheduled("INVALID_TOLERANCE");
    }
    tolerance = unitsOf(input.tolerance.amount, currency);
  }
  const amount = unitsOf(input.amount.amount, currency);
  const party = input.party?.trim() ?? "";
  const term: StoredTerm = {
    from_date: input.from_date,
    amount: money(amount, currency).amount,
    tolerance: money(tolerance, currency).amount,
    ...(party === "" ? {} : { party }),
    recurrence: { kind: "ONCE" },
  };
  const { counterpart, category } = facts;
  if (counterpart !== undefined) {
    if (counterpart.account_id === account.account_id) {
      return refusedScheduled("SAME_ACCOUNT");
    }
    if (counterpart.currency !== currency) {
      return refusedScheduled("CURRENCY_MISMATCH");
    }
    if (!canTransfer(account) || !canTransfer(counterpart)) {
      return refusedScheduled("ACCOUNT_KIND_NOT_SUPPORTED");
    }
    term.counterpart_account_id = counterpart.account_id;
  } else if (category !== undefined) {
    // ADR-0004. A Scheduled Transfer has no direction check.
    if ((category.kind === "INCOME") !== amount > 0n) {
      return refusedScheduled("DIRECTION_MISMATCH");
    }
    term.category_id = category.category_id;
  }
  const recurrence = normalisedRecurrence(input.recurrence, input.from_date);
  if (recurrence === undefined) {
    return refusedScheduled("INVALID_RECURRENCE");
  }
  term.recurrence = recurrence;
  return term;
}

/** The window given, or the fallback; one out of 0–31 days is a 400. */
function windowOf(given: number | undefined, fallback: number): number | Refusal {
  if (given === undefined) {
    return fallback;
  }
  return given < 0 || given > maxWindow
    ? { problem: "bad-request", detail: "matching_window_days must be between 0 and 31." }
    : given;
}

/** An end date: not before the start date, and after the latest settled Occurrence. */
function checkEnd(record: ScheduledRecord, end: string): Refusal | undefined {
  if (end < startOf(record)) {
    return refusedScheduled("END_BEFORE_START");
  }
  const latest = latestSettled(record);
  return latest !== undefined && end <= latest ? refusedScheduled("SETTLED_OCCURRENCE") : undefined;
}

const accountOf = (state: MockState, householdId: string, accountId: string) =>
  accountsOf(state, householdId).find(({ account_id }) => account_id === accountId);

/** `createScheduledTransaction`, with the backend's checks in its order. */
export function createScheduled(
  state: MockState,
  householdId: string,
  body: ScheduledTransactionCreation,
  id: string,
): { state: MockState; record: ScheduledRecord } | Refusal {
  const account = accountOf(state, householdId, body.account_id);
  if (account === undefined) {
    return { problem: "invalid-account" };
  }
  const input: TermInput = { ...body, from_date: body.start_date };
  const facts = readTerm(state, householdId, input, account);
  if (isRefusal(facts)) {
    return facts;
  }
  const name = body.name.trim();
  if (name === "") {
    return refusedScheduled("BLANK_NAME");
  }
  const term = checkTerm(input, account, facts);
  if (isRefusal(term)) {
    return term;
  }
  const window = windowOf(body.matching_window_days, 5);
  if (isRefusal(window)) {
    return window;
  }
  const record: ScheduledRecord = {
    scheduled_transaction_id: id,
    name,
    account_id: account.account_id,
    currency: account.currency,
    matching_window_days: window,
    terms: [term],
    settlements: [],
    ever_settled: false,
  };
  if (body.end_date !== undefined && body.occurrences !== undefined) {
    return refusedScheduled("END_AND_COUNT");
  }
  if (body.end_date !== undefined) {
    const refused = checkEnd(record, body.end_date);
    if (refused !== undefined) {
      return refused;
    }
    record.end_date = body.end_date;
  } else if (body.occurrences !== undefined) {
    if (body.occurrences < 1 || body.occurrences > 999) {
      return { problem: "bad-request", detail: "occurrences must be between 1 and 999." };
    }
    record.end_date = endAfter(record.terms, body.occurrences);
  }
  return {
    state: withScheduled(state, householdId, [...scheduledOf(state, householdId), record]),
    record,
  };
}

/**
 * `changeScheduledTransaction`: a whole new term from `from_date`, replacing
 * every term from that date on; the same term again records nothing.
 */
export function changeScheduled(
  state: MockState,
  householdId: string,
  id: string,
  body: ScheduledTransactionChange,
): { state: MockState; record: ScheduledRecord } | Refusal {
  const record = scheduledById(state, householdId, id);
  const account =
    record === undefined ? undefined : accountOf(state, householdId, record.account_id);
  if (record === undefined || account === undefined) {
    return notFound;
  }
  const facts = readTerm(state, householdId, body, account);
  if (isRefusal(facts)) {
    return facts;
  }
  const term = checkTerm(body, account, facts);
  if (isRefusal(term)) {
    return term;
  }
  if (term.from_date < startOf(record)) {
    return refusedScheduled("INVALID_RECURRENCE");
  }
  const latest = latestSettled(record);
  if (latest !== undefined && term.from_date <= latest) {
    return refusedScheduled("SETTLED_OCCURRENCE");
  }
  const terms = withTerm(record.terms, term);
  if (terms === undefined) {
    return { state, record };
  }
  const changed = { ...record, terms };
  return { state: replaced(state, householdId, changed), record: changed };
}

/**
 * `updateScheduledTransaction`: the name, the window and the end, each when
 * given; `end_date: null` removes the end.
 */
export function updateScheduled(
  state: MockState,
  householdId: string,
  id: string,
  body: ScheduledTransactionUpdate,
): { state: MockState; record: ScheduledRecord } | Refusal {
  const record = scheduledById(state, householdId, id);
  if (record === undefined) {
    return notFound;
  }
  const changed = { ...record };
  if (body.name !== undefined) {
    changed.name = body.name.trim();
    if (changed.name === "") {
      return refusedScheduled("BLANK_NAME");
    }
  }
  const window = windowOf(body.matching_window_days, record.matching_window_days);
  if (isRefusal(window)) {
    return window;
  }
  changed.matching_window_days = window;
  if (body.end_date === null) {
    delete changed.end_date;
  } else if (body.end_date !== undefined) {
    const refused = checkEnd(record, body.end_date);
    if (refused !== undefined) {
      return refused;
    }
    changed.end_date = body.end_date;
  }
  return { state: replaced(state, householdId, changed), record: changed };
}

/** `deleteScheduledTransaction`: refused once any Occurrence was ever Matched or Skipped. */
export function deleteScheduled(
  state: MockState,
  householdId: string,
  id: string,
): MockState | Refusal {
  const record = scheduledById(state, householdId, id);
  if (record === undefined) {
    return notFound;
  }
  if (record.ever_settled) {
    return { problem: "scheduled-transaction-settled" };
  }
  return withScheduled(
    state,
    householdId,
    scheduledOf(state, householdId).filter((candidate) => candidate !== record),
  );
}

/**
 * `listScheduledTransactions`: by name ignoring case, then ID; with
 * `accountId`, those on it or with it as the latest term's Counterpart
 * Account. The cursor is the offset.
 */
export function listScheduled(
  state: MockState,
  householdId: string,
  accountId: string | undefined,
  start: number,
  limit: number,
  today: string,
): { items: ScheduledTransaction[]; next_cursor?: string } {
  const listed = scheduledOf(state, householdId)
    .filter(
      (record) =>
        accountId === undefined ||
        record.account_id === accountId ||
        record.terms.at(-1)?.counterpart_account_id === accountId,
    )
    .sort((a, b) => {
      const x = a.name.toLowerCase();
      const y = b.name.toLowerCase();
      return x < y
        ? -1
        : x > y
          ? 1
          : a.scheduled_transaction_id < b.scheduled_transaction_id
            ? -1
            : 1;
    });
  const items = listed.slice(start, start + limit).map((record) => scheduledOut(record, today));
  return start + limit < listed.length ? { items, next_cursor: String(start + limit) } : { items };
}

// ---- Occurrence commands ----

/** The Occurrence the Scheduled transaction produces on `date`. */
const occurrenceOn = (record: ScheduledRecord, date: string) =>
  occurrencesBetween(record, date, date)[0];

const settled = (record: ScheduledRecord, settlement: Settlement): ScheduledRecord => ({
  ...record,
  settlements: [
    ...record.settlements.filter(({ date }) => date !== settlement.date),
    settlement,
  ].sort((a, b) => (a.date < b.date ? -1 : 1)),
  ever_settled: true,
});

const unsettled = (record: ScheduledRecord, date: string): ScheduledRecord => ({
  ...record,
  settlements: record.settlements.filter((settlement) => settlement.date !== date),
});

/** The Occurrence after a command: its state, no suggestion. */
const occurrenceAfter = (record: ScheduledRecord, occurrence: ScheduledOccurrence, today: string) =>
  occurrenceOut(record, occurrence, today);

/**
 * `matchOccurrence`: the Occurrence exists and is unsettled (the same
 * Transaction again records nothing), the Transaction isn't Matched
 * elsewhere, and it is a candidate: booked on one of the Accounts within the
 * window, not reversed nor a reversal, and accepted by the term.
 */
export function matchOccurrence(
  state: MockState,
  householdId: string,
  id: string,
  date: string,
  transactionId: string,
  today: string,
): { state: MockState; occurrence: Occurrence } | Refusal {
  const record = scheduledById(state, householdId, id);
  if (record === undefined) {
    return notFound;
  }
  const occurrence = occurrenceOn(record, date);
  if (occurrence === undefined) {
    return refusedMatch("NO_SUCH_OCCURRENCE");
  }
  const settlement = settlementOf(record, date);
  if (settlement !== undefined) {
    return settlement.kind === "MATCHED" && settlement.transaction_id === transactionId
      ? { state, occurrence: occurrenceAfter(record, occurrence, today) }
      : refusedMatch("OCCURRENCE_SETTLED");
  }
  const elsewhere = matchedTransactions(scheduledOf(state, householdId)).get(transactionId);
  if (elsewhere !== undefined) {
    return refusedMatch("TRANSACTION_ALREADY_MATCHED");
  }
  const window = record.matching_window_days;
  const rows: Candidate[] = accountsFor(record, occurrence.term).flatMap((accountId) =>
    (state.transactions[accountId] ?? [])
      .filter(
        (transaction) =>
          transaction.transaction_id === transactionId &&
          isBooked(transaction) &&
          daysBetween(transaction.transaction_date, date) <= window,
      )
      .map((transaction) => ({ accountId, transaction })),
  );
  if (!rows.some((row) => distance(record, occurrence, row) !== undefined)) {
    return refusedMatch("NOT_A_CANDIDATE");
  }
  const matched = settled(record, { date, kind: "MATCHED", transaction_id: transactionId });
  return {
    state: replaced(state, householdId, matched),
    occurrence: occurrenceAfter(matched, occurrence, today),
  };
}

/** `unmatchOccurrence`: back to its date-derived state; nothing when it isn't Matched. */
export function unmatchOccurrence(
  state: MockState,
  householdId: string,
  id: string,
  date: string,
): MockState | Refusal {
  const record = scheduledById(state, householdId, id);
  if (record === undefined) {
    return notFound;
  }
  if (occurrenceOn(record, date) === undefined) {
    return refusedMatch("NO_SUCH_OCCURRENCE");
  }
  return settlementOf(record, date)?.kind === "MATCHED"
    ? replaced(state, householdId, unsettled(record, date))
    : state;
}

/** `skipOccurrence`: Skipping again records nothing; a Matched one is refused. */
export function skipOccurrence(
  state: MockState,
  householdId: string,
  id: string,
  date: string,
  today: string,
): { state: MockState; occurrence: Occurrence } | Refusal {
  const record = scheduledById(state, householdId, id);
  if (record === undefined) {
    return notFound;
  }
  const occurrence = occurrenceOn(record, date);
  if (occurrence === undefined) {
    return refusedMatch("NO_SUCH_OCCURRENCE");
  }
  const settlement = settlementOf(record, date);
  if (settlement?.kind === "SKIPPED") {
    return { state, occurrence: occurrenceAfter(record, occurrence, today) };
  }
  if (settlement !== undefined) {
    return refusedMatch("OCCURRENCE_SETTLED");
  }
  const skipped = settled(record, { date, kind: "SKIPPED" });
  return {
    state: replaced(state, householdId, skipped),
    occurrence: occurrenceAfter(skipped, occurrence, today),
  };
}

/** `unskipOccurrence`: nothing when it isn't Skipped. */
export function unskipOccurrence(
  state: MockState,
  householdId: string,
  id: string,
  date: string,
): MockState | Refusal {
  const record = scheduledById(state, householdId, id);
  if (record === undefined) {
    return notFound;
  }
  if (occurrenceOn(record, date) === undefined) {
    return refusedMatch("NO_SUCH_OCCURRENCE");
  }
  return settlementOf(record, date)?.kind === "SKIPPED"
    ? replaced(state, householdId, unsettled(record, date))
    : state;
}

/**
 * `confirmOccurrenceMatches`: each Match confirmed on its own, in order, so
 * one stale suggestion doesn't block the rest; its outcome is MATCHED,
 * NOT_FOUND for a Scheduled transaction that isn't there, or the reason a
 * single Match gives.
 */
export function confirmMatches(
  state: MockState,
  householdId: string,
  items: readonly OccurrenceMatchItem[],
  today: string,
): { state: MockState; items: OccurrenceMatchResult[] } {
  let next = state;
  const out = items.map((item): OccurrenceMatchResult => {
    const result = matchOccurrence(
      next,
      householdId,
      item.scheduled_transaction_id,
      item.date,
      item.transaction_id,
      today,
    );
    if (!isRefusal(result)) {
      next = result.state;
      return { ...item, outcome: "MATCHED" };
    }
    return {
      ...item,
      outcome: result.problem === "invalid-occurrence-match" ? result.reason : "NOT_FOUND",
    };
  });
  return { state: next, items: out };
}

/**
 * Unmatches each Occurrence Matched to one of the reversed Transactions, as
 * the backend's planning.occurrence-unmatch handler does a moment after a
 * reversal.
 */
export function unmatchedOnReversal(
  state: MockState,
  householdId: string,
  reversed: readonly string[],
): MockState {
  const list = scheduledOf(state, householdId);
  const changed = list.map((record) => {
    const kept = record.settlements.filter(
      ({ transaction_id }) => transaction_id === undefined || !reversed.includes(transaction_id),
    );
    return kept.length === record.settlements.length ? record : { ...record, settlements: kept };
  });
  return changed.some((record, i) => record !== list[i])
    ? withScheduled(state, householdId, changed)
    : state;
}

/** The Occurrence each Transaction is Matched to, as its Match badge shows it. */
export function scheduledMatchOf(
  state: MockState,
  householdId: string,
  transactionId: string,
): ScheduledMatch | undefined {
  for (const record of scheduledOf(state, householdId)) {
    const settlement = record.settlements.find(
      ({ transaction_id }) => transaction_id === transactionId,
    );
    if (settlement !== undefined) {
      return {
        scheduled_transaction_id: record.scheduled_transaction_id,
        name: record.name,
        occurrence_date: settlement.date,
      };
    }
  }
  return undefined;
}

/** The Transaction with its Match badge, when it is Matched to an Occurrence. */
export function withScheduledMatch<T extends { transaction_id: string }>(
  state: MockState,
  householdId: string,
  transaction: T,
): T & { scheduled_match?: ScheduledMatch } {
  const match = scheduledMatchOf(state, householdId, transaction.transaction_id);
  return match === undefined ? transaction : { ...transaction, scheduled_match: match };
}

// ---- The Forecast (domain/forecast.go, app/forecast.go) ----

/**
 * `getForecast`: each Account's balance at the end of every day from today to
 * the same day 12 months later, from its booked balance, moved by every
 * Occurrence that is neither settled nor suggested a Match at its expected
 * amount on its date (DUE and OVERDUE ones today; a Scheduled Transfer the
 * opposite on its Counterpart Account); the total over the Base-currency
 * Accounts with a balance; and the pending rows the Forecast leaves out.
 */
export function forecast(
  state: MockState,
  householdId: string,
  base: string,
  today: string,
): Forecast {
  const until = addMonths(today, 12);
  const days = daysBetween(until, today) + 1;
  const accounts = accountsOf(state, householdId);
  const moves = new Map<string, bigint[]>();
  for (const account of accounts) {
    if (account.balance !== undefined) {
      moves.set(account.account_id, new Array<bigint>(days).fill(0n));
    }
  }
  const move = (accountId: string, day: number, units: bigint) => {
    const list = moves.get(accountId);
    if (list !== undefined) {
      list[day] = (list[day] ?? 0n) + units;
    }
  };
  const suggested = suggestions(state, householdId, today);
  for (const record of scheduledOf(state, householdId)) {
    for (const occurrence of occurrencesBetween(record, startOf(record), until)) {
      if (
        settlementOf(record, occurrence.date) !== undefined ||
        suggested.has(occurrenceKey(record.scheduled_transaction_id, occurrence.date))
      ) {
        continue;
      }
      const day = occurrence.date > today ? daysBetween(occurrence.date, today) : 0;
      const units = unitsOf(occurrence.term.amount, record.currency);
      move(record.account_id, day, units);
      if (occurrence.term.counterpart_account_id !== undefined) {
        move(occurrence.term.counterpart_account_id, day, -units);
      }
    }
  }
  const dateAt = (day: number) => addDays(today, day);
  const withLowest = (points: ForecastPoint[], lowest: bigint[]) => {
    let at = 0;
    lowest.forEach((units, i) => {
      if (units < (lowest[at] ?? 0n)) {
        at = i;
      }
    });
    return points[at];
  };
  const totalUnits = new Array<bigint>(days).fill(0n);
  const notConverted: string[] = [];
  const out = accounts.map((account) => {
    const rows = (state.importedRows?.[account.account_id] ?? []).filter(
      ({ state: rowState }) => rowState === "PENDING",
    );
    const places = currencyPlaces(account.currency);
    const moneyIn = rows
      .map(({ amount }) => toUnits(amount.amount, places))
      .filter((units) => units > 0n)
      .reduce((sum, units) => sum + units, 0n);
    const moneyOut = rows
      .map(({ amount }) => toUnits(amount.amount, places))
      .filter((units) => units < 0n)
      .reduce((sum, units) => sum - units, 0n);
    const pending = {
      count: rows.length,
      money_in: money(moneyIn, account.currency),
      money_out: money(moneyOut, account.currency),
    };
    const accountMoves = moves.get(account.account_id);
    if (account.currency !== base) {
      notConverted.push(account.account_id);
    }
    if (account.balance === undefined || accountMoves === undefined) {
      return { account_id: account.account_id, currency: account.currency, series: [], pending };
    }
    let balance = toUnits(account.balance.amount, places);
    const balances = accountMoves.map((units) => (balance += units));
    if (account.currency === base) {
      balances.forEach((units, day) => {
        totalUnits[day] = (totalUnits[day] ?? 0n) + units;
      });
    }
    const series = balances.map((units, day) => ({
      date: dateAt(day),
      balance: money(units, account.currency),
    }));
    const lowest = withLowest(series, balances);
    return {
      account_id: account.account_id,
      currency: account.currency,
      balance: account.balance,
      series,
      ...(lowest === undefined ? {} : { lowest }),
      pending,
    };
  });
  const totalSeries = totalUnits.map((units, day) => ({
    date: dateAt(day),
    balance: money(units, base),
  }));
  return {
    from: today,
    until,
    currency: base,
    total: {
      series: totalSeries,
      lowest: withLowest(totalSeries, totalUnits) ?? { date: today, balance: money(0n, base) },
    },
    accounts: out,
    not_converted: notConverted,
  };
}
