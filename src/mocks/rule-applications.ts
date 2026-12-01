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

/** The 409 for undoing a Rule application a second time. */
export const applicationUndone: components["schemas"]["Problem"] = {
  type: "/problems/rule-application-undone",
  title: "Rule application already undone",
  status: 409,
  detail: "A Rule application is undone once.",
};

type Outcome = RuleApplicationRecord["items"][number]["outcome"];

/**
 * What undoing the application does to one item (domain.UndoOutcome): its
 * row no longer Accepted by the Transaction recategorised is skipped as
 * reversed; one whose Category or source changed since as changed; one
 * going back to Uncategorised in a closed month as closed; the rest are
 * restored.
 */
function undoOutcome(
  item: RuleApplicationRecord["items"][number],
  ruleId: string,
  row: ImportedRow | undefined,
  transaction: StoredTransaction | undefined,
  openMonth: string,
  uncategorisedId: string | undefined,
): Outcome {
  if (
    row?.state !== "ACCEPTED" ||
    row.transaction_id !== item.transaction_id ||
    transaction === undefined
  ) {
    return "SKIPPED_REVERSED";
  }
  if (
    transaction.category_id !== item.applied_category_id ||
    row.category_source?.kind !== "RULE" ||
    !(row.category_source.rule_ids ?? []).includes(ruleId)
  ) {
    return "SKIPPED_CHANGED";
  }
  if (item.previous_category_id === uncategorisedId && row.booking_date.slice(0, 7) < openMonth) {
    return "SKIPPED_CLOSED_MONTH";
  }
  return "RESTORED";
}

/**
 * `state` with the Rule application `applicationId` undone by `undoneBy`:
 * each item restored (its Transaction's Category and its row's source as
 * they were before) or skipped, by `undoOutcome`. Undefined when the
 * Household has no such application; `"undone"` when it was undone already.
 */
export function undoApplication(
  state: MockState,
  householdId: string,
  applicationId: string,
  undoneBy: string,
):
  | { state: MockState; application: RuleApplicationRecord; restored: number; skipped: number }
  | "undone"
  | undefined {
  const applications = state.ruleApplications?.[householdId] ?? [];
  const application = applications.find(
    ({ rule_application_id }) => rule_application_id === applicationId,
  );
  if (application === undefined) {
    return undefined;
  }
  if (application.undone_at !== undefined) {
    return "undone";
  }
  const categories = state.categories[householdId] ?? [];
  const uncategorisedId = categories.find(
    ({ kind, name }) => kind === "INTERNAL" && name === "Uncategorised",
  )?.category_id;
  const transactions = { ...state.transactions };
  const importedRows = { ...state.importedRows };
  const items = application.items.map((item) => {
    const account = (state.accounts[householdId] ?? []).find(({ account_id }) =>
      (state.importedRows?.[account_id] ?? []).some(
        ({ imported_transaction_id }) => imported_transaction_id === item.imported_transaction_id,
      ),
    );
    const accountId = account?.account_id ?? "";
    const row = (importedRows[accountId] ?? []).find(
      ({ imported_transaction_id }) => imported_transaction_id === item.imported_transaction_id,
    );
    const transaction = (transactions[accountId] ?? []).find(
      ({ transaction_id }) => transaction_id === item.transaction_id,
    );
    const outcome = undoOutcome(
      item,
      application.rule_id,
      row,
      transaction,
      account?.open_month ?? "",
      uncategorisedId,
    );
    if (outcome === "RESTORED") {
      const previous = categories.find(
        ({ category_id }) => category_id === item.previous_category_id,
      );
      transactions[accountId] = (transactions[accountId] ?? []).map((candidate) =>
        candidate.transaction_id === item.transaction_id
          ? {
              ...candidate,
              category_id: item.previous_category_id,
              category_name: previous?.name ?? candidate.category_name,
            }
          : candidate,
      );
      importedRows[accountId] = (importedRows[accountId] ?? []).map((candidate) => {
        if (candidate.imported_transaction_id !== item.imported_transaction_id) {
          return candidate;
        }
        const restored = { ...candidate };
        delete restored.category_source;
        return item.previous_source === undefined
          ? restored
          : { ...restored, category_source: item.previous_source };
      });
    }
    return { ...item, outcome };
  });
  const undone: RuleApplicationRecord = {
    ...application,
    undone_at: new Date().toISOString(),
    undone_by: undoneBy,
    items,
  };
  const restored = items.filter(({ outcome }) => outcome === "RESTORED").length;
  return {
    state: {
      ...state,
      transactions,
      importedRows,
      ruleApplications: {
        ...state.ruleApplications,
        [householdId]: applications.map((candidate) =>
          candidate.rule_application_id === applicationId ? undone : candidate,
        ),
      },
    },
    application: undone,
    restored,
    skipped: items.length - restored,
  };
}
