import i18next from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import { initI18n } from "../../app/i18n";
import type { components } from "../../api/schema.gen";
import type { Decimal } from "../../lib/money";
import {
  confirmAllItems,
  confirmAllResult,
  confirmLimit,
  overdueCount,
  parseOccurrenceParam,
  sectionsOf,
  untilOf,
  untilParam,
} from "./occurrences-model";
import type { Occurrence } from "./scheduled-query";

type Transaction = components["schemas"]["Transaction"];

beforeAll(async () => {
  await initI18n();
});

const t = () => i18next.getFixedT("en", "scheduled");
const eur = (amount: string) => ({ amount: amount as Decimal, currency: "EUR" });

const suggestion = (id: string): Transaction => ({
  transaction_id: id,
  account_id: "main",
  amount: eur("-1150.00"),
  booking_date: "2026-12-01",
  transaction_date: "2026-12-01",
  description: "TRF LISBON LETTINGS DEC",
  category_id: "rent",
  category_name: "Rent",
});

const occurrence = (
  id: string,
  date: string,
  state: Occurrence["state"],
  suggested?: string,
): Occurrence => ({
  scheduled_transaction_id: id,
  name: id,
  account_id: "main",
  date,
  expected_amount: eur("-1150.00"),
  tolerance: eur("5.00"),
  state,
  ...(suggested === undefined ? {} : { suggestion: suggestion(suggested) }),
});

describe("untilOf", () => {
  it("lists 30 days, 3 months or 12 months ahead", () => {
    expect(untilOf("30-days", "2026-12-15")).toBe("2027-01-14");
    expect(untilOf("3-months", "2026-12-15")).toBe("2027-03-15");
    expect(untilOf("12-months", "2026-12-15")).toBe("2027-12-15");
  });

  it("sends no until for the default, so the nav's read is shared", () => {
    expect(untilParam("30-days", "2026-12-15")).toBeUndefined();
    expect(untilParam("3-months", "2026-12-15")).toBe("2027-03-15");
  });
});

describe("sectionsOf", () => {
  it("groups by Overdue, Due and Upcoming in the API's order, leaving out empty ones", () => {
    const list = [
      occurrence("salary", "2026-11-20", "OVERDUE"),
      occurrence("rent", "2026-12-01", "OVERDUE"),
      occurrence("phone", "2026-12-22", "UPCOMING"),
      occurrence("savings", "2026-12-26", "UPCOMING"),
    ];
    expect(
      sectionsOf(list).map(({ state, items }) => [state, items.map(({ name }) => name)]),
    ).toEqual([
      ["OVERDUE", ["salary", "rent"]],
      ["UPCOMING", ["phone", "savings"]],
    ]);
    expect(overdueCount(list)).toBe(2);
  });
});

describe("confirmAllItems", () => {
  it("sends exactly the suggestions on screen, in order", () => {
    expect(
      confirmAllItems([
        occurrence("salary", "2026-11-20", "OVERDUE"),
        occurrence("rent", "2026-12-01", "OVERDUE", "rent-row"),
        occurrence("gym", "2026-12-14", "DUE", "gym-row"),
      ]),
    ).toEqual([
      { scheduled_transaction_id: "rent", date: "2026-12-01", transaction_id: "rent-row" },
      { scheduled_transaction_id: "gym", date: "2026-12-14", transaction_id: "gym-row" },
    ]);
  });

  it("takes at most 100", () => {
    const many = Array.from({ length: 120 }, (_, n) =>
      occurrence(`s${String(n)}`, "2026-12-01", "OVERDUE", `row${String(n)}`),
    );
    expect(confirmAllItems(many)).toHaveLength(confirmLimit);
  });
});

describe("confirmAllResult", () => {
  it("counts the Matched and keeps each other outcome's message by its Occurrence", () => {
    const result = confirmAllResult(
      [
        {
          scheduled_transaction_id: "rent",
          date: "2026-12-01",
          transaction_id: "a",
          outcome: "MATCHED",
        },
        {
          scheduled_transaction_id: "gym",
          date: "2026-12-14",
          transaction_id: "b",
          outcome: "TRANSACTION_ALREADY_MATCHED",
        },
        {
          scheduled_transaction_id: "x",
          date: "2026-12-02",
          transaction_id: "c",
          outcome: "SOMETHING_NEW",
        },
      ],
      t(),
    );
    expect(result.matched).toBe(1);
    expect([...result.failed]).toEqual([
      ["gym:2026-12-14", "This Transaction was just Matched to another Occurrence."],
      ["x:2026-12-02", "It wasn't Matched (SOMETHING_NEW)."],
    ]);
  });
});

describe("parseOccurrenceParam", () => {
  it("reads {scheduled_transaction_id}:{date}", () => {
    expect(parseOccurrenceParam("0190f5f2-7c00-7000-8000-000000000f02:2026-11-20")).toEqual({
      scheduledTransactionId: "0190f5f2-7c00-7000-8000-000000000f02",
      date: "2026-11-20",
    });
    expect(parseOccurrenceParam("no-date")).toBeUndefined();
    expect(parseOccurrenceParam(undefined)).toBeUndefined();
  });
});
