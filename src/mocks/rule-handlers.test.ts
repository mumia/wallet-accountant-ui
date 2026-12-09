// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { components } from "../api/schema.gen";
import { fixtureRuleIds, seededRealm } from "./db";
import { normalise } from "./rule-handlers";

const api = "http://localhost/api";
const home = "0190f5f2-7c00-7000-8000-000000000001";
const main = "0190f5f2-7c00-7000-8000-000000000101";

type Rule = components["schemas"]["Rule"];
type RulePage = components["schemas"]["RulePage"];
type RuleWritten = components["schemas"]["RuleWritten"];
type RuleProblem = components["schemas"]["RuleProblem"];
type Category = components["schemas"]["Category"];

interface Reply<T> {
  status: number;
  body: T;
}

async function call(method: string, path: string, body?: unknown): Promise<Reply<unknown>> {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text === "" ? undefined : (JSON.parse(text) as unknown) };
}

/** Home's Category ID by name. */
async function category(name: string): Promise<string> {
  const { body } = await (call(
    "GET",
    `/realms/${seededRealm.id}/households/${home}/categories`,
  ) as Promise<Reply<{ items: (Category & { children?: Category[] })[] }>>);
  const flat = body.items.flatMap((node) => [node, ...(node.children ?? [])]);
  const found = flat.find((candidate) => candidate.name === name);
  if (found === undefined) {
    throw new Error(`No Category ${name}`);
  }
  return found.category_id;
}

const rules = `/realms/${seededRealm.id}/households/${home}/rules`;
const names = async () =>
  (await (call("GET", `${rules}?limit=200`) as Promise<Reply<RulePage>>)).body.items.map(
    ({ name }) => name,
  );

async function create(change: Record<string, unknown> = {}) {
  return call("POST", rules, {
    name: "Supermarket",
    enabled: true,
    conditions: { party: { operator: "CONTAINS", value: " mercadona " }, direction: "OUT" },
    category_id: await category("Groceries"),
    ...change,
  }) as Promise<Reply<RuleWritten & RuleProblem>>;
}

describe("normalise", () => {
  it("ignores case, accents and repeated spaces", () => {
    expect(normalise("  Café   DE Jaren ")).toBe("cafe de jaren");
  });
});

describe("GET …/rules", () => {
  it("lists Home's Rules by name, a page at a time", async () => {
    expect(await names()).toEqual(["Bol.com", "Bol.com household", "Online shops", "Salary"]);

    const first = await (call("GET", `${rules}?limit=3`) as Promise<Reply<RulePage>>);
    expect(first.body.items).toHaveLength(3);
    const second = await (call(
      "GET",
      `${rules}?limit=3&cursor=${first.body.next_cursor ?? ""}`,
    ) as Promise<Reply<RulePage>>);
    expect(second.body.items.map(({ name }) => name)).toEqual(["Salary"]);
    expect(second.body.next_cursor).toBeUndefined();
  });

  it("is 404 for a Household the User isn't a member of", async () => {
    const { status } = await call(
      "GET",
      `/realms/${seededRealm.id}/households/0190f5f2-7c00-7000-8000-0000000000ff/rules`,
    );
    expect(status).toBe(404);
  });
});

describe("POST …/rules", () => {
  it("creates a Rule with its text values trimmed, and lists it", async () => {
    const { status, body } = await create();

    expect(status).toBe(201);
    expect(body.rule).toMatchObject({
      name: "Supermarket",
      enabled: true,
      conditions: { party: { operator: "CONTAINS", value: "mercadona" }, direction: "OUT" },
    });
    expect(body.rule_application_id).toBeUndefined();
    expect(await names()).toContain("Supermarket");
    const got = await (call("GET", `${rules}/${body.rule.rule_id}`) as Promise<Reply<Rule>>);
    expect(got.body).toEqual(body.rule);
  });

  it("refuses a name another Rule has, ignoring case and accents", async () => {
    const { status, body } = await create({ name: " bol.cóm " });

    expect(status).toBe(409);
    expect(body).toMatchObject({
      type: "/problems/rule-name-taken",
      detail: 'The Household already has a Rule named "bol.cóm", ignoring case and accents.',
    });
  });

  it("refuses each invalid definition with its reason", async () => {
    const reason = async (change: Record<string, unknown>) => {
      const { status, body } = await create(change);
      expect(status).toBe(422);
      return body.reason;
    };
    expect(await reason({ name: "   " })).toBe("INVALID_NAME");
    expect(await reason({ conditions: { direction: "OUT" } })).toBe("NO_TEXT_CONDITION");
    expect(await reason({ conditions: { description: { operator: "EQUALS", value: "  " } } })).toBe(
      "EMPTY_VALUE",
    );
    expect(await reason({ conditions: { party: { operator: "LIKE", value: "x" } } })).toBe(
      "UNKNOWN_OPERATOR",
    );
    expect(
      await reason({ conditions: { party: { operator: "EQUALS", value: "x" }, direction: "IN" } }),
    ).toBe("DIRECTION_CATEGORY_KIND");
    expect(
      await reason({
        conditions: {
          party: { operator: "EQUALS", value: "x" },
          account_id: "0190f5f2-7c00-7000-8000-0000000009ff",
        },
      }),
    ).toBe("UNKNOWN_ACCOUNT");
  });

  it("refuses an Internal or unknown Category", async () => {
    const internal = await create({ category_id: await category("Uncategorised") });
    expect(internal.status).toBe(422);
    expect(internal.body.type).toBe("/problems/internal-category");

    const unknown = await create({ category_id: "0190f5f2-7c00-7000-8000-0000000009ff" });
    expect(unknown.status).toBe(422);
    expect(unknown.body.type).toBe("/problems/invalid-category");
  });

  it("is 400 for a name or value past the schema's bounds, or an expected_count with no apply", async () => {
    expect((await create({ name: "a".repeat(101) })).status).toBe(400);
    expect(
      (await create({ conditions: { party: { operator: "EQUALS", value: "x".repeat(201) } } }))
        .status,
    ).toBe(400);
    expect((await create({ expected_count: 0 })).status).toBe(400);
    expect((await create({ apply_retroactively: true })).status).toBe(400);
  });
});

describe("PATCH …/rules/{rule_id}", () => {
  const salary = `${rules}/${fixtureRuleIds.salary}`;

  it("renames, disables and enables, keeping the rest", async () => {
    const renamed = await (call("PATCH", salary, { name: " Pay " }) as Promise<Reply<RuleWritten>>);
    expect(renamed.status).toBe(200);
    expect(renamed.body.rule).toMatchObject({
      name: "Pay",
      enabled: true,
      conditions: { description: { operator: "STARTS_WITH", value: "salary" }, account_id: main },
    });

    const disabled = await (call("PATCH", salary, { enabled: false }) as Promise<
      Reply<RuleWritten>
    >);
    expect(disabled.body.rule.enabled).toBe(false);
    const enabled = await (call("PATCH", salary, { enabled: true }) as Promise<Reply<RuleWritten>>);
    expect(enabled.body.rule).toMatchObject({ name: "Pay", enabled: true });
  });

  it("refuses another Rule's name, but not its own in another case", async () => {
    const taken = await (call("PATCH", salary, { name: "online SHOPS" }) as Promise<
      Reply<RuleProblem>
    >);
    expect(taken.status).toBe(409);
    expect((await call("PATCH", salary, { name: "SALARY" })).status).toBe(200);
  });

  it("is 400 for apply_retroactively unless enabling, and for expected_count with no apply", async () => {
    expect((await call("PATCH", salary, { apply_retroactively: true })).status).toBe(400);
    expect((await call("PATCH", salary, { name: "Pay", expected_count: 3 })).status).toBe(400);
    expect(
      (
        await call("PATCH", salary, {
          conditions: { description: { operator: "EQUALS", value: "x" } },
        })
      ).status,
    ).toBe(400);
  });

  it("refuses a change that makes the definition invalid", async () => {
    const categoryId = await category("Groceries");
    const { status, body } = (await call("PATCH", salary, {
      category_id: categoryId,
    })) as Reply<RuleProblem>;
    expect(status).toBe(422);
    expect(body.reason).toBe("DIRECTION_CATEGORY_KIND");
  });

  it("is 404 for a Rule that isn't there", async () => {
    const { status } = await call("PATCH", `${rules}/0190f5f2-7c00-7000-8000-0000000009ff`, {
      enabled: false,
    });
    expect(status).toBe(404);
  });
});

describe("DELETE …/rules/{rule_id}", () => {
  it("deletes the Rule: it's gone, and its name can be used again", async () => {
    const path = `${rules}/${fixtureRuleIds.online}`;
    expect((await call("DELETE", path)).status).toBe(204);

    expect((await call("GET", path)).status).toBe(404);
    expect((await call("DELETE", path)).status).toBe(404);
    expect(await names()).not.toContain("Online shops");
    expect((await create({ name: "Online shops" })).status).toBe(201);
  });
});
