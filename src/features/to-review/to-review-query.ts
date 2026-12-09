// To review's reads and writes (spec, "To review"): two reads by state, and
// Accept, Keep and Discard, one request per row.
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useApi } from "../../api/context";
import { errorStatus } from "../../api/problem";
import type { components } from "../../api/schema.gen";
import { unwrap } from "../../api/unwrap";
import { counterpartOf } from "../../components/category-picker";
import { refetchAccountReads } from "../../lib/account-query";
import type { Month } from "../../lib/month";
import { notificationsKey } from "../../lib/notifications";
import { settleEach } from "../../lib/pool";
import { useRealmId } from "../../lib/realm-id";

export type ImportedTransaction = components["schemas"]["ImportedTransaction"];

/** An Account a row can be Accepted as a Transfer to or from, and its Open month. */
export interface TransferChoice {
  account_id: string;
  name: string;
  kind: components["schemas"]["AccountKind"];
  open_month: string;
}
type Page = components["schemas"]["ImportedTransactionPage"];
type ReviewState = "PENDING" | "SUSPECTED_DUPLICATE";

const path =
  "/realms/{realm_id}/households/{household_id}/accounts/{account_id}/imported-transactions";
const pageSize = 200;
/** How many row requests a bulk action sends at once. */
const concurrency = 4;

function accountParams(realmId: string, householdId: string, accountId: string) {
  return {
    params: { path: { realm_id: realmId, household_id: householdId, account_id: accountId } },
  };
}

function usePage(householdId: string, accountId: string) {
  const realmId = useRealmId();
  const { fetchClient } = useApi();
  return async (query: { state: ReviewState; booking_month?: Month; cursor?: string }) =>
    unwrap(
      await fetchClient.GET(path, {
        params: {
          path: { realm_id: realmId, household_id: householdId, account_id: accountId },
          query: { ...query, limit: pageSize },
        },
      }),
    );
}

/** Every row in `state`, every page of it, in one month or all. */
export function useAllRows(
  householdId: string,
  accountId: string,
  state: ReviewState,
  month: Month | undefined,
  enabled: boolean,
) {
  const realmId = useRealmId();
  const page = usePage(householdId, accountId);
  const query = { state, ...(month === undefined ? {} : { booking_month: month }) };
  return useQuery({
    queryKey: [
      "get",
      path,
      { params: { ...accountParams(realmId, householdId, accountId).params, query } },
      "all-pages",
    ],
    queryFn: async () => {
      const items: ImportedTransaction[] = [];
      let cursor: string | undefined;
      do {
        const next: Page = await page({ ...query, ...(cursor === undefined ? {} : { cursor }) });
        items.push(...next.items);
        cursor = next.next_cursor;
      } while (cursor !== undefined);
      return items;
    },
    enabled,
  });
}

/** Pending rows of all months, a page at a time. */
export function usePendingPages(householdId: string, accountId: string, enabled: boolean) {
  const realmId = useRealmId();
  const page = usePage(householdId, accountId);
  return useInfiniteQuery({
    queryKey: [
      "get",
      path,
      {
        params: {
          ...accountParams(realmId, householdId, accountId).params,
          query: { state: "PENDING" },
        },
      },
      "infinite",
    ],
    queryFn: ({ pageParam }) =>
      page({ state: "PENDING", ...(pageParam === undefined ? {} : { cursor: pageParam }) }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor,
    enabled,
  });
}

export type Decision = "accept" | "keep" | "discard";

type Acceptance = components["schemas"]["ImportedTransactionAcceptance"];

/**
 * What Accept sends for a picker's value: a Category, or a Transfer to the
 * Account it names (statement-transfers spec, "Accept as Transfer"),
 * with the In transit leg to Match when one was picked.
 */
export function acceptance(value: string | undefined, matchTransactionId?: string): Acceptance {
  const counterpart = counterpartOf(value ?? null);
  if (counterpart === undefined) {
    return value === undefined ? {} : { category_id: value };
  }
  return {
    transfer_account_id: counterpart,
    ...(matchTransactionId === undefined ? {} : { match_transaction_id: matchTransactionId }),
  };
}

export const suggestionsPath =
  "/realms/{realm_id}/households/{household_id}/imported-transactions/{imported_transaction_id}/transfer-suggestions";

/** `GET …/transfer-suggestions`: what on the counterpart could be this row's other side. */
export function suggestionsParams(
  realmId: string,
  householdId: string,
  rowId: string,
  counterpartId: string,
) {
  return {
    params: {
      path: { realm_id: realmId, household_id: householdId, imported_transaction_id: rowId },
      query: { account_id: counterpartId },
    },
  };
}

/**
 * Everything an Accept changes: this Account's reads, and, for a Transfer, the
 * counterpart's To review (a row Accepted with this one is gone),
 * Transactions, balance and months.
 */
function useRefetchAfterDecision(householdId: string, accountId: string) {
  const realmId = useRealmId();
  const queryClient = useQueryClient();
  return (counterpartIds: readonly string[] = []) => {
    const account = accountParams(realmId, householdId, accountId);
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: ["get", path, account] }),
      queryClient.invalidateQueries({
        queryKey: [
          "get",
          "/realms/{realm_id}/households/{household_id}/accounts/{account_id}/transactions",
          account,
        ],
      }),
      queryClient.invalidateQueries({
        queryKey: [
          "get",
          "/realms/{realm_id}/households/{household_id}/accounts/{account_id}",
          account,
        ],
      }),
      queryClient.invalidateQueries({
        queryKey: [
          "get",
          "/realms/{realm_id}/households/{household_id}/accounts",
          { params: { path: { realm_id: realmId, household_id: householdId } } },
        ],
      }),
      queryClient.invalidateQueries({ queryKey: notificationsKey(realmId, householdId) }),
      // The months' counts.
      queryClient.invalidateQueries({
        queryKey: [
          "get",
          "/realms/{realm_id}/households/{household_id}/accounts/{account_id}/months",
          account,
        ],
      }),
      // Deciding the last Suspected duplicate runs its import's Balance check.
      queryClient.invalidateQueries({
        queryKey: [
          "get",
          "/realms/{realm_id}/households/{household_id}/connections/{connection_id}/statement-imports",
        ],
      }),
      ...[...new Set(counterpartIds)].flatMap((counterpart) => [
        queryClient.invalidateQueries({
          queryKey: ["get", path, accountParams(realmId, householdId, counterpart)],
        }),
        queryClient.invalidateQueries({
          queryKey: [
            "get",
            "/realms/{realm_id}/households/{household_id}/accounts/{account_id}/transactions",
            accountParams(realmId, householdId, counterpart),
          ],
        }),
        refetchAccountReads(queryClient, realmId, householdId, counterpart),
      ]),
    ]);
  };
}

/**
 * What a Transfer's other side is Matched to: an In transit leg already
 * booked on the counterpart, or a pending row on it, Accepted in the same
 * command (Accept both).
 */
export type TransferMatch = { leg: string } | { row: string };

/**
 * What a single Accept's toast says beyond "Accepted": the row's leg waits In
 * transit on a bank or card Account, or another row on it was Accepted with it.
 */
export type AcceptNote =
  { inTransitTo: string } | { pairedWith: { account: string; description: string } };

/**
 * Accepts one row as a Transfer, from the suggestions dialog: the error is
 * the caller's to show. Afterwards every read it changed is refetched.
 */
export function useAcceptTransfer(householdId: string, accountId: string) {
  const realmId = useRealmId();
  const { fetchClient } = useApi();
  const refetch = useRefetchAfterDecision(householdId, accountId);
  const { mutateAsync } = useMutation({
    mutationFn: async ({
      row,
      counterpartId,
      match,
    }: {
      row: ImportedTransaction;
      counterpartId: string;
      match: TransferMatch | undefined;
    }) =>
      unwrap(
        await fetchClient.POST(
          "/realms/{realm_id}/households/{household_id}/imported-transactions/{imported_transaction_id}/accept",
          {
            params: {
              path: {
                realm_id: realmId,
                household_id: householdId,
                imported_transaction_id: row.imported_transaction_id,
              },
            },
            body: {
              transfer_account_id: counterpartId,
              ...(match === undefined
                ? {}
                : "leg" in match
                  ? { match_transaction_id: match.leg }
                  : { match_imported_transaction_id: match.row }),
            },
          },
        ),
      ),
  });
  return async (
    row: ImportedTransaction,
    counterpartId: string,
    match: TransferMatch | undefined,
  ) => {
    try {
      return await mutateAsync({ row, counterpartId, match });
    } finally {
      await refetch([counterpartId]);
    }
  };
}

/** How one row's request ended. A 409 means someone else decided it first: not a failure. */
export type Outcome =
  | { row: ImportedTransaction; kind: "done" }
  | { row: ImportedTransaction; kind: "conflict"; error: unknown }
  | { row: ImportedTransaction; kind: "failed"; error: unknown };

/**
 * Decides rows, one request per row, a few at a time, each with its own
 * Idempotency-Key and the write retries. Afterwards every read a decision
 * changes is refetched; the promise resolves once they are.
 */
export function useDecide(householdId: string, accountId: string) {
  const realmId = useRealmId();
  const { fetchClient } = useApi();
  const { mutateAsync } = useMutation({
    mutationFn: async ({
      decision,
      row,
      categoryId,
    }: {
      decision: Decision;
      row: ImportedTransaction;
      /** A Category ID, or a Transfer's picker value (`transferValue`). */
      categoryId?: string;
    }) => {
      const params = {
        path: {
          realm_id: realmId,
          household_id: householdId,
          imported_transaction_id: row.imported_transaction_id,
        },
      };
      const prefix =
        "/realms/{realm_id}/households/{household_id}/imported-transactions/{imported_transaction_id}";
      switch (decision) {
        case "accept":
          return unwrap(
            await fetchClient.POST(`${prefix}/accept`, {
              params,
              body: acceptance(categoryId),
            }),
          );
        case "keep":
          return unwrap(await fetchClient.POST(`${prefix}/keep`, { params }));
        case "discard":
          return unwrap(await fetchClient.POST(`${prefix}/discard`, { params }));
      }
    },
  });

  const refetch = useRefetchAfterDecision(householdId, accountId);

  return async (
    decision: Decision,
    rows: readonly ImportedTransaction[],
    categoryFor: (row: ImportedTransaction) => string | undefined = () => undefined,
  ): Promise<Outcome[]> => {
    const settled = await settleEach(rows, concurrency, (row) => {
      const categoryId = categoryFor(row);
      return mutateAsync({ decision, row, ...(categoryId === undefined ? {} : { categoryId }) });
    });
    // A Transfer changes its counterpart too.
    await refetch(
      decision === "accept"
        ? rows.flatMap((row) => counterpartOf(categoryFor(row) ?? null) ?? [])
        : [],
    );
    return rows.map((row, index): Outcome => {
      const result = settled[index];
      if (result?.status === "fulfilled") {
        return { row, kind: "done" };
      }
      const error: unknown = result?.reason;
      return errorStatus(error) === 409
        ? { row, kind: "conflict", error }
        : { row, kind: "failed", error };
    });
  };
}
