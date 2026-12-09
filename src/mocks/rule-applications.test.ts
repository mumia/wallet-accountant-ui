// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { components } from "../api/schema.gen";
import { mockDb } from "../test/server";
import { seededRealm } from "./db";

const api = "http://localhost/api";
const home = "0190f5f2-7c00-7000-8000-000000000001";
const main = "0190f5f2-7c00-7000-8000-000000000101";
const savings = "0190f5f2-7c00-7000-8000-000000000103";
// Main's Accepted rows of October (src/mocks/db.ts `mainHistory`), and their Transactions.
const eetcafe = "0190f5f2-7c00-7000-8000-000000000553";
const deli = "0190f5f2-7c00-7000-8000-000000000554";
const deliTransaction = "0190f5f2-7c00-7000-8000-000000000954";
const eetcafeTransaction = "0190f5f2-7c00-7000-8000-000000000953";
/** Main's Accepted "Albert Heijn" of 2026-11-14, in Groceries, and its Transaction. */
const albertHeijn = "0190f5f2-7c00-7000-8000-000000000502";
const albertHeijnTransaction = "0190f5f2-7c00-7000-8000-000000000902";
/** The seeded Rule application, undone, of a Rule deleted since (src/mocks/db.ts). */
const seeded = "0190f5f2-7c00-7000-8000-000000000b01";
const mockUserId = "0190f5f2-7c00-7000-8000-0000000000aa";
/** Main's Pending "Tikkie from Sam", 15.00. */
const tikkie = "0190f5f2-7c00-7000-8000-000000000509";

type RulePreview = components["schemas"]["RulePreview"];
type RuleWritten = components["schemas"]["RuleWritten"];
type RuleConflictProblem = components["schemas"]["RuleConflictProblem"];
type Category = components["schemas"]["Category"];
type RuleApplicationPage = components["schemas"]["RuleApplicationPage"];
type RuleApplicationItemPage = components["schemas"]["RuleApplicationItemPage"];
type RuleApplicationUndo = components["schemas"]["RuleApplicationUndo"];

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

const rules = `/realms/${seededRealm.id}/households/${home}/rules`;
const jaren = { description: { operator: "CONTAINS", value: "jaren" } };

const preview = (body: Record<string, unknown>, query = "") =>
  call<RulePreview>(
    "POST",
    `/realms/${seededRealm.id}/households/${home}/rule-previews${query}`,
    body,
  );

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
    await call(
      "PATCH",
      `/realms/${seededRealm.id}/households/${home}/transactions/${deliTransaction}`,
      {
        category_id: category("Food"),
      },
    );
    expect(rowOf(deli)?.category_source).toEqual({ kind: "MANUAL" });

    const { body } = await preview({ conditions: jaren, category_id: category("Eating out") });

    expect(body.count).toBe(1);
  });

  it("leaves out a Transfer leg", async () => {
    const tikkieRule = {
      conditions: { description: { operator: "CONTAINS", value: "tikkie" } },
      category_id: category("Salary"),
    };
    await call(
      "POST",
      `/realms/${seededRealm.id}/households/${home}/imported-transactions/${tikkie}/accept`,
      {
        transfer_account_id: savings,
      },
    );

    expect((await preview(tikkieRule)).body.count).toBe(0);
  });

  it("counts an Uncategorised row, and leaves out a Category that doesn't fit", async () => {
    await call(
      "POST",
      `/realms/${seededRealm.id}/households/${home}/imported-transactions/${tikkie}/accept`,
      {},
    );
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
    const application = mockDb
      .read()
      .ruleApplications?.[home]?.find(
        ({ rule_application_id }) => rule_application_id === body.rule_application_id,
      );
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
    const before = mockDb.read().ruleApplications?.[home];

    const changed = await call<RuleWritten>("PATCH", `${rules}/${body.rule.rule_id}`, {
      conditions: { description: { operator: "EQUALS", value: "nothing like it" } },
      expected_count: 0,
    });

    expect(changed.status).toBe(200);
    expect(changed.body.rule_application_id).toBeUndefined();
    expect(mockDb.read().ruleApplications?.[home]).toEqual(before);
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

const applications = `/realms/${seededRealm.id}/households/${home}/rule-applications`;

/** A Rule named `name` whose description contains `text`, applied to its `count` rows in `categoryName`. */
async function applied(name: string, text: string, categoryName: string, count: number) {
  const { body } = await call<RuleWritten>("POST", rules, {
    name,
    enabled: true,
    conditions: { description: { operator: "CONTAINS", value: text } },
    category_id: category(categoryName),
    apply_retroactively: true,
    expected_count: count,
  });
  const id = body.rule_application_id;
  if (id === undefined) {
    throw new Error(`${name} applied to nothing`);
  }
  return { ruleId: body.rule.rule_id, applicationId: id };
}

const undo = (applicationId: string) =>
  call<RuleApplicationUndo>("POST", `${applications}/${applicationId}/undo`);

const items = async (applicationId: string) =>
  (await call<RuleApplicationItemPage>("GET", `${applications}/${applicationId}/items`)).body.items;

describe("GET …/rule-applications", () => {
  it("lists them newest first without their items, a deleted Rule's included", async () => {
    const { applicationId, ruleId } = await applied("Jaren", "jaren", "Eating out", 2);

    const { status, body } = await call<RuleApplicationPage>("GET", applications);

    expect(status).toBe(200);
    expect(body.items.map(({ rule_application_id }) => rule_application_id)).toEqual([
      applicationId,
      seeded,
    ]);
    expect(body.items[0]).toEqual({
      rule_application_id: applicationId,
      rule_id: ruleId,
      applied_at: expect.any(String) as unknown,
      applied_by: mockUserId,
      count: 2,
    });
    expect(body.items[1]).toMatchObject({ undone_by: expect.any(String) as unknown });
    expect(body.items[1]).not.toHaveProperty("items");
  });

  it("keeps only one Rule's, and pages with a cursor", async () => {
    const { applicationId, ruleId } = await applied("Jaren", "jaren", "Eating out", 2);

    const filtered = await call<RuleApplicationPage>("GET", `${applications}?rule_id=${ruleId}`);
    expect(filtered.body.items.map(({ rule_application_id }) => rule_application_id)).toEqual([
      applicationId,
    ]);

    const first = await call<RuleApplicationPage>("GET", `${applications}?limit=1`);
    expect(first.body.items).toHaveLength(1);
    const second = await call<RuleApplicationPage>(
      "GET",
      `${applications}?limit=1&cursor=${first.body.next_cursor ?? ""}`,
    );
    expect(second.body.items.map(({ rule_application_id }) => rule_application_id)).toEqual([
      seeded,
    ]);
    expect(second.body.next_cursor).toBeUndefined();
  });

  it("lists an application's items in the order recorded; an unknown one is 404", async () => {
    expect((await items(seeded)).map(({ outcome }) => outcome)).toEqual([
      "RESTORED",
      "SKIPPED_CLOSED_MONTH",
      "SKIPPED_CHANGED",
      "SKIPPED_REVERSED",
    ]);
    const unknown = await call("GET", `${applications}/${crypto.randomUUID()}/items`);
    expect(unknown.status).toBe(404);
  });
});

describe("POST …/rule-applications/{id}/undo", () => {
  it("restores each Category and source, once", async () => {
    const { applicationId } = await applied("Jaren", "jaren", "Eating out", 2);

    const { status, body } = await undo(applicationId);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      restored: 2,
      skipped: 0,
      rule_application: { rule_application_id: applicationId, undone_by: mockUserId },
    });
    expect(body.rule_application.undone_at).toBeDefined();
    expect(categoryOf(deliTransaction)).toBe("Groceries");
    expect(categoryOf(eetcafeTransaction)).toBe("Food");
    expect(rowOf(deli)?.category_source).toBeUndefined();
    expect((await items(applicationId)).map(({ outcome }) => outcome)).toEqual([
      "RESTORED",
      "RESTORED",
    ]);

    const again = await undo(applicationId);
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ type: "/problems/rule-application-undone" });
  });

  it("leaves a Category changed since as it is", async () => {
    const { applicationId } = await applied("Jaren", "jaren", "Eating out", 2);
    await call(
      "PATCH",
      `/realms/${seededRealm.id}/households/${home}/transactions/${eetcafeTransaction}`,
      {
        category_id: category("Groceries"),
      },
    );

    const { body } = await undo(applicationId);

    expect(body).toMatchObject({ restored: 1, skipped: 1 });
    expect(categoryOf(eetcafeTransaction)).toBe("Groceries");
    expect(
      (await items(applicationId)).find(
        ({ transaction_id }) => transaction_id === eetcafeTransaction,
      )?.outcome,
    ).toBe("SKIPPED_CHANGED");
  });

  it("leaves a row no longer Accepted as it is", async () => {
    const { applicationId } = await applied("Albert", "albert", "Eating out", 1);
    await call(
      "POST",
      `/realms/${seededRealm.id}/households/${home}/transactions/${albertHeijnTransaction}/reverse`,
      {},
    );
    expect(rowOf(albertHeijn)?.state).toBe("PENDING");

    const { body } = await undo(applicationId);

    expect(body).toMatchObject({ restored: 0, skipped: 1 });
    expect((await items(applicationId))[0]?.outcome).toBe("SKIPPED_REVERSED");
  });

  it("leaves a row that was Uncategorised in a month closed since as it is", async () => {
    await call(
      "POST",
      `/realms/${seededRealm.id}/households/${home}/imported-transactions/${tikkie}/accept`,
      {},
    );
    const { applicationId } = await applied("Tikkie", "tikkie", "Salary", 1);
    const state = mockDb.read();
    mockDb.write({
      ...state,
      accounts: {
        ...state.accounts,
        [home]: (state.accounts[home] ?? []).map((account) =>
          account.account_id === main ? { ...account, open_month: "2026-12" } : account,
        ),
      },
    });

    const { body } = await undo(applicationId);

    expect(body).toMatchObject({ restored: 0, skipped: 1 });
    expect((await items(applicationId))[0]?.outcome).toBe("SKIPPED_CLOSED_MONTH");
  });

  it("is 404 for an unknown Rule application", async () => {
    expect((await undo(crypto.randomUUID())).status).toBe(404);
  });
});
