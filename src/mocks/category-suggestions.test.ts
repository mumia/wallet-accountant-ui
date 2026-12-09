// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { components } from "../api/schema.gen";
import { descriptionKey, similarity, similarityThreshold } from "./category-suggestions";
import { fixtureRuleIds, seededRealm } from "./db";

const api = "http://localhost/api";
const home = "0190f5f2-7c00-7000-8000-000000000001";
const main = "0190f5f2-7c00-7000-8000-000000000101";
const savings = "0190f5f2-7c00-7000-8000-000000000103";

type Category = components["schemas"]["Category"];
type ImportedTransaction = components["schemas"]["ImportedTransaction"];
type RuleWritten = components["schemas"]["RuleWritten"];

/** Main's pending rows (src/mocks/db.ts). */
const rows = {
  ikea: "0190f5f2-7c00-7000-8000-000000000501",
  jumbo: "0190f5f2-7c00-7000-8000-000000000505",
  bol: "0190f5f2-7c00-7000-8000-000000000506",
  cafe: "0190f5f2-7c00-7000-8000-000000000507",
  ns: "0190f5f2-7c00-7000-8000-000000000508",
  tikkie: "0190f5f2-7c00-7000-8000-000000000509",
  cafeLua: "0190f5f2-7c00-7000-8000-000000000510",
  salary: "0190f5f2-7c00-7000-8000-000000000511",
  vattenfall: "0190f5f2-7c00-7000-8000-000000000512",
};

async function call(method: string, path: string, body?: unknown) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text === "" ? undefined : (JSON.parse(text) as unknown) };
}

/** Home's Category ID by name; the IDs change with each reset of the mock. */
async function category(name: string): Promise<string> {
  const { body } = await call("GET", `/realms/${seededRealm.id}/households/${home}/categories`);
  const found = (body as { items: (Category & { children?: Category[] })[] }).items
    .flatMap((node) => [node, ...(node.children ?? [])])
    .find((candidate) => candidate.name === name);
  if (found === undefined) {
    throw new Error(`No Category ${name}`);
  }
  return found.category_id;
}

async function listed(account = main): Promise<ImportedTransaction[]> {
  const { body } = await call(
    "GET",
    `/realms/${seededRealm.id}/households/${home}/accounts/${account}/imported-transactions?limit=200`,
  );
  return (body as { items: ImportedTransaction[] }).items;
}

/** A row's suggestions as "Category SOURCE [Rule IDs]". */
async function suggested(row: string, account = main): Promise<string[]> {
  const found = (await listed(account)).find(
    ({ imported_transaction_id }) => imported_transaction_id === row,
  );
  if (found === undefined) {
    throw new Error(`No row ${row}`);
  }
  const names = new Map<string, string>();
  for (const name of [
    "Food",
    "Groceries",
    "Eating out",
    "Housing",
    "Rent",
    "Transport",
    "Salary",
  ]) {
    names.set(await category(name), name);
  }
  return (found.category_suggestions ?? []).map(({ category_id, source, rule_ids }) =>
    [names.get(category_id) ?? category_id, source, ...(rule_ids ?? [])].join(" "),
  );
}

const rule = async (change: Record<string, unknown>) =>
  call("POST", `/realms/${seededRealm.id}/households/${home}/rules`, {
    name: "A Rule",
    enabled: true,
    conditions: { party: { operator: "CONTAINS", value: "x" } },
    category_id: await category("Transport"),
    ...change,
  });

describe("similarity, as pg_trgm's", () => {
  it("is 1 for the same words, 0 for none in common", () => {
    expect(similarity("jumbo", "jumbo")).toBe(1);
    expect(similarity("ikea", "albert heijn")).toBe(0);
  });

  it("counts shared trigrams of each word over all of them", () => {
    // "ns reizen" against "ns reizigers": 7 shared of 16.
    expect(similarity("ns reizen", "ns reizigers")).toBeCloseTo(7 / 16);
    expect(similarity("grand cafe de jaren", "cafe de jaren")).toBeGreaterThan(similarityThreshold);
    expect(similarity("bakkerij de jaren", "cafe de jaren")).toBeLessThan(similarityThreshold);
  });

  it("compares descriptions without digits", () => {
    expect(descriptionKey("  Card  payment 2111 ")).toBe("card payment");
  });
});

describe("the seeded suggestions", () => {
  it("gives each of Main's pending rows its own case", async () => {
    expect(await suggested(rows.jumbo)).toEqual(["Groceries LEARNED"]);
    // Two Rules agree on Groceries; Bol.com household disagrees.
    expect(await suggested(rows.bol)).toEqual([
      `Groceries RULE ${fixtureRuleIds.bol} ${fixtureRuleIds.online}`,
      `Housing RULE ${fixtureRuleIds.bolHome}`,
    ]);
    expect(await suggested(rows.cafe)).toEqual([
      "Eating out SIMILAR",
      "Food SIMILAR",
      "Groceries SIMILAR",
    ]);
    expect(await suggested(rows.ns)).toEqual(["Transport SIMILAR"]);
    expect(await suggested(rows.salary)).toEqual([`Salary RULE ${fixtureRuleIds.salary}`]);
    for (const none of [rows.ikea, rows.cafeLua, rows.vattenfall]) {
      expect(await suggested(none)).toEqual([]);
    }
  });

  it("learns only from the row's direction", async () => {
    // Tikkie from Sam is money in; Main's earlier Tikkies were money out.
    expect(await suggested(rows.tikkie)).toEqual([]);
  });
});

describe("Rule suggestions", () => {
  it("match ignoring case, accents and repeated spaces, before anything learned", async () => {
    const { body } = await rule({
      name: "Jumbo",
      conditions: { description: { operator: "EQUALS", value: "  JÚMBO " } },
      category_id: await category("Food"),
    });
    const { rule_id } = (body as RuleWritten).rule;

    expect(await suggested(rows.jumbo)).toEqual([`Food RULE ${rule_id}`]);
  });

  it("skip a Rule whose Category doesn't fit the row's direction", async () => {
    // An Expense Rule on money in suggests nothing; the row falls through.
    await rule({
      name: "Tikkie",
      conditions: { description: { operator: "STARTS_WITH", value: "tikkie" } },
      category_id: await category("Eating out"),
    });
    expect(await suggested(rows.tikkie)).toEqual([]);
  });

  it("leave out a disabled Rule, and a Party condition never holds without a Party", async () => {
    await call(
      "PATCH",
      `/realms/${seededRealm.id}/households/${home}/rules/${fixtureRuleIds.salary}`,
      { enabled: false },
    );
    await rule({ name: "Ikea", conditions: { party: { operator: "CONTAINS", value: "ikea" } } });

    expect(await suggested(rows.salary)).toEqual([]);
    expect(await suggested(rows.ikea)).toEqual([]);
  });

  it("only on the Rule's Account", async () => {
    await rule({
      name: "Interest",
      conditions: { description: { operator: "EQUALS", value: "interest" }, account_id: main },
      category_id: await category("Salary"),
    });
    const interest = "0190f5f2-7c00-7000-8000-000000000704";
    expect(await suggested(interest, savings)).toEqual([]);
  });
});

describe("the Category source an Accept records", () => {
  const accept = (row: string, body: unknown) =>
    call(
      "POST",
      `/realms/${seededRealm.id}/households/${home}/imported-transactions/${row}/accept`,
      body,
    );
  const sourceOf = async (row: string) =>
    (await listed()).find(({ imported_transaction_id }) => imported_transaction_id === row)
      ?.category_source;

  it("names the Rules for a Rule's suggestion", async () => {
    await accept(rows.bol, { category_id: await category("Housing") });
    expect(await sourceOf(rows.bol)).toEqual({ kind: "RULE", rule_ids: [fixtureRuleIds.bolHome] });
  });

  it("is Learned for a learned or similar suggestion", async () => {
    await accept(rows.jumbo, { category_id: await category("Groceries") });
    await accept(rows.cafe, { category_id: await category("Food") });
    expect(await sourceOf(rows.jumbo)).toEqual({ kind: "LEARNED" });
    expect(await sourceOf(rows.cafe)).toEqual({ kind: "LEARNED" });
  });

  it("is Manual for any other Category, and none for Uncategorised", async () => {
    await accept(rows.ns, { category_id: await category("Food") });
    await accept(rows.ikea, {});
    expect(await sourceOf(rows.ns)).toEqual({ kind: "MANUAL" });
    expect(await sourceOf(rows.ikea)).toBeUndefined();
  });
});
