// The mock API's Budgets: list, get, change, set and clear a Month override,
// and the month and year views, with the backend's checks in its order and
// its problems word for word
// (../wallet-accountant/internal/planning/adapters/http/budgets.go,
// app/budgets.go, domain/budget.go). The rules are in src/mocks/budgets.ts.
import { parseExactJson } from "../api/exact-json";
import type { components, Decimal } from "../api/schema.gen";
import {
  budgetMonth,
  budgetYear,
  emptyPlan,
  exactUnits,
  switchesOutsideJanuary,
  unplannedOverrides,
  withChange,
  withOverride,
  withoutOverride,
  type Plan,
  type PlanChange,
} from "./budgets";
import { findHousehold, type MockDb, type MockState } from "./db";
import { badRequest, http, withExactAmounts } from "./http";
import { currencyPlaces, fromUnits } from "./statement-files";

type Problem = components["schemas"]["Problem"];
type Budget = components["schemas"]["Budget"];
type BudgetProblem = components["schemas"]["BudgetProblem"];
type BudgetChange = components["schemas"]["BudgetChange"];
type BudgetOverrideSetting = components["schemas"]["BudgetOverrideSetting"];
type Category = components["schemas"]["Category"];
type Household = components["schemas"]["Household"];
type Money = components["schemas"]["Money"];
type Reason = NonNullable<BudgetProblem["reason"]>;

const notFound: Problem = { type: "about:blank", title: "Not Found", status: 404 };

const budgetDetails: Record<string, string> = {
  NOT_A_ROOT_CATEGORY:
    "Only a top-level Category has a Budget; its sub-Categories count toward it.",
  NEGATIVE_AMOUNT: "A Budget's amount can't be below zero.",
  INVALID_AMOUNT:
    "A Budget's amount must be in the Household's Base currency, with no more than its decimal places.",
  NOT_FROM_JANUARY:
    "A yearly Budget, or a switch between monthly and yearly, starts in a January: a year is either monthly or yearly.",
  NOT_MONTHLY: "Only a month with a monthly Budget has an override.",
};

const invalidBudget = (reason: Reason): BudgetProblem => ({
  type: "/problems/invalid-budget",
  title: "Invalid Budget",
  status: 422,
  detail: budgetDetails[reason] ?? "",
  reason,
});

const internalCategory: BudgetProblem = {
  type: "/problems/internal-category",
  title: "Internal Category",
  status: 422,
  detail:
    "Only an Income or Expense Category has a Budget; Internal Categories belong to the system.",
};

const invalidCategory: BudgetProblem = {
  type: "/problems/invalid-category",
  title: "Invalid Category",
  status: 422,
  detail: "The category_id isn't one of the Household's Categories.",
};

const isMonth = (text: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(text);

/** The Household, when the caller is a member of it. */
function householdOf(state: MockState, householdId: string): Household | undefined {
  return findHousehold(state, householdId);
}

const categoryOf = (state: MockState, householdId: string, categoryId: string) =>
  (state.categories[householdId] ?? []).find(({ category_id }) => category_id === categoryId);

const planOf = (state: MockState, householdId: string, categoryId: string): Plan =>
  state.budgets?.[householdId]?.[categoryId] ?? emptyPlan();

const withPlan = (state: MockState, householdId: string, categoryId: string, plan: Plan) => ({
  ...state,
  budgets: {
    ...state.budgets,
    [householdId]: { ...state.budgets?.[householdId], [categoryId]: plan },
  },
});

const money = (amount: Decimal, currency: string): Money => ({ amount, currency });

/** A plan as the API gives it, in the Base currency. */
export function budgetOut(categoryId: string, plan: Plan, base: string): Budget {
  return {
    category_id: categoryId,
    changes: plan.changes.map(({ from_month, period, amount }) => ({
      from_month,
      period,
      ...(amount === undefined ? {} : { amount: money(amount, base) }),
    })),
    overrides: plan.overrides.map(({ month, amount }) => ({ month, amount: money(amount, base) })),
  };
}

/** The amount in the Base currency's places, or the refusal (domain.budgetAmount). */
function budgetAmount(amount: Money, base: string): Decimal | BudgetProblem {
  const places = currencyPlaces(base);
  if (amount.amount.startsWith("-") && /[1-9]/.test(amount.amount)) {
    return invalidBudget("NEGATIVE_AMOUNT");
  }
  const units = amount.currency === base ? exactUnits(amount.amount, places) : undefined;
  return units === undefined
    ? invalidBudget("INVALID_AMOUNT")
    : (fromUnits(units < 0n ? -units : units, places) as Decimal);
}

const isProblem = (value: unknown): value is BudgetProblem =>
  typeof value === "object" && value !== null && "status" in value;

/**
 * The Category a command sets a plan on, or its refusal: one of the
 * Household's, not Internal, a root (app.Budgets.command, then the Decider).
 */
function budgetedCategory(
  state: MockState,
  householdId: string,
  categoryId: string,
): Category | BudgetProblem {
  const category = categoryOf(state, householdId, categoryId);
  if (category === undefined) {
    return invalidCategory;
  }
  if (category.kind === "INTERNAL") {
    return internalCategory;
  }
  return category.parent_id === undefined ? category : invalidBudget("NOT_A_ROOT_CATEGORY");
}

/** The body as sent, with amounts as exact decimal text. */
const exactBody = async <T>(request: Request): Promise<T> =>
  parseExactJson(await request.text()) as T;

export function budgetHandlers(db: MockDb) {
  return [
    http.get(
      "/realms/{realm_id}/households/{household_id}/budgets",
      async ({ params, query, response }) => {
        const state = db.read();
        const household = householdOf(state, params.household_id);
        if (household === undefined) {
          return response(404).json(notFound);
        }
        const plans = state.budgets?.[params.household_id] ?? {};
        const name = (id: string) =>
          categoryOf(state, params.household_id, id)?.name.toLowerCase() ?? "";
        const sorted = Object.entries(plans)
          .filter(([, plan]) => plan.changes.length > 0)
          .sort(([a], [b]) => name(a).localeCompare(name(b)) || a.localeCompare(b));
        const start = Number(query.get("cursor") ?? "0");
        const limit = Math.min(Number(query.get("limit") ?? "50"), 200);
        const items = sorted
          .slice(start, start + limit)
          .map(([id, plan]) => budgetOut(id, plan, household.base_currency));
        const next = start + limit < sorted.length ? String(start + limit) : undefined;
        return response.untyped(
          await withExactAmounts(
            response(200).json({ items, ...(next === undefined ? {} : { next_cursor: next }) }),
          ),
        );
      },
    ),

    http.get(
      "/realms/{realm_id}/households/{household_id}/budgets/{category_id}",
      async ({ params, response }) => {
        const state = db.read();
        const household = householdOf(state, params.household_id);
        if (
          household === undefined ||
          categoryOf(state, params.household_id, params.category_id) === undefined
        ) {
          return response(404).json(notFound);
        }
        const plan = planOf(state, params.household_id, params.category_id);
        return response.untyped(
          await withExactAmounts(
            response(200).json(budgetOut(params.category_id, plan, household.base_currency)),
          ),
        );
      },
    ),

    http.post(
      "/realms/{realm_id}/households/{household_id}/budgets/{category_id}/changes",
      async ({ params, request, response }) => {
        const body = await exactBody<BudgetChange>(request);
        if (!isMonth(body.from_month)) {
          return response.untyped(badRequest("from_month must be a month written YYYY-MM."));
        }
        const state = db.read();
        const household = householdOf(state, params.household_id);
        if (household === undefined) {
          return response(404).json(notFound);
        }
        const category = budgetedCategory(state, params.household_id, params.category_id);
        if (isProblem(category)) {
          return response(422).json(category);
        }
        if (body.period !== "MONTHLY" && body.period !== "YEARLY") {
          return response.untyped(badRequest("period must be MONTHLY or YEARLY."));
        }
        const change: PlanChange = { from_month: body.from_month, period: body.period };
        if (body.amount !== undefined) {
          const amount = budgetAmount(body.amount, household.base_currency);
          if (isProblem(amount)) {
            return response(422).json(amount);
          }
          change.amount = amount;
        }
        const before = planOf(state, params.household_id, params.category_id);
        const changed = withChange(before, change);
        if (changed !== undefined && switchesOutsideJanuary(changed)) {
          return response(422).json(invalidBudget("NOT_FROM_JANUARY"));
        }
        const dropped = changed === undefined ? [] : unplannedOverrides(changed);
        const plan =
          changed === undefined
            ? before
            : {
                changes: changed.changes,
                overrides: changed.overrides.filter((override) => !dropped.includes(override)),
              };
        if (changed !== undefined) {
          db.write(withPlan(state, params.household_id, params.category_id, plan));
        }
        const base = household.base_currency;
        return response.untyped(
          await withExactAmounts(
            response(200).json({
              budget: budgetOut(params.category_id, plan, base),
              dropped_overrides: dropped.map(({ month, amount }) => ({
                month,
                amount: money(amount, base),
              })),
            }),
          ),
        );
      },
    ),

    http.put(
      "/realms/{realm_id}/households/{household_id}/budgets/{category_id}/overrides/{month}",
      async ({ params, request, response }) => {
        if (!isMonth(params.month)) {
          return response.untyped(badRequest("The month must be written YYYY-MM."));
        }
        const body = await exactBody<BudgetOverrideSetting>(request);
        const state = db.read();
        const household = householdOf(state, params.household_id);
        if (household === undefined) {
          return response(404).json(notFound);
        }
        const category = budgetedCategory(state, params.household_id, params.category_id);
        if (isProblem(category)) {
          return response(422).json(category);
        }
        const amount = budgetAmount(body.amount, household.base_currency);
        if (isProblem(amount)) {
          return response(422).json(amount);
        }
        const before = planOf(state, params.household_id, params.category_id);
        const change = before.changes.findLast(({ from_month }) => from_month <= params.month);
        if (change?.amount === undefined || change.period !== "MONTHLY") {
          return response(422).json(invalidBudget("NOT_MONTHLY"));
        }
        const plan = withOverride(before, { month: params.month, amount }) ?? before;
        if (plan !== before) {
          db.write(withPlan(state, params.household_id, params.category_id, plan));
        }
        return response.untyped(
          await withExactAmounts(
            response(200).json(budgetOut(params.category_id, plan, household.base_currency)),
          ),
        );
      },
    ),

    http.delete(
      "/realms/{realm_id}/households/{household_id}/budgets/{category_id}/overrides/{month}",
      ({ params, response }) => {
        if (!isMonth(params.month)) {
          return response.untyped(badRequest("The month must be written YYYY-MM."));
        }
        const state = db.read();
        if (householdOf(state, params.household_id) === undefined) {
          return response(404).json(notFound);
        }
        if (categoryOf(state, params.household_id, params.category_id) === undefined) {
          return response(422).json(invalidCategory);
        }
        const plan = withoutOverride(
          planOf(state, params.household_id, params.category_id),
          params.month,
        );
        if (plan !== undefined) {
          db.write(withPlan(state, params.household_id, params.category_id, plan));
        }
        return response(204).empty();
      },
    ),

    http.get(
      "/realms/{realm_id}/households/{household_id}/budget-months/{month}",
      async ({ params, response }) => {
        if (!isMonth(params.month)) {
          return response.untyped(badRequest("The month must be written YYYY-MM."));
        }
        const state = db.read();
        const household = householdOf(state, params.household_id);
        if (household === undefined) {
          return response(404).json(notFound);
        }
        return response.untyped(
          await withExactAmounts(
            response(200).json(
              budgetMonth(state, params.household_id, household.base_currency, params.month),
            ),
          ),
        );
      },
    ),

    http.get(
      "/realms/{realm_id}/households/{household_id}/budget-years/{year}",
      async ({ params, response }) => {
        if (!/^\d{4}$/.test(params.year)) {
          return response.untyped(badRequest("The year must be written YYYY."));
        }
        const state = db.read();
        const household = householdOf(state, params.household_id);
        if (household === undefined) {
          return response(404).json(notFound);
        }
        return response.untyped(
          await withExactAmounts(
            response(200).json(
              budgetYear(state, params.household_id, household.base_currency, Number(params.year)),
            ),
          ),
        );
      },
    ),
  ];
}
