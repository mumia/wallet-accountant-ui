import { describe, expect, it } from "vitest";

import type { components } from "../api/schema.gen";
import type { Decimal } from "./money";
import { accountWork, onAccount } from "./account-occurrences";

type Occurrence = components["schemas"]["Occurrence"];

const eur = (amount: string) => ({ amount: amount as Decimal, currency: "EUR" });
const occurrence = (id: string, date: string, state: Occurrence["state"]): Occurrence => ({
  scheduled_transaction_id: id,
  name: id,
  account_id: "main",
  date,
  expected_amount: eur("-20.00"),
  tolerance: eur("0.00"),
  state,
});

describe("onAccount and accountWork", () => {
  const list: Occurrence[] = [
    occurrence("salary", "2026-11-20", "OVERDUE"),
    { ...occurrence("rent", "2026-12-01", "OVERDUE"), account_id: "flat" },
    occurrence("gym", "2026-12-14", "DUE"),
    { ...occurrence("to-savings", "2026-12-26", "DUE"), counterpart_account_id: "savings" },
    occurrence("phone", "2026-12-22", "UPCOMING"),
  ];

  it("keeps the Account's Occurrences, either side of a Scheduled Transfer", () => {
    expect(onAccount(list, "main").map(({ name }) => name)).toEqual([
      "salary",
      "gym",
      "to-savings",
      "phone",
    ]);
    expect(onAccount(list, "savings").map(({ name }) => name)).toEqual(["to-savings"]);
    expect(onAccount(list, "flat").map(({ name }) => name)).toEqual(["rent"]);
    expect(onAccount(list, undefined)).toBe(list);
  });

  it("counts the Account's Overdue and Due ones, not the Upcoming", () => {
    expect(accountWork(list, "main")).toEqual({ overdue: 1, due: 2 });
    expect(accountWork(list, "savings")).toEqual({ overdue: 0, due: 1 });
    expect(accountWork(list, "elsewhere")).toEqual({ overdue: 0, due: 0 });
  });
});
