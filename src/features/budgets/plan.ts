// Reading a Budget's plan for display (budgets spec, "Contract and mocks"): what
// is in force at a month, what changes next, the timeline, and which Month
// overrides a draft change would drop. The UI never works out an actual or a
// view; those come from the API. `dropped_overrides` in a change's answer is the
// truth; the preview here only warns before Save.
import type { components } from "../../api/schema.gen";
import { isProblem } from "../../api/problem";
import type { Decimal } from "../../lib/money";
import type { Month } from "../../lib/month";

export type Budget = components["schemas"]["Budget"];
export type BudgetChange = components["schemas"]["BudgetChange"];
export type BudgetOverride = components["schemas"]["BudgetOverride"];

/** The periods the UI knows; an unknown one is shown as it is sent. */
export type Period = "MONTHLY" | "YEARLY";

/** The change in force in the month: the latest from it or before. */
export function changeAt(budget: Budget, month: Month): BudgetChange | undefined {
  return budget.changes.findLast(({ from_month }) => from_month <= month);
}

/** The period of the Budget in force in the month; undefined without one (none yet, or ended). */
export function periodAt(budget: Budget, month: Month): string | undefined {
  const change = changeAt(budget, month);
  return change?.amount === undefined ? undefined : change.period;
}

/** The Recurring amount in force in the month, without its override. */
export function recurringAt(budget: Budget, month: Month): BudgetChange | undefined {
  const change = changeAt(budget, month);
  return change?.amount === undefined ? undefined : change;
}

/** The month's override, when the month has a monthly Budget. */
export function overrideAt(budget: Budget, month: Month): BudgetOverride | undefined {
  return periodAt(budget, month) === "MONTHLY"
    ? budget.overrides.find((override) => override.month === month)
    : undefined;
}

/** The first change after the month. */
export function nextChangeAfter(budget: Budget, month: Month): BudgetChange | undefined {
  return budget.changes.find(({ from_month }) => from_month > month);
}

export type PlanNow =
  | { kind: "amount"; period: string; amount: Decimal }
  | { kind: "ended"; from: Month }
  | { kind: "notStarted" };

export type PlanNext =
  { kind: "amount"; period: string; amount: Decimal; from: Month } | { kind: "end"; from: Month };

/**
 * What a Budget plans in the month and what changes next (budgets spec, "Plans
 * tab"): "1,100.00 a month · 15,000.00 a year from January 2028", "Ended from
 * May 2027", "Not started yet".
 */
export function nowAndNext(budget: Budget, month: Month): { now: PlanNow; next?: PlanNext } {
  const change = changeAt(budget, month);
  let now: PlanNow;
  if (change === undefined) {
    now = { kind: "notStarted" };
  } else if (change.amount === undefined) {
    now = { kind: "ended", from: change.from_month as Month };
  } else {
    now = { kind: "amount", period: change.period, amount: change.amount.amount };
  }
  const later = nextChangeAfter(budget, month);
  if (later === undefined) {
    return { now };
  }
  const from = later.from_month as Month;
  return {
    now,
    next:
      later.amount === undefined
        ? { kind: "end", from }
        : { kind: "amount", period: later.period, amount: later.amount.amount, from },
  };
}

export type TimelineEntry =
  | { kind: "change"; month: Month; period: string; amount?: Decimal }
  | { kind: "override"; month: Month; amount: Decimal; recurring?: Decimal };

/**
 * A Budget's history by month: each change, then each Month override with the
 * Recurring amount it stands in for. A change comes before an override in the
 * same month.
 */
export function timeline(budget: Budget): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    ...budget.changes.map((change): TimelineEntry => ({
      kind: "change",
      month: change.from_month as Month,
      period: change.period,
      ...(change.amount === undefined ? {} : { amount: change.amount.amount }),
    })),
    ...budget.overrides.map((override): TimelineEntry => {
      const recurring = recurringAt(budget, override.month as Month)?.amount?.amount;
      return {
        kind: "override",
        month: override.month as Month,
        amount: override.amount.amount,
        ...(recurring === undefined ? {} : { recurring }),
      };
    }),
  ];
  const rank = (entry: TimelineEntry) => (entry.kind === "change" ? 0 : 1);
  return entries.sort((a, b) => a.month.localeCompare(b.month) || rank(a) - rank(b));
}

/** That year's January. */
export function januaryOf(month: Month): Month {
  return `${month.slice(0, 4)}-01` as Month;
}

/**
 * Whether the From month must be a January (budgets spec, "Change Budget
 * dialog"): a yearly draft, or a Budget yearly at that month, since a year is
 * either monthly or yearly.
 */
export function januariesOnly(budget: Budget, period: string, month: Month): boolean {
  return period === "YEARLY" || periodAt(budget, month) === "YEARLY";
}

/** The From month the dialog uses: snapped to its January when only Januaries are offered. */
export function fromMonth(budget: Budget, period: string, month: Month): Month {
  return januariesOnly(budget, period, month) ? januaryOf(month) : month;
}

/** A change the member is drafting: no `amount` ends the Budget from `from`. */
export interface DraftChange {
  from: Month;
  period: string;
  amount?: Decimal;
}

/**
 * The Month overrides a draft change would drop: those from its month on that
 * it leaves without a monthly Budget, up to the next later change, which
 * stays (hand-off, "Month overrides").
 */
export function droppedBy(budget: Budget, draft: DraftChange): BudgetOverride[] {
  const next = nextChangeAfter(budget, draft.from)?.from_month;
  const monthlyInDraft = draft.amount !== undefined && draft.period === "MONTHLY";
  if (monthlyInDraft) {
    return [];
  }
  return budget.overrides.filter(
    ({ month }) => month >= draft.from && (next === undefined || month < next),
  );
}

/** Where a refused Budget write is shown. */
export type ProblemField = "from" | "amount" | "month" | "form";

/**
 * The field a refused Budget write belongs on (hand-off, "Validation, mapped to
 * field errors"); anything else goes to the dialog's alert.
 */
export function problemField(error: unknown): ProblemField {
  if (!isProblem(error) || error.status !== 422 || error.type !== "/problems/invalid-budget") {
    return "form";
  }
  switch ((error as { reason?: unknown }).reason) {
    case "NOT_FROM_JANUARY":
      return "from";
    case "NEGATIVE_AMOUNT":
    case "INVALID_AMOUNT":
      return "amount";
    case "NOT_MONTHLY":
      return "month";
    default:
      return "form";
  }
}
