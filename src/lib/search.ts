// Search parameters several screens share, validated where each route declares them.
import { z } from "zod";

import type { Month, MonthChoice } from "./month";

/**
 * `booking_month`: a month (`2026-03`) or `all`, kept when switching between To
 * review and Transactions. Anything else is dropped.
 */
export const bookingMonthSearch = z.object({
  booking_month: z
    .string()
    .regex(/^(\d{4}-(0[1-9]|1[0-2])|all)$/)
    // The pattern is exactly a MonthChoice.
    .transform((month) => month as MonthChoice)
    .optional()
    .catch(undefined),
});

/**
 * The Transactions tab: the month, `uncategorised=true` for its Uncategorised
 * rows only or `in_transit=true` for its Transfer legs In transit only, and
 * `transaction_id` to highlight one Transaction.
 */
export const transactionsSearch = bookingMonthSearch.extend({
  uncategorised: z.literal(true).optional().catch(undefined),
  in_transit: z.literal(true).optional().catch(undefined),
  transaction_id: z.string().optional().catch(undefined),
});

/**
 * To review: the month, and `state=SUSPECTED_DUPLICATE` for the Suspected
 * duplicates only.
 */
export const toReviewSearch = bookingMonthSearch.extend({
  state: z.literal("SUSPECTED_DUPLICATE").optional().catch(undefined),
});

/** The Statement imports tab: `statement_import_id` highlights one import. */
export const statementImportsSearch = z.object({
  statement_import_id: z.string().optional().catch(undefined),
});

/** The Statement import flow: `connection_id` skips choosing the Connection. */
export const newStatementImportSearch = z.object({
  connection_id: z.string().optional().catch(undefined),
});

/** Where the CSV mapping editor returns after Save or Cancel: the Connections tab when absent. */
export const connectionEditorSearch = z.object({
  from: z.enum(["statement-import", "getting-started"]).optional().catch(undefined),
});

export type EditorFrom = NonNullable<z.infer<typeof connectionEditorSearch>["from"]>;

/**
 * A Rule's page: `enable=true` opens it on the preview of enabling it and
 * applying it to past Transactions (rules-and-suggestions spec, "Preview and
 * apply").
 */
export const ruleSearch = z.object({
  enable: z.literal(true).optional().catch(undefined),
});

/**
 * A new Rule (rules-and-suggestions spec, "Make a Rule from a row"): the
 * row's Party or, without one, its description; its direction; the Category
 * chosen for it.
 */
export const newRuleSearch = z.object({
  party: z.string().optional().catch(undefined),
  description: z.string().optional().catch(undefined),
  direction: z.enum(["IN", "OUT"]).optional().catch(undefined),
  category_id: z.string().optional().catch(undefined),
});

export type NewRuleSearch = z.infer<typeof newRuleSearch>;

/**
 * The Applications tab of the Rules page (rules-and-suggestions spec,
 * "Applications and Undo"): `rule_id` keeps only that Rule's.
 */
export const ruleApplicationsSearch = z.object({
  rule_id: z.string().optional().catch(undefined),
});

/**
 * The Budgets page (budgets spec, "The Budgets page and the Plans tab"): which
 * tab, and the month or year it shows, so a view can be linked and survives a
 * reload.
 */
export const budgetsSearch = z.object({
  tab: z.enum(["month", "year", "plans"]).optional().catch(undefined),
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    // The pattern is exactly a Month.
    .transform((month) => month as Month)
    .optional()
    .catch(undefined),
  // The router reads `?year=2026` as the number 2026.
  year: z.coerce.number().int().min(1).max(9999).optional().catch(undefined),
});

export type BudgetsSearch = z.infer<typeof budgetsSearch>;

/**
 * How far ahead the Occurrences tab lists, in one place (its span is in
 * src/features/scheduled/occurrences-model.ts): a longer one is one more entry
 * once the backend's 12-month cap on `until` is raised.
 */
export const occurrencePeriods = ["30-days", "3-months", "12-months"] as const;

/**
 * The Scheduled page (scheduled-transactions spec, "The Scheduled page, its
 * list and the create page"): which tab; `until`, how far ahead the
 * Occurrences tab lists (Next 30 days when absent); `occurrence`
 * (`{scheduled_transaction_id}:{date}`) to highlight one Occurrence there; and
 * `account` to list only that Account's Scheduled transactions (and the
 * Scheduled Transfers into it); and `forecast_account`, the Account the
 * Forecast tab shows (the Household total when absent).
 */
/** An Occurrence's key on screen and in the `occurrence` search param. */
export const occurrenceKey = ({
  scheduled_transaction_id,
  date,
}: {
  scheduled_transaction_id: string;
  date: string;
}) => `${scheduled_transaction_id}:${date}`;

export const scheduledSearch = z.object({
  tab: z.enum(["occurrences", "scheduled-transactions", "forecast"]).optional().catch(undefined),
  until: z.enum(occurrencePeriods).optional().catch(undefined),
  occurrence: z.string().optional().catch(undefined),
  account: z.string().optional().catch(undefined),
  forecast_account: z.string().optional().catch(undefined),
});

export type ScheduledSearch = z.infer<typeof scheduledSearch>;

/** A new Scheduled transaction: `account` pre-fills its Account. */
export const newScheduledSearch = z.object({
  account: z.string().optional().catch(undefined),
});

/**
 * A Scheduled transaction's page (scheduled-transactions spec, "The Scheduled
 * transaction's page"): `from`, the first month of the 12 months of
 * Occurrences it shows.
 */
export const scheduledTransactionSearch = z.object({
  from: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    // The pattern is exactly a Month.
    .transform((month) => month as Month)
    .optional()
    .catch(undefined),
});

export type ScheduledTransactionSearch = z.infer<typeof scheduledTransactionSearch>;
