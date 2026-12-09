import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { refreshOccurrencesAfterReversal, unmatchRereadDelay } from "./scheduled-reads";

const occurrences = (realmId: string, householdId: string) =>
  [
    "get",
    "/realms/{realm_id}/households/{household_id}/occurrences",
    { params: { path: { realm_id: realmId, household_id: householdId } } },
  ] as const;
const transactions = [
  "get",
  "/realms/{realm_id}/households/{household_id}/accounts/{account_id}/transactions",
] as const;

describe("after a reversal", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads the Household's Occurrences at once and again about 3 s later", () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    queryClient.setQueryData(occurrences("r", "home"), { items: [] });
    queryClient.setQueryData(occurrences("r", "other"), { items: [] });
    queryClient.setQueryData(transactions, { items: [] });
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    const later = vi.fn();

    void refreshOccurrencesAfterReversal(queryClient, "home", later);
    const stale = () => ({
      home: queryClient.getQueryState(occurrences("r", "home"))?.isInvalidated,
      other: queryClient.getQueryState(occurrences("r", "other"))?.isInvalidated,
      transactions: queryClient.getQueryState(transactions)?.isInvalidated,
    });
    expect(stale()).toEqual({ home: true, other: false, transactions: false });
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(later).not.toHaveBeenCalled();

    vi.advanceTimersByTime(unmatchRereadDelay - 1);
    expect(invalidate).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(later).toHaveBeenCalledTimes(1);
  });
});
