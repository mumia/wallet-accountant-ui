// The create form's logic (spec, "The create page"), pure so it is
// unit-tested: its values, the checks it can make itself, the request it
// sends, and which field a refusal belongs to.
import type { TFunction } from "i18next";
import { z } from "zod";

import { isProblem } from "../../api/problem";
import type { components } from "../../api/schema.gen";
import { formatDate, todayUtc } from "../../lib/date";
import { signForDisplay, type Decimal } from "../../lib/money";
import { firstDates, maxInterval, type RecurrenceKind } from "../../lib/recurrence";

type Creation = components["schemas"]["ScheduledTransactionCreation"];
type Recurrence = components["schemas"]["Recurrence"];
type ScheduledProblem = components["schemas"]["ScheduledTransactionProblem"];

export type Direction = "IN" | "OUT";
export type Target = "CATEGORY" | "TRANSFER";
export type EndKind = "NEVER" | "ON" | "AFTER";

export const directions: readonly Direction[] = ["IN", "OUT"];
export const targets: readonly Target[] = ["CATEGORY", "TRANSFER"];
export const endKinds: readonly EndKind[] = ["NEVER", "ON", "AFTER"];
export const formKinds: readonly RecurrenceKind[] = ["ONCE", "WEEKLY", "MONTHLY", "YEARLY"];

export const maxName = 100;
export const maxParty = 200;
export const maxOccurrences = 999;
export const maxWindow = 31;
export const defaultWindow = 5;
/** How many dates the preview line shows. */
export const previewCount = 6;

export interface ScheduledFormValues {
  accountId: string;
  direction: Direction;
  target: Target;
  categoryId: string | null;
  counterpartId: string;
  /** Typed unsigned; the direction gives the sign. */
  amount: Decimal | null;
  /** Blank is exact. */
  tolerance: Decimal | null;
  party: string;
  kind: RecurrenceKind;
  /** Text fields, checked as whole numbers. */
  interval: string;
  /** Blank is the start date's day. */
  dayOfMonth: string;
  startDate: string;
  ends: EndKind;
  endDate: string;
  occurrences: string;
  name: string;
  matchingWindow: string;
}

export function emptyValues(accountId: string, startDate: string): ScheduledFormValues {
  return {
    accountId,
    direction: "OUT",
    target: "CATEGORY",
    categoryId: null,
    counterpartId: "",
    amount: null,
    tolerance: null,
    party: "",
    kind: "MONTHLY",
    interval: "1",
    dayOfMonth: "",
    startDate,
    ends: "NEVER",
    endDate: "",
    occurrences: "",
    name: "",
    matchingWindow: String(defaultWindow),
  };
}

/** A whole number from `min` to `max` written as digits, or undefined. */
export function wholeNumber(text: string, min: number, max: number): number | undefined {
  const trimmed = text.trim();
  if (!/^\d{1,4}$/.test(trimmed)) {
    return undefined;
  }
  const value = Number(trimmed);
  return value >= min && value <= max ? value : undefined;
}

const takesInterval = (kind: RecurrenceKind) => kind === "WEEKLY" || kind === "MONTHLY";

/** The recurrence the form describes: a blank MONTHLY day is `0`, "not given". */
export function recurrenceOf(values: ScheduledFormValues): Recurrence {
  const interval = wholeNumber(values.interval, 1, maxInterval) ?? 1;
  switch (values.kind) {
    case "WEEKLY":
      return { kind: "WEEKLY", interval };
    case "MONTHLY":
      return {
        kind: "MONTHLY",
        interval,
        day_of_month: values.dayOfMonth.trim() === "" ? 0 : Number(values.dayOfMonth),
      };
    default:
      return { kind: values.kind };
  }
}

/** The first dates the draft would produce, or none while its start date or schedule isn't valid. */
export function previewDates(values: ScheduledFormValues): string[] {
  if (values.startDate === "") {
    return [];
  }
  const occurrences =
    values.ends === "AFTER" ? wholeNumber(values.occurrences, 1, maxOccurrences) : undefined;
  const end = values.ends === "ON" && values.endDate !== "" ? values.endDate : undefined;
  return firstDates(recurrenceOf(values), values.startDate, {
    count: previewCount,
    ...(end === undefined ? {} : { end }),
    ...(occurrences === undefined ? {} : { occurrences }),
  });
}

/**
 * The name the form fills in until the member types one: the Party, else the
 * Category, else "To {Account}" / "From {Account}" for a Transfer.
 */
export function suggestedName(
  values: Pick<
    ScheduledFormValues,
    "party" | "target" | "categoryId" | "counterpartId" | "direction"
  >,
  names: {
    category: (id: string) => string | undefined;
    account: (id: string) => string | undefined;
  },
  t: TFunction<"scheduled">,
): string {
  const party = values.party.trim();
  if (party !== "") {
    return party;
  }
  if (values.target === "CATEGORY") {
    return values.categoryId === null ? "" : (names.category(values.categoryId) ?? "");
  }
  const account = names.account(values.counterpartId);
  if (account === undefined) {
    return "";
  }
  return values.direction === "OUT"
    ? t("form.nameTo", { account })
    : t("form.nameFrom", { account });
}

/** The checks the form makes before sending, mirroring the contract's limits. */
export function scheduledFormSchema(t: TFunction<"scheduled">) {
  return z
    .object({
      accountId: z.string(),
      direction: z.enum(["IN", "OUT"]),
      target: z.enum(["CATEGORY", "TRANSFER"]),
      categoryId: z.string().nullable(),
      counterpartId: z.string(),
      amount: z.custom<Decimal | null>().superRefine((amount, context) => {
        if (amount === null) {
          context.addIssue({ code: "custom", message: t("form.amountRequired") });
        } else if (signForDisplay(amount) === 0) {
          context.addIssue({ code: "custom", message: t("form.amountZero") });
        } else if (signForDisplay(amount) === -1) {
          context.addIssue({ code: "custom", message: t("form.amountSigned") });
        }
      }),
      tolerance: z
        .custom<Decimal | null>()
        .refine(
          (tolerance) => tolerance === null || signForDisplay(tolerance) !== -1,
          t("form.toleranceNegative"),
        ),
      party: z.string().trim().max(maxParty, t("form.partyTooLong")),
      kind: z.enum(["ONCE", "WEEKLY", "MONTHLY", "YEARLY"]),
      interval: z.string(),
      dayOfMonth: z.string(),
      startDate: z.string(),
      ends: z.enum(["NEVER", "ON", "AFTER"]),
      endDate: z.string(),
      occurrences: z.string(),
      name: z.string().trim().min(1, t("form.nameRequired")).max(maxName, t("form.nameTooLong")),
      matchingWindow: z
        .string()
        .refine((text) => wholeNumber(text, 0, maxWindow) !== undefined, t("form.windowInvalid")),
    })
    .superRefine((values, context) => {
      const issue = (path: keyof ScheduledFormValues, message: string) => {
        context.addIssue({ code: "custom", path: [path], message });
      };
      if (values.target === "CATEGORY" && values.categoryId === null) {
        issue("categoryId", t("form.categoryRequired"));
      }
      if (values.target === "TRANSFER" && values.counterpartId === "") {
        issue("counterpartId", t("form.counterpartRequired"));
      }
      if (
        takesInterval(values.kind) &&
        wholeNumber(values.interval, 1, maxInterval) === undefined
      ) {
        issue("interval", t("form.intervalInvalid"));
      }
      if (
        values.kind === "MONTHLY" &&
        values.dayOfMonth.trim() !== "" &&
        wholeNumber(values.dayOfMonth, 1, 31) === undefined
      ) {
        issue("dayOfMonth", t("form.dayInvalid"));
      }
      const example = formatDate(todayUtc());
      if (values.startDate === "") {
        issue("startDate", t("form.startRequired", { example }));
      }
      if (values.ends === "ON" && values.endDate === "") {
        issue("endDate", t("form.endRequired", { example }));
      }
      if (
        values.ends === "AFTER" &&
        wholeNumber(values.occurrences, 1, maxOccurrences) === undefined
      ) {
        issue("occurrences", t("form.occurrencesInvalid"));
      }
    });
}

/** The request the form sends, once its checks pass. */
export function creationOf(values: ScheduledFormValues, currency: string): Creation {
  const amount = values.amount ?? "0";
  const signed = (values.direction === "OUT" ? `-${amount}` : amount) as Decimal;
  const party = values.party.trim();
  return {
    name: values.name.trim(),
    account_id: values.accountId,
    ...(values.target === "CATEGORY"
      ? values.categoryId === null
        ? {}
        : { category_id: values.categoryId }
      : { counterpart_account_id: values.counterpartId }),
    ...(party === "" ? {} : { party }),
    amount: { amount: signed, currency },
    ...(values.tolerance === null || signForDisplay(values.tolerance) === 0
      ? {}
      : { tolerance: { amount: values.tolerance, currency } }),
    recurrence: recurrenceOf(values),
    start_date: values.startDate,
    ...(values.ends === "ON" ? { end_date: values.endDate } : {}),
    ...(values.ends === "AFTER" ? { occurrences: Number(values.occurrences) } : {}),
    matching_window_days: Number(values.matchingWindow),
  };
}

/** A field a refusal is shown under: the form's own fields, plus the Ends group. */
export type ProblemField =
  | "name"
  | "amount"
  | "tolerance"
  | "target"
  | "categoryId"
  | "counterpartId"
  | "kind"
  | "ends"
  | "accountId";

/** Where each refusal reason is shown; each has its words in the message file. */
const reasonFields = {
  BLANK_NAME: "name",
  ZERO_AMOUNT: "amount",
  INVALID_AMOUNT: "amount",
  INVALID_TOLERANCE: "tolerance",
  NO_CATEGORY_OR_TRANSFER: "target",
  CATEGORY_AND_TRANSFER: "target",
  DIRECTION_MISMATCH: "categoryId",
  INVALID_RECURRENCE: "kind",
  END_BEFORE_START: "ends",
  END_AND_COUNT: "ends",
  UNKNOWN_ACCOUNT: "counterpartId",
  SAME_ACCOUNT: "counterpartId",
  CURRENCY_MISMATCH: "counterpartId",
  ACCOUNT_KIND_NOT_SUPPORTED: "counterpartId",
} as const satisfies Record<string, ProblemField>;

const isKnownReason = (reason: string): reason is keyof typeof reasonFields =>
  Object.hasOwn(reasonFields, reason);

const isScheduledProblem = (error: unknown): error is ScheduledProblem => isProblem(error);

/**
 * The field a refusal belongs to and what it says there (spec's table of
 * problems), or undefined for one the form shows at its top. A reason the
 * UI knows reads in its words; any other in the problem's.
 */
export function problemField(
  error: unknown,
  facts: { currency: string; account: string },
  t: TFunction<"scheduled">,
): { field: ProblemField; message: string } | undefined {
  if (!isScheduledProblem(error)) {
    return undefined;
  }
  const sent = error.detail ?? error.title;
  switch (error.type) {
    case "/problems/invalid-category":
    case "/problems/internal-category":
      return { field: "categoryId", message: sent };
    case "/problems/invalid-account":
      return { field: "accountId", message: sent };
    case "/problems/invalid-scheduled-transaction":
      break;
    default:
      return undefined;
  }
  const reason = error.reason ?? "";
  // SETTLED_OCCURRENCE can't answer a create; a reason this build doesn't know shows at the top.
  return isKnownReason(reason)
    ? { field: reasonFields[reason], message: t(`problems.${reason}`, facts) }
    : undefined;
}
