// The Occurrences tab's logic (spec, "The Occurrences tab"), pure so it is
// unit-tested: how far ahead it lists, how it groups the list, what Confirm all
// sends and how its outcomes read, and the `occurrence` search param.
import type { TFunction } from "i18next";

import type { components } from "../../api/schema.gen";
import { addDays, addMonths } from "../../lib/recurrence";
import { occurrencePeriods } from "../../lib/search";
import type { Occurrence } from "./scheduled-query";

type MatchItem = components["schemas"]["OccurrenceMatchItem"];
type MatchResult = components["schemas"]["OccurrenceMatchResult"];

export type Period = (typeof occurrencePeriods)[number];

/** How far each period lists; a longer one is a line here and in `occurrencePeriods`. */
const spans: Record<Period, { days: number } | { months: number }> = {
  "30-days": { days: 30 },
  "3-months": { months: 3 },
  "12-months": { months: 12 },
};

export const periods = occurrencePeriods;

/** Next 30 days, the backend's own default for `until`. */
export const defaultPeriod: Period = "30-days";

/** The last date the period lists Upcoming Occurrences up to, included. */
export function untilOf(period: Period, today: string): string {
  const found = spans[period];
  return "days" in found ? addDays(today, found.days) : addMonths(today, found.months);
}

/**
 * The `until` to send: none for the default, so the list shares its read with
 * the nav's Overdue count.
 */
export const untilParam = (period: Period, today: string): string | undefined =>
  period === defaultPeriod ? undefined : untilOf(period, today);

export const sectionStates = ["OVERDUE", "DUE", "UPCOMING"] as const;
export type SectionState = (typeof sectionStates)[number];

/** The list by state, each in the API's order; empty sections left out. */
export function sectionsOf(
  occurrences: readonly Occurrence[],
): { state: SectionState; items: Occurrence[] }[] {
  return sectionStates
    .map((state) => ({ state, items: occurrences.filter((item) => item.state === state) }))
    .filter(({ items }) => items.length > 0);
}

/** The nav badge: the Overdue Occurrences. Due ones don't count. */
export const overdueCount = (occurrences: readonly Occurrence[]) =>
  occurrences.filter(({ state }) => state === "OVERDUE").length;

/** The most Matches one `confirmOccurrenceMatches` takes. */
export const confirmLimit = 100;

/** An Occurrence's key on screen and in the `occurrence` search param. */
export const occurrenceKey = ({
  scheduled_transaction_id,
  date,
}: Pick<Occurrence, "scheduled_transaction_id" | "date">) => `${scheduled_transaction_id}:${date}`;

/** Confirm all: exactly the suggestions on screen, in their order, up to 100. */
export function confirmAllItems(occurrences: readonly Occurrence[]): MatchItem[] {
  return occurrences
    .flatMap(({ scheduled_transaction_id, date, suggestion }) =>
      suggestion === undefined
        ? []
        : [{ scheduled_transaction_id, date, transaction_id: suggestion.transaction_id }],
    )
    .slice(0, confirmLimit);
}

const outcomes = [
  "NOT_A_CANDIDATE",
  "NO_SUCH_OCCURRENCE",
  "OCCURRENCE_SETTLED",
  "TRANSACTION_ALREADY_MATCHED",
  "NOT_FOUND",
] as const;

/** One outcome that isn't `MATCHED`, in the UI's words; an unknown one as itself. */
export function outcomeText(outcome: string, t: TFunction<"scheduled">): string {
  const known = outcomes.find((candidate) => candidate === outcome);
  return known === undefined
    ? t("occurrences.problems.unknown", { outcome })
    : t(`occurrences.problems.${known}`);
}

/**
 * What came of Confirm all: how many were Matched, and each one that wasn't,
 * by its key, with its message.
 */
export function confirmAllResult(
  results: readonly MatchResult[],
  t: TFunction<"scheduled">,
): { matched: number; failed: Map<string, string> } {
  const failed = new Map<string, string>();
  let matched = 0;
  for (const result of results) {
    if (result.outcome === "MATCHED") {
      matched += 1;
    } else {
      failed.set(occurrenceKey(result), outcomeText(result.outcome, t));
    }
  }
  return { matched, failed };
}

/** The `occurrence` search param (`{scheduled_transaction_id}:{date}`), parsed. */
export function parseOccurrenceParam(
  value: string | undefined,
): { scheduledTransactionId: string; date: string } | undefined {
  const match = value === undefined ? null : /^(.+):(\d{4}-\d{2}-\d{2})$/.exec(value);
  if (match === null) {
    return undefined;
  }
  const [, scheduledTransactionId = "", date = ""] = match;
  return { scheduledTransactionId, date };
}
