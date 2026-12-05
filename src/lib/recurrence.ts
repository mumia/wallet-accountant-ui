// Scheduled transactions' recurrences (backend internal/planning
// domain/recurrence.go): which dates a term falls on. The mock API records
// and expands terms with these; the create form previews its first dates with
// them, for display only. Dates are ISO `YYYY-MM-DD` text, which compares as
// text, and are counted in UTC so no time zone shifts a day.
import type { components } from "../api/schema.gen";

type Recurrence = components["schemas"]["Recurrence"];

/** The kinds this build knows; the contract's list may grow. */
export const recurrenceKinds = ["ONCE", "WEEKLY", "MONTHLY", "YEARLY"] as const;
export type RecurrenceKind = (typeof recurrenceKinds)[number];

/** A recurrence as recorded: the interval and MONTHLY day filled in for the kinds that take them. */
export interface RecordedRecurrence {
  kind: RecurrenceKind;
  interval?: number;
  day_of_month?: number;
}

/** The most weeks or months between two Occurrences. */
export const maxInterval = 99;

const dayMs = 24 * 60 * 60 * 1000;
const parseDate = (date: string) =>
  Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
const isoOf = (time: number) => new Date(time).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, "0");
const dateOf = (year: number, month: number, day: number) =>
  `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;

export const addDays = (date: string, days: number) => isoOf(parseDate(date) + days * dayMs);

/** Go's `AddDate(0, months, 0)`: a day past the month's end spills into the next. */
export const addMonths = (date: string, months: number) =>
  isoOf(
    Date.UTC(
      Number(date.slice(0, 4)),
      Number(date.slice(5, 7)) - 1 + months,
      Number(date.slice(8, 10)),
    ),
  );

/** Whole days between two dates, either way round. */
export const daysBetween = (a: string, b: string) =>
  Math.abs(Math.round((parseDate(a) - parseDate(b)) / dayMs));

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Day `day` of the month counted from year 0, or that month's last day when it is shorter. */
function dayIn(monthIndex: number, day: number): string {
  const year = Math.floor(monthIndex / 12);
  const month = (monthIndex % 12) + 1;
  return dateOf(year, month, Math.min(day, daysIn(year, month)));
}

/** A date written YYYY-MM-DD that exists. */
export const isDate = (text: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) && isoOf(parseDate(text)) === text;

/**
 * The recurrence as recorded from its anchor: `0` or absent is "not given",
 * an interval of 1 and a MONTHLY day of the anchor's by default; undefined
 * for one that is invalid (Recurrence.Normalised).
 */
export function normalisedRecurrence(
  recurrence: Recurrence,
  anchor: string,
): RecordedRecurrence | undefined {
  const interval = recurrence.interval ?? 0;
  let day = recurrence.day_of_month ?? 0;
  switch (recurrence.kind) {
    case "ONCE":
    case "YEARLY":
      return interval === 0 && day === 0 ? { kind: recurrence.kind } : undefined;
    case "WEEKLY":
      if (day !== 0) {
        return undefined;
      }
      break;
    case "MONTHLY":
      if (day === 0) {
        day = Number(anchor.slice(8, 10));
      }
      if (day < 1 || day > 31) {
        return undefined;
      }
      break;
    default:
      return undefined;
  }
  const every = interval === 0 ? 1 : interval;
  if (every < 1 || every > maxInterval) {
    return undefined;
  }
  return recurrence.kind === "WEEKLY"
    ? { kind: "WEEKLY", interval: every }
    : { kind: "MONTHLY", interval: every, day_of_month: day };
}

/**
 * The dates a recorded recurrence produces from its anchor, in order; all but
 * ONCE go on for ever, so the caller stops (Recurrence.Dates).
 */
export function* recurrenceDates(
  recurrence: RecordedRecurrence,
  anchor: string,
): Generator<string> {
  const year = Number(anchor.slice(0, 4));
  const month = Number(anchor.slice(5, 7));
  const day = Number(anchor.slice(8, 10));
  const interval = recurrence.interval ?? 1;
  switch (recurrence.kind) {
    case "ONCE":
      yield anchor;
      return;
    case "WEEKLY":
      for (let date = anchor; ; date = addDays(date, 7 * interval)) {
        yield date;
      }
    case "MONTHLY": {
      const dayOfMonth = recurrence.day_of_month ?? day;
      let index = year * 12 + month - 1;
      if (dayIn(index, dayOfMonth) < anchor) {
        index += 1;
      }
      for (; ; index += interval) {
        yield dayIn(index, dayOfMonth);
      }
    }
    case "YEARLY":
      for (let y = year; ; y += 1) {
        yield dateOf(y, month, Math.min(day, daysIn(y, month)));
      }
  }
}

/**
 * The first `count` dates of a recurrence from `start`, none after `end` and
 * no more than `occurrences` of them: what a draft would produce, for display.
 * Empty when the recurrence is invalid.
 */
export function firstDates(
  recurrence: Recurrence,
  start: string,
  { count, end, occurrences }: { count: number; end?: string; occurrences?: number },
): string[] {
  const recorded = normalisedRecurrence(recurrence, start);
  if (recorded === undefined) {
    return [];
  }
  const limit = Math.min(count, occurrences ?? count);
  const dates: string[] = [];
  for (const date of recurrenceDates(recorded, start)) {
    if (dates.length >= limit || (end !== undefined && date > end)) {
      break;
    }
    dates.push(date);
  }
  return dates;
}
