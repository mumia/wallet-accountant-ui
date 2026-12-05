import i18next from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import { initI18n } from "../../app/i18n";
import {
  creationOf,
  emptyValues,
  previewDates,
  problemField,
  scheduledFormSchema,
  suggestedName,
  type ScheduledFormValues,
} from "./scheduled-form-model";

beforeAll(async () => {
  await initI18n();
});

const t = () => i18next.getFixedT("en", "scheduled");
const draft = (values: Partial<ScheduledFormValues>): ScheduledFormValues => ({
  ...emptyValues("main", "2027-01-01"),
  ...values,
});
const issues = (values: Partial<ScheduledFormValues>) => {
  const result = scheduledFormSchema(t()).safeParse(draft(values));
  return result.success
    ? {}
    : Object.fromEntries(result.error.issues.map(({ path, message }) => [path.join("."), message]));
};

describe("creationOf", () => {
  it("signs money out, sends a blank MONTHLY day as 0 and leaves out what isn't given", () => {
    expect(
      creationOf(
        draft({
          name: " Rent ",
          categoryId: "housing",
          amount: "850.00",
          dayOfMonth: "",
        }),
        "EUR",
      ),
    ).toEqual({
      name: "Rent",
      account_id: "main",
      category_id: "housing",
      amount: { amount: "-850.00", currency: "EUR" },
      recurrence: { kind: "MONTHLY", interval: 1, day_of_month: 0 },
      start_date: "2027-01-01",
      matching_window_days: 5,
    });
  });

  it("sends a Scheduled Transfer in with its tolerance, Party and count", () => {
    expect(
      creationOf(
        draft({
          name: "From Savings",
          direction: "IN",
          target: "TRANSFER",
          counterpartId: "savings",
          categoryId: "ignored",
          amount: "200.00",
          tolerance: "1.50",
          party: "Me",
          kind: "WEEKLY",
          interval: "2",
          ends: "AFTER",
          occurrences: "12",
          matchingWindow: "0",
        }),
        "EUR",
      ),
    ).toEqual({
      name: "From Savings",
      account_id: "main",
      counterpart_account_id: "savings",
      party: "Me",
      amount: { amount: "200.00", currency: "EUR" },
      tolerance: { amount: "1.50", currency: "EUR" },
      recurrence: { kind: "WEEKLY", interval: 2 },
      start_date: "2027-01-01",
      occurrences: 12,
      matching_window_days: 0,
    });
  });

  it("sends only the kind for Once and Yearly, and the end date when it ends on one", () => {
    const body = creationOf(
      draft({ kind: "YEARLY", interval: "3", ends: "ON", endDate: "2030-01-01" }),
      "EUR",
    );
    expect(body.recurrence).toEqual({ kind: "YEARLY" });
    expect(body.end_date).toBe("2030-01-01");
    expect(body.occurrences).toBeUndefined();
  });
});

describe("scheduledFormSchema", () => {
  it("asks for what the form can check before sending", () => {
    expect(issues({ amount: null })).toMatchObject({
      amount: "Enter an amount.",
      categoryId: "Choose a Category.",
      name: "Enter a name.",
    });
    expect(
      issues({
        amount: "-1.00",
        tolerance: "-0.01",
        interval: "100",
        dayOfMonth: "32",
        ends: "AFTER",
        occurrences: "1000",
        matchingWindow: "32",
      }),
    ).toMatchObject({
      amount: "Enter the amount without a sign: Money in or Money out gives it.",
      tolerance: "The difference can't be negative.",
      interval: "Enter a whole number from 1 to 99.",
      dayOfMonth: "Enter a day from 1 to 31, or leave it blank for the start date's day.",
      occurrences: "Enter a whole number from 1 to 999.",
      matchingWindow: "Enter a whole number of days from 0 to 31.",
    });
  });

  it("leaves an end before the start to the server", () => {
    expect(
      issues({
        name: "Rent",
        categoryId: "housing",
        amount: "850.00",
        ends: "ON",
        endDate: "2026-12-01",
      }),
    ).toEqual({});
  });
});

describe("previewDates", () => {
  it("previews up to six dates, the last day of shorter months for day 31", () => {
    expect(previewDates(draft({ dayOfMonth: "31" }))).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
      "2027-05-31",
      "2027-06-30",
    ]);
  });

  it("stops at the end, and shows nothing without a start date", () => {
    expect(previewDates(draft({ ends: "AFTER", occurrences: "2" }))).toEqual([
      "2027-01-01",
      "2027-02-01",
    ]);
    expect(previewDates(draft({ startDate: "" }))).toEqual([]);
  });
});

describe("suggestedName", () => {
  const names = {
    category: (id: string) => ({ housing: "Housing" })[id],
    account: (id: string) => ({ savings: "Savings" })[id],
  };

  it("takes the Party, else the Category, else the Transfer's other Account", () => {
    expect(
      suggestedName(draft({ party: " Lisbon Lettings ", categoryId: "housing" }), names, t()),
    ).toBe("Lisbon Lettings");
    expect(suggestedName(draft({ categoryId: "housing" }), names, t())).toBe("Housing");
    expect(suggestedName(draft({ target: "TRANSFER", counterpartId: "savings" }), names, t())).toBe(
      "To Savings",
    );
    expect(
      suggestedName(
        draft({ target: "TRANSFER", direction: "IN", counterpartId: "savings" }),
        names,
        t(),
      ),
    ).toBe("From Savings");
    expect(suggestedName(draft({}), names, t())).toBe("");
  });
});

describe("problemField", () => {
  const facts = { currency: "EUR", account: "Main" };
  const problem = (type: string, reason?: string) => ({
    type,
    title: "Refused",
    status: 422,
    detail: "As sent.",
    ...(reason === undefined ? {} : { reason }),
  });

  it("puts each refusal under its field, in the UI's words", () => {
    expect(
      problemField(
        problem("/problems/invalid-scheduled-transaction", "END_BEFORE_START"),
        facts,
        t(),
      ),
    ).toEqual({ field: "ends", message: "It must end on or after its start." });
    expect(
      problemField(problem("/problems/invalid-scheduled-transaction", "SAME_ACCOUNT"), facts, t()),
    ).toEqual({ field: "counterpartId", message: "Choose another Account than Main." });
    expect(problemField(problem("/problems/internal-category"), facts, t())).toEqual({
      field: "categoryId",
      message: "As sent.",
    });
    expect(problemField(problem("/problems/invalid-account"), facts, t())).toEqual({
      field: "accountId",
      message: "As sent.",
    });
  });

  it("leaves to the top of the form what it doesn't place", () => {
    expect(
      problemField(problem("/problems/invalid-scheduled-transaction", "NEW_REASON"), facts, t()),
    ).toBeUndefined();
    expect(problemField(problem("about:blank"), facts, t())).toBeUndefined();
    expect(problemField(new TypeError("offline"), facts, t())).toBeUndefined();
  });
});
