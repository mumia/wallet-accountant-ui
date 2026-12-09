// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { parseExactJson } from "../api/exact-json";
import type { components } from "../api/schema.gen";
import { seededRealm } from "./db";

const api = "http://localhost/api";
const home = "0190f5f2-7c00-7000-8000-000000000001";
const main = "0190f5f2-7c00-7000-8000-000000000101";

type Budget = components["schemas"]["Budget"];
type BudgetPage = components["schemas"]["BudgetPage"];
type BudgetChanged = components["schemas"]["BudgetChanged"];
type BudgetProblem = components["schemas"]["BudgetProblem"];
type BudgetMonth = components["schemas"]["BudgetMonth"];
type BudgetYear = components["schemas"]["BudgetYear"];
type BudgetRoot = components["schemas"]["BudgetRoot"];
type CategoryNode = components["schemas"]["CategoryNode"];

interface Reply<T> {
  status: number;
  body: T;
}

/** Sends `body` as written, so amounts stay exact JSON numbers such as 1000.00. */
async function call<T>(method: string, path: string, body?: string): Promise<Reply<T>> {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    ...(body === undefined ? {} : { body }),
  });
  const text = await response.text();
  return { status: response.status, body: (text === "" ? undefined : parseExactJson(text)) as T };
}

const ids: Record<string, string> = {};

beforeEach(async () => {
  const { body } = await call<{ items: CategoryNode[] }>(
    "GET",
    `/realms/${seededRealm.id}/households/${home}/categories`,
  );
  const walk = (nodes: CategoryNode[]) => {
    for (const node of nodes) {
      ids[node.name] = node.category_id;
      walk(node.children ?? []);
    }
  };
  walk(body.items);
});

const eur = (amount: string) => ({ amount, currency: "EUR" });
const budgets = `/realms/${seededRealm.id}/households/${home}/budgets`;
const budgetOf = (name: string) => `${budgets}/${ids[name] ?? ""}`;
const changeBudget = (name: string, body: string) =>
  call<BudgetChanged & BudgetProblem>("POST", `${budgetOf(name)}/changes`, body);
const setOverride = (name: string, month: string, amount: string, currency = "EUR") =>
  call<Budget & BudgetProblem>(
    "PUT",
    `${budgetOf(name)}/overrides/${month}`,
    `{"amount":{"amount":${amount},"currency":"${currency}"}}`,
  );
const clearOverride = (name: string, month: string) =>
  call<BudgetProblem | undefined>("DELETE", `${budgetOf(name)}/overrides/${month}`);
const month = async (text: string) =>
  (
    await call<BudgetMonth>(
      "GET",
      `/realms/${seededRealm.id}/households/${home}/budget-months/${text}`,
    )
  ).body;
const year = async (text: string) =>
  (
    await call<BudgetYear>(
      "GET",
      `/realms/${seededRealm.id}/households/${home}/budget-years/${text}`,
    )
  ).body;
const root = (roots: BudgetRoot[], name: string) => roots.find((item) => item.name === name);

describe("GET …/budgets", () => {
  it("lists the Budgets by Category name, a page at a time", async () => {
    const { body } = await call<BudgetPage>("GET", budgets);
    expect(body.items.map(({ category_id }) => category_id)).toEqual([
      ids["Car insurance"],
      ids["Food"],
      ids["Salary"],
    ]);
    const first = await call<BudgetPage>("GET", `${budgets}?limit=2`);
    expect(first.body.items).toHaveLength(2);
    const second = await call<BudgetPage>(
      "GET",
      `${budgets}?limit=2&cursor=${first.body.next_cursor ?? ""}`,
    );
    expect(second.body.items.map(({ category_id }) => category_id)).toEqual([ids["Salary"]]);
    expect(second.body.next_cursor).toBeUndefined();
  });

  it("is 404 for another Household", async () => {
    const { status } = await call(
      "GET",
      `/realms/${seededRealm.id}/households/0190f5f2-7c00-7000-8000-000000000009/budgets`,
    );
    expect(status).toBe(404);
  });
});

describe("GET …/budgets/{category_id}", () => {
  it("gives the plan, in the Base currency", async () => {
    const { body } = await call<Budget>("GET", budgetOf("Food"));
    expect(body).toEqual({
      category_id: ids["Food"],
      changes: [
        { from_month: "2026-01", period: "MONTHLY", amount: eur("1000.00") },
        { from_month: "2026-04", period: "MONTHLY", amount: eur("1100.00") },
      ],
      overrides: [{ month: "2026-12", amount: eur("1500.00") }],
    });
  });

  it("gives an empty plan for a sub-Category, an Internal Category or an unbudgeted root", async () => {
    for (const name of ["Groceries", "Uncategorised", "Transport"]) {
      const { status, body } = await call<Budget>("GET", budgetOf(name));
      expect(status).toBe(200);
      expect(body).toEqual({ category_id: ids[name], changes: [], overrides: [] });
    }
  });

  it("is 404 for a Category that isn't the Household's", async () => {
    const { status } = await call("GET", `${budgets}/0190f5f2-7c00-7000-8000-00000000ffff`);
    expect(status).toBe(404);
  });
});

describe("POST …/changes", () => {
  it("adds a Budget, then changes it from a later month; the same change again records nothing", async () => {
    const added = await changeBudget(
      "Transport",
      `{"from_month":"2027-01","period":"MONTHLY","amount":{"amount":200,"currency":"EUR"}}`,
    );
    expect(added.status).toBe(200);
    expect(added.body).toEqual({
      budget: {
        category_id: ids["Transport"],
        changes: [{ from_month: "2027-01", period: "MONTHLY", amount: eur("200.00") }],
        overrides: [],
      },
      dropped_overrides: [],
    });
    await changeBudget(
      "Transport",
      `{"from_month":"2027-06","period":"MONTHLY","amount":{"amount":250.00,"currency":"EUR"}}`,
    );
    const again = await changeBudget(
      "Transport",
      `{"from_month":"2027-06","period":"MONTHLY","amount":{"amount":250.0,"currency":"EUR"}}`,
    );
    expect(again.status).toBe(200);
    expect(again.body.budget.changes.map(({ from_month }) => from_month)).toEqual([
      "2027-01",
      "2027-06",
    ]);
    const listed = await call<BudgetPage>("GET", budgets);
    expect(listed.body.items.map(({ category_id }) => category_id)).toContain(ids["Transport"]);
  });

  it("drops the overrides a switch to yearly leaves, and says which", async () => {
    await setOverride("Food", "2027-12", "1600.00");
    const { status, body } = await changeBudget(
      "Food",
      `{"from_month":"2027-01","period":"YEARLY","amount":{"amount":15000.00,"currency":"EUR"}}`,
    );
    expect(status).toBe(200);
    expect(body.dropped_overrides).toEqual([{ month: "2027-12", amount: eur("1600.00") }]);
    expect(body.budget.overrides).toEqual([{ month: "2026-12", amount: eur("1500.00") }]);
  });

  it("ends a Budget without an amount, keeping its past", async () => {
    const { body } = await changeBudget("Salary", `{"from_month":"2027-05","period":"MONTHLY"}`);
    expect(body.budget.changes).toEqual([
      { from_month: "2026-01", period: "MONTHLY", amount: eur("3200.00") },
      { from_month: "2027-05", period: "MONTHLY" },
    ]);
    expect((await month("2027-05")).income.categories).toEqual([]);
    expect(root((await month("2027-04")).income.categories, "Salary")?.planned).toEqual(
      eur("3200.00"),
    );
  });

  it.each([
    [
      "a yearly change outside a January",
      "Transport",
      `{"from_month":"2027-07","period":"YEARLY","amount":{"amount":1,"currency":"EUR"}}`,
    ],
    [
      "a switch outside a January",
      "Car insurance",
      `{"from_month":"2026-07","period":"MONTHLY","amount":{"amount":1,"currency":"EUR"}}`,
    ],
    [
      "ending a yearly Budget outside a January",
      "Car insurance",
      `{"from_month":"2026-07","period":"YEARLY"}`,
    ],
    [
      "a January change leaving a later switch mid-year",
      "Food",
      `{"from_month":"2026-01","period":"YEARLY","amount":{"amount":1,"currency":"EUR"}}`,
    ],
  ])("refuses %s: NOT_FROM_JANUARY", async (_case, name, body) => {
    const { status, body: problem } = await changeBudget(name, body);
    expect(status).toBe(422);
    expect(problem).toMatchObject({ type: "/problems/invalid-budget", reason: "NOT_FROM_JANUARY" });
  });

  it.each([
    [
      "Groceries",
      `{"amount":1,"currency":"EUR"}`,
      "/problems/invalid-budget",
      "NOT_A_ROOT_CATEGORY",
    ],
    ["Uncategorised", `{"amount":1,"currency":"EUR"}`, "/problems/internal-category", undefined],
    ["Food", `{"amount":-1,"currency":"EUR"}`, "/problems/invalid-budget", "NEGATIVE_AMOUNT"],
    ["Food", `{"amount":1,"currency":"USD"}`, "/problems/invalid-budget", "INVALID_AMOUNT"],
    ["Food", `{"amount":1.005,"currency":"EUR"}`, "/problems/invalid-budget", "INVALID_AMOUNT"],
  ])("refuses %s with %s", async (name, amount, type, reason) => {
    const { status, body } = await changeBudget(
      name,
      `{"from_month":"2027-03","period":"MONTHLY","amount":${amount}}`,
    );
    expect(status).toBe(422);
    expect(body.type).toBe(type);
    expect(body.reason).toBe(reason);
  });

  it("refuses a Category that isn't the Household's: invalid-category", async () => {
    const { status, body } = await call<BudgetProblem>(
      "POST",
      `${budgets}/0190f5f2-7c00-7000-8000-00000000ffff/changes`,
      `{"from_month":"2027-03","period":"MONTHLY"}`,
    );
    expect(status).toBe(422);
    expect(body.type).toBe("/problems/invalid-category");
  });

  it("is 400 for a malformed month or an unknown period", async () => {
    expect((await changeBudget("Food", `{"from_month":"2027-13","period":"MONTHLY"}`)).status).toBe(
      400,
    );
    expect((await changeBudget("Food", `{"from_month":"2027-03","period":"WEEKLY"}`)).status).toBe(
      400,
    );
  });
});

describe("Month overrides", () => {
  it("sets a monthly month's amount, 0 included, and clears it", async () => {
    const set = await setOverride("Food", "2026-06", "0");
    expect(set.status).toBe(200);
    expect(set.body.overrides).toEqual([
      { month: "2026-06", amount: eur("0.00") },
      { month: "2026-12", amount: eur("1500.00") },
    ]);
    expect(root((await month("2026-06")).expense.categories, "Food")).toMatchObject({
      planned: eur("0.00"),
      overridden: true,
    });
    expect((await clearOverride("Food", "2026-06")).status).toBe(204);
    expect(root((await month("2026-06")).expense.categories, "Food")).toMatchObject({
      planned: eur("1100.00"),
      overridden: false,
    });
  });

  it("clearing a month with no override is 204 too", async () => {
    expect((await clearOverride("Food", "2026-05")).status).toBe(204);
    expect((await clearOverride("Uncategorised", "2026-05")).status).toBe(204);
  });

  it("refuses a month without a monthly Budget: NOT_MONTHLY", async () => {
    for (const [name, at] of [
      ["Car insurance", "2026-05"],
      ["Food", "2025-12"],
      ["Transport", "2026-05"],
    ] as const) {
      const { status, body } = await setOverride(name, at, "10.00");
      expect(status).toBe(422);
      expect(body.reason).toBe("NOT_MONTHLY");
    }
  });

  it("checks the amount before the month", async () => {
    expect((await setOverride("Car insurance", "2026-05", "-5")).body.reason).toBe(
      "NEGATIVE_AMOUNT",
    );
  });
});

describe("GET …/budget-months/{month}", () => {
  it("plans monthly roots, shows a yearly root's actual alone, and leaves yearly roots out of the nets", async () => {
    const view = await month("2026-12");
    expect(view.month).toBe("2026-12");
    expect(view.currency).toBe("EUR");
    expect(view.income.categories).toEqual([
      {
        category_id: ids["Salary"],
        name: "Salary",
        period: "MONTHLY",
        planned: eur("3200.00"),
        overridden: false,
        actual: eur("0.00"),
        remaining: eur("3200.00"),
        children: [],
      },
    ]);
    expect(view.expense.categories).toEqual([
      {
        category_id: ids["Car insurance"],
        name: "Car insurance",
        period: "YEARLY",
        overridden: false,
        actual: eur("0.00"),
        children: [],
      },
      {
        category_id: ids["Food"],
        name: "Food",
        period: "MONTHLY",
        planned: eur("1500.00"),
        overridden: true,
        actual: eur("0.00"),
        remaining: eur("1500.00"),
        children: [],
      },
    ]);
    expect(view.expense.planned_total).toEqual(eur("1500.00"));
    expect(view.planned_net).toEqual(eur("1700.00"));
    expect(view.uncategorised).toEqual({ money_in: eur("0.00"), money_out: eur("0.00") });
    expect(view.not_converted).toEqual([]);
  });

  it("rolls actuals up to each root, with unbudgeted roots, children with activity, and the notes", async () => {
    const view = await month("2026-11");
    const food = root(view.expense.categories, "Food");
    expect(food?.children.map(({ name }) => name)).toEqual(["Eating out", "Groceries"]);
    const children = (food?.children ?? []).reduce(
      (sum, { actual }) => sum + Number(actual.amount),
      0,
    );
    expect(Number(food?.actual.amount)).toBeCloseTo(children, 2);
    expect(Number(food?.remaining?.amount)).toBeCloseTo(1100 - Number(food?.actual.amount), 2);
    for (const name of ["Housing", "Transport"]) {
      expect(root(view.expense.categories, name)).toMatchObject({
        period: null,
        overridden: false,
      });
      expect(root(view.expense.categories, name)?.planned).toBeUndefined();
    }
    expect(view.expense.categories.map(({ name }) => name)).toEqual([
      "Car insurance",
      "Food",
      "Housing",
      "Transport",
    ]);
    const actualTotal = view.expense.categories.reduce(
      (sum, { actual }) => sum + Number(actual.amount),
      0,
    );
    expect(Number(view.expense.actual_total.amount)).toBeCloseTo(actualTotal, 2);
    expect(Number(view.uncategorised.money_out.amount)).toBeGreaterThan(0);
    expect(view.not_converted).toEqual([
      {
        currency: "USD",
        money_in: { amount: "0.00", currency: "USD" },
        money_out: { amount: "19.99", currency: "USD" },
      },
    ]);
  });

  it("counts a Transaction in its Transaction date's month and a reversal with its original", async () => {
    // Main's reversed Coolblue pair (2026-10-26) is Uncategorised and nets out.
    expect((await month("2026-10")).uncategorised).toEqual({
      money_in: eur("0.00"),
      money_out: eur("0.00"),
    });
    // Main's Opening balance (2026-01-01) never counts: January has its salary only.
    expect(root((await month("2026-01")).income.categories, "Salary")?.actual).toEqual(
      eur("3200.00"),
    );
  });

  it("is 404 for another Household and 400 for a malformed month", async () => {
    expect(
      (
        await call(
          "GET",
          `/realms/${seededRealm.id}/households/0190f5f2-7c00-7000-8000-000000000009/budget-months/2026-11`,
        )
      ).status,
    ).toBe(404);
    expect(
      (await call("GET", `/realms/${seededRealm.id}/households/${home}/budget-months/2026-1`))
        .status,
    ).toBe(400);
  });

  it("is empty for a month with nothing planned or spent", async () => {
    const view = await month("2025-06");
    expect(view.income.categories).toEqual([]);
    expect(view.expense.categories).toEqual([]);
    expect(view.actual_net).toEqual(eur("0.00"));
  });
});

describe("GET …/budget-years/{year}", () => {
  it("plans monthly and yearly roots alike and counts both in the nets", async () => {
    const view = await year("2026");
    expect(view.year).toBe(2026);
    expect(root(view.expense.categories, "Food")).toMatchObject({
      period: "MONTHLY",
      planned: eur("13300.00"),
      overridden: true,
    });
    expect(root(view.expense.categories, "Car insurance")).toMatchObject({
      period: "YEARLY",
      planned: eur("1200.00"),
      actual: eur("0.00"),
      remaining: eur("1200.00"),
    });
    expect(root(view.income.categories, "Salary")?.planned).toEqual(eur("38400.00"));
    expect(view.expense.planned_total).toEqual(eur("14500.00"));
    expect(view.planned_net).toEqual(eur("23900.00"));
    const net = Number(view.income.actual_total.amount) - Number(view.expense.actual_total.amount);
    expect(Number(view.actual_net.amount)).toBeCloseTo(net, 2);
    expect(view.not_converted).toHaveLength(1);
  });

  it("is 400 for a malformed year", async () => {
    expect(
      (await call("GET", `/realms/${seededRealm.id}/households/${home}/budget-years/26`)).status,
    ).toBe(400);
  });
});

describe("the month view against the Ledger", () => {
  it("moves when a Transaction's Category changes", async () => {
    const before = root((await month("2026-11")).expense.categories, "Housing")?.actual.amount;
    const { body } = await call<{ items: { transaction_id: string; category_name?: string }[] }>(
      "GET",
      `/realms/${seededRealm.id}/households/${home}/accounts/${main}/transactions?booking_month=2026-11&limit=200`,
    );
    const rent = body.items.find(({ category_name }) => category_name === "Rent");
    await call(
      "PATCH",
      `/realms/${seededRealm.id}/households/${home}/transactions/${rent?.transaction_id ?? ""}`,
      `{"category_id":"${ids["Transport"] ?? ""}"}`,
    );
    const after = root((await month("2026-11")).expense.categories, "Housing");
    expect(before).toBe("1150.00");
    expect(after).toBeUndefined();
  });
});
