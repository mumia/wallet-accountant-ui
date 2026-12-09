// The mock API's Matches of Transfer legs (ADR-0026 in the backend, the
// *Amended (standalone Match)* bullet): reading a Match, Matching two In
// transit legs directly and Unmatching them, with the backend's checks in its
// order and its problems word for word
// (../wallet-accountant/internal/ledger/app/transfers.go, MatchTransferLegs
// and UnmatchTransferLegs; adapters/http/cash.go, transferDetails;
// adapters/http/transactions.go).
import type { components } from "../api/schema.gen";
import {
  isHouseholdMember,
  mockUserId,
  type MockDb,
  type MockState,
  type StoredTransaction,
} from "./db";
import { badRequest, http } from "./http";
import { findTransaction } from "./transaction-handlers";

type Match = components["schemas"]["Match"];
type Problem = components["schemas"]["Problem"];
type TransferProblem = components["schemas"]["TransferProblem"];

const notFound: Problem = { type: "about:blank", title: "Not Found", status: 404 };

const matchInseparable: Problem = {
  type: "/problems/match-inseparable",
  title: "Match can't be removed",
  status: 409,
  detail:
    "Reversing either leg reverses the other: one is a cash leg recorded by an Accept as " +
    "Transfer, or both are on cash Accounts. Reverse a leg instead.",
};

const details = {
  NOT_A_MATCHING_LEG: "The legs aren't the two sides of one Transfer.",
  NOT_A_TRANSFER_LEG:
    "The Transaction isn't a Transfer leg of this Household: a Transaction with a " +
    "Category, the Opening balance Transaction and a reversal aren't.",
  LEG_NOT_IN_TRANSIT: "The leg isn't In transit: it is Matched to another leg, or reversed.",
} as const;

/** A refused Match: 422 `invalid-transfer`, naming the leg when it is about one. */
export function matchRefused(
  reason: keyof typeof details,
  transactionId?: string,
): TransferProblem {
  return {
    type: "/problems/invalid-transfer",
    title: "Invalid Transfer",
    status: 422,
    detail: details[reason],
    reason,
    ...(transactionId === undefined ? {} : { transaction_id: transactionId }),
  };
}

/** When a Match the mock recorded some other way was confirmed. */
const otherwiseConfirmedAt = "2026-01-01T09:00:00Z";

/** Each leg of the Match `matchId`, with its Account. */
function legsOf(state: MockState, householdId: string, matchId: string) {
  return (state.accounts[householdId] ?? []).flatMap((account) =>
    (state.transactions[account.account_id] ?? [])
      .filter((transaction) => transaction.match_id === matchId)
      .map((transaction) => ({ account, transaction })),
  );
}

/**
 * The Match `matchId` as `getMatch` answers it: its two legs in Account ID
 * order, each with its Booking date, as the backend confirms them. Undefined
 * once it is removed.
 */
export function matchOf(state: MockState, householdId: string, matchId: string): Match | undefined {
  const legs = legsOf(state, householdId, matchId)
    .map(({ account: { account_id }, transaction: { transaction_id, booking_date } }) => ({
      transaction_id,
      account_id,
      booking_date,
    }))
    .sort((a, b) => (a.account_id < b.account_id ? -1 : 1));
  const [first, second] = legs;
  if (first === undefined || second === undefined) {
    return undefined;
  }
  const confirmed = state.matches?.[matchId] ?? {
    confirmed_by: mockUserId,
    confirmed_at: otherwiseConfirmedAt,
  };
  return { match_id: matchId, kind: "ACCOUNT_TRANSFER", legs: [first, second], ...confirmed };
}

/** Exactly opposite amounts in one currency: `-500.00` and `500` are. */
function opposite(a: StoredTransaction, b: StoredTransaction) {
  return (
    a.amount.currency === b.amount.currency && Number(a.amount.amount) === -Number(b.amount.amount)
  );
}

/**
 * Matches two legs as the backend's MatchTransferLegs decides, answering the
 * first check that fails: the same ID twice; each ID in the order sent that
 * isn't a Transfer leg of the Household (or is a reversal); then, unless the
 * two are Matched to each other already (200, recording nothing), each that
 * is Matched to another leg or reversed; last, legs that don't name each
 * other's Account or whose amounts aren't exactly opposite. No month and no
 * date are checked.
 */
export function matchLegs(
  state: MockState,
  householdId: string,
  ids: readonly [string, string],
  now: string,
): { problem: TransferProblem } | { existing: Match } | { state: MockState; created: Match } {
  const [firstId, secondId] = ids;
  if (firstId === secondId) {
    return { problem: matchRefused("NOT_A_MATCHING_LEG") };
  }
  const legs = ids.map((id) => ({ id, found: findTransaction(state, householdId, id) }));
  for (const { id, found } of legs) {
    if (
      found?.transaction.counterpart_account_id === undefined ||
      found.transaction.reversal_of_transaction_id !== undefined
    ) {
      return { problem: matchRefused("NOT_A_TRANSFER_LEG", id) };
    }
  }
  const [first, second] = legs.map(({ found }) => found).filter((found) => found !== undefined);
  if (first === undefined || second === undefined) {
    throw new Error("Both legs are found by now.");
  }
  const sharedMatch = first.transaction.match_id;
  if (sharedMatch !== undefined && sharedMatch === second.transaction.match_id) {
    const existing = matchOf(state, householdId, sharedMatch);
    if (existing !== undefined) {
      return { existing };
    }
  }
  for (const { transaction } of [first, second]) {
    if (
      transaction.reversed_by_transaction_id !== undefined ||
      transaction.match_id !== undefined
    ) {
      return { problem: matchRefused("LEG_NOT_IN_TRANSIT", transaction.transaction_id) };
    }
  }
  if (
    first.transaction.counterpart_account_id !== second.account.account_id ||
    second.transaction.counterpart_account_id !== first.account.account_id ||
    !opposite(first.transaction, second.transaction)
  ) {
    return { problem: matchRefused("NOT_A_MATCHING_LEG") };
  }

  const matchId = crypto.randomUUID();
  const matched = new Set([firstId, secondId]);
  const next: MockState = {
    ...state,
    transactions: Object.fromEntries(
      Object.entries(state.transactions).map(([accountId, ledger]) => [
        accountId,
        ledger.map((transaction) =>
          matched.has(transaction.transaction_id)
            ? { ...transaction, match_id: matchId }
            : transaction,
        ),
      ]),
    ),
    matches: { ...state.matches, [matchId]: { confirmed_by: mockUserId, confirmed_at: now } },
  };
  const created = matchOf(next, householdId, matchId);
  if (created === undefined) {
    throw new Error("The new Match has both its legs.");
  }
  return { state: next, created };
}

/**
 * Whether the Match `matchId` is inseparable, so Unmatching it is refused:
 * one leg is a cash leg an Accept as Transfer recorded, or both legs are on
 * cash Accounts (reversing either reverses the other).
 */
export function isInseparable(state: MockState, householdId: string, matchId: string): boolean {
  const legs = legsOf(state, householdId, matchId);
  return (
    legs.some(({ transaction }) => transaction.created_by_transfer === true) ||
    (legs.length === 2 && legs.every(({ account }) => account.kind === "CASH"))
  );
}

/**
 * A leg as the backend lists it: `match_inseparable` present exactly when
 * `match_id` is, unless the mock lists old rows (`oldRows`).
 */
export function withMatchInseparable<T extends { match_id?: string | undefined }>(
  state: MockState,
  householdId: string,
  transaction: T,
): T & { match_inseparable?: boolean } {
  return transaction.match_id === undefined || state.oldRows === true
    ? transaction
    : {
        ...transaction,
        match_inseparable: isInseparable(state, householdId, transaction.match_id),
      };
}

/**
 * Unmatches as the backend's UnmatchTransferLegs decides: an unknown Match, or
 * one already removed, is not found; an inseparable one is refused; else both
 * legs lose `match_id` and go back to In transit, in any month, nothing
 * reversed.
 */
export function unmatchLegs(
  state: MockState,
  householdId: string,
  matchId: string,
): "notFound" | "inseparable" | { state: MockState } {
  if (matchOf(state, householdId, matchId) === undefined) {
    return "notFound";
  }
  if (isInseparable(state, householdId, matchId)) {
    return "inseparable";
  }
  const matches = Object.fromEntries(
    Object.entries(state.matches ?? {}).filter(([id]) => id !== matchId),
  );
  return {
    state: {
      ...state,
      transactions: Object.fromEntries(
        Object.entries(state.transactions).map(([accountId, ledger]) => [
          accountId,
          ledger.map((transaction) => {
            if (transaction.match_id !== matchId) {
              return transaction;
            }
            const unmatched = { ...transaction };
            delete unmatched.match_id;
            return unmatched;
          }),
        ]),
      ),
      matches,
    },
  };
}

const isMember = (state: MockState, householdId: string) => isHouseholdMember(state, householdId);

export function matchHandlers(db: MockDb) {
  return [
    // A removed Match (Unmatched, or a leg reversed), or another Household's, is 404.
    http.get(
      "/realms/{realm_id}/households/{household_id}/matches/{match_id}",
      ({ params, response }) => {
        const state = db.read();
        const found = isMember(state, params.household_id)
          ? matchOf(state, params.household_id, params.match_id)
          : undefined;
        return found === undefined
          ? response.untyped(Response.json(notFound, { status: 404 }))
          : response(200).json(found);
      },
    ),

    // Unmatching: 204, 404 for a Match unknown or already removed, 409 for an inseparable one.
    http.delete(
      "/realms/{realm_id}/households/{household_id}/matches/{match_id}",
      ({ params, response }) => {
        const state = db.read();
        const unmatched = isMember(state, params.household_id)
          ? unmatchLegs(state, params.household_id, params.match_id)
          : "notFound";
        if (unmatched === "notFound") {
          return response.untyped(Response.json(notFound, { status: 404 }));
        }
        if (unmatched === "inseparable") {
          return response.untyped(Response.json(matchInseparable, { status: 409 }));
        }
        db.write(unmatched.state);
        return response(204).empty();
      },
    ),

    http.post(
      "/realms/{realm_id}/households/{household_id}/matches",
      async ({ params, request, response }) => {
        const state = db.read();
        if (!isMember(state, params.household_id)) {
          return response.untyped(Response.json(notFound, { status: 404 }));
        }
        const { transaction_ids: ids } = (await request.json()) as { transaction_ids?: unknown };
        if (
          !Array.isArray(ids) ||
          ids.length !== 2 ||
          !ids.every((id): id is string => typeof id === "string")
        ) {
          return response.untyped(badRequest("transaction_ids must hold exactly two IDs."));
        }
        const [first = "", second = ""] = ids;
        const matched = matchLegs(
          state,
          params.household_id,
          [first, second],
          new Date().toISOString(),
        );
        if ("problem" in matched) {
          return response(422).json(matched.problem);
        }
        if ("existing" in matched) {
          return response(200).json(matched.existing);
        }
        db.write(matched.state);
        return response(201).json(matched.created, {
          headers: {
            Location: `/realms/${params.realm_id}/households/${params.household_id}/matches/${matched.created.match_id}`,
          },
        });
      },
    ),
  ];
}
