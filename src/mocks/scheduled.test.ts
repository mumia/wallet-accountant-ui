// @vitest-environment node
// The hand-off's examples (.scratch/scheduled-transactions/issues/01-backend-hand-off.md),
// today being 2027-03-10 and the Base currency EUR.
import { describe, expect, it } from "vitest";

import type { components, Decimal } from "../api/schema.gen";
import type { ImportedRow, MockState, StoredTransaction } from "./db";
import {
  changeScheduled,
  confirmMatches,
  createScheduled,
  deleteScheduled,
  endAfter,
  forecast,
  isRefusal,
  listOccurrences,
  listScheduled,
  matchOccurrence,
  normalisedRecurrence,
  recurrenceDates,
  scheduledById,
  scheduledMatchOf,
  scheduledOccurrences,
  scheduledOut,
  skipOccurrence,
  unmatchedOnReversal,
  unmatchOccurrence,
  unskipOccurrence,
  updateScheduled,
  type Refusal,
  type ScheduledRecord,
} from "./scheduled";

type Account = components["schemas"]["Account"];
type Category = components["schemas"]["Category"];
type ScheduledTransactionCreation = components["schemas"]["ScheduledTransactionCreation"];
type ScheduledTransactionChange = components["schemas"]["ScheduledTransactionChange"];

const today = "2027-03-10";
const h = "0190f5f2-7c00-7000-8000-000000000001";
const current = "0190f5f2-7c00-7000-8000-0000000c0001";
const savings = "0190f5f2-7c00-7000-8000-0000000c0002";
const usdCard = "0190f5f2-7c00-7000-8000-0000000c0003";
const newBank = "0190f5f2-7c00-7000-8000-0000000c0004";
const loan = "0190f5f2-7c00-7000-8000-0000000c0005";
const housing = "0190f5f2-7c00-7000-8000-0000000ca001";
const salaryCategory = "0190f5f2-7c00-7000-8000-0000000ca002";
const phoneCategory = "0190f5f2-7c00-7000-8000-0000000ca003";
const internal = "0190f5f2-7c00-7000-8000-0000000ca004";
const bankRow = "0190f5f2-7c00-7000-8000-0000000cb001";

const eur = (amount: string) => ({ amount: amount as Decimal, currency: "EUR" });

const account = (
  account_id: string,
  name: string,
  extra: Partial<Account> & Pick<Account, "kind" | "currency">,
): Account => ({
  account_id,
  name,
  start_date: "2026-01-01",
  awaiting_first_statement_import: false,
  open_month: "2027-03",
  pending: 0,
  suspected_duplicates: 0,
  ...extra,
});

const categories: Category[] = [
  { category_id: housing, name: "Housing", kind: "EXPENSE" },
  { category_id: salaryCategory, name: "Salary", kind: "INCOME" },
  { category_id: phoneCategory, name: "Phone", kind: "EXPENSE" },
  { category_id: internal, name: "Account transfer", kind: "INTERNAL" },
];

const transaction = (
  transaction_id: string,
  date: string,
  amount: string,
  extra: Partial<StoredTransaction> = {},
): StoredTransaction => ({
  transaction_id,
  booking_date: date,
  transaction_date: date,
  description: "TRF LISBON LETTINGS MAR",
  amount: eur(amount),
  category_id: housing,
  category_name: "Housing",
  party: "Lisbon Lettings",
  ...extra,
});

const pendingRow = (n: number, amount: string): ImportedRow => ({
  imported_transaction_id: `0190f5f2-7c00-7000-8000-0000000cc00${String(n)}`,
  statement_import_id: "0190f5f2-7c00-7000-8000-0000000cd001",
  state: "PENDING",
  line: n,
  booking_date: "2027-03-09",
  transaction_date: "2027-03-09",
  amount: eur(amount),
  description: `Card ${String(n)}`,
});

/** The Household of the examples, with the bank row of 2 March booked. */
function household(): MockState {
  return {
    realms: [
      {
        id: "r",
        name: "Realm",
        isOperator: true,
        households: [{ household_id: h, name: "Home", base_currency: "EUR" }],
      },
    ],
    accounts: {
      [h]: [
        account(current, "Current", {
          kind: "BANK_ACCOUNT",
          currency: "EUR",
          balance: eur("1240.00"),
        }),
        account(savings, "Savings", {
          kind: "BANK_ACCOUNT",
          currency: "EUR",
          balance: eur("8000.00"),
        }),
        account(usdCard, "Revolut USD", {
          kind: "CREDIT_CARD",
          currency: "USD",
          balance: { amount: "-310.25", currency: "USD" },
        }),
        account(newBank, "New bank", {
          kind: "BANK_ACCOUNT",
          currency: "EUR",
          awaiting_first_statement_import: true,
        }),
      ],
    },
    connections: {},
    categories: { [h]: categories },
    transactions: { [current]: [transaction(bankRow, "2027-03-02", "-850.00")] },
    importedRows: {
      [current]: [pendingRow(1, "-100.00"), pendingRow(2, "-100.00"), pendingRow(3, "-12.40")],
      [newBank]: [pendingRow(4, "500.00")],
    },
  };
}

const rentBody: ScheduledTransactionCreation = {
  name: "Rent",
  account_id: current,
  category_id: housing,
  party: "Lisbon Lettings",
  amount: eur("-850.00"),
  tolerance: eur("5.00"),
  recurrence: { kind: "MONTHLY" },
  start_date: "2026-01-01",
};

const rentChange: ScheduledTransactionChange = {
  from_date: "2027-07-01",
  category_id: housing,
  party: "Lisbon Lettings",
  amount: eur("-900.00"),
  tolerance: eur("5.00"),
  recurrence: { kind: "MONTHLY" },
};

/** Changes to Rent's body; a key given as undefined is left out. */
type Overrides = {
  [K in keyof ScheduledTransactionCreation]?: ScheduledTransactionCreation[K] | undefined;
};

/** Rent's body with the overrides. */
const bodyWith = (overrides: Overrides): ScheduledTransactionCreation =>
  Object.fromEntries(
    Object.entries({ ...rentBody, ...overrides }).filter(([, value]) => value !== undefined),
  ) as unknown as ScheduledTransactionCreation;

/** Unwraps a result the test expects to succeed. */
function ok<T>(result: T | Refusal): T {
  if (isRefusal(result)) {
    throw new Error(`Refused: ${JSON.stringify(result)}`);
  }
  return result;
}

function create(state: MockState, id: string, body: Overrides): MockState {
  return ok(createScheduled(state, h, bodyWith(body), id)).state;
}

const record = (state: MockState, id: string): ScheduledRecord => {
  const found = scheduledById(state, h, id);
  if (found === undefined) {
    throw new Error(`No Scheduled transaction ${id}`);
  }
  return found;
};

/** The work list's Household: Salary, Rent from March and Phone, as in the examples. */
function workList(): MockState {
  let state = create(household(), "salary", {
    name: "Salary",
    category_id: salaryCategory,
    party: "ACME Lda",
    amount: eur("3000.00"),
    tolerance: undefined,
    start_date: "2027-02-25",
  });
  state = create(state, "rent", { start_date: "2027-03-01" });
  state = create(state, "phone", {
    name: "Phone",
    category_id: phoneCategory,
    party: undefined,
    amount: eur("-20.00"),
    tolerance: undefined,
    start_date: "2027-03-12",
  });
  return state;
}

const dates = (generator: Generator<string>, count: number) => {
  const out: string[] = [];
  for (const date of generator) {
    out.push(date);
    if (out.length === count) {
      break;
    }
  }
  return out;
};

describe("recurrences", () => {
  it("fill in what isn't given, 0 included, and refuse what a kind doesn't take", () => {
    expect(
      normalisedRecurrence({ kind: "MONTHLY", interval: 0, day_of_month: 0 }, "2026-01-31"),
    ).toEqual({
      kind: "MONTHLY",
      interval: 1,
      day_of_month: 31,
    });
    expect(normalisedRecurrence({ kind: "WEEKLY" }, "2026-01-31")).toEqual({
      kind: "WEEKLY",
      interval: 1,
    });
    expect(normalisedRecurrence({ kind: "YEARLY", interval: 0 }, "2026-01-31")).toEqual({
      kind: "YEARLY",
    });
    expect(normalisedRecurrence({ kind: "ONCE", interval: 2 }, "2026-01-31")).toBeUndefined();
    expect(normalisedRecurrence({ kind: "WEEKLY", day_of_month: 3 }, "2026-01-31")).toBeUndefined();
    expect(normalisedRecurrence({ kind: "MONTHLY", interval: 100 }, "2026-01-31")).toBeUndefined();
    expect(
      normalisedRecurrence({ kind: "MONTHLY", day_of_month: 32 }, "2026-01-31"),
    ).toBeUndefined();
    expect(normalisedRecurrence({ kind: "DAILY" }, "2026-01-31")).toBeUndefined();
  });

  it("fall on the month's last day, and on 28 February for 29 February", () => {
    expect(
      dates(recurrenceDates({ kind: "MONTHLY", interval: 1, day_of_month: 31 }, "2027-01-31"), 4),
    ).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
    expect(dates(recurrenceDates({ kind: "YEARLY" }, "2028-02-29"), 3)).toEqual([
      "2028-02-29",
      "2029-02-28",
      "2030-02-28",
    ]);
  });

  it("start a MONTHLY one on the first such day on or after the anchor", () => {
    expect(
      dates(recurrenceDates({ kind: "MONTHLY", interval: 2, day_of_month: 5 }, "2027-03-10"), 3),
    ).toEqual(["2027-04-05", "2027-06-05", "2027-08-05"]);
  });

  it("repeat WEEKLY on the anchor's weekday, and ONCE only once", () => {
    expect(dates(recurrenceDates({ kind: "WEEKLY", interval: 2 }, "2027-03-10"), 3)).toEqual([
      "2027-03-10",
      "2027-03-24",
      "2027-04-07",
    ]);
    expect(dates(recurrenceDates({ kind: "ONCE" }, "2027-03-10"), 3)).toEqual(["2027-03-10"]);
  });
});

describe("a Scheduled transaction with two terms", () => {
  it("is Rent at 850 from January 2026, then 900 from July 2027", () => {
    const created = ok(createScheduled(household(), h, rentBody, "rent"));
    const changed = ok(changeScheduled(created.state, h, "rent", rentChange));
    expect(scheduledOut(changed.record, today)).toEqual({
      scheduled_transaction_id: "rent",
      name: "Rent",
      account_id: current,
      matching_window_days: 5,
      terms: [
        {
          from_date: "2026-01-01",
          category_id: housing,
          party: "Lisbon Lettings",
          amount: eur("-850.00"),
          tolerance: eur("5.00"),
          recurrence: { kind: "MONTHLY", interval: 1, day_of_month: 1 },
        },
        {
          from_date: "2027-07-01",
          category_id: housing,
          party: "Lisbon Lettings",
          amount: eur("-900.00"),
          tolerance: eur("5.00"),
          recurrence: { kind: "MONTHLY", interval: 1, day_of_month: 1 },
        },
      ],
      next_occurrence: "2027-04-01",
    });
  });

  it("records nothing for the same change again", () => {
    const changed = ok(changeScheduled(create(household(), "rent", {}), h, "rent", rentChange));
    expect(ok(changeScheduled(changed.state, h, "rent", rentChange)).state).toBe(changed.state);
  });

  it("replaces every later term from a change's date", () => {
    const twice = ok(changeScheduled(create(household(), "rent", {}), h, "rent", rentChange));
    const earlier = ok(
      changeScheduled(twice.state, h, "rent", {
        ...rentChange,
        from_date: "2027-05-01",
        amount: eur("-875.00"),
      }),
    );
    expect(earlier.record.terms.map(({ from_date, amount }) => [from_date, amount])).toEqual([
      ["2026-01-01", "-850.00"],
      ["2027-05-01", "-875.00"],
    ]);
  });

  it("reads a tolerance left out as 0.00, and turns a number of Occurrences into an end date", () => {
    const state = create(household(), "rent", {
      tolerance: undefined,
      start_date: "2027-01-31",
      recurrence: { kind: "MONTHLY" },
      occurrences: 3,
    });
    const rent = record(state, "rent");
    expect(rent.end_date).toBe("2027-03-31");
    expect(scheduledOut(rent, today).terms[0]?.tolerance).toEqual(eur("0.00"));
    expect(endAfter(rent.terms, 3)).toBe("2027-03-31");
  });
});

describe("the checks", () => {
  const refusal = (body: Overrides) => createScheduled(household(), h, bodyWith(body), "x");
  const reason = (body: Overrides) => {
    const result = refusal(body);
    return isRefusal(result) && result.problem === "invalid-scheduled-transaction"
      ? result.reason
      : result;
  };

  it("refuse in the backend's order", () => {
    expect(refusal({ account_id: "nope" })).toEqual({ problem: "invalid-account" });
    expect(refusal({ category_id: "nope" })).toEqual({ problem: "invalid-category" });
    expect(refusal({ category_id: internal })).toEqual({ problem: "internal-category" });
    expect(reason({ counterpart_account_id: "nope", category_id: undefined })).toBe(
      "UNKNOWN_ACCOUNT",
    );
    // Given both, neither is read.
    expect(reason({ counterpart_account_id: "nope", name: " " })).toBe("BLANK_NAME");
    expect(reason({ counterpart_account_id: "nope" })).toBe("CATEGORY_AND_TRANSFER");
    expect(reason({ category_id: undefined })).toBe("NO_CATEGORY_OR_TRANSFER");
    expect(reason({ amount: eur("0.00") })).toBe("ZERO_AMOUNT");
    expect(reason({ amount: eur("-850.001") })).toBe("INVALID_AMOUNT");
    expect(reason({ amount: { amount: "-850.00", currency: "USD" } })).toBe("INVALID_AMOUNT");
    expect(reason({ tolerance: eur("-1.00") })).toBe("INVALID_TOLERANCE");
    expect(reason({ amount: eur("850.00") })).toBe("DIRECTION_MISMATCH");
    expect(reason({ recurrence: { kind: "YEARLY", day_of_month: 3 } })).toBe("INVALID_RECURRENCE");
    expect(refusal({ matching_window_days: 32 })).toEqual({
      problem: "bad-request",
      detail: "matching_window_days must be between 0 and 31.",
    });
    expect(reason({ end_date: "2026-12-01", occurrences: 3 })).toBe("END_AND_COUNT");
    expect(reason({ end_date: "2025-12-31" })).toBe("END_BEFORE_START");
  });

  it("check a Scheduled Transfer's Counterpart Account", () => {
    const transfer = { category_id: undefined, amount: eur("-200.00") };
    expect(reason({ ...transfer, counterpart_account_id: current })).toBe("SAME_ACCOUNT");
    expect(reason({ ...transfer, counterpart_account_id: usdCard })).toBe("CURRENCY_MISMATCH");
    const withLoan = household();
    withLoan.accounts[h]?.push(account(loan, "Loan", { kind: "LOAN", currency: "EUR" }));
    const refused = createScheduled(
      withLoan,
      h,
      bodyWith({ ...transfer, counterpart_account_id: loan }),
      "x",
    );
    expect(refused).toEqual({
      problem: "invalid-scheduled-transaction",
      reason: "ACCOUNT_KIND_NOT_SUPPORTED",
    });
    // A Category one on a loan is fine: only Transfers check the kinds.
    expect(isRefusal(createScheduled(withLoan, h, { ...rentBody, account_id: loan }, "x"))).toBe(
      false,
    );
  });
});

describe("a refused change", () => {
  it("can't reach back to a settled Occurrence, nor before the start", () => {
    let state = create(household(), "rent", {});
    state = ok(matchOccurrence(state, h, "rent", "2027-03-01", bankRow, today)).state;
    expect(changeScheduled(state, h, "rent", { ...rentChange, from_date: "2027-03-01" })).toEqual({
      problem: "invalid-scheduled-transaction",
      reason: "SETTLED_OCCURRENCE",
    });
    expect(changeScheduled(state, h, "rent", { ...rentChange, from_date: "2025-12-01" })).toEqual({
      problem: "invalid-scheduled-transaction",
      reason: "INVALID_RECURRENCE",
    });
    expect(updateScheduled(state, h, "rent", { end_date: "2027-03-01" })).toEqual({
      problem: "invalid-scheduled-transaction",
      reason: "SETTLED_OCCURRENCE",
    });
    expect(ok(updateScheduled(state, h, "rent", { end_date: "2027-03-02" })).record.end_date).toBe(
      "2027-03-02",
    );
    const ended = ok(updateScheduled(state, h, "rent", { end_date: "2027-03-02" })).state;
    expect(
      ok(updateScheduled(ended, h, "rent", { end_date: null })).record.end_date,
    ).toBeUndefined();
  });
});

describe("the work list, with a suggestion", () => {
  it("lists the Overdue Salary, the suggested Rent and the Upcoming Phone", () => {
    const items = ok(listOccurrences(workList(), h, "2027-03-31", today));
    expect(
      items.map(({ name, date, state, suggestion }) => [
        name,
        date,
        state,
        suggestion?.transaction_id,
      ]),
    ).toEqual([
      ["Salary", "2027-02-25", "OVERDUE", undefined],
      ["Rent", "2027-03-01", "OVERDUE", bankRow],
      ["Phone", "2027-03-12", "UPCOMING", undefined],
      // The hand-off's example leaves it out for short.
      ["Salary", "2027-03-25", "UPCOMING", undefined],
    ]);
    expect(items[1]).toEqual({
      scheduled_transaction_id: "rent",
      name: "Rent",
      account_id: current,
      date: "2027-03-01",
      expected_amount: eur("-850.00"),
      tolerance: eur("5.00"),
      state: "OVERDUE",
      suggestion: { ...transaction(bankRow, "2027-03-02", "-850.00"), account_id: current },
    });
    expect(items[0]?.tolerance).toEqual(eur("0.00"));
  });

  it("lists Upcoming ones up to today + 30 days by default, never before today nor beyond 12 months", () => {
    const state = workList();
    expect(
      ok(listOccurrences(state, h, undefined, today)).map(({ name, date }) => `${name} ${date}`),
    ).toEqual([
      "Salary 2027-02-25",
      "Rent 2027-03-01",
      "Phone 2027-03-12",
      "Salary 2027-03-25",
      "Rent 2027-04-01",
    ]);
    const bad = {
      problem: "bad-request",
      detail: "until can't be before today, nor more than 12 months ahead.",
    };
    expect(listOccurrences(state, h, "2027-03-09", today)).toEqual(bad);
    expect(listOccurrences(state, h, "2028-03-11", today)).toEqual(bad);
    expect(isRefusal(listOccurrences(state, h, "2028-03-10", today))).toBe(false);
  });

  it("ranks suggestions by date distance before amount distance", () => {
    const state = workList();
    const near = "0190f5f2-7c00-7000-8000-0000000cb002";
    state.transactions[current]?.push(transaction(near, "2027-03-01", "-853.00"));
    const items = ok(listOccurrences(state, h, "2027-03-31", today));
    expect(items.find(({ name }) => name === "Rent")?.suggestion?.transaction_id).toBe(near);
  });

  it("lists one Scheduled transaction's Occurrences in every state, at most 24 months apart", () => {
    let state = workList();
    state = ok(skipOccurrence(state, h, "salary", "2027-02-25", today)).state;
    expect(
      ok(scheduledOccurrences(state, h, "salary", "2027-02-01", "2027-04-30", today)).map(
        ({ date, state: occurrenceState }) => [date, occurrenceState],
      ),
    ).toEqual([
      ["2027-02-25", "SKIPPED"],
      ["2027-03-25", "UPCOMING"],
      ["2027-04-25", "UPCOMING"],
    ]);
    expect(scheduledOccurrences(state, h, "salary", "2027-01-01", "2029-01-02", today)).toEqual({
      problem: "bad-request",
      detail: "until can't be before from, nor more than 24 months after it.",
    });
    expect(scheduledOccurrences(state, h, "nope", "2027-01-01", "2027-02-01", today)).toEqual({
      problem: "not-found",
    });
  });

  it("lists by name, with an Account's Scheduled Transfers into it", () => {
    const state = create(workList(), "to-savings", {
      name: "to savings",
      category_id: undefined,
      party: undefined,
      counterpart_account_id: savings,
      amount: eur("-200.00"),
      tolerance: undefined,
      start_date: "2027-03-26",
    });
    const names = (accountId?: string) =>
      listScheduled(state, h, accountId, 0, 50, today).items.map(({ name }) => name);
    expect(names()).toEqual(["Phone", "Rent", "Salary", "to savings"]);
    expect(names(savings)).toEqual(["to savings"]);
    const page = listScheduled(state, h, undefined, 0, 2, today);
    expect(page.next_cursor).toBe("2");
    expect(page.items[0]?.next_occurrence).toBe("2027-03-12");
  });
});

describe("Matching", () => {
  it("confirms all, one outcome per item in order, a stale one not blocking the rest", () => {
    const state = workList();
    const result = confirmMatches(
      state,
      h,
      [
        { scheduled_transaction_id: "rent", date: "2027-03-01", transaction_id: bankRow },
        { scheduled_transaction_id: "phone", date: "2027-03-12", transaction_id: bankRow },
        { scheduled_transaction_id: "deleted", date: "2027-03-01", transaction_id: bankRow },
        { scheduled_transaction_id: "salary", date: "2027-02-26", transaction_id: bankRow },
      ],
      today,
    );
    expect(result.items.map(({ outcome }) => outcome)).toEqual([
      "MATCHED",
      "TRANSACTION_ALREADY_MATCHED",
      "NOT_FOUND",
      "NO_SUCH_OCCURRENCE",
    ]);
    expect(scheduledMatchOf(result.state, h, bankRow)).toEqual({
      scheduled_transaction_id: "rent",
      name: "Rent",
      occurrence_date: "2027-03-01",
    });
    expect(
      ok(listOccurrences(result.state, h, "2027-03-31", today)).map(({ name }) => name),
    ).toEqual(["Salary", "Phone", "Salary"]);
  });

  it("refuses what doesn't fit, and Matching the same Transaction again changes nothing", () => {
    const state = workList();
    expect(matchOccurrence(state, h, "salary", "2027-02-25", bankRow, today)).toEqual({
      problem: "invalid-occurrence-match",
      reason: "NOT_A_CANDIDATE",
    });
    const matched = ok(matchOccurrence(state, h, "rent", "2027-03-01", bankRow, today));
    expect(matched.occurrence).toMatchObject({ state: "MATCHED", transaction_id: bankRow });
    expect(matched.occurrence.suggestion).toBeUndefined();
    expect(ok(matchOccurrence(matched.state, h, "rent", "2027-03-01", bankRow, today)).state).toBe(
      matched.state,
    );
    const other = "0190f5f2-7c00-7000-8000-0000000cb003";
    matched.state.transactions[current]?.push(transaction(other, "2027-03-01", "-850.00"));
    expect(matchOccurrence(matched.state, h, "rent", "2027-03-01", other, today)).toEqual({
      problem: "invalid-occurrence-match",
      reason: "OCCURRENCE_SETTLED",
    });
    expect(skipOccurrence(matched.state, h, "rent", "2027-03-01", today)).toEqual({
      problem: "invalid-occurrence-match",
      reason: "OCCURRENCE_SETTLED",
    });
  });

  it("Skips and Unskips, again changing nothing", () => {
    const skipped = ok(skipOccurrence(workList(), h, "salary", "2027-02-25", today));
    expect(skipped.occurrence.state).toBe("SKIPPED");
    expect(ok(skipOccurrence(skipped.state, h, "salary", "2027-02-25", today)).state).toBe(
      skipped.state,
    );
    const unskipped = ok(unskipOccurrence(skipped.state, h, "salary", "2027-02-25"));
    expect(ok(unskipOccurrence(unskipped, h, "salary", "2027-02-25"))).toBe(unskipped);
    expect(ok(listOccurrences(unskipped, h, "2027-03-31", today))[0]?.state).toBe("OVERDUE");
  });

  it("refuses to delete once ever Matched, even after Unmatching", () => {
    const matched = ok(matchOccurrence(workList(), h, "rent", "2027-03-01", bankRow, today)).state;
    const unmatched = ok(unmatchOccurrence(matched, h, "rent", "2027-03-01"));
    expect(
      ok(listOccurrences(unmatched, h, "2027-03-31", today))[1]?.suggestion?.transaction_id,
    ).toBe(bankRow);
    expect(deleteScheduled(unmatched, h, "rent")).toEqual({
      problem: "scheduled-transaction-settled",
    });
    const deleted = ok(deleteScheduled(unmatched, h, "phone"));
    expect(scheduledById(deleted, h, "phone")).toBeUndefined();
    expect(deleteScheduled(deleted, h, "phone")).toEqual({ problem: "not-found" });
  });

  it("Unmatches the Occurrence of a reversed Transaction", () => {
    const matched = ok(matchOccurrence(workList(), h, "rent", "2027-03-01", bankRow, today)).state;
    const reversed = unmatchedOnReversal(matched, h, [bankRow]);
    expect(scheduledMatchOf(reversed, h, bankRow)).toBeUndefined();
    expect(unmatchedOnReversal(reversed, h, [bankRow])).toBe(reversed);
  });

  it("Matches a Scheduled Transfer to a leg on either Account", () => {
    let state = create(household(), "to-savings", {
      name: "To savings",
      category_id: undefined,
      party: undefined,
      counterpart_account_id: savings,
      amount: eur("-200.00"),
      tolerance: undefined,
      start_date: "2027-03-08",
    });
    const leg = "0190f5f2-7c00-7000-8000-0000000cb004";
    state.transactions[savings] = [
      transaction(leg, "2027-03-08", "200.00", {
        category_id: internal,
        category_name: "Account transfer",
        counterpart_account_id: current,
      }),
    ];
    expect(ok(listOccurrences(state, h, undefined, today))[0]).toMatchObject({
      counterpart_account_id: savings,
      state: "DUE",
      suggestion: { transaction_id: leg, account_id: savings },
    });
    state = ok(matchOccurrence(state, h, "to-savings", "2027-03-08", leg, today)).state;
    expect(scheduledMatchOf(state, h, leg)?.name).toBe("To savings");
  });
});

describe("the Forecast", () => {
  function example(): MockState {
    return create(workList(), "to-savings", {
      name: "To savings",
      category_id: undefined,
      party: undefined,
      counterpart_account_id: savings,
      amount: eur("-200.00"),
      tolerance: undefined,
      start_date: "2027-03-26",
    });
  }
  const at = (series: { date: string; balance: { amount: string } }[], date: string) =>
    series.find((point) => point.date === date)?.balance.amount;

  it("gives the example's numbers", () => {
    const result = forecast(example(), h, "EUR", today);
    expect(result.from).toBe("2027-03-10");
    expect(result.until).toBe("2028-03-10");
    expect(result.currency).toBe("EUR");
    const [main, saved, card, fresh] = result.accounts;
    // February's Overdue Salary lands today; Rent has a suggestion, so it isn't subtracted.
    expect(main?.balance).toEqual(eur("1240.00"));
    expect(main?.series).toHaveLength(367);
    expect(
      ["2027-03-10", "2027-03-12", "2027-03-25", "2027-03-26"].map((d) =>
        at(main?.series ?? [], d),
      ),
    ).toEqual(["4240.00", "4220.00", "7220.00", "7020.00"]);
    expect(main?.lowest).toEqual({ date: "2027-03-12", balance: eur("4220.00") });
    expect(main?.pending).toEqual({ count: 3, money_in: eur("0.00"), money_out: eur("212.40") });
    // The Transfer on the 26th moves both Accounts.
    expect(at(saved?.series ?? [], "2027-03-25")).toBe("8000.00");
    expect(at(saved?.series ?? [], "2027-03-26")).toBe("8200.00");
    expect(saved?.lowest).toEqual({ date: "2027-03-10", balance: eur("8000.00") });
    expect(card?.series[0]?.balance).toEqual({ amount: "-310.25", currency: "USD" });
    expect(fresh).toEqual({
      account_id: newBank,
      currency: "EUR",
      series: [],
      pending: { count: 1, money_in: eur("500.00"), money_out: eur("0.00") },
    });
    expect(
      ["2027-03-10", "2027-03-12", "2027-03-25", "2027-03-26"].map((d) =>
        at(result.total.series, d),
      ),
    ).toEqual(["12240.00", "12220.00", "15220.00", "15220.00"]);
    expect(result.total.lowest).toEqual({ date: "2027-03-12", balance: eur("12220.00") });
    expect(result.not_converted).toEqual([usdCard]);
  });

  it("leaves Matched and Skipped Occurrences out", () => {
    const skipped = ok(skipOccurrence(example(), h, "salary", "2027-02-25", today)).state;
    expect(forecast(skipped, h, "EUR", today).accounts[0]?.series[0]?.balance).toEqual(
      eur("1240.00"),
    );
  });

  it("is zero every day when no Base-currency Account has a balance", () => {
    const state = household();
    state.accounts[h] = (state.accounts[h] ?? []).filter(({ currency }) => currency !== "EUR");
    const result = forecast(state, h, "EUR", today);
    expect(result.total.series.every(({ balance }) => balance.amount === "0.00")).toBe(true);
    expect(result.total.lowest).toEqual({ date: today, balance: eur("0.00") });
  });
});
