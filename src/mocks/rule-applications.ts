// The mock API's retroactive apply of a Rule (rules-and-suggestions spec,
// "Preview and apply"), by the backend's rules
// (../wallet-accountant/internal/ingestion/domain/ruleapplication.go,
// app/rules.go): which Accepted Transactions a Rule recategorises, a page of
// them for `previewRule`, and the apply that `createRule` and `changeRule`
// make, checked against the `expected_count` its preview gave.
import type { components } from "../api/schema.gen";
import { fits, matches } from "./category-suggestions";
import type { ImportedRow, MockState, RuleApplicationRecord, StoredTransaction } from "./db";

type Rule = components["schemas"]["Rule"];
type RulePreviewItem = components["schemas"]["RulePreviewItem"];

/** What a Rule applies: its conditions and its Category. */
export type RuleDefinition = Pick<Rule, "conditions" | "category_id">;

/** An Accepted row the definition recategorises, and the other Rules that match it. */
interface Recategorisation {
  accountId: string;
  row: ImportedRow;
  transaction: StoredTransaction;
  overlapping: string[];
}

/**
 * Every Accepted row of the Household the definition recategorises
 * (domain.Recategorisations): not a Transfer leg, its source not Manual,
 * matched, with a Category that fits it, in another Category now; closed
 * months included. Latest Booking date first, then latest ID. The
 * overlapping Rules are the other enabled Rules (not `self`) that match it
 * and whose Category fits it, by ID.
 */
export function recategorisations(
  state: MockState,
  householdId: string,
  definition: RuleDefinition,
  self?: string,
): Recategorisation[] {
  const categories = state.categories[householdId] ?? [];
  const kindOf = (categoryId: string) =>
    categories.find(({ category_id }) => category_id === categoryId)?.kind;
  const kind = kindOf(definition.category_id);
  if (kind === undefined) {
    return [];
  }
  const others = (state.rules?.[householdId] ?? []).filter(
    (rule) => rule.enabled && rule.rule_id !== self,
  );
  const out: Recategorisation[] = [];
  for (const { account_id: accountId } of state.accounts[householdId] ?? []) {
    for (const row of state.importedRows?.[accountId] ?? []) {
      const transaction = (state.transactions[accountId] ?? []).find(
        ({ transaction_id }) => transaction_id === row.transaction_id,
      );
      if (
        row.state !== "ACCEPTED" ||
        transaction === undefined ||
        transaction.counterpart_account_id !== undefined ||
        row.category_source?.kind === "MANUAL" ||
        !matches(definition.conditions, row, accountId) ||
        !fits(kind, row.amount.amount) ||
        transaction.category_id === definition.category_id
      ) {
        continue;
      }
      const overlapping = others
        .filter((rule) => {
          const ruleKind = kindOf(rule.category_id);
          return (
            ruleKind !== undefined &&
            matches(rule.conditions, row, accountId) &&
            fits(ruleKind, row.amount.amount)
          );
        })
        .map(({ rule_id }) => rule_id)
        .sort();
      out.push({ accountId, row, transaction, overlapping });
    }
  }
  return out.sort(
    (a, b) =>
      b.row.booking_date.localeCompare(a.row.booking_date) ||
      b.row.imported_transaction_id.localeCompare(a.row.imported_transaction_id),
  );
}

/** A preview item as `previewRule` gives it. */
function previewItem(
  { accountId, row, transaction, overlapping }: Recategorisation,
  categoryId: string,
): RulePreviewItem {
  return {
    imported_transaction_id: row.imported_transaction_id,
    transaction_id: transaction.transaction_id,
    account_id: accountId,
    booking_date: row.booking_date,
    amount: row.amount,
    ...(row.party === undefined ? {} : { party: row.party }),
    description: row.description,
    current_category_id: transaction.category_id,
    ...(row.category_source === undefined ? {} : { current_source: row.category_source }),
    new_category_id: categoryId,
    overlapping_rule_ids: overlapping,
  };
}

/**
 * A page of `previewRule`'s answer: the count, then `limit` items from the
 * cursor (the mock's cursor is the index of the page's first item).
 */
export function previewPage(
  state: MockState,
  householdId: string,
  definition: RuleDefinition,
  self: string | undefined,
  cursor: string | null,
  limit: number,
): components["schemas"]["RulePreview"] {
  const set = recategorisations(state, householdId, definition, self);
  const start = Number(cursor ?? "0");
  const end = Math.min(start + limit, set.length);
  return {
    count: set.length,
    items: set.slice(start, end).map((item) => previewItem(item, definition.category_id)),
    ...(end < set.length ? { next_cursor: String(end) } : {}),
  };
}

/** The 409 for an apply whose preview is out of date. */
export const previewStale = (
  expected: number,
  count: number,
): components["schemas"]["RuleConflictProblem"] => ({
  type: "/problems/rule-preview-stale",
  title: "Rule preview out of date",
  status: 409,
  detail: `Applying the Rule now changes ${String(count)} Transactions, not ${String(expected)}: preview it again.`,
  expected_count: expected,
  count,
});

/**
 * `state` with the Rule `ruleId` applied: each recategorised row's
 * Transaction in the Rule's Category, its source the Rule, and a Rule
 * application recorded with the items, when there are any. Stale, with the
 * count now, when the set isn't `expected` rows.
 */
export function applyRule(
  state: MockState,
  householdId: string,
  ruleId: string,
  definition: RuleDefinition,
  expected: number,
  appliedBy: string,
): { state: MockState; applicationId?: string } | { stale: number } {
  const set = recategorisations(state, householdId, definition, ruleId);
  if (set.length !== expected) {
    return { stale: set.length };
  }
  if (set.length === 0) {
    return { state };
  }
  const category = (state.categories[householdId] ?? []).find(
    ({ category_id }) => category_id === definition.category_id,
  );
  if (category === undefined) {
    throw new Error("A Rule applied with a Category the Household doesn't have.");
  }
  const byTransaction = new Map(set.map((item) => [item.transaction.transaction_id, item]));
  const byRow = new Map(set.map((item) => [item.row.imported_transaction_id, item]));
  const transactions = { ...state.transactions };
  const importedRows = { ...state.importedRows };
  for (const accountId of new Set(set.map((item) => item.accountId))) {
    transactions[accountId] = (state.transactions[accountId] ?? []).map((transaction) =>
      byTransaction.has(transaction.transaction_id)
        ? { ...transaction, category_id: category.category_id, category_name: category.name }
        : transaction,
    );
    importedRows[accountId] = (state.importedRows?.[accountId] ?? []).map((row) =>
      byRow.has(row.imported_transaction_id)
        ? { ...row, category_source: { kind: "RULE", rule_ids: [ruleId] } }
        : row,
    );
  }
  const application: RuleApplicationRecord = {
    rule_application_id: crypto.randomUUID(),
    rule_id: ruleId,
    applied_at: new Date().toISOString(),
    applied_by: appliedBy,
    count: set.length,
    items: set.map(({ row, transaction }) => ({
      imported_transaction_id: row.imported_transaction_id,
      transaction_id: transaction.transaction_id,
      previous_category_id: transaction.category_id,
      ...(row.category_source === undefined ? {} : { previous_source: row.category_source }),
      applied_category_id: category.category_id,
      outcome: "APPLIED",
    })),
  };
  return {
    state: {
      ...state,
      transactions,
      importedRows,
      ruleApplications: {
        ...state.ruleApplications,
        [householdId]: [...(state.ruleApplications?.[householdId] ?? []), application],
      },
    },
    applicationId: application.rule_application_id,
  };
}
