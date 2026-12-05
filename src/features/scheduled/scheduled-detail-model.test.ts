import i18next from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import { initI18n } from "../../app/i18n";
import type { components } from "../../api/schema.gen";
import type { Decimal } from "../../lib/money";
import {
  changeOf,
  changeProblemField,
  changeValues,
  defaultChangeFrom,
  defaultEnd,
  earliestAfterSettled,
  latestSettled,
  matchedMonths,
  occurrenceProblemText,
  occurrenceRange,
  pickCandidates,
  sameTerms,
  termAfter,
  termOn,
  updateOf,
  updateProblemField,
  windowMonths,
} from "./scheduled-detail-model";
import type { Occurrence, ScheduledTerm, ScheduledTransaction } from "./scheduled-query";

type AccountTransaction = components["schemas"]["AccountTransaction"];

beforeAll(async () => {
  await initI18n();
});

const t = () => i18next.getFixedT("en", "scheduled");
const eur = (amount: string) => ({ amount: amount as Decimal, currency: "EUR" });

const rentTerm = (from: string, amount: string): ScheduledTerm => ({
  from_date: from,
  amount: eur(amount),
  tolerance: eur("5.00"),
  category_id: "rent",
  party: "Lisbon Lettings",
  recurrence: { kind: "MONTHLY", interval: 1, day_of_month: 1 },
});

const rent: ScheduledTransaction = {
  scheduled_transaction_id: "rent-id",
  name: "Rent",
  account_id: "main",
  matching_window_days: 5,
  terms: [rentTerm("2026-01-01", "-1150.00"), rentTerm("2027-02-01", "-1200.00")],
  next_occurrence: "2027-01-01",
};

const occurrence = (date: string, state: Occurrence["state"]): Occurrence => ({
  scheduled_transaction_id: "rent-id",
  name: "Rent",
  account_id: "main",
  date,
  expected_amount: eur("-1150.00"),
  tolerance: eur("5.00"),
  state,
});

const problem = (type: string, reason?: string, status = 422) => ({
  type,
  title: "Refused",
  status,
  detail: "As sent.",
  ...(reason === undefined ? {} : { reason }),
});

describe("occurrenceRange", () => {
  it("reads 12 months from 6 months before today's by default", () => {
    expect(occurrenceRange(undefined, "2026-12-15")).toEqual({
      from: "2026-06",
      fromDate: "2026-06-01",
      untilDate: "2027-05-31",
    });
  });

  it("reads 12 months from the month asked for", () => {
    expect(occurrenceRange("2027-01", "2026-12-15")).toEqual({
      from: "2027-01",
      fromDate: "2027-01-01",
      untilDate: "2027-12-31",
    });
  });
});

describe("settled dates", () => {
  const read = [
    occurrence("2026-10-01", "MATCHED"),
    occurrence("2026-11-01", "SKIPPED"),
    occurrence("2026-12-01", "OVERDUE"),
    occurrence("2027-01-01", "UPCOMING"),
  ];

  it("finds the latest Matched or Skipped Occurrence read", () => {
    expect(latestSettled(read)).toBe("2026-11-01");
    expect(latestSettled(read.slice(2))).toBeUndefined();
  });

  it("lets a change or an end start the day after it, or at the start", () => {
    expect(earliestAfterSettled(rent, "2026-11-01")).toBe("2026-11-02");
    expect(earliestAfterSettled(rent, undefined)).toBe("2026-01-01");
  });

  it("starts From at the next Occurrence, or the earliest it can be", () => {
    expect(defaultChangeFrom(rent, "2026-11-01")).toBe("2027-01-01");
    expect(defaultChangeFrom({ ...rent, next_occurrence: "2026-11-01" }, "2026-11-01")).toBe(
      "2026-11-02",
    );
    const ended: ScheduledTransaction = { ...rent };
    delete ended.next_occurrence;
    expect(defaultChangeFrom(ended, "2026-11-01")).toBe("2026-11-02");
  });

  it("starts the End date today, or after the settled date", () => {
    expect(defaultEnd(rent, "2026-11-01", "2026-12-15")).toBe("2026-12-15");
    expect(defaultEnd(rent, "2026-12-20", "2026-12-15")).toBe("2026-12-21");
  });
});

describe("terms", () => {
  it("finds the term in force and the one after it", () => {
    expect(termOn(rent.terms, "2026-12-15")?.from_date).toBe("2026-01-01");
    expect(termOn(rent.terms, "2027-02-01")?.from_date).toBe("2027-02-01");
    expect(termOn(rent.terms, "2025-01-01")?.from_date).toBe("2026-01-01");
    expect(termAfter(rent.terms, "2026-12-15")?.from_date).toBe("2027-02-01");
    expect(termAfter(rent.terms, "2027-03-01")).toBeUndefined();
  });

  it("fills the Change form with a term, and sends it back as a whole term from From", () => {
    const values = changeValues(rent, rentTerm("2027-02-01", "-1200.00"), "2027-03-01");
    expect(values).toMatchObject({
      accountId: "main",
      direction: "OUT",
      target: "CATEGORY",
      categoryId: "rent",
      amount: "1200.00",
      tolerance: "5.00",
      party: "Lisbon Lettings",
      kind: "MONTHLY",
      interval: "1",
      dayOfMonth: "1",
      startDate: "2027-03-01",
      name: "Rent",
      matchingWindow: "5",
    });
    expect(changeOf({ ...values, amount: "1250.00" }, "EUR")).toEqual({
      from_date: "2027-03-01",
      category_id: "rent",
      party: "Lisbon Lettings",
      amount: eur("-1250.00"),
      tolerance: eur("5.00"),
      recurrence: { kind: "MONTHLY", interval: 1, day_of_month: 1 },
    });
  });

  it("fills a Scheduled Transfer with no tolerance as money in, with its other Account", () => {
    const values = changeValues(
      rent,
      {
        from_date: "2027-01-26",
        amount: eur("200.00"),
        tolerance: eur("0.00"),
        counterpart_account_id: "savings",
        recurrence: { kind: "WEEKLY", interval: 2 },
      },
      "2027-02-09",
    );
    expect(values).toMatchObject({
      direction: "IN",
      target: "TRANSFER",
      categoryId: null,
      counterpartId: "savings",
      tolerance: null,
      party: "",
      kind: "WEEKLY",
      interval: "2",
      dayOfMonth: "",
    });
  });

  it("tells a change that changed nothing", () => {
    expect(sameTerms(rent.terms, structuredClone(rent.terms))).toBe(true);
    expect(sameTerms(rent.terms, rent.terms.slice(0, 1))).toBe(false);
  });
});

describe("updateOf", () => {
  const values = { name: "Rent", matchingWindow: "5", endDate: "" };

  it("sends only what changed", () => {
    expect(updateOf(rent, values)).toEqual({});
    expect(updateOf(rent, { ...values, name: " Flat " })).toEqual({ name: "Flat" });
    expect(updateOf(rent, { ...values, matchingWindow: "7", endDate: "2027-12-31" })).toEqual({
      matching_window_days: 7,
      end_date: "2027-12-31",
    });
  });

  it("removes an end with null", () => {
    expect(updateOf({ ...rent, end_date: "2027-12-31" }, values)).toEqual({ end_date: null });
  });
});

describe("refusals", () => {
  const facts = {
    currency: "EUR",
    account: "Main",
    from: "2027-01-01",
    start: "2026-01-01",
    startText: "Jan 1, 2026",
  };
  const refused = (reason: string) => problem("/problems/invalid-scheduled-transaction", reason);

  it("puts a refused change from a settled date, or from before the start, under From", () => {
    expect(changeProblemField(refused("SETTLED_OCCURRENCE"), facts, t())?.field).toBe("startDate");
    expect(
      changeProblemField(refused("INVALID_RECURRENCE"), { ...facts, from: "2025-12-01" }, t()),
    ).toEqual({
      field: "startDate",
      message: "A change can't start before Jan 1, 2026, its start date.",
    });
    expect(changeProblemField(refused("INVALID_RECURRENCE"), facts, t())?.field).toBe("kind");
    expect(changeProblemField(refused("ZERO_AMOUNT"), facts, t())?.field).toBe("amount");
  });

  it("puts a refused edit or end under its field", () => {
    expect(updateProblemField(refused("SETTLED_OCCURRENCE"), t())?.field).toBe("endDate");
    expect(updateProblemField(refused("END_BEFORE_START"), t())?.field).toBe("endDate");
    expect(updateProblemField(refused("BLANK_NAME"), t())?.field).toBe("name");
    expect(updateProblemField(refused("SOMETHING_NEW"), t())).toBeUndefined();
  });

  it("words a refused Match or Skip as the UI does, and anything new as sent", () => {
    const match = (reason: string, status: number) =>
      problem("/problems/invalid-occurrence-match", reason, status);
    expect(occurrenceProblemText(match("TRANSACTION_ALREADY_MATCHED", 409), t())).toBe(
      "This Transaction was just Matched to another Occurrence.",
    );
    expect(occurrenceProblemText(match("SOMETHING_NEW", 422), t())).toBe("As sent.");
    expect(occurrenceProblemText(problem("/problems/not-found", undefined, 404), t())).toBe(
      "Its Scheduled transaction was deleted.",
    );
    expect(occurrenceProblemText(problem("/problems/internal", undefined, 500), t())).toBe(
      undefined,
    );
  });
});

describe("Transactions near an Occurrence", () => {
  const transaction = (
    id: string,
    date: string,
    amount: string,
    rest: Partial<AccountTransaction> = {},
  ): AccountTransaction => ({
    transaction_id: id,
    amount: eur(amount),
    booking_date: date,
    transaction_date: date,
    description: id,
    category_id: "rent",
    category_name: "Rent",
    ...rest,
  });

  it("reads the Booking months covering the window and the month after", () => {
    expect(windowMonths("2027-01-01", 5)).toEqual(["2026-12", "2027-01", "2027-02"]);
    expect(windowMonths("2027-01-15", 5)).toEqual(["2027-01", "2027-02"]);
    expect(
      matchedMonths([occurrence("2026-11-01", "MATCHED"), occurrence("2026-12-01", "OVERDUE")], 5),
    ).toEqual(["2026-10", "2026-11", "2026-12"]);
  });

  it("lists those in the window, the likely fits first", () => {
    const candidates = pickCandidates(
      [
        transaction("early", "2026-12-20", "-1150.00"),
        transaction("other-category", "2026-12-29", "-1150.00", { category_id: "food" }),
        transaction("too-far-off", "2026-12-30", "-1160.00"),
        transaction("fits", "2027-01-02", "-1152.00"),
        transaction("money-in", "2027-01-03", "1150.00"),
        transaction("reversed", "2027-01-01", "-1150.00", { reversed_by_transaction_id: "r" }),
        transaction("fits", "2027-01-02", "-1152.00"),
      ],
      occurrence("2027-01-01", "UPCOMING"),
      5,
      "rent",
    );
    expect(
      candidates.map(({ transaction: { transaction_id }, fits }) => [transaction_id, fits]),
    ).toEqual([
      ["fits", true],
      ["other-category", false],
      ["too-far-off", false],
      ["reversed", false],
      ["money-in", false],
    ]);
  });
});
