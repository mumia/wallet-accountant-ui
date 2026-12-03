// How a Budget view's numbers read (budgets spec, "The Month tab"): the
// remaining amount in words, the progress bar under a monthly Expense root,
// and the notes saying a view isn't final. Everything here comes from the API's
// view; nothing works out an actual or a plan.
import type { components } from "../../api/schema.gen";
import {
  absoluteForDisplay,
  shareForDisplay,
  signForDisplay,
  sumForDisplay,
  type Money,
} from "../../lib/money";

export type BudgetMonth = components["schemas"]["BudgetMonth"];
export type BudgetSide = components["schemas"]["BudgetSide"];
export type BudgetRoot = components["schemas"]["BudgetRoot"];
export type BudgetNode = components["schemas"]["BudgetNode"];
export type MoneyFlow = components["schemas"]["MoneyFlow"];
export type NotConverted = components["schemas"]["NotConverted"];

export type Side = "INCOME" | "EXPENSE";

/** "left", "over", "toCome", "abovePlan", "asPlanned": the words for a remaining amount. */
export type RemainingWord = "left" | "over" | "toCome" | "abovePlan" | "asPlanned";

/** The colour that adds to the words: never the only sign of what they say. */
export type Tone = "warning" | "positive" | "plain";

export interface Remaining {
  word: RemainingWord;
  /** The amount the words go with, without its sign. */
  amount: Money;
  tone: Tone;
}

/**
 * A remaining amount (planned less actual) in words, by side (budgets spec,
 * story 2). Expense: "179.60 left", "0.00 left", "8.00 over". Income:
 * "3,000.00 to come", "200.00 above plan", "As planned".
 */
export function remainingWords(side: Side, remaining: Money): Remaining {
  const sign = signForDisplay(remaining.amount);
  const amount = absoluteForDisplay(remaining);
  if (side === "EXPENSE") {
    return sign < 0
      ? { word: "over", amount, tone: "warning" }
      : { word: "left", amount, tone: "plain" };
  }
  if (sign > 0) {
    return { word: "toCome", amount, tone: "plain" };
  }
  if (sign < 0) {
    return { word: "abovePlan", amount, tone: "positive" };
  }
  return { word: "asPlanned", amount, tone: "plain" };
}

/**
 * The bar under a monthly Expense root: actual ÷ planned, full when over
 * (and when a 0 plan has spending).
 */
export function progress(root: BudgetRoot): { share: number; over: boolean } | undefined {
  if (root.period !== "MONTHLY" || root.planned === undefined || root.remaining === undefined) {
    return undefined;
  }
  return {
    share: shareForDisplay(root.actual.amount, root.planned.amount),
    over: signForDisplay(root.remaining.amount) < 0,
  };
}

/** A side's roots: those with a Budget, as the API sorts them, then those without. */
export function splitRoots(side: BudgetSide): {
  budgeted: BudgetRoot[];
  notBudgeted: BudgetRoot[];
  /** What the roots without a Budget add to the side's actual total. */
  outsideAnyBudget: Money;
} {
  const budgeted = side.categories.filter((root) => root.period !== null);
  const notBudgeted = side.categories.filter((root) => root.period === null);
  return {
    budgeted,
    notBudgeted,
    outsideAnyBudget: sumForDisplay(
      notBudgeted.map(({ actual }) => actual),
      { ...side.actual_total, amount: zeroLike(side.actual_total.amount) },
    ),
  };
}

/** "0.00" with the amount's places. */
function zeroLike(amount: string): `${number}` {
  const point = amount.indexOf(".");
  return (point === -1 ? "0" : `0.${"0".repeat(amount.length - point - 1)}`) as `${number}`;
}

const isSome = (money: Money) => signForDisplay(money.amount) !== 0;

/** Money that leaves a view not final: some in, some out, or both. */
export interface Flow {
  moneyIn?: Money;
  moneyOut?: Money;
}

function flowOf({ money_in, money_out }: MoneyFlow): Flow | undefined {
  const flow: Flow = {
    ...(isSome(money_in) ? { moneyIn: money_in } : {}),
    ...(isSome(money_out) ? { moneyOut: money_out } : {}),
  };
  return flow.moneyIn === undefined && flow.moneyOut === undefined ? undefined : flow;
}

export type Note =
  { kind: "uncategorised"; flow: Flow } | { kind: "notConverted"; currency: string; flow: Flow };

/**
 * The notes above a view, only when needed: Uncategorised money, then each
 * currency left out.
 */
export function notes(view: Pick<BudgetMonth, "uncategorised" | "not_converted">): Note[] {
  const uncategorised = flowOf(view.uncategorised);
  return [
    ...(uncategorised === undefined
      ? []
      : [{ kind: "uncategorised" as const, flow: uncategorised }]),
    ...view.not_converted.flatMap((left): Note[] => {
      const flow = flowOf(left);
      return flow === undefined ? [] : [{ kind: "notConverted", currency: left.currency, flow }];
    }),
  ];
}

/** Whether the view has no roots on either side: nothing planned or spent. */
export function isEmpty(view: Pick<BudgetMonth, "income" | "expense">): boolean {
  return view.income.categories.length === 0 && view.expense.categories.length === 0;
}
