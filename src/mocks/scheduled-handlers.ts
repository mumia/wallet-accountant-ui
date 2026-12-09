// The mock API's Scheduled transactions and Forecast: every operation under
// the contract's `Scheduled transactions` and `Forecast` tags, with the
// backend's checks in its order and its problems word for word
// (../wallet-accountant/internal/planning/adapters/http/scheduled.go,
// matching.go, forecast.go). The rules are in src/mocks/scheduled.ts.
import { parseExactJson } from "../api/exact-json";
import type { components } from "../api/schema.gen";
import { findHousehold, type MockDb, type MockState } from "./db";
import { badRequest, http, withExactAmounts } from "./http";
import {
  changeScheduled,
  confirmMatches,
  createScheduled,
  deleteScheduled,
  forecast,
  isDate,
  isRefusal,
  listOccurrences,
  listScheduled,
  matchOccurrence,
  scheduledById,
  scheduledOccurrences,
  scheduledOut,
  skipOccurrence,
  todayUtc,
  unmatchOccurrence,
  unskipOccurrence,
  updateScheduled,
  type MatchReason,
  type Refusal,
  type ScheduledReason,
} from "./scheduled";

type Household = components["schemas"]["Household"];
type Problem = components["schemas"]["Problem"];
type ScheduledTransactionCreation = components["schemas"]["ScheduledTransactionCreation"];
type ScheduledTransactionChange = components["schemas"]["ScheduledTransactionChange"];
type ScheduledTransactionUpdate = components["schemas"]["ScheduledTransactionUpdate"];
type OccurrenceMatchRequest = components["schemas"]["OccurrenceMatchRequest"];
type OccurrenceMatchConfirmation = components["schemas"]["OccurrenceMatchConfirmation"];

const scheduledDetails: Record<string, string> = {
  BLANK_NAME: "A Scheduled transaction's name can't be blank.",
  ZERO_AMOUNT: "A Scheduled transaction expects a non-zero amount.",
  INVALID_AMOUNT:
    "The amount must be in the Account's currency, with no more than its decimal places.",
  INVALID_TOLERANCE:
    "The tolerance can't be below zero, and must be in the Account's currency with no more than its decimal places.",
  NO_CATEGORY_OR_TRANSFER:
    "A Scheduled transaction names a category_id, or a counterpart_account_id for a Scheduled Transfer.",
  CATEGORY_AND_TRANSFER:
    "A Scheduled transaction names a category_id or a counterpart_account_id, not both.",
  DIRECTION_MISMATCH:
    "An Income Category expects money in (a positive amount), an Expense Category money out (a negative one).",
  INVALID_RECURRENCE:
    "The recurrence isn't valid: an unknown kind, an interval out of 1–99 or given to a kind that doesn't take it, a day_of_month out of 1–31 or not MONTHLY, or a change from before the start date.",
  END_BEFORE_START: "The end date can't be before the start date.",
  END_AND_COUNT: "Give an end_date or a number of occurrences, not both.",
  SETTLED_OCCURRENCE:
    "An Occurrence on or after that date was Matched or Skipped: change or end the Scheduled transaction after it.",
  UNKNOWN_ACCOUNT: "The counterpart_account_id isn't one of the Household's Accounts.",
  SAME_ACCOUNT: "A Scheduled Transfer moves money between two different Accounts.",
  CURRENCY_MISMATCH: "Both Accounts of a Scheduled Transfer must have the same currency.",
  ACCOUNT_KIND_NOT_SUPPORTED:
    "Loan and crypto wallet Accounts can't be in a Scheduled Transfer yet.",
};

const matchDetails: Record<string, string> = {
  NOT_A_CANDIDATE:
    "The Transaction isn't a candidate for the Occurrence: it must be booked on its Account (or, for a Scheduled Transfer, be a leg between its two Accounts), not reversed nor a reversal, dated within the matching window, of the expected sign and within the tolerance, and in the same Category or with the same Party.",
  TRANSACTION_ALREADY_MATCHED:
    "The Transaction is Matched to another Occurrence: Unmatch it there first.",
  OCCURRENCE_SETTLED: "The Occurrence is already Matched to another Transaction, or Skipped.",
  NO_SUCH_OCCURRENCE: "The Scheduled transaction has no Occurrence on that date.",
};

const problemJson = (body: Problem & { reason?: string }): Response =>
  Response.json(body, {
    status: body.status,
    headers: { "Content-Type": "application/problem+json" },
  });

const unprocessable = (type: string, title: string, detail: string) =>
  problemJson({ type: `/problems/${type}`, title, status: 422, detail });

const scheduledProblem = (reason: ScheduledReason) =>
  problemJson({
    type: "/problems/invalid-scheduled-transaction",
    title: "Invalid Scheduled transaction",
    status: 422,
    detail: scheduledDetails[reason] ?? "",
    reason,
  });

const matchProblem = (reason: MatchReason) => {
  const conflict = reason === "OCCURRENCE_SETTLED" || reason === "TRANSACTION_ALREADY_MATCHED";
  return problemJson({
    type: "/problems/invalid-occurrence-match",
    title: "Invalid Occurrence match",
    status: conflict ? 409 : 422,
    detail: matchDetails[reason] ?? "",
    reason,
  });
};

const notFoundResponse = () =>
  problemJson({ type: "about:blank", title: "Not Found", status: 404 });

/** The backend's answer to a refusal. */
function refused(refusal: Refusal): Response {
  switch (refusal.problem) {
    case "invalid-scheduled-transaction":
      return scheduledProblem(refusal.reason);
    case "invalid-occurrence-match":
      return matchProblem(refusal.reason);
    case "invalid-account":
      return unprocessable(
        "invalid-account",
        "Invalid Account",
        "The account_id isn't one of the Household's Accounts.",
      );
    case "internal-category":
      return unprocessable(
        "internal-category",
        "Internal Category",
        "Only an Income or Expense Category can be scheduled; Internal Categories belong to the system.",
      );
    case "invalid-category":
      return unprocessable(
        "invalid-category",
        "Invalid Category",
        "The category_id isn't one of the Household's Categories.",
      );
    case "scheduled-transaction-settled":
      return problemJson({
        type: "/problems/scheduled-transaction-settled",
        title: "Scheduled transaction settled",
        status: 409,
        detail:
          "One of its Occurrences was Matched or Skipped, so it can't be deleted: set its end date instead.",
      });
    case "not-found":
      return notFoundResponse();
    case "bad-request":
      return badRequest(refusal.detail);
  }
}

/** The Household, when the caller is a member of it. */
function householdOf(state: MockState, householdId: string): Household | undefined {
  return findHousehold(state, householdId);
}

/** The body as sent, with amounts as exact decimal text. */
const exactBody = async <T>(request: Request): Promise<T> =>
  parseExactJson(await request.text()) as T;

/** The schema's limits on a name and a Party, which the backend checks before anything else. */
function tooLong(name: string | undefined, party: string | undefined): string | undefined {
  if (name !== undefined && (name.length < 1 || name.length > 100)) {
    return "name must be 1 to 100 characters.";
  }
  if (party !== undefined && party.length > 200) {
    return "party must be at most 200 characters.";
  }
  return undefined;
}

let nextScheduledId = 0x1000;
/** A new Scheduled transaction ID, UUIDv7-shaped like the fixtures'. */
const newScheduledId = () =>
  `0190f5f2-7c00-7000-8000-${(nextScheduledId++).toString(16).padStart(12, "f")}`;

export function scheduledHandlers(db: MockDb) {
  return [
    http.get(
      "/realms/{realm_id}/households/{household_id}/scheduled-transactions",
      async ({ params, query, response }) => {
        const state = db.read();
        if (householdOf(state, params.household_id) === undefined) {
          return response.untyped(notFoundResponse());
        }
        const start = Number(query.get("cursor") ?? "0");
        const limit = Math.min(Number(query.get("limit") ?? "50"), 200);
        const page = listScheduled(
          state,
          params.household_id,
          query.get("account_id") ?? undefined,
          start,
          limit,
          todayUtc(),
        );
        return response.untyped(await withExactAmounts(response(200).json(page)));
      },
    ),

    http.post(
      "/realms/{realm_id}/households/{household_id}/scheduled-transactions",
      async ({ params, request, response }) => {
        const body = await exactBody<ScheduledTransactionCreation>(request);
        const bad = tooLong(body.name, body.party);
        if (bad !== undefined) {
          return response.untyped(badRequest(bad));
        }
        if (!isDate(body.start_date) || (body.end_date !== undefined && !isDate(body.end_date))) {
          return response.untyped(badRequest("Dates must be written YYYY-MM-DD."));
        }
        const state = db.read();
        if (householdOf(state, params.household_id) === undefined) {
          return response.untyped(notFoundResponse());
        }
        const result = createScheduled(state, params.household_id, body, newScheduledId());
        if (isRefusal(result)) {
          return response.untyped(refused(result));
        }
        db.write(result.state);
        return response.untyped(
          await withExactAmounts(response(201).json(scheduledOut(result.record, todayUtc()))),
        );
      },
    ),

    http.get(
      "/realms/{realm_id}/households/{household_id}/scheduled-transactions/{scheduled_transaction_id}",
      async ({ params, response }) => {
        const state = db.read();
        const record =
          householdOf(state, params.household_id) === undefined
            ? undefined
            : scheduledById(state, params.household_id, params.scheduled_transaction_id);
        if (record === undefined) {
          return response.untyped(notFoundResponse());
        }
        return response.untyped(
          await withExactAmounts(response(200).json(scheduledOut(record, todayUtc()))),
        );
      },
    ),

    http.patch(
      "/realms/{realm_id}/households/{household_id}/scheduled-transactions/{scheduled_transaction_id}",
      async ({ params, request, response }) => {
        const body = await exactBody<ScheduledTransactionUpdate>(request);
        const bad = tooLong(body.name, undefined);
        if (bad !== undefined) {
          return response.untyped(badRequest(bad));
        }
        if (typeof body.end_date === "string" && !isDate(body.end_date)) {
          return response.untyped(badRequest("Dates must be written YYYY-MM-DD."));
        }
        const state = db.read();
        if (householdOf(state, params.household_id) === undefined) {
          return response.untyped(notFoundResponse());
        }
        const result = updateScheduled(
          state,
          params.household_id,
          params.scheduled_transaction_id,
          body,
        );
        if (isRefusal(result)) {
          return response.untyped(refused(result));
        }
        db.write(result.state);
        return response.untyped(
          await withExactAmounts(response(200).json(scheduledOut(result.record, todayUtc()))),
        );
      },
    ),

    http.delete(
      "/realms/{realm_id}/households/{household_id}/scheduled-transactions/{scheduled_transaction_id}",
      ({ params, response }) => {
        const state = db.read();
        if (householdOf(state, params.household_id) === undefined) {
          return response.untyped(notFoundResponse());
        }
        const result = deleteScheduled(state, params.household_id, params.scheduled_transaction_id);
        if (isRefusal(result)) {
          return response.untyped(refused(result));
        }
        db.write(result);
        return response(204).empty();
      },
    ),

    http.post(
      "/realms/{realm_id}/households/{household_id}/scheduled-transactions/{scheduled_transaction_id}/changes",
      async ({ params, request, response }) => {
        const body = await exactBody<ScheduledTransactionChange>(request);
        const bad = tooLong(undefined, body.party);
        if (bad !== undefined) {
          return response.untyped(badRequest(bad));
        }
        if (!isDate(body.from_date)) {
          return response.untyped(badRequest("Dates must be written YYYY-MM-DD."));
        }
        const state = db.read();
        if (householdOf(state, params.household_id) === undefined) {
          return response.untyped(notFoundResponse());
        }
        const result = changeScheduled(
          state,
          params.household_id,
          params.scheduled_transaction_id,
          body,
        );
        if (isRefusal(result)) {
          return response.untyped(refused(result));
        }
        if (result.state !== state) {
          db.write(result.state);
        }
        return response.untyped(
          await withExactAmounts(response(200).json(scheduledOut(result.record, todayUtc()))),
        );
      },
    ),

    http.get(
      "/realms/{realm_id}/households/{household_id}/scheduled-transactions/{scheduled_transaction_id}/occurrences",
      async ({ params, query, response }) => {
        const from = query.get("from");
        const until = query.get("until");
        if (!isDate(from) || !isDate(until)) {
          return response.untyped(badRequest("from and until must be dates written YYYY-MM-DD."));
        }
        const state = db.read();
        if (householdOf(state, params.household_id) === undefined) {
          return response.untyped(notFoundResponse());
        }
        const items = scheduledOccurrences(
          state,
          params.household_id,
          params.scheduled_transaction_id,
          from,
          until,
          todayUtc(),
        );
        if (isRefusal(items)) {
          return response.untyped(refused(items));
        }
        return response.untyped(await withExactAmounts(response(200).json({ items })));
      },
    ),

    http.put(
      "/realms/{realm_id}/households/{household_id}/scheduled-transactions/{scheduled_transaction_id}/occurrences/{date}/match",
      async ({ params, request, response }) => {
        if (!isDate(params.date)) {
          return response.untyped(badRequest("The date must be written YYYY-MM-DD."));
        }
        const { transaction_id } = await exactBody<OccurrenceMatchRequest>(request);
        const state = db.read();
        if (householdOf(state, params.household_id) === undefined) {
          return response.untyped(notFoundResponse());
        }
        const result = matchOccurrence(
          state,
          params.household_id,
          params.scheduled_transaction_id,
          params.date,
          transaction_id,
          todayUtc(),
        );
        if (isRefusal(result)) {
          return response.untyped(refused(result));
        }
        if (result.state !== state) {
          db.write(result.state);
        }
        return response.untyped(await withExactAmounts(response(200).json(result.occurrence)));
      },
    ),

    http.delete(
      "/realms/{realm_id}/households/{household_id}/scheduled-transactions/{scheduled_transaction_id}/occurrences/{date}/match",
      ({ params, response }) => {
        if (!isDate(params.date)) {
          return response.untyped(badRequest("The date must be written YYYY-MM-DD."));
        }
        const state = db.read();
        if (householdOf(state, params.household_id) === undefined) {
          return response.untyped(notFoundResponse());
        }
        const result = unmatchOccurrence(
          state,
          params.household_id,
          params.scheduled_transaction_id,
          params.date,
        );
        if (isRefusal(result)) {
          return response.untyped(refused(result));
        }
        if (result !== state) {
          db.write(result);
        }
        return response(204).empty();
      },
    ),

    http.put(
      "/realms/{realm_id}/households/{household_id}/scheduled-transactions/{scheduled_transaction_id}/occurrences/{date}/skip",
      async ({ params, response }) => {
        if (!isDate(params.date)) {
          return response.untyped(badRequest("The date must be written YYYY-MM-DD."));
        }
        const state = db.read();
        if (householdOf(state, params.household_id) === undefined) {
          return response.untyped(notFoundResponse());
        }
        const result = skipOccurrence(
          state,
          params.household_id,
          params.scheduled_transaction_id,
          params.date,
          todayUtc(),
        );
        if (isRefusal(result)) {
          return response.untyped(refused(result));
        }
        if (result.state !== state) {
          db.write(result.state);
        }
        return response.untyped(await withExactAmounts(response(200).json(result.occurrence)));
      },
    ),

    http.delete(
      "/realms/{realm_id}/households/{household_id}/scheduled-transactions/{scheduled_transaction_id}/occurrences/{date}/skip",
      ({ params, response }) => {
        if (!isDate(params.date)) {
          return response.untyped(badRequest("The date must be written YYYY-MM-DD."));
        }
        const state = db.read();
        if (householdOf(state, params.household_id) === undefined) {
          return response.untyped(notFoundResponse());
        }
        const result = unskipOccurrence(
          state,
          params.household_id,
          params.scheduled_transaction_id,
          params.date,
        );
        if (isRefusal(result)) {
          return response.untyped(refused(result));
        }
        if (result !== state) {
          db.write(result);
        }
        return response(204).empty();
      },
    ),

    http.post(
      "/realms/{realm_id}/households/{household_id}/occurrence-matches",
      async ({ params, request, response }) => {
        const body = await exactBody<OccurrenceMatchConfirmation>(request);
        if (body.items.length === 0) {
          return response.untyped(badRequest("items must hold at least one Match."));
        }
        if (body.items.length > 100) {
          return response.untyped(badRequest("At most 100 Matches can be confirmed at once."));
        }
        if (body.items.some(({ date }) => !isDate(date))) {
          return response.untyped(badRequest("Dates must be written YYYY-MM-DD."));
        }
        const state = db.read();
        if (householdOf(state, params.household_id) === undefined) {
          return response.untyped(notFoundResponse());
        }
        const result = confirmMatches(state, params.household_id, body.items, todayUtc());
        if (result.state !== state) {
          db.write(result.state);
        }
        return response(200).json({ items: result.items });
      },
    ),

    http.get(
      "/realms/{realm_id}/households/{household_id}/occurrences",
      async ({ params, query, response }) => {
        const until = query.get("until") ?? undefined;
        if (until !== undefined && !isDate(until)) {
          return response.untyped(badRequest("until must be a date written YYYY-MM-DD."));
        }
        const state = db.read();
        if (householdOf(state, params.household_id) === undefined) {
          return response.untyped(notFoundResponse());
        }
        const items = listOccurrences(state, params.household_id, until, todayUtc());
        if (isRefusal(items)) {
          return response.untyped(refused(items));
        }
        return response.untyped(await withExactAmounts(response(200).json({ items })));
      },
    ),

    http.get(
      "/realms/{realm_id}/households/{household_id}/forecast",
      async ({ params, response }) => {
        const state = db.read();
        const household = householdOf(state, params.household_id);
        if (household === undefined) {
          return response.untyped(notFoundResponse());
        }
        return response.untyped(
          await withExactAmounts(
            response(200).json(
              forecast(state, params.household_id, household.base_currency, todayUtc()),
            ),
          ),
        );
      },
    ),
  ];
}
