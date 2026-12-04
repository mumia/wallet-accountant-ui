// The mock API's Budget rules (the backend's internal/planning: domain/plan.go,
// domain/budget.go and app/view.go): a plan per root Category, changed from a
// month on, with Month overrides, and the month and year views worked out from
// the mock's own booked Transactions. Pure functions over the mock state.
import type { components, Decimal } from "../api/schema.gen";
import type { MockState, StoredTransaction } from "./db";
import { addMonth, monthOf } from "./months";
import { currencyPlaces, fromUnits, toUnits } from "./statement-files";

type Category = components["schemas"]["Category"];
type Money = components["schemas"]["Money"];
type BudgetMonth = components["schemas"]["BudgetMonth"];
type BudgetYear = components["schemas"]["BudgetYear"];
type BudgetSide = components["schemas"]["BudgetSide"];
type BudgetRoot = components["schemas"]["BudgetRoot"];
type BudgetNode = components["schemas"]["BudgetNode"];
type NotConverted = components["schemas"]["NotConverted"];

export type Period = "MONTHLY" | "YEARLY";

/** A recurring amount from a month on; no `amount` ends the Budget from that month. */
export interface PlanChange {
  from_month: string;
  period: Period;
  /** In the Base currency, with its decimal places. */
  amount?: Decimal;
}

export interface PlanOverride {
  month: string;
  amount: Decimal;
}

/** A Category's Budget: changes and overrides, both by month. No changes is no Budget. */
export interface Plan {
  changes: PlanChange[];
  overrides: PlanOverride[];
}

export const emptyPlan = (): Plan => ({ changes: [], overrides: [] });

/**
 * Money in and out in another currency than the Base currency, for a month:
 * fixture values the views report in `not_converted` (the mock's Accounts are
 * all in EUR).
 */
export interface ForeignFlow {
  month: string;
  currency: string;
  money_in: Decimal;
  money_out: Decimal;
}

const sameChange = (a: PlanChange, b: PlanChange) =>
  a.from_month === b.from_month && a.period === b.period && a.amount === b.amount;

/**
 * The plan with the change, which replaces it from its month until the next
 * later change; undefined for the same change again (Plan.With). The overrides
 * stay: `unplannedOverrides` finds those it leaves without a monthly Budget.
 */
export function withChange(plan: Plan, change: PlanChange): Plan | undefined {
  const at = plan.changes.find(({ from_month }) => from_month === change.from_month);
  if (at !== undefined && sameChange(at, change)) {
    return undefined;
  }
  const changes = [
    ...plan.changes.filter(({ from_month }) => from_month !== change.from_month),
    change,
  ].sort((a, b) => a.from_month.localeCompare(b.from_month));
  return { changes, overrides: plan.overrides };
}

/** The plan with the month's override; undefined for the same override again. */
export function withOverride(plan: Plan, override: PlanOverride): Plan | undefined {
  const at = plan.overrides.find(({ month }) => month === override.month);
  if (at?.amount === override.amount) {
    return undefined;
  }
  const overrides = [
    ...plan.overrides.filter(({ month }) => month !== override.month),
    override,
  ].sort((a, b) => a.month.localeCompare(b.month));
  return { changes: plan.changes, overrides };
}

/** The plan without the month's override; undefined when it has none. */
export function withoutOverride(plan: Plan, month: string): Plan | undefined {
  return plan.overrides.some((override) => override.month === month)
    ? { changes: plan.changes, overrides: plan.overrides.filter((o) => o.month !== month) }
    : undefined;
}

/** The change in force in the month: the latest from it or before. */
export function inForce(plan: Plan, month: string): PlanChange | undefined {
  return plan.changes.findLast(({ from_month }) => from_month <= month);
}

/** The period of the Budget in force in the month; undefined without one. */
export function periodIn(plan: Plan, month: string): Period | undefined {
  const change = inForce(plan, month);
  return change?.amount === undefined ? undefined : change.period;
}

/** The month's plan when it is monthly then: its override, else the Recurring amount. */
export function plannedFor(plan: Plan, month: string): Decimal | undefined {
  const change = inForce(plan, month);
  if (change?.amount === undefined || change.period !== "MONTHLY") {
    return undefined;
  }
  return plan.overrides.find((override) => override.month === month)?.amount ?? change.amount;
}

/** Whether the month's plan is an override. */
export function overridden(plan: Plan, month: string): boolean {
  return (
    periodIn(plan, month) === "MONTHLY" &&
    plan.overrides.some((override) => override.month === month)
  );
}

/** A year's months, January first. */
export function monthsOf(year: number): string[] {
  const january = `${String(year).padStart(4, "0")}-01`;
  return Array.from({ length: 12 }, (_, index) => addMonth(january, index));
}

export function periodInYear(plan: Plan, year: number): Period | undefined {
  return monthsOf(year)
    .map((month) => periodIn(plan, month))
    .find((period) => period !== undefined);
}

export function overriddenInYear(plan: Plan, year: number): boolean {
  return monthsOf(year).some((month) => overridden(plan, month));
}

/**
 * The year's plan: the yearly amount when it is yearly, else the sum of its
 * months' plans; undefined without a Budget in the year.
 */
export function plannedForYear(plan: Plan, year: number, places: number): Decimal | undefined {
  const [january = ""] = monthsOf(year);
  const change = inForce(plan, january);
  if (change?.amount !== undefined && change.period === "YEARLY") {
    return change.amount;
  }
  let sum: bigint | undefined;
  for (const month of monthsOf(year)) {
    const amount = plannedFor(plan, month);
    if (amount !== undefined) {
      sum = (sum ?? 0n) + toUnits(amount, places);
    }
  }
  return sum === undefined ? undefined : (fromUnits(sum, places) as Decimal);
}

/** The overrides in months the plan isn't monthly: those a change dropped. */
export function unplannedOverrides(plan: Plan): PlanOverride[] {
  return plan.overrides.filter(({ month }) => periodIn(plan, month) !== "MONTHLY");
}

/**
 * Whether a change is yearly, or switches period from the Budget before it,
 * outside a January: either would leave a year with both periods.
 */
export function switchesOutsideJanuary(plan: Plan): boolean {
  return plan.changes.some((change, index) => {
    if (change.from_month.endsWith("-01")) {
      return false;
    }
    if (change.period !== "MONTHLY") {
      return true;
    }
    const before = plan.changes[index - 1];
    return before?.amount !== undefined && before.period !== change.period;
  });
}

/**
 * An amount's whole minor units in a currency with `places` places, or
 * undefined when it has more places than that (trailing zeros are fine).
 */
export function exactUnits(amount: string, places: number): bigint | undefined {
  const fraction = amount.split(".")[1] ?? "";
  return /[1-9]/.test(fraction.slice(places)) ? undefined : toUnits(amount, places);
}

// ---- The views (app/view.go) ----

/** A Category's actuals in one currency over a period (app.ActualSum). */
interface ActualSum {
  categoryId: string;
  currency: string;
  /** As the Account sees it: money in is positive. */
  net: bigint;
  moneyIn: bigint;
  /** Negative. */
  moneyOut: bigint;
  /** Some Transaction didn't net out with its reversal. */
  active: boolean;
}

/** Every booked Transaction of the Household's Accounts. */
function householdTransactions(state: MockState, householdId: string): StoredTransaction[] {
  return (state.accounts[householdId] ?? []).flatMap(
    ({ account_id }) => state.transactions[account_id] ?? [],
  );
}

/**
 * The actuals of the months from `from` to `to`: each Transaction counts in
 * its Transaction date's month, and a reversal nets out with its original.
 */
function actualSums(state: MockState, householdId: string, from: string, to: string): ActualSum[] {
  const groups = new Map<string, { categoryId: string; currency: string; net: bigint }>();
  for (const transaction of householdTransactions(state, householdId)) {
    const month = monthOf(transaction.transaction_date);
    if (month < from || month > to) {
      continue;
    }
    const { currency, amount } = transaction.amount;
    const original = transaction.reversal_of_transaction_id ?? transaction.transaction_id;
    const key = `${transaction.category_id}|${currency}|${original}`;
    const group = groups.get(key) ?? { categoryId: transaction.category_id, currency, net: 0n };
    group.net += toUnits(amount, currencyPlaces(currency));
    groups.set(key, group);
  }
  const sums = new Map<string, ActualSum>();
  for (const { categoryId, currency, net } of groups.values()) {
    const key = `${categoryId}|${currency}`;
    const sum = sums.get(key) ?? {
      categoryId,
      currency,
      net: 0n,
      moneyIn: 0n,
      moneyOut: 0n,
      active: false,
    };
    sum.net += net;
    if (net > 0n) {
      sum.moneyIn += net;
    } else {
      sum.moneyOut += net;
    }
    sum.active ||= net !== 0n;
    sums.set(key, sum);
  }
  return [...sums.values()];
}

const byName = (a: Category, b: Category) =>
  a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
  a.category_id.localeCompare(b.category_id);

/** What a view needs of its period (app.span). */
interface Span {
  from: string;
  to: string;
  period: (plan: Plan) => Period | undefined;
  planned: (plan: Plan) => Decimal | undefined;
  overridden: (plan: Plan) => boolean;
  /** The month view's nets leave yearly roots out. */
  netsMonthlyOnly: boolean;
}

const monthSpan = (month: string): Span => ({
  from: month,
  to: month,
  period: (plan) => periodIn(plan, month),
  planned: (plan) => plannedFor(plan, month),
  overridden: (plan) => overridden(plan, month),
  netsMonthlyOnly: true,
});

const yearSpan = (year: number, places: number): Span => {
  const months = monthsOf(year);
  return {
    from: months[0] ?? "",
    to: months[11] ?? "",
    period: (plan) => periodInYear(plan, year),
    planned: (plan) => plannedForYear(plan, year, places),
    overridden: (plan) => overriddenInYear(plan, year),
    netsMonthlyOnly: false,
  };
};

type View = Omit<BudgetMonth, "month">;

function view(state: MockState, householdId: string, base: string, span: Span): View {
  const places = currencyPlaces(base);
  const money = (units: bigint, currency = base): Money => ({
    amount: fromUnits(units, currencyPlaces(currency)) as Decimal,
    currency,
  });
  const categories = state.categories[householdId] ?? [];
  const known = new Map(categories.map((category) => [category.category_id, category]));
  const children = new Map<string | undefined, Category[]>();
  for (const category of categories) {
    children.set(category.parent_id, [...(children.get(category.parent_id) ?? []), category]);
  }
  for (const list of children.values()) {
    list.sort(byName);
  }

  const net = new Map<string, bigint>();
  const activity = new Set<string>();
  const uncategorised = { moneyIn: 0n, moneyOut: 0n };
  const foreign = new Map<string, { moneyIn: bigint; moneyOut: bigint }>();
  const addForeign = (currency: string, moneyIn: bigint, moneyOut: bigint) => {
    const flow = foreign.get(currency) ?? { moneyIn: 0n, moneyOut: 0n };
    flow.moneyIn += moneyIn;
    flow.moneyOut += moneyOut;
    foreign.set(currency, flow);
  };
  for (const sum of actualSums(state, householdId, span.from, span.to)) {
    const category = known.get(sum.categoryId);
    if (category === undefined) {
      continue;
    }
    const counted = category.kind === "INCOME" || category.kind === "EXPENSE";
    const isUncategorised = category.kind === "INTERNAL" && category.name === "Uncategorised";
    if (!counted && !isUncategorised) {
      // Transfer legs and Opening balances never count.
      continue;
    }
    if (sum.currency !== base) {
      addForeign(sum.currency, sum.moneyIn, -sum.moneyOut);
    } else if (isUncategorised) {
      uncategorised.moneyIn += sum.moneyIn;
      uncategorised.moneyOut -= sum.moneyOut;
    } else {
      net.set(sum.categoryId, (net.get(sum.categoryId) ?? 0n) + sum.net);
      if (sum.active) {
        activity.add(sum.categoryId);
      }
    }
  }
  for (const flow of state.foreignActuals?.[householdId] ?? []) {
    if (flow.month >= span.from && flow.month <= span.to) {
      const places = currencyPlaces(flow.currency);
      addForeign(flow.currency, toUnits(flow.money_in, places), toUnits(flow.money_out, places));
    }
  }

  const active = (id: string): boolean =>
    activity.has(id) || (children.get(id) ?? []).some((child) => active(child.category_id));
  const signed = (kind: string, units: bigint) => (kind === "EXPENSE" ? -units : units);
  const node = (category: Category, kind: string): { units: bigint; node: BudgetNode } => {
    let units = signed(kind, net.get(category.category_id) ?? 0n);
    const nodes: BudgetNode[] = [];
    for (const child of children.get(category.category_id) ?? []) {
      if (active(child.category_id)) {
        const sub = node(child, kind);
        units += sub.units;
        nodes.push(sub.node);
      }
    }
    return {
      units,
      node: {
        category_id: category.category_id,
        name: category.name,
        actual: money(units),
        children: nodes,
      },
    };
  };

  const plans = state.budgets?.[householdId] ?? {};
  const sides = {
    INCOME: { planned: 0n, actual: 0n, roots: [] as BudgetRoot[] },
    EXPENSE: { planned: 0n, actual: 0n, roots: [] as BudgetRoot[] },
  };
  let actualNet = 0n;
  for (const root of children.get(undefined) ?? []) {
    if (root.kind !== "INCOME" && root.kind !== "EXPENSE") {
      continue;
    }
    const side = sides[root.kind];
    const plan = plans[root.category_id] ?? emptyPlan();
    const period = span.period(plan);
    if (period === undefined && !active(root.category_id)) {
      continue;
    }
    const { units, node: rolled } = node(root, root.kind);
    const planned = span.planned(plan);
    const plannedUnits = planned === undefined ? undefined : toUnits(planned, places);
    side.roots.push({
      category_id: rolled.category_id,
      name: rolled.name,
      period: period ?? null,
      ...(plannedUnits === undefined
        ? {}
        : { planned: money(plannedUnits), remaining: money(plannedUnits - units) }),
      overridden: span.overridden(plan),
      actual: rolled.actual,
      children: rolled.children,
    });
    side.planned += plannedUnits ?? 0n;
    side.actual += units;
    if (!span.netsMonthlyOnly || period !== "YEARLY") {
      actualNet += signed(root.kind, units);
    }
  }
  const sideOut = ({ planned, actual, roots }: (typeof sides)["INCOME"]): BudgetSide => ({
    planned_total: money(planned),
    actual_total: money(actual),
    categories: roots,
  });
  const notConverted: NotConverted[] = [...foreign.entries()]
    .filter(([, flow]) => flow.moneyIn !== 0n || flow.moneyOut !== 0n)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, flow]) => ({
      currency,
      money_in: money(flow.moneyIn, currency),
      money_out: money(flow.moneyOut, currency),
    }));
  return {
    currency: base,
    income: sideOut(sides.INCOME),
    expense: sideOut(sides.EXPENSE),
    planned_net: money(sides.INCOME.planned - sides.EXPENSE.planned),
    actual_net: money(actualNet),
    uncategorised: {
      money_in: money(uncategorised.moneyIn),
      money_out: money(uncategorised.moneyOut),
    },
    not_converted: notConverted,
  };
}

/** `getBudgetMonth`'s view of the month, rolled up under the Category tree as it is now. */
export function budgetMonth(
  state: MockState,
  householdId: string,
  base: string,
  month: string,
): BudgetMonth {
  return { month, ...view(state, householdId, base, monthSpan(month)) };
}

/** `getBudgetYear`'s view of the year. */
export function budgetYear(
  state: MockState,
  householdId: string,
  base: string,
  year: number,
): BudgetYear {
  return { year, ...view(state, householdId, base, yearSpan(year, currencyPlaces(base))) };
}

// ---- The merge on move (domain/merge.go, ADR-0028) ----

const yearOf = (month: string) => Number(month.slice(0, 4));

/** The last year the plan names in a change or an override. */
function lastYear(plan: Plan): number {
  const changes = plan.changes.map(({ from_month }) => yearOf(from_month));
  const overrides = plan.overrides.map(({ month }) => yearOf(month));
  return Math.max(...changes, ...overrides);
}

/** What one plan gives a period, in minor units; undefined when it plans nothing then. */
interface Part {
  recurring: bigint;
  planned: bigint;
}

function addParts(a: Part | undefined, b: Part | undefined): Part | undefined {
  if (a === undefined) {
    return b;
  }
  if (b === undefined) {
    return a;
  }
  return { recurring: a.recurring + b.recurring, planned: a.planned + b.planned };
}

/** The month's part of a plan monthly then. */
function monthPart(plan: Plan, month: string, places: number): Part | undefined {
  const change = inForce(plan, month);
  const planned = plannedFor(plan, month);
  if (change?.amount === undefined || planned === undefined) {
    return undefined;
  }
  return { recurring: toUnits(change.amount, places), planned: toUnits(planned, places) };
}

/**
 * Each month's part of the year in a monthly root: the plan's own month when
 * it is monthly, or its yearly amount divided by 12, rounded down, with the
 * remainder in December when `remainder`.
 */
function monthlyShare(
  plan: Plan,
  year: number,
  places: number,
  remainder: boolean,
): (month: string) => Part | undefined {
  const yearly = plannedForYear(plan, year, places);
  if (periodInYear(plan, year) !== "YEARLY" || yearly === undefined) {
    return (month) => monthPart(plan, month, places);
  }
  const units = toUnits(yearly, places);
  const share = units / 12n;
  const rest = units - share * 12n;
  return (month) => ({
    recurring: share,
    planned: remainder && month.endsWith("-12") ? share + rest : share,
  });
}

/**
 * The plan of a root once the plan of a Category moved under it has merged
 * into it (domain.Merge): year by year, the moved plan converted into the
 * root's period for that year (monthly into yearly adds up its twelve
 * months, overrides included; yearly into monthly divides by 12, rounded
 * down to `places`, with the remainder in December as an override), then the
 * two added up. A year neither budgets stays empty, and a root with no
 * Budget takes the moved plan unchanged. December gets the remainder only up
 * to the later of the last year either plan names and `through`, the year of
 * the move.
 */
export function mergePlans(root: Plan, moved: Plan, places: number, through: number): Plan {
  if (moved.changes.length === 0) {
    return root;
  }
  if (root.changes.length === 0) {
    return moved;
  }
  const first = Math.min(
    yearOf(root.changes[0]?.from_month ?? ""),
    yearOf(moved.changes[0]?.from_month ?? ""),
  );
  const last = Math.max(lastYear(root), lastYear(moved), through);

  const plan = emptyPlan();
  const decimal = (units: bigint) => fromUnits(units, places) as Decimal;
  // A change only where the Budget in force changes (planBuilder.change).
  const add = (change: PlanChange) => {
    const before = plan.changes.at(-1);
    if (before === undefined) {
      if (change.amount !== undefined) {
        plan.changes.push(change);
      }
      return;
    }
    const same =
      before.amount === undefined || change.amount === undefined
        ? before.amount === change.amount
        : before.period === change.period &&
          toUnits(before.amount, places) === toUnits(change.amount, places);
    if (!same) {
      plan.changes.push(change);
    }
  };
  const none = (month: string) => {
    add({ from_month: month, period: "MONTHLY" });
  };

  // Nothing changes in either plan after the last year, so the year after it
  // plans as every later year does.
  for (let year = first; year <= last + 1; year += 1) {
    const months = monthsOf(year);
    const period = periodInYear(root, year) ?? periodInYear(moved, year);
    if (period === undefined) {
      none(months[0] ?? "");
    } else if (period === "YEARLY") {
      const units = (p: Plan) => {
        const planned = plannedForYear(p, year, places);
        return planned === undefined ? 0n : toUnits(planned, places);
      };
      add({
        from_month: months[0] ?? "",
        period: "YEARLY",
        amount: decimal(units(root) + units(moved)),
      });
    } else {
      const share = monthlyShare(moved, year, places, year <= last);
      for (const month of months) {
        const part = addParts(monthPart(root, month, places), share(month));
        if (part === undefined) {
          none(month);
          continue;
        }
        add({ from_month: month, period: "MONTHLY", amount: decimal(part.recurring) });
        if (part.planned !== part.recurring) {
          plan.overrides.push({ month, amount: decimal(part.planned) });
        }
      }
    }
  }
  return plan;
}

/**
 * The state once the moved Category's Budget has merged into the Budget of
 * the root of the parent it was moved under, as the tree stands now
 * (app.BudgetMerges.Moved): the moved Category is left with an empty plan.
 * A Category with no Budget, or a parent whose root is now the moved
 * Category itself (it was moved again since), merges nothing.
 */
export function mergedOnMove(
  state: MockState,
  householdId: string,
  movedId: string,
  parentId: string,
  through: number,
): MockState {
  const plans = state.budgets?.[householdId] ?? {};
  const moved = plans[movedId] ?? emptyPlan();
  if (moved.changes.length === 0) {
    return state;
  }
  const categories = state.categories[householdId] ?? [];
  const parentOf = new Map(
    categories.map(({ category_id, parent_id }) => [category_id, parent_id]),
  );
  let rootId = parentId;
  for (let up = parentOf.get(rootId); up !== undefined; up = parentOf.get(rootId)) {
    rootId = up;
  }
  const household = state.households.find(({ household_id }) => household_id === householdId);
  if (rootId === movedId || !parentOf.has(rootId) || household === undefined) {
    return state;
  }
  const places = currencyPlaces(household.base_currency);
  const root = plans[rootId] ?? emptyPlan();
  return {
    ...state,
    budgets: {
      ...state.budgets,
      [householdId]: {
        ...plans,
        [rootId]: mergePlans(root, moved, places, through),
        [movedId]: emptyPlan(),
      },
    },
  };
}
