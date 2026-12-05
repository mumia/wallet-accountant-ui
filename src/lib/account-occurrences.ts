// An Account's Occurrences (scheduled-transactions): the Occurrences tab's
// Account filter and the Account header's count share them.
import type { components } from "../api/schema.gen";

type Occurrence = components["schemas"]["Occurrence"];

/**
 * The Account filter: the Occurrences on the Account, either side of a
 * Scheduled Transfer included; all of them without an Account.
 */
export function onAccount(
  occurrences: readonly Occurrence[],
  accountId: string | undefined,
): readonly Occurrence[] {
  return accountId === undefined
    ? occurrences
    : occurrences.filter(
        (item) => item.account_id === accountId || item.counterpart_account_id === accountId,
      );
}

/** What an Account's header counts: its Overdue and its Due Occurrences. */
export function accountWork(
  occurrences: readonly Occurrence[],
  accountId: string,
): { overdue: number; due: number } {
  const mine = onAccount(occurrences, accountId);
  return {
    overdue: mine.filter(({ state }) => state === "OVERDUE").length,
    due: mine.filter(({ state }) => state === "DUE").length,
  };
}
