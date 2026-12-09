// The mock API's Rules: list, get, create, change, enable, disable and
// delete, with the backend's checks in its order and its problems word for
// word (../wallet-accountant/internal/ingestion/adapters/http/rules.go,
// app/rules.go, domain/rule.go), and the preview and apply of a Rule to past
// Transactions, and the Rule applications that recorded and their undo
// (src/mocks/rule-applications.ts).
import type { components } from "../api/schema.gen";
import {
  isHouseholdMember,
  mockUserId,
  type MockDb,
  type MockState,
  type RuleApplicationRecord,
} from "./db";
import { badRequest, http } from "./http";
import {
  applicationUndone,
  applyRule,
  previewPage,
  previewStale,
  undoApplication,
  type RuleDefinition,
} from "./rule-applications";

type Problem = components["schemas"]["Problem"];
type Rule = components["schemas"]["Rule"];
type RuleApplication = components["schemas"]["RuleApplication"];
type RuleConditions = components["schemas"]["RuleConditions"];
type RuleProblem = components["schemas"]["RuleProblem"];
type RuleConflictProblem = components["schemas"]["RuleConflictProblem"];
type Reason = NonNullable<RuleProblem["reason"]>;

const notFound: Problem = { type: "about:blank", title: "Not Found", status: 404 };

const ruleDetails: Record<string, string> = {
  NO_TEXT_CONDITION: "A Rule needs a party or a description condition.",
  EMPTY_VALUE: "A party or description condition needs a value that isn't blank.",
  DIRECTION_CATEGORY_KIND: "IN can't go with an Expense Category, nor OUT with an Income one.",
  UNKNOWN_ACCOUNT: "The account_id isn't one of the Household's Accounts.",
  INVALID_NAME: "The name must be 1 to 100 characters, not counting spaces around it.",
  UNKNOWN_OPERATOR: "The operator must be EQUALS, CONTAINS or STARTS_WITH.",
  UNKNOWN_DIRECTION: "The direction must be IN or OUT.",
};

const invalidRule = (reason: Reason): RuleProblem => ({
  type: "/problems/invalid-rule",
  title: "Invalid Rule",
  status: 422,
  detail: ruleDetails[reason] ?? "",
  reason,
});

const internalCategory: RuleProblem = {
  type: "/problems/internal-category",
  title: "Internal Category",
  status: 422,
  detail:
    "A Rule suggests an Income or Expense Category; Internal Categories belong to the system.",
};

const invalidCategory: RuleProblem = {
  type: "/problems/invalid-category",
  title: "Invalid Category",
  status: 422,
  detail: "The category_id isn't one of the Household's Categories.",
};

const nameTaken = (name: string): RuleConflictProblem => ({
  type: "/problems/rule-name-taken",
  title: "Rule name taken",
  status: 409,
  detail: `The Household already has a Rule named "${name.trim()}", ignoring case and accents.`,
});

/**
 * How Rules compare text (domain.Normalise): lower case, accents removed,
 * every run of whitespace one space, trimmed.
 */
export function normalise(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .split(/\s+/u)
    .filter((word) => word !== "")
    .join(" ");
}

const operators = ["EQUALS", "CONTAINS", "STARTS_WITH"];

/** The request schema's bounds, which the backend checks before anything else. */
function outOfBounds(name: string | undefined, conditions: RuleConditions | undefined) {
  if (name !== undefined && (name.length === 0 || name.length > 100)) {
    return "name must be 1 to 100 characters.";
  }
  for (const text of [conditions?.party, conditions?.description]) {
    if (text !== undefined && text.value.length > 200) {
      return "a condition's value must be at most 200 characters.";
    }
  }
  return undefined;
}

/** The Rule's Category refusal (app.facts), or its kind. */
function categoryKind(
  state: MockState,
  householdId: string,
  categoryId: string,
): RuleProblem | string {
  const category = (state.categories[householdId] ?? []).find(
    ({ category_id }) => category_id === categoryId,
  );
  if (category === undefined) {
    return invalidCategory;
  }
  return category.kind === "INTERNAL" ? internalCategory : category.kind;
}

/** The definition kept (text values trimmed), or why it's refused (domain.validRule). */
function validRule(
  conditions: RuleConditions,
  kind: string,
  accountKnown: boolean,
): RuleConditions | RuleProblem {
  if (conditions.party === undefined && conditions.description === undefined) {
    return invalidRule("NO_TEXT_CONDITION");
  }
  const kept: RuleConditions = { ...conditions };
  for (const key of ["party", "description"] as const) {
    const text = conditions[key];
    if (text === undefined) {
      continue;
    }
    if (!operators.includes(text.operator)) {
      return invalidRule("UNKNOWN_OPERATOR");
    }
    if (normalise(text.value) === "") {
      return invalidRule("EMPTY_VALUE");
    }
    kept[key] = { operator: text.operator, value: text.value.trim() };
  }
  const { direction, account_id } = conditions;
  if (direction !== undefined && direction !== "IN" && direction !== "OUT") {
    return invalidRule("UNKNOWN_DIRECTION");
  }
  if ((direction === "IN" && kind === "EXPENSE") || (direction === "OUT" && kind === "INCOME")) {
    return invalidRule("DIRECTION_CATEGORY_KIND");
  }
  if (account_id !== undefined && !accountKnown) {
    return invalidRule("UNKNOWN_ACCOUNT");
  }
  return kept;
}

const isProblem = (value: unknown): value is RuleProblem =>
  typeof value === "object" && value !== null && "status" in value;

/**
 * The Rule as `name`, `conditions` and `category_id` make it, or the 422
 * refusing it: the Category first, then the name, then the conditions.
 */
function checked(
  state: MockState,
  householdId: string,
  rule: Pick<Rule, "name" | "conditions" | "category_id">,
): Pick<Rule, "name" | "conditions"> | RuleProblem {
  const kind = categoryKind(state, householdId, rule.category_id);
  if (isProblem(kind)) {
    return kind;
  }
  const name = rule.name.trim();
  if (name === "" || name.length > 100) {
    return invalidRule("INVALID_NAME");
  }
  const accountKnown = (state.accounts[householdId] ?? []).some(
    ({ account_id }) => account_id === rule.conditions.account_id,
  );
  const conditions = validRule(rule.conditions, kind, accountKnown);
  return isProblem(conditions) ? conditions : { name, conditions };
}

/** A page of `items` from `cursor` (the mock's cursor is the index of the page's first item). */
function page<T>(items: T[], cursor: string | null, limitText: string | null) {
  const start = Number(cursor ?? "0");
  const limit = Math.min(Number(limitText ?? "50"), 200);
  const end = start + limit;
  return {
    items: items.slice(start, end),
    ...(end < items.length ? { next_cursor: String(end) } : {}),
  };
}

/** A Rule application as the API gives it: without its items. */
function listed(record: RuleApplicationRecord): RuleApplication {
  const application: Partial<RuleApplicationRecord> = { ...record };
  delete application.items;
  return application as RuleApplication;
}

const isTaken = (rules: Rule[], name: string, except?: string) =>
  rules.some((rule) => rule.rule_id !== except && normalise(rule.name) === normalise(name));

/** The Household's Rules, when the caller is a member of it. */
function householdRules(state: MockState, householdId: string): Rule[] | undefined {
  const isMember = isHouseholdMember(state, householdId);
  return isMember ? (state.rules?.[householdId] ?? []) : undefined;
}

const withRules = (state: MockState, householdId: string, rules: Rule[]): MockState => ({
  ...state,
  rules: { ...state.rules, [householdId]: rules },
});

/** By name as the backend sorts them (normalised), then by ID. */
const byName = (a: Rule, b: Rule) =>
  normalise(a.name).localeCompare(normalise(b.name)) || a.rule_id.localeCompare(b.rule_id);

const sameText = (a: RuleConditions["party"] | undefined, b: RuleConditions["party"] | undefined) =>
  a?.operator === b?.operator && a?.value === b?.value;

/** Whether both have the same conditions (domain RuleConditions.Equal). */
const sameConditions = (a: RuleConditions, b: RuleConditions) =>
  sameText(a.party, b.party) &&
  sameText(a.description, b.description) &&
  a.account_id === b.account_id &&
  a.direction === b.direction;

/**
 * `state` with `rule` written and, when `expected` is given, applied to past
 * Transactions; or the count now when the preview it was confirmed from is
 * out of date, and nothing is written.
 */
function written(
  state: MockState,
  householdId: string,
  rule: Rule,
  expected: number | undefined,
): { state: MockState; applicationId?: string } | { stale: number } {
  const rules = state.rules?.[householdId] ?? [];
  const saved = withRules(
    state,
    householdId,
    rules.some(({ rule_id }) => rule_id === rule.rule_id)
      ? rules.map((candidate) => (candidate.rule_id === rule.rule_id ? rule : candidate))
      : [...rules, rule],
  );
  if (expected === undefined) {
    return { state: saved };
  }
  const definition: RuleDefinition = { conditions: rule.conditions, category_id: rule.category_id };
  return applyRule(saved, householdId, rule.rule_id, definition, expected, mockUserId);
}

export function ruleHandlers(db: MockDb) {
  return [
    http.get(
      "/realms/{realm_id}/households/{household_id}/rules",
      ({ params, query, response }) => {
        const rules = householdRules(db.read(), params.household_id);
        if (rules === undefined) {
          return response(404).json(notFound);
        }
        const sorted = [...rules].sort(byName);
        const start = Number(query.get("cursor") ?? "0");
        const limit = Math.min(Number(query.get("limit") ?? "50"), 200);
        const items = sorted.slice(start, start + limit);
        const next = start + limit < sorted.length ? String(start + limit) : undefined;
        return response(200).json({ items, ...(next === undefined ? {} : { next_cursor: next }) });
      },
    ),

    http.get(
      "/realms/{realm_id}/households/{household_id}/rules/{rule_id}",
      ({ params, response }) => {
        const rule = householdRules(db.read(), params.household_id)?.find(
          ({ rule_id }) => rule_id === params.rule_id,
        );
        return rule === undefined ? response(404).json(notFound) : response(200).json(rule);
      },
    ),

    http.post(
      "/realms/{realm_id}/households/{household_id}/rules",
      async ({ params, request, response }) => {
        const body = await request.json();
        const state = db.read();
        const rules = householdRules(state, params.household_id);
        if (rules === undefined) {
          return response(404).json(notFound);
        }
        const bounds = outOfBounds(body.name, body.conditions);
        if (bounds !== undefined) {
          return response.untyped(badRequest(bounds));
        }
        const apply = body.apply_retroactively === true;
        if (apply && body.expected_count === undefined) {
          return response.untyped(
            badRequest(
              "Applying the Rule to Accepted Transactions needs the expected_count its preview gave.",
            ),
          );
        }
        if (!apply && body.expected_count !== undefined) {
          return response.untyped(
            badRequest(
              "expected_count only goes with a request that applies the Rule: apply_retroactively, or a change to its conditions or category_id.",
            ),
          );
        }
        const valid = checked(state, params.household_id, body);
        if (isProblem(valid)) {
          return response(422).json(valid);
        }
        if (isTaken(rules, valid.name)) {
          return response(409).json(nameTaken(valid.name));
        }
        const now = new Date().toISOString();
        const rule: Rule = {
          rule_id: crypto.randomUUID(),
          name: valid.name,
          enabled: body.enabled,
          conditions: valid.conditions,
          category_id: body.category_id,
          created_at: now,
          updated_at: now,
        };
        const result = written(
          state,
          params.household_id,
          rule,
          apply ? body.expected_count : undefined,
        );
        if ("stale" in result) {
          return response(409).json(previewStale(body.expected_count ?? 0, result.stale));
        }
        db.write(result.state);
        return response(201).json({
          rule,
          ...(result.applicationId === undefined
            ? {}
            : { rule_application_id: result.applicationId }),
        });
      },
    ),

    http.patch(
      "/realms/{realm_id}/households/{household_id}/rules/{rule_id}",
      async ({ params, request, response }) => {
        const body = await request.json();
        const state = db.read();
        const rules = householdRules(state, params.household_id);
        const before = rules?.find(({ rule_id }) => rule_id === params.rule_id);
        if (rules === undefined || before === undefined) {
          return response(404).json(notFound);
        }
        const bounds = outOfBounds(body.name, body.conditions);
        if (bounds !== undefined) {
          return response.untyped(badRequest(bounds));
        }
        const enabling = body.enabled === true && !before.enabled;
        if (body.apply_retroactively === true && !enabling) {
          return response.untyped(
            badRequest("apply_retroactively only goes with enabled: true on a disabled Rule."),
          );
        }
        const valid = checked(state, params.household_id, {
          name: body.name ?? before.name,
          conditions: body.conditions ?? before.conditions,
          category_id: body.category_id ?? before.category_id,
        });
        if (isProblem(valid)) {
          return response(422).json(valid);
        }
        const categoryId = body.category_id ?? before.category_id;
        // Checked once validated, so a refused definition says why first.
        const apply =
          body.apply_retroactively === true ||
          categoryId !== before.category_id ||
          !sameConditions(valid.conditions, before.conditions);
        if (apply && body.expected_count === undefined) {
          return response.untyped(
            badRequest(
              "Applying the Rule to Accepted Transactions needs the expected_count its preview gave.",
            ),
          );
        }
        if (!apply && body.expected_count !== undefined) {
          return response.untyped(
            badRequest(
              "expected_count only goes with a request that applies the Rule: apply_retroactively, or a change to its conditions or category_id.",
            ),
          );
        }
        if (isTaken(rules, valid.name, before.rule_id)) {
          return response(409).json(nameTaken(valid.name));
        }
        const after: Rule = {
          ...before,
          name: valid.name,
          enabled: body.enabled ?? before.enabled,
          conditions: valid.conditions,
          category_id: categoryId,
        };
        const changed =
          after.name !== before.name ||
          after.enabled !== before.enabled ||
          after.category_id !== before.category_id ||
          !sameConditions(after.conditions, before.conditions);
        // A change that changes nothing records nothing.
        const rule = changed ? { ...after, updated_at: new Date().toISOString() } : before;
        const result = written(
          state,
          params.household_id,
          rule,
          apply ? body.expected_count : undefined,
        );
        if ("stale" in result) {
          return response(409).json(previewStale(body.expected_count ?? 0, result.stale));
        }
        db.write(result.state);
        return response(200).json({
          rule,
          ...(result.applicationId === undefined
            ? {}
            : { rule_application_id: result.applicationId }),
        });
      },
    ),

    http.post(
      "/realms/{realm_id}/households/{household_id}/rule-previews",
      async ({ params, query, request, response }) => {
        const body = await request.json();
        const state = db.read();
        const rules = householdRules(state, params.household_id);
        if (rules === undefined) {
          return response(404).json(notFound);
        }
        const bounds = outOfBounds(undefined, body.conditions);
        if (bounds !== undefined) {
          return response.untyped(badRequest(bounds));
        }
        // The Rule changed or enabled must be live.
        if (body.rule_id !== undefined && !rules.some(({ rule_id }) => rule_id === body.rule_id)) {
          return response(404).json(notFound);
        }
        // Validated as a create validates it; the name isn't part of it.
        const valid = checked(state, params.household_id, { ...body, name: "preview" });
        if (isProblem(valid)) {
          return response(422).json(valid);
        }
        const limit = Math.min(Number(query.get("limit") ?? "50"), 200);
        return response(200).json(
          previewPage(
            state,
            params.household_id,
            { conditions: valid.conditions, category_id: body.category_id },
            body.rule_id,
            query.get("cursor"),
            limit,
          ),
        );
      },
    ),

    http.get(
      "/realms/{realm_id}/households/{household_id}/rule-applications",
      ({ params, query, response }) => {
        const state = db.read();
        if (householdRules(state, params.household_id) === undefined) {
          return response(404).json(notFound);
        }
        const ruleId = query.get("rule_id");
        // Newest first, then latest ID; a deleted Rule's stay listed.
        const applications = (state.ruleApplications?.[params.household_id] ?? [])
          .filter(({ rule_id }) => ruleId === null || rule_id === ruleId)
          .sort(
            (a, b) =>
              b.applied_at.localeCompare(a.applied_at) ||
              b.rule_application_id.localeCompare(a.rule_application_id),
          )
          .map(listed);
        return response(200).json(page(applications, query.get("cursor"), query.get("limit")));
      },
    ),

    http.get(
      "/realms/{realm_id}/households/{household_id}/rule-applications/{rule_application_id}/items",
      ({ params, query, response }) => {
        const state = db.read();
        const application =
          householdRules(state, params.household_id) === undefined
            ? undefined
            : state.ruleApplications?.[params.household_id]?.find(
                ({ rule_application_id }) => rule_application_id === params.rule_application_id,
              );
        if (application === undefined) {
          return response(404).json(notFound);
        }
        return response(200).json(page(application.items, query.get("cursor"), query.get("limit")));
      },
    ),

    http.post(
      "/realms/{realm_id}/households/{household_id}/rule-applications/{rule_application_id}/undo",
      ({ params, response }) => {
        const state = db.read();
        const undone =
          householdRules(state, params.household_id) === undefined
            ? undefined
            : undoApplication(state, params.household_id, params.rule_application_id, mockUserId);
        if (undone === undefined) {
          return response(404).json(notFound);
        }
        if (undone === "undone") {
          return response(409).json(applicationUndone);
        }
        db.write(undone.state);
        return response(200).json({
          rule_application: listed(undone.application),
          restored: undone.restored,
          skipped: undone.skipped,
        });
      },
    ),

    http.delete(
      "/realms/{realm_id}/households/{household_id}/rules/{rule_id}",
      ({ params, response }) => {
        const state = db.read();
        const rules = householdRules(state, params.household_id);
        if (rules?.some(({ rule_id }) => rule_id === params.rule_id) !== true) {
          return response(404).json(notFound);
        }
        db.write(
          withRules(
            state,
            params.household_id,
            rules.filter(({ rule_id }) => rule_id !== params.rule_id),
          ),
        );
        return response(204).empty();
      },
    ),
  ];
}
