// What to read again after a write that changes a Household's Scheduled
// transactions or Occurrences (scheduled-transactions spec): from the
// Scheduled page, and after reversing a Transaction, whose Occurrence the
// backend Unmatches eventually.
import type { QueryClient } from "@tanstack/react-query";

const path = "/realms/{realm_id}/households/{household_id}/scheduled-transactions";

/** The paths whose reads a Scheduled transaction or Occurrence write changes. */
const plannedPaths = new Set([
  path,
  `${path}/{scheduled_transaction_id}`,
  `${path}/{scheduled_transaction_id}/occurrences`,
  "/realms/{realm_id}/households/{household_id}/occurrences",
  "/realms/{realm_id}/households/{household_id}/forecast",
]);

/** The Household a read's key (openapi-react-query's) is for, if any. */
function householdOfKey(key: readonly unknown[]): string | undefined {
  const init = key[2] as { params?: { path?: { household_id?: unknown } } } | undefined;
  const id = init?.params?.path?.household_id;
  return typeof id === "string" ? id : undefined;
}

/**
 * After a Scheduled transaction or Occurrence write: the lists of them, each
 * one's page and Occurrences, the Household's Occurrences and its Forecast.
 */
export const refreshAfterScheduledWrite = (queryClient: QueryClient, householdId: string) =>
  queryClient.invalidateQueries({
    predicate: ({ queryKey }) =>
      queryKey[0] === "get" &&
      typeof queryKey[1] === "string" &&
      plannedPaths.has(queryKey[1]) &&
      householdOfKey(queryKey) === householdId,
  });

/** How long after a reversal the Occurrences are read again: the backend Unmatches eventually. */
export const unmatchRereadDelay = 3_000;

/**
 * After reversing a Transaction: the Occurrence reads at once, and again
 * about 3 s later, when the backend has Unmatched the Occurrence the
 * Transaction paid. `alsoLater` runs then too, for reads that show the Match
 * from the Transaction's side.
 */
export function refreshOccurrencesAfterReversal(
  queryClient: QueryClient,
  householdId: string,
  alsoLater?: () => unknown,
): Promise<void> {
  setTimeout(() => {
    void refreshAfterScheduledWrite(queryClient, householdId);
    void alsoLater?.();
  }, unmatchRereadDelay);
  return refreshAfterScheduledWrite(queryClient, householdId);
}
