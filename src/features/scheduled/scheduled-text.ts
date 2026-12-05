// How a Scheduled transaction reads on screen (spec, "The Scheduled
// transactions tab"): "-€850.00 a month on the 1st · Housing", "+€50.00 once
// on Mar 3, 2027", "-€200.00 a month on the 26th → Savings".
import type { TFunction } from "i18next";

import { formatDateShort, formatWeekday, type IsoDate } from "../../lib/date";
import { formatSignedMoney, signForDisplay } from "../../lib/money";
import type { ScheduledTerm, ScheduledTransaction } from "./scheduled-query";

/**
 * The term in force on `today`: the latest that has started, or the first
 * when none has yet.
 */
export function termInForce(
  terms: readonly ScheduledTerm[],
  today: string,
): ScheduledTerm | undefined {
  return terms.findLast((term) => term.from_date <= today) ?? terms[0];
}

/** Whether its last Occurrence date has passed. */
export const isEnded = (scheduled: Pick<ScheduledTransaction, "end_date">, today: string) =>
  scheduled.end_date !== undefined && scheduled.end_date < today;

/** A term in words, in parts, so the amount can be set apart. */
export interface ExpectsText {
  /** "+€3,000.00", "-€850.00". */
  amount: string;
  /** Money in (1) or out (-1). */
  sign: -1 | 0 | 1;
  /** "a month on the 1st". */
  schedule: string;
  /** "· Housing", "→ Savings", "← Main"; absent when the term names neither. */
  target: string | undefined;
}

export interface TextContext {
  t: TFunction<"scheduled">;
  accountName: (accountId: string) => string | undefined;
  /** The Category's name; undefined for one that no longer exists. */
  categoryName: (categoryId: string) => string | undefined;
  locale?: string;
}

/** How often a recurrence falls, anchored at its term's `from_date`. */
export function scheduleText(
  { recurrence, from_date }: Pick<ScheduledTerm, "recurrence" | "from_date">,
  { t, locale }: Pick<TextContext, "t" | "locale">,
): string {
  const anchor = from_date as IsoDate;
  const count = recurrence.interval ?? 1;
  switch (recurrence.kind) {
    case "ONCE":
      return t("expects.ONCE", { date: formatDateShort(anchor, undefined, locale) });
    case "WEEKLY":
      return t("expects.WEEKLY", { count, weekday: formatWeekday(anchor, locale) });
    case "MONTHLY":
      return t("expects.MONTHLY", {
        count,
        day: t("expects.day", {
          count: recurrence.day_of_month ?? Number(from_date.slice(8, 10)),
          ordinal: true,
        }),
      });
    case "YEARLY":
      // Every year, so never with one.
      return t("expects.YEARLY", {
        date: formatDateShort(anchor, Number(from_date.slice(0, 4)), locale),
      });
    default:
      return t("expects.unknown", { kind: recurrence.kind });
  }
}

/**
 * A term in words: its signed amount, how often, and its Category or, for a
 * Scheduled Transfer, the other Account ("→" for money out, "←" for money in).
 */
export function expectsText(term: ScheduledTerm, context: TextContext): ExpectsText {
  const { t, accountName, categoryName } = context;
  const sign = signForDisplay(term.amount.amount);
  let target: string | undefined;
  if (term.counterpart_account_id !== undefined) {
    const account = accountName(term.counterpart_account_id) ?? t("list.deletedAccount");
    target = sign === 1 ? t("expects.from", { account }) : t("expects.to", { account });
  } else if (term.category_id !== undefined) {
    const category = categoryName(term.category_id);
    target =
      category === undefined ? t("expects.deletedCategory") : t("expects.category", { category });
  }
  return {
    amount: formatSignedMoney(term.amount, context.locale),
    sign,
    schedule: scheduleText(term, context),
    target,
  };
}
