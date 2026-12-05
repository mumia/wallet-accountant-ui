import i18next from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import { initI18n } from "../../app/i18n";
import type { ScheduledTerm } from "./scheduled-query";
import { expectsText, isEnded, termInForce } from "./scheduled-text";

beforeAll(async () => {
  await initI18n();
});

const term = (rest: Partial<ScheduledTerm> & Pick<ScheduledTerm, "recurrence">): ScheduledTerm => ({
  from_date: "2027-03-05",
  amount: { amount: "-850.00", currency: "EUR" },
  tolerance: { amount: "0.00", currency: "EUR" },
  ...rest,
});
const words = (value: ScheduledTerm) => {
  const { amount, schedule, target } = expectsText(value, {
    t: i18next.getFixedT("en", "scheduled"),
    accountName: (id) => ({ main: "Main", savings: "Savings" })[id],
    categoryName: (id) => ({ housing: "Housing" })[id],
    locale: "en-US",
  });
  return [amount, schedule, target].filter((part) => part !== undefined).join(" ");
};

describe("expectsText", () => {
  it("reads each kind of recurrence", () => {
    expect(
      words(
        term({
          recurrence: { kind: "MONTHLY", interval: 1, day_of_month: 1 },
          category_id: "housing",
        }),
      ),
    ).toBe("-€850.00 a month on the 1st · Housing");
    expect(
      words(
        term({
          amount: { amount: "3000.00", currency: "EUR" },
          recurrence: { kind: "MONTHLY", interval: 2, day_of_month: 22 },
        }),
      ),
    ).toBe("+€3,000.00 every 2 months on the 22nd");
    expect(words(term({ recurrence: { kind: "WEEKLY", interval: 1 } }))).toBe(
      "-€850.00 a week on Friday",
    );
    expect(words(term({ recurrence: { kind: "WEEKLY", interval: 2 } }))).toBe(
      "-€850.00 every 2 weeks on Friday",
    );
    expect(words(term({ from_date: "2027-04-15", recurrence: { kind: "YEARLY" } }))).toBe(
      "-€850.00 a year on Apr 15",
    );
    expect(words(term({ from_date: "2027-03-03", recurrence: { kind: "ONCE" } }))).toBe(
      "-€850.00 once on Mar 3, 2027",
    );
  });

  it("points a Scheduled Transfer to or from the other Account by its sign", () => {
    const transfer = {
      counterpart_account_id: "savings",
      recurrence: { kind: "MONTHLY", day_of_month: 26 },
    };
    expect(words(term(transfer))).toBe("-€850.00 a month on the 26th → Savings");
    expect(words(term({ ...transfer, amount: { amount: "200.00", currency: "EUR" } }))).toBe(
      "+€200.00 a month on the 26th ← Savings",
    );
  });
});

describe("termInForce", () => {
  const first = term({ from_date: "2026-01-01", recurrence: { kind: "MONTHLY" } });
  const later = term({ from_date: "2027-07-01", recurrence: { kind: "MONTHLY" } });

  it("is the latest started, or the first before any has", () => {
    expect(termInForce([first, later], "2027-06-30")).toBe(first);
    expect(termInForce([first, later], "2027-07-01")).toBe(later);
    expect(termInForce([later], "2027-01-01")).toBe(later);
  });
});

describe("isEnded", () => {
  it("is ended once its end date has passed", () => {
    expect(isEnded({ end_date: "2027-01-01" }, "2027-01-01")).toBe(false);
    expect(isEnded({ end_date: "2027-01-01" }, "2027-01-02")).toBe(true);
    expect(isEnded({}, "2027-01-02")).toBe(false);
  });
});
