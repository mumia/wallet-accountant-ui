// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { components } from "../api/schema.gen";
import { mockDb } from "../test/server";

const api = "http://localhost/api";
const home = "0190f5f2-7c00-7000-8000-000000000001";
const main = "0190f5f2-7c00-7000-8000-000000000101";
const savings = "0190f5f2-7c00-7000-8000-000000000103";
// Main's Accepted rows of October (src/mocks/db.ts `mainHistory`), and their Transactions.
const eetcafe = "0190f5f2-7c00-7000-8000-000000000553";
const deli = "0190f5f2-7c00-7000-8000-000000000554";
const deliTransaction = "0190f5f2-7c00-7000-8000-000000000954";
/** Main's Pending "Tikkie from Sam", 15.00. */
const tikkie = "0190f5f2-7c00-7000-8000-000000000509";

type RulePreview = components["schemas"]["RulePreview"];
type RuleWritten = components["schemas"]["RuleWritten"];
type RuleConflictProblem = components["schemas"]["RuleConflictProblem"];
type Category = components["schemas"]["Category"];

interface Reply<T> {
  status: number;
  body: T;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<Reply<T>> {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: (text === "" ? undefined : JSON.parse(text)) as T };
}

/** Home's Category ID by name. */
function category(name: string): string {
  const found = (mockDb.read().categories[home] ?? []).find(
    (candidate: Category) => candidate.name === name,
  );
  if (found === undefined) {
    throw new Error(`No Category ${name}`);
  }
  return found.category_id;
}

const rules = `/households/${home}/rules`;
const jaren = { description: { operator: "CONTAINS", value: "jaren" } };

const preview = (body: Record<string, unknown>, query = "") =>
  call<RulePreview>("POST", `/households/${home}/rule-previews${query}`, body);

/** The Category name of Main's Transaction `transactionId` now. */
const categoryOf = (transactionId: string) =>
  mockDb.read().transactions[main]?.find(({ transaction_id }) => transaction_id === transactionId)
    ?.category_name;

const rowOf = (importedTransactionId: string) =>
  mockDb
    .read()
    .importedRows?.[main]?.find(
      ({ imported_transaction_id }) => imported_transaction_id === importedTransactionId,
    );

describe("POST …/rule-previews", () => {
  it("lists the Accepted rows it recategorises, latest first, a page at a time", async () => {
    const first = await preview(
      { conditions: jaren, category_id: category("Eating out") },
      "?limit=1",
    );

    expect(first.status).toBe(200);
    expect(first.body.count).toBe(2);
    expect(first.body.items).toEqual([
      expect.objectContaining({
        imported_transaction_id: deli,
        transaction_id: deliTransaction,
        account_id: main,
        booking_date: "2026-10-16",
        description: "De Jaren Deli",
        current_category_id: category("Groceries"),
        new_category_id: category("Eating out"),
        overlapping_rule_ids: [],
      }),
    ]);
    // "Grand Café de Jaren" is in Eating out already.
    const second = await preview(
      { conditions: jaren, category_id: category("Eating out") },
      `?limit=1&cursor=${first.body.next_cursor ?? ""}`,
    );
    expect(second.body.items.map(({ imported_transaction_id }) => imported_transaction_id)).toEqual(
      [eetcafe],
    );
    expect(second.body.next_cursor).toBeUndefined();
  });

  it("leaves out a Category the member changed by hand", async () => {
    await call("PATCH", `/households/${home}/transactions/${deliTransaction}`, {
      category_id: category("Food"),
    });
    expect(rowOf(deli)?.category_source).toEqual({ kind: "MANUAL" });

    const { body } = await preview({ conditions: jaren, category_id: category("Eating out") });

    expect(body.count).toBe(1);
  });

  it("leaves out a Transfer leg", async () => {
    const tikkieRule = {
      conditions: { description: { operator: "CONTAINS", value: "tikkie" } },
      category_id: category("Salary"),
    };
    await call("POST", `/households/${home}/imported-transactions/${tikkie}/accept`, {
      transfer_account_id: savings,
    });

    expect((await preview(tikkieRule)).body.count).toBe(0);
  });

  it("counts an Uncategorised row, and leaves out a Category that doesn't fit", async () => {
    await call("POST", `/households/${home}/imported-transactions/${tikkie}/accept`, {});
    const tikkieRule = { conditions: { description: { operator: "CONTAINS", value: "tikkie" } } };

    expect((await preview({ ...tikkieRule, category_id: category("Salary") })).body.count).toBe(1);
    expect((await preview({ ...tikkieRule, category_id: category("Groceries") })).body.count).toBe(
      0,
    );
  });

  it("names the other enabled Rules that match, but not the one previewed", async () => {
    const { body: written } = await call<RuleWritten>("POST", rules, {
      name: "Jaren",
      enabled: true,
      conditions: jaren,
      category_id: category("Food"),
    });
    const deliRule = {
      conditions: { description: { operator: "CONTAINS", value: "deli" } },
      category_id: category("Eating out"),
    };

    expect((await preview(deliRule)).body.items[0]?.overlapping_rule_ids).toEqual([
      written.rule.rule_id,
    ]);
    expect(
      (await preview({ ...deliRule, rule_id: written.rule.rule_id })).body.items[0]
        ?.overlapping_rule_ids,
    ).toEqual([]);
  });

  it("refuses a definition as a create does, and an unknown Rule", async () => {
    const refused = await preview({ conditions: {}, category_id: category("Eating out") });
    expect(refused.status).toBe(422);
    expect(
      (
        await preview({
          rule_id: "0190f5f2-7c00-7000-8000-0000000009ff",
          conditions: jaren,
          category_id: category("Eating out"),
        })
      ).status,
    ).toBe(404);
  });
});

describe("applying a Rule", () => {
  const create = (extra: Record<string, unknown>) =>
    call<RuleWritten & RuleConflictProblem>("POST", rules, {
      name: "Jaren",
      enabled: true,
      conditions: jaren,
      category_id: category("Eating out"),
      ...extra,
    });

  it("recategorises on create with the preview's count, and records a Rule application", async () => {
    const { status, body } = await create({ apply_retroactively: true, expected_count: 2 });

    expect(status).toBe(201);
    expect(body.rule_application_id).toBeDefined();
    expect(categoryOf(deliTransaction)).toBe("Eating out");
    expect(rowOf(deli)?.category_source).toEqual({ kind: "RULE", rule_ids: [body.rule.rule_id] });
    const [application] = mockDb.read().ruleApplications?.[home] ?? [];
    expect(application).toMatchObject({
      rule_application_id: body.rule_application_id,
      rule_id: body.rule.rule_id,
      count: 2,
    });
    expect(application?.items).toContainEqual({
      imported_transaction_id: deli,
      transaction_id: deliTransaction,
      previous_category_id: category("Groceries"),
      applied_category_id: category("Eating out"),
      outcome: "APPLIED",
    });
  });

  it("is 409 stale when the count changed, and saves nothing", async () => {
    const { status, body } = await create({ apply_retroactively: true, expected_count: 1 });

    expect(status).toBe(409);
    expect(body).toMatchObject({
      type: "/problems/rule-preview-stale",
      expected_count: 1,
      count: 2,
    });
    expect(mockDb.read().rules?.[home]?.map(({ name }) => name)).not.toContain("Jaren");
    expect(categoryOf(deliTransaction)).toBe("Groceries");
  });

  it("applies a change to the Category; a stale one changes nothing", async () => {
    const { body } = await create({});
    const path = `${rules}/${body.rule.rule_id}`;

    const stale = await call<RuleConflictProblem>("PATCH", path, {
      name: "Jaren cafés",
      category_id: category("Groceries"),
      expected_count: 0,
    });
    expect(stale.status).toBe(409);
    // Grand Café de Jaren and Eetcafé de Jaren; De Jaren Deli is in Groceries already.
    expect(stale.body.count).toBe(2);
    expect(mockDb.read().rules?.[home]?.find(({ name }) => name === "Jaren")).toBeDefined();

    const changed = await call<RuleWritten>("PATCH", path, {
      category_id: category("Groceries"),
      expected_count: 2,
    });
    expect(changed.status).toBe(200);
    expect(changed.body.rule.category_id).toBe(category("Groceries"));
    expect(changed.body.rule_application_id).toBeDefined();
  });

  it("changes with a count of 0 and records no Rule application", async () => {
    const { body } = await create({});

    const changed = await call<RuleWritten>("PATCH", `${rules}/${body.rule.rule_id}`, {
      conditions: { description: { operator: "EQUALS", value: "nothing like it" } },
      expected_count: 0,
    });

    expect(changed.status).toBe(200);
    expect(changed.body.rule_application_id).toBeUndefined();
    expect(mockDb.read().ruleApplications?.[home] ?? []).toEqual([]);
  });

  it("applies on enable with apply_retroactively, and not without", async () => {
    const { body } = await create({ enabled: false });
    const path = `${rules}/${body.rule.rule_id}`;

    await call("PATCH", path, { enabled: true });
    expect(categoryOf(deliTransaction)).toBe("Groceries");
    await call("PATCH", path, { enabled: false });

    const enabled = await call<RuleWritten>("PATCH", path, {
      enabled: true,
      apply_retroactively: true,
      expected_count: 2,
    });
    expect(enabled.status).toBe(200);
    expect(enabled.body.rule_application_id).toBeDefined();
    expect(categoryOf(deliTransaction)).toBe("Eating out");
  });

  it("overwrites another Rule's Category", async () => {
    await create({ apply_retroactively: true, expected_count: 2 });

    const { body } = await call<RuleWritten>("POST", rules, {
      name: "Deli",
      enabled: true,
      conditions: { description: { operator: "CONTAINS", value: "deli" } },
      category_id: category("Groceries"),
      apply_retroactively: true,
      expected_count: 1,
    });

    expect(body.rule_application_id).toBeDefined();
    expect(rowOf(deli)?.category_source).toEqual({ kind: "RULE", rule_ids: [body.rule.rule_id] });
  });
});
