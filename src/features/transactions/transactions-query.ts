// An Account's Transactions (spec, "Talking to the API": long lists): a chosen
// month loads every page; all months load page by page as the list scrolls.
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { noContent, unwrap } from "../../api/unwrap";
import type { components } from "../../api/schema.gen";
import { errorText } from "../../components/error-text";
import { useErrorToast, useInfoToast } from "../../components/toaster";
import { refetchAccountReads, useRefetchAccountReads } from "../../lib/account-query";
import {
  monthTransactionsQuery,
  readPage,
  transactionsKey,
  type AccountTransaction,
} from "../../lib/account-transactions";
import type { Month } from "../../lib/month";
import { refreshOccurrencesAfterReversal } from "../../lib/scheduled-reads";
import { useRealmId } from "../../lib/realm-id";

type Page = components["schemas"]["AccountTransactionPage"];

export { transactionsKey, type AccountTransaction };

function allKey(realmId: string, householdId: string, accountId: string, inTransit: boolean) {
  return [...transactionsKey(realmId, householdId, accountId), "infinite", { inTransit }];
}

function usePage() {
  const realmId = useRealmId();
  const { fetchClient } = useApi();
  return (
    householdId: string,
    accountId: string,
    query: { booking_month?: Month; in_transit?: true; cursor?: string },
  ) => readPage(fetchClient, realmId, householdId, accountId, query);
}

/** One month, every page of it (`monthTransactionsQuery`). */
export function useMonthTransactions(
  householdId: string,
  accountId: string,
  month: Month,
  inTransit = false,
) {
  const realmId = useRealmId();
  const { fetchClient } = useApi();
  return useQuery(
    monthTransactionsQuery(fetchClient, realmId, householdId, accountId, month, inTransit),
  );
}

/**
 * All months, oldest first, a page at a time; with `inTransit`, only the
 * Transfer legs In transit, as the backend filters them (`in_transit=true`
 * without `booking_month`).
 */
export function useAllTransactions(householdId: string, accountId: string, inTransit = false) {
  const realmId = useRealmId();
  const page = usePage();
  return useInfiniteQuery({
    queryKey: allKey(realmId, householdId, accountId, inTransit),
    queryFn: ({ pageParam }) =>
      page(householdId, accountId, {
        ...(inTransit ? { in_transit: true as const } : {}),
        ...(pageParam === undefined ? {} : { cursor: pageParam }),
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor,
  });
}

interface CategoryChange {
  transaction: AccountTransaction;
  categoryId: string;
  categoryName: string;
  /** Whether the Category is Uncategorised, which leaves the Transaction to Rules. */
  uncategorised: boolean;
  /** How the row is named in a failure toast: "Mar 12, 2026, Albert Heijn, -€23.40". */
  rowLabel: string;
}

type CachedTransactions = AccountTransaction[] | InfiniteData<Page> | undefined;

function withCategory(cached: CachedTransactions, change: CategoryChange): CachedTransactions {
  const update = (item: AccountTransaction) =>
    item.transaction_id === change.transaction.transaction_id
      ? { ...item, category_id: change.categoryId, category_name: change.categoryName }
      : item;
  if (cached === undefined) {
    return cached;
  }
  if (Array.isArray(cached)) {
    return cached.map(update);
  }
  return { ...cached, pages: cached.pages.map((p) => ({ ...p, items: p.items.map(update) })) };
}

/**
 * Sets a Transaction's Category from its row (spec, "Transactions"): shown at
 * once, rolled back with a toast naming the row if the save fails. Once saved,
 * a Transaction Accepted from an Imported transaction is Manual, unless the
 * Category is Uncategorised, and no Rule application changes it again, which a
 * toast says (rules-and-suggestions spec, "The Manual hint"). Rules never touch
 * other Transactions, so their change gets no toast.
 */
export function useChangeCategory(householdId: string, accountId: string) {
  const realmId = useRealmId();
  const { t } = useTranslation("transactions");
  const { t: tCommon } = useTranslation();
  const { fetchClient } = useApi();
  const queryClient = useQueryClient();
  const toast = useErrorToast();
  const info = useInfoToast();
  const key = transactionsKey(realmId, householdId, accountId);

  return useMutation({
    mutationFn: async (change: CategoryChange) => {
      return unwrap(
        await fetchClient.PATCH(
          "/realms/{realm_id}/households/{household_id}/transactions/{transaction_id}",
          {
            params: {
              path: {
                realm_id: realmId,
                household_id: householdId,
                transaction_id: change.transaction.transaction_id,
              },
            },
            body: { category_id: change.categoryId },
          },
        ),
      );
    },
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueriesData<CachedTransactions>({ queryKey: key });
      queryClient.setQueriesData<CachedTransactions>({ queryKey: key }, (cached) =>
        withCategory(cached, change),
      );
      return { before };
    },
    onSuccess: (_transaction, change) => {
      if (change.transaction.imported_transaction_id !== undefined && !change.uncategorised) {
        info(t("categoryManual"));
      }
    },
    onError: (error, change, context) => {
      context?.before.forEach(([queryKey, data]) => {
        queryClient.setQueryData(queryKey, data);
      });
      const { title, detail } = errorText(error, tCommon);
      toast(
        t("categoryFailed", { row: change.rowLabel }),
        detail === undefined ? title : `${title}: ${detail}`,
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

/**
 * Reverses a Transaction (spec, "Reverse"): not optimistic. Afterwards the
 * list, the months, the Account and To review are read again, since an
 * Accepted row's Imported transaction goes back to pending; for a Transfer
 * leg, the Counterpart Account's too, whose leg is reversed or unmatched
 * (cash-accounts-and-transfers spec, "Reversing legs"). The Household's
 * Occurrence reads too, at once and about 3 s later, when the backend has
 * Unmatched the Occurrence it paid (scheduled-transactions spec, ticket 06).
 */
export function useReverse(householdId: string, accountId: string) {
  const realmId = useRealmId();
  const { fetchClient } = useApi();
  const queryClient = useQueryClient();
  const refetchAccount = useRefetchAccountReads(householdId, accountId);
  return useMutation({
    mutationFn: async (transaction: AccountTransaction) =>
      unwrap(
        await fetchClient.POST(
          "/realms/{realm_id}/households/{household_id}/transactions/{transaction_id}/reverse",
          {
            params: {
              path: {
                realm_id: realmId,
                household_id: householdId,
                transaction_id: transaction.transaction_id,
              },
            },
          },
        ),
      ),
    onSettled: (_reversal, _error, transaction) => {
      const counterpart = transaction.counterpart_account_id;
      const transactions = () =>
        queryClient.invalidateQueries({
          queryKey: transactionsKey(realmId, householdId, accountId),
        });
      return Promise.all([
        transactions(),
        refetchAccount(),
        // The Occurrence it paid goes back to the work list, and its badge
        // goes, once the backend Unmatches it.
        refreshOccurrencesAfterReversal(queryClient, householdId, transactions),
        ...(counterpart === undefined
          ? []
          : [
              queryClient.invalidateQueries({
                queryKey: transactionsKey(realmId, householdId, counterpart),
              }),
              refetchAccountReads(queryClient, realmId, householdId, counterpart),
            ]),
      ]);
    },
  });
}

/**
 * Reads both Accounts of a Transfer leg again, after a Match or an Unmatch:
 * their Transactions (a Match dialog's candidates among them) and months
 * (their In transit counts), as after a Reverse.
 */
function useRefetchBothLegs(householdId: string, accountId: string) {
  const realmId = useRealmId();
  const queryClient = useQueryClient();
  const refetchAccount = useRefetchAccountReads(householdId, accountId);
  return (leg: AccountTransaction) => {
    const counterpart = leg.counterpart_account_id;
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: transactionsKey(realmId, householdId, accountId) }),
      refetchAccount(),
      ...(counterpart === undefined
        ? []
        : [
            queryClient.invalidateQueries({
              queryKey: transactionsKey(realmId, householdId, counterpart),
            }),
            refetchAccountReads(queryClient, realmId, householdId, counterpart),
          ]),
    ]);
  };
}

/**
 * Matches two In transit Transfer legs (standalone-match spec, "The Match…
 * dialog"): `leg` on this Account to `other` on its Counterpart. A new Match
 * (201) and the same pair again (200) both succeed. Afterwards, whatever the
 * outcome, both Accounts are read again (`useRefetchBothLegs`).
 */
export function useMatch(householdId: string, accountId: string) {
  const realmId = useRealmId();
  const { fetchClient } = useApi();
  const refetch = useRefetchBothLegs(householdId, accountId);
  return useMutation({
    mutationFn: async ({ leg, other }: { leg: AccountTransaction; other: AccountTransaction }) =>
      unwrap(
        await fetchClient.POST("/realms/{realm_id}/households/{household_id}/matches", {
          params: { path: { realm_id: realmId, household_id: householdId } },
          body: { transaction_ids: [leg.transaction_id, other.transaction_id] },
        }),
      ),
    onSettled: (_match, _error, { leg }) => refetch(leg),
  });
}

/**
 * Unmatches a Matched leg from the other leg (standalone-match spec,
 * "Unmatch"), by its `match_id`: both go back to In transit. Afterwards,
 * whatever the outcome, both Accounts are read again (`useRefetchBothLegs`).
 */
export function useUnmatch(householdId: string, accountId: string) {
  const realmId = useRealmId();
  const { fetchClient } = useApi();
  const refetch = useRefetchBothLegs(householdId, accountId);
  return useMutation({
    mutationFn: async (leg: AccountTransaction) => {
      noContent(
        await fetchClient.DELETE(
          "/realms/{realm_id}/households/{household_id}/matches/{match_id}",
          {
            params: {
              path: { realm_id: realmId, household_id: householdId, match_id: leg.match_id ?? "" },
            },
          },
        ),
      );
    },
    onSettled: (_unmatched, _error, leg) => refetch(leg),
  });
}
