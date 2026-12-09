// The mock API's Imported transactions (the list, Accept, Accept as Transfer,
// Transfer suggestions, Keep and Discard) and Notifications (the list, mark
// read), with the backend's rules and its problems word for word
// (../wallet-accountant/internal/ingestion/adapters/http/importedtransactions.go,
// suggestions.go, and internal/ledger/app/transfers.go).
import type { components, Decimal } from "../api/schema.gen";
import { categoryDirection } from "./category-direction";
import { sourceOf, suggestionsFor } from "./category-suggestions";
import {
  isHouseholdMember,
  type ImportedRow,
  type MockDb,
  type MockState,
  type StoredTransaction,
} from "./db";
import { http, withExactAmounts } from "./http";
import { monthOf, monthWords } from "./months";
import { currencyPlaces, fromUnits, toUnits } from "./statement-files";
import { accountKindDetail, kindRefusedFor } from "./transfer-kinds";

type Problem = components["schemas"]["Problem"];
type ImportedTransaction = components["schemas"]["ImportedTransaction"];
type Account = components["schemas"]["Account"];
type Transaction = components["schemas"]["Transaction"];
type TransferProblem = components["schemas"]["TransferProblem"];
type CategorySuggestion = components["schemas"]["CategorySuggestion"];

const notFound: Problem = { type: "about:blank", title: "Not Found", status: 404 };

const conflict = (type: string, title: string, detail: string): Problem => ({
  type: `/problems/${type}`,
  title,
  status: 409,
  detail,
});

const isMember = (state: MockState, householdId: string) => isHouseholdMember(state, householdId);

/**
 * The row as the API shows it: on `accountId`, with the row it resembles as
 * that row is now. Only the listing works out Category suggestions
 * (`suggestions`): a pending row there carries them, an empty array when
 * there are none; every other answer, and every other state, leaves them out.
 */
function shown(
  row: ImportedRow,
  all: readonly ImportedRow[],
  accountId: string,
  suggestions?: CategorySuggestion[],
): ImportedTransaction {
  const { resembles_id, ...stored } = row;
  const rest = {
    ...stored,
    account_id: accountId,
    ...(suggestions !== undefined && row.state === "PENDING"
      ? { category_suggestions: suggestions }
      : {}),
  };
  const resembled = all.find(
    ({ imported_transaction_id }) => imported_transaction_id === resembles_id,
  );
  return resembled === undefined
    ? rest
    : {
        ...rest,
        resembles: {
          imported_transaction_id: resembled.imported_transaction_id,
          statement_import_id: resembled.statement_import_id,
          state: resembled.state,
          booking_date: resembled.booking_date,
          amount: resembled.amount,
          description: resembled.description,
          ...(resembled.bank_transaction_id === undefined
            ? {}
            : { bank_transaction_id: resembled.bank_transaction_id }),
        },
      };
}

interface Found {
  state: MockState;
  accountId: string;
  row: ImportedRow;
}

function findRow(db: MockDb, householdId: string, rowId: string): Found | undefined {
  const state = db.read();
  if (!isMember(state, householdId)) {
    return undefined;
  }
  for (const { account_id: accountId } of state.accounts[householdId] ?? []) {
    const row = state.importedRows?.[accountId]?.find(
      ({ imported_transaction_id }) => imported_transaction_id === rowId,
    );
    if (row !== undefined) {
      return { state, accountId, row };
    }
  }
  return undefined;
}

/**
 * Writes the changed row into the state as it is now (requests run at once, so
 * an earlier read may be stale). When its Statement import has no Suspected
 * duplicate left, a waiting Balance check is run: the mock passes it.
 */
function save(
  db: MockDb,
  accountId: string,
  changed: ImportedRow,
  extra: (state: MockState) => Partial<MockState> = () => ({}),
) {
  const state = db.read();
  const rows = (state.importedRows?.[accountId] ?? []).map((row) =>
    row.imported_transaction_id === changed.imported_transaction_id ? changed : row,
  );
  const waiting = rows.some(
    (row) =>
      row.statement_import_id === changed.statement_import_id &&
      row.state === "SUSPECTED_DUPLICATE",
  );
  const imports = Object.fromEntries(
    Object.entries(state.statementImports ?? {}).map(([connectionId, items]) => [
      connectionId,
      items.map((item) =>
        item.statement_import_id === changed.statement_import_id &&
        item.balance_check === "WAITING" &&
        !waiting
          ? { ...item, balance_check: "PASSED" }
          : item,
      ),
    ]),
  );
  const changes = extra(state);
  db.write({
    ...state,
    ...changes,
    statementImports: imports,
    // A pair Accept changes the paired row, on another Account, too.
    importedRows: { ...(changes.importedRows ?? state.importedRows), [accountId]: rows },
  });
  return shown(changed, rows, accountId);
}

/**
 * The 409 of a row booked in a closed month, or (`notOpen`) in one not open
 * yet; `naming` adds the Account's ID, as for a pair Accept's paired row.
 */
function monthRefusal(
  state: MockState,
  accountId: string,
  row: ImportedRow,
  notOpen: boolean,
  naming = false,
) {
  const account = Object.values(state.accounts)
    .flat()
    .find(({ account_id }) => account_id === accountId);
  if (account === undefined) {
    return undefined;
  }
  const month = monthOf(row.booking_date);
  if (month < account.open_month) {
    return {
      type: "/problems/month-closed",
      title: "Month closed",
      status: 409,
      detail: `${monthWords(month)} is closed. Reopen it to change its entries.`,
      booking_month: month,
      open_month: account.open_month,
      ...(naming ? { account_id: accountId } : {}),
    };
  }
  if (notOpen && month > account.open_month) {
    return {
      type: "/problems/month-not-open-yet",
      title: "Month not open yet",
      status: 409,
      detail: `${monthWords(month)} isn't open yet. Close ${monthWords(account.open_month)} first.`,
      booking_month: month,
      open_month: account.open_month,
      ...(naming ? { account_id: accountId } : {}),
    };
  }
  return undefined;
}

/** Why the backend refuses each Accept as Transfer, word for word (v0.11.0). */
const transferDetails = {
  CATEGORY_AND_TRANSFER:
    "A Transfer leg is booked against Account transfer: send category_id or transfer_account_id, not both.",
  MATCH_WITHOUT_TRANSFER:
    "match_transaction_id and match_imported_transaction_id need transfer_account_id, the Account they are on.",
  MATCH_LEG_AND_ROW:
    "Send match_transaction_id or match_imported_transaction_id, not both: the other side is either a leg already booked or a pending row.",
  NOT_A_MATCHING_LEG:
    "match_transaction_id isn't an In transit leg on transfer_account_id naming this row's Account with the opposite amount.",
  NOT_A_MATCHING_ROW:
    "match_imported_transaction_id isn't another pending row on transfer_account_id with the opposite amount in the same currency.",
  ACCOUNT_KIND_NOT_SUPPORTED: accountKindDetail,
  SAME_ACCOUNT: "transfer_account_id is the row's own Account.",
  CURRENCY_MISMATCH: "transfer_account_id has another Account currency than the row.",
  UNKNOWN_ACCOUNT: "transfer_account_id is not one of the Household's Accounts.",
  BEFORE_START_DATE:
    "The row's date is before the cash Account's start date: the cash Account didn't exist yet.",
} as const;

const transferRefused = (
  reason: keyof typeof transferDetails,
  accountId?: string,
): TransferProblem => ({
  type: "/problems/invalid-transfer",
  title: "Invalid Transfer",
  status: 422,
  detail: transferDetails[reason],
  reason,
  ...(accountId === undefined ? {} : { account_id: accountId }),
});

/**
 * `ACCOUNT_KIND_NOT_SUPPORTED` when the row's Account, then the counterpart,
 * is a loan or crypto wallet; undefined otherwise.
 */
function kindRefusal(
  state: MockState,
  householdId: string,
  rowAccount: string,
  counterpart?: Account,
): TransferProblem | undefined {
  const own = (state.accounts[householdId] ?? []).find(
    ({ account_id }) => account_id === rowAccount,
  );
  const refused = own === undefined ? undefined : kindRefusedFor(own, counterpart);
  return refused === undefined
    ? undefined
    : transferRefused("ACCOUNT_KIND_NOT_SUPPORTED", refused.account_id);
}

/** How far either side of a row's Transaction date a cash leg is suggested, in days. */
const suggestionWindow = 7;

const daysBetween = (a: string, b: string) =>
  Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

const negate = (amount: string, currency: string) => {
  const places = currencyPlaces(currency);
  return fromUnits(-toUnits(amount, places), places) as Decimal;
};

const sameAmount = (a: string, b: string, currency: string) => {
  const places = currencyPlaces(currency);
  return toUnits(a, places) === toUnits(b, places);
};

/**
 * The backend's counterpart check: for a row on `rowAccount`, the counterpart
 * must be another of the Household's Accounts, in the row's currency, and
 * neither Account a loan or crypto wallet (the row's own named first).
 */
function counterpartCheck(
  state: MockState,
  householdId: string,
  rowAccount: string,
  counterpartId: string,
  currency: string,
): { refused: TransferProblem } | { counterpart: Account } {
  if (counterpartId === rowAccount) {
    return { refused: transferRefused("SAME_ACCOUNT") };
  }
  const counterpart = (state.accounts[householdId] ?? []).find(
    ({ account_id }) => account_id === counterpartId,
  );
  if (counterpart === undefined) {
    return { refused: transferRefused("UNKNOWN_ACCOUNT") };
  }
  if (counterpart.currency !== currency) {
    return { refused: transferRefused("CURRENCY_MISMATCH") };
  }
  const kind = kindRefusal(state, householdId, rowAccount, counterpart);
  if (kind !== undefined) {
    return { refused: kind };
  }
  return { counterpart };
}

/** A leg on the counterpart that could be the row's other side, the date window aside. */
const couldMatch = (leg: StoredTransaction, rowAccount: string, row: ImportedRow) =>
  leg.counterpart_account_id === rowAccount &&
  leg.match_id === undefined &&
  leg.reversed_by_transaction_id === undefined &&
  leg.reversal_of_transaction_id === undefined &&
  leg.amount.currency === row.amount.currency &&
  sameAmount(
    leg.amount.amount,
    negate(row.amount.amount, row.amount.currency),
    row.amount.currency,
  );

/**
 * The backend's BookTransfer: the counterpart checked; then the row's leg
 * recorded against Account transfer, naming it, and:
 *   - with `matchLegId`, that In transit leg of the counterpart checked (no
 *     date window, any month) and the two Matched;
 *   - otherwise, for a cash counterpart, its month and start date checked
 *     against the row's Transaction date, its leg recorded
 *     (`created_by_transfer`) and the two Matched;
 *   - with `matchRow`, a pending row on the counterpart the handler has
 *     checked, that row's leg recorded too, exactly as an Accept records it,
 *     naming the row's Account, the two Matched, and that row Accepted;
 *   - otherwise, for a bank or credit card counterpart, nothing on it: the
 *     row's leg stays In transit until the counterpart's own row is Accepted
 *     (statement-transfers spec). There is no start-date check.
 */
function bookTransfer(
  state: MockState,
  householdId: string,
  rowAccount: string,
  row: ImportedRow,
  counterpartId: string,
  matchLegId: string | undefined,
  matchRow?: ImportedRow,
):
  | { refused: TransferProblem | ReturnType<typeof cashMonthClosed> }
  | {
      rowLeg: string;
      changes: (now: MockState) => Partial<MockState>;
    } {
  const checked = counterpartCheck(
    state,
    householdId,
    rowAccount,
    counterpartId,
    row.amount.currency,
  );
  if ("refused" in checked) {
    return checked;
  }
  const { counterpart } = checked;
  const isCashCounterpart = counterpart.kind === "CASH";
  const counterpartLedger = state.transactions[counterpart.account_id] ?? [];
  if (matchLegId !== undefined) {
    const leg = counterpartLedger.find(({ transaction_id }) => transaction_id === matchLegId);
    // No date window, and a leg in a closed month can be Matched too.
    if (leg === undefined || !couldMatch(leg, rowAccount, row)) {
      return { refused: transferRefused("NOT_A_MATCHING_LEG") };
    }
  } else if (matchRow !== undefined) {
    // The handler checked the paired row; a cash Account has no rows.
  } else if (isCashCounterpart && monthOf(row.transaction_date) < counterpart.open_month) {
    return { refused: cashMonthClosed(monthOf(row.transaction_date), counterpart) };
  } else if (isCashCounterpart && row.transaction_date < counterpart.start_date) {
    // The cash leg's booking refuses it, after the month checks.
    return {
      refused: {
        ...transferRefused("BEFORE_START_DATE"),
        detail: `The row's date, ${row.transaction_date}, is before the cash Account's start date, ${counterpart.start_date}: the cash Account didn't exist yet. Accept the row against an Expense Category, such as cash spending, or as a Transfer to a cash Account that started on or before the row's date.`,
        account_id: counterpart.account_id,
      },
    };
  }
  const transferCategory = (state.categories[householdId] ?? []).find(
    ({ kind, name }) => kind === "INTERNAL" && name === "Account transfer",
  );
  if (transferCategory === undefined) {
    throw new Error("The mock Household has no Account transfer Category.");
  }
  const matched = matchLegId !== undefined || matchRow !== undefined || isCashCounterpart;
  const matchId = matched ? crypto.randomUUID() : undefined;
  const against = {
    category_id: transferCategory.category_id,
    category_name: transferCategory.name,
    ...(matchId === undefined ? {} : { match_id: matchId }),
  };
  const party = row.party === undefined ? {} : { party: row.party };
  const rowLeg: StoredTransaction = {
    transaction_id: crypto.randomUUID(),
    booking_date: row.booking_date,
    transaction_date: row.transaction_date,
    description: row.description,
    ...party,
    amount: row.amount,
    imported_transaction_id: row.imported_transaction_id,
    counterpart_account_id: counterpart.account_id,
    ...against,
  };
  const cashAmount = negate(row.amount.amount, row.amount.currency);
  const cashLeg: StoredTransaction | undefined =
    matchLegId === undefined && isCashCounterpart
      ? {
          transaction_id: crypto.randomUUID(),
          booking_date: row.transaction_date,
          transaction_date: row.transaction_date,
          description: row.description,
          ...party,
          amount: { amount: cashAmount, currency: counterpart.currency },
          counterpart_account_id: rowAccount,
          created_by_transfer: true,
          ...against,
        }
      : undefined;
  const pairedLeg: StoredTransaction | undefined =
    matchRow === undefined
      ? undefined
      : {
          transaction_id: crypto.randomUUID(),
          booking_date: matchRow.booking_date,
          transaction_date: matchRow.transaction_date,
          description: matchRow.description,
          ...(matchRow.party === undefined ? {} : { party: matchRow.party }),
          amount: matchRow.amount,
          imported_transaction_id: matchRow.imported_transaction_id,
          counterpart_account_id: rowAccount,
          ...against,
        };
  const newLeg = cashLeg ?? pairedLeg;
  const changes = (now: MockState): Partial<MockState> => {
    const nowCounterpart = now.transactions[counterpart.account_id] ?? [];
    const counterpartTransactions =
      newLeg === undefined
        ? nowCounterpart.map((leg) =>
            matchId !== undefined && leg.transaction_id === matchLegId
              ? { ...leg, match_id: matchId }
              : leg,
          )
        : [...nowCounterpart, newLeg].sort((a, b) => a.booking_date.localeCompare(b.booking_date));
    const places = currencyPlaces(counterpart.currency);
    return {
      transactions: {
        ...now.transactions,
        [rowAccount]: [...(now.transactions[rowAccount] ?? []), rowLeg].sort((a, b) =>
          a.booking_date.localeCompare(b.booking_date),
        ),
        [counterpart.account_id]: counterpartTransactions,
      },
      // The paired row is Accepted, linked to its own leg.
      ...(matchRow === undefined || pairedLeg === undefined
        ? {}
        : {
            importedRows: {
              ...now.importedRows,
              [counterpart.account_id]: (now.importedRows?.[counterpart.account_id] ?? []).map(
                (other) =>
                  other.imported_transaction_id === matchRow.imported_transaction_id
                    ? { ...other, state: "ACCEPTED", transaction_id: pairedLeg.transaction_id }
                    : other,
              ),
            },
          }),
      // A new cash leg moves the cash Account's balance.
      ...(cashLeg === undefined
        ? {}
        : {
            accounts: {
              ...now.accounts,
              [householdId]: (now.accounts[householdId] ?? []).map((account) =>
                account.account_id === counterpart.account_id
                  ? {
                      ...account,
                      balance: {
                        amount: fromUnits(
                          toUnits(account.balance?.amount ?? "0", places) +
                            toUnits(cashAmount, places),
                          places,
                        ) as Decimal,
                        currency: account.currency,
                      },
                    }
                  : account,
              ),
            },
          }),
    };
  };
  return { rowLeg: rowLeg.transaction_id, changes };
}

/** The 409 of a cash leg dated in a closed month of the cash Account, naming it. */
function cashMonthClosed(month: string, cash: Account) {
  return {
    type: "/problems/month-closed",
    title: "Month closed",
    status: 409,
    detail: `${monthWords(month)} is closed. Reopen it to change its entries.`,
    booking_month: month,
    open_month: cash.open_month,
    account_id: cash.account_id,
  };
}

const rowPath =
  "/realms/{realm_id}/households/{household_id}/imported-transactions/{imported_transaction_id}";

export function importedTransactionHandlers(db: MockDb) {
  return [
    http.get(
      "/realms/{realm_id}/households/{household_id}/accounts/{account_id}/imported-transactions",
      async ({ params, query, response }) => {
        const state = db.read();
        const account = isMember(state, params.household_id)
          ? state.accounts[params.household_id]?.find(
              ({ account_id }) => account_id === params.account_id,
            )
          : undefined;
        if (account === undefined) {
          return response(404).json(notFound);
        }
        const all = state.importedRows?.[params.account_id] ?? [];
        const wanted = query.get("state");
        const month = query.get("booking_month");
        const matching = all
          .filter(
            (row) =>
              (wanted === null || row.state === wanted) &&
              (month === null || row.booking_date.startsWith(month)),
          )
          // Booking date, then the order they were imported (the API's order).
          .map((row, index) => ({ row, index }))
          .sort((a, b) => a.row.booking_date.localeCompare(b.row.booking_date) || a.index - b.index)
          .map(({ row }) =>
            shown(
              row,
              all,
              params.account_id,
              row.state === "PENDING"
                ? suggestionsFor(state, params.household_id, params.account_id, row)
                : undefined,
            ),
          );
        const start = Number(query.get("cursor") ?? "0");
        const limit = Math.min(Number(query.get("limit") ?? "50"), 200);
        const items = matching.slice(start, start + limit);
        const next = start + limit < matching.length ? String(start + limit) : undefined;
        return response.untyped(
          await withExactAmounts(
            response(200).json({ items, ...(next === undefined ? {} : { next_cursor: next }) }),
          ),
        );
      },
    ),

    http.post(`${rowPath}/accept`, async ({ params, request, response }) => {
      // The body is optional: no body means Uncategorised.
      const text = await new Response(request.body).text();
      const body =
        text === ""
          ? {}
          : (JSON.parse(text) as components["schemas"]["ImportedTransactionAcceptance"]);
      if (body.category_id !== undefined && body.transfer_account_id !== undefined) {
        return response(422).json(transferRefused("CATEGORY_AND_TRANSFER"));
      }
      if (
        (body.match_transaction_id !== undefined ||
          body.match_imported_transaction_id !== undefined) &&
        body.transfer_account_id === undefined
      ) {
        return response(422).json(transferRefused("MATCH_WITHOUT_TRANSFER"));
      }
      if (
        body.match_transaction_id !== undefined &&
        body.match_imported_transaction_id !== undefined
      ) {
        return response(422).json(transferRefused("MATCH_LEG_AND_ROW"));
      }
      const found = findRow(db, params.household_id, params.imported_transaction_id);
      if (found === undefined) {
        return response(404).json(notFound);
      }
      const { row, state, accountId } = found;
      if (row.state === "ACCEPTED") {
        return response(409).json(
          conflict(
            "imported-transaction-already-accepted",
            "Imported transaction already Accepted",
            "The Imported transaction is already booked in the Ledger.",
          ),
        );
      }
      if (row.state === "DISCARDED") {
        return response(409).json(
          conflict(
            "imported-transaction-discarded",
            "Imported transaction Discarded",
            "The Imported transaction is Discarded, which is final.",
          ),
        );
      }
      if (row.state === "SUSPECTED_DUPLICATE") {
        return response(409).json(
          conflict(
            "imported-transaction-suspected-duplicate",
            "Imported transaction is a Suspected duplicate",
            "Keep the Suspected duplicate before accepting it, or Discard it.",
          ),
        );
      }
      const refusedForMonth = monthRefusal(state, accountId, row, true);
      if (refusedForMonth !== undefined) {
        return response(409).json(refusedForMonth);
      }
      if (body.transfer_account_id !== undefined) {
        let paired: ImportedRow | undefined;
        if (body.match_imported_transaction_id !== undefined) {
          // The backend's pairedRow: a pending row on the counterpart, not
          // this one, with the exact opposite amount; then its month.
          paired = state.importedRows?.[body.transfer_account_id]?.find(
            ({ imported_transaction_id }) =>
              imported_transaction_id === body.match_imported_transaction_id,
          );
          if (
            paired === undefined ||
            paired.imported_transaction_id === row.imported_transaction_id ||
            paired.state !== "PENDING" ||
            paired.amount.currency !== row.amount.currency ||
            !sameAmount(
              paired.amount.amount,
              negate(row.amount.amount, row.amount.currency),
              row.amount.currency,
            )
          ) {
            return response(422).json(transferRefused("NOT_A_MATCHING_ROW"));
          }
          const pairedMonth = monthRefusal(state, body.transfer_account_id, paired, true, true);
          if (pairedMonth !== undefined) {
            return response(409).json(pairedMonth);
          }
        }
        const booked = bookTransfer(
          state,
          params.household_id,
          accountId,
          row,
          body.transfer_account_id,
          body.match_transaction_id,
          paired,
        );
        if ("refused" in booked) {
          return response.untyped(Response.json(booked.refused, { status: booked.refused.status }));
        }
        const accepted = save(
          db,
          accountId,
          { ...row, state: "ACCEPTED", transaction_id: booked.rowLeg },
          booked.changes,
        );
        return response.untyped(await withExactAmounts(response(200).json(accepted)));
      }
      const categories = state.categories[params.household_id] ?? [];
      const category =
        body.category_id === undefined
          ? categories.find(({ kind, name }) => kind === "INTERNAL" && name === "Uncategorised")
          : categories.find(({ category_id }) => category_id === body.category_id);
      if (category === undefined) {
        return response(422).json({
          type: "/problems/invalid-category",
          title: "Invalid Category",
          status: 422,
          detail: "The category_id is not one of the Household's Categories.",
        });
      }
      if (category.kind === "INTERNAL" && category.name !== "Uncategorised") {
        return response(422).json({
          type: "/problems/internal-category",
          title: "Internal Category",
          status: 422,
          detail:
            "Internal Categories belong to the system: only Uncategorised can be chosen when accepting.",
        });
      }
      const misdirected = categoryDirection(category, row.amount.amount);
      if (misdirected !== undefined) {
        return response(422).json(misdirected);
      }
      const transaction: StoredTransaction = {
        transaction_id: crypto.randomUUID(),
        booking_date: row.booking_date,
        transaction_date: row.transaction_date,
        description: row.description,
        ...(row.party === undefined ? {} : { party: row.party }),
        amount: row.amount,
        category_id: category.category_id,
        category_name: category.name,
        imported_transaction_id: row.imported_transaction_id,
      };
      // The source is recorded by comparing the Category with the row's
      // suggestions now; Uncategorised records none.
      const source = sourceOf(
        category.kind === "INTERNAL" ? undefined : category.category_id,
        suggestionsFor(state, params.household_id, accountId, row),
      );
      const accepted = save(
        db,
        accountId,
        {
          ...row,
          state: "ACCEPTED",
          transaction_id: transaction.transaction_id,
          ...(source === undefined ? {} : { category_source: source }),
        },
        (now) => ({
          transactions: {
            ...now.transactions,
            [accountId]: [...(now.transactions[accountId] ?? []), transaction].sort((a, b) =>
              a.booking_date.localeCompare(b.booking_date),
            ),
          },
        }),
      );
      return response.untyped(await withExactAmounts(response(200).json(accepted)));
    }),

    http.get(`${rowPath}/transfer-suggestions`, async ({ params, query, response }) => {
      const found = findRow(db, params.household_id, params.imported_transaction_id);
      if (found === undefined) {
        return response(404).json(notFound);
      }
      const { state, accountId, row } = found;
      const named = query.get("account_id");
      // Without account_id, every Account the row could be a Transfer with:
      // the Household's other cash, bank and credit card Accounts in its
      // currency.
      let counterparts: Account[];
      if (named === null) {
        const kind = kindRefusal(state, params.household_id, accountId);
        if (kind !== undefined) {
          return response(422).json(kind);
        }
        counterparts = (state.accounts[params.household_id] ?? []).filter(
          (account) =>
            account.account_id !== accountId &&
            kindRefusedFor(account) === undefined &&
            account.currency === row.amount.currency,
        );
      } else {
        const checked = counterpartCheck(
          state,
          params.household_id,
          accountId,
          named,
          row.amount.currency,
        );
        if ("refused" in checked) {
          return response(422).json(checked.refused);
        }
        counterparts = [checked.counterpart];
      }
      const legs: Transaction[] = counterparts
        .flatMap(({ account_id: on }) => (state.transactions[on] ?? []).map((leg) => ({ leg, on })))
        .filter(
          ({ leg }) =>
            couldMatch(leg, accountId, row) &&
            daysBetween(leg.transaction_date, row.transaction_date) <= suggestionWindow,
        )
        // Closest first, then by date, then by ID, as the backend orders them.
        .sort(
          ({ leg: a }, { leg: b }) =>
            daysBetween(a.transaction_date, row.transaction_date) -
              daysBetween(b.transaction_date, row.transaction_date) ||
            a.transaction_date.localeCompare(b.transaction_date) ||
            a.transaction_id.localeCompare(b.transaction_id),
        )
        .map(({ leg, on }) => ({
          transaction_id: leg.transaction_id,
          account_id: on,
          amount: leg.amount,
          booking_date: leg.booking_date,
          transaction_date: leg.transaction_date,
          description: leg.description,
          ...(leg.party === undefined ? {} : { party: leg.party }),
          category_id: leg.category_id,
          category_name: leg.category_name,
          counterpart_account_id: accountId,
        }));
      // Pending rows on the bank and credit card Accounts among them, read
      // from Ingestion's own rows: Suspected duplicates aren't pending, and
      // rows in a month not open yet are listed too.
      const importedTransactions: ImportedTransaction[] = counterparts
        .filter(({ kind }) => kind !== "CASH")
        .flatMap(({ account_id: on }) => {
          const all = state.importedRows?.[on] ?? [];
          return all
            .filter(
              (other) =>
                other.state === "PENDING" &&
                other.amount.currency === row.amount.currency &&
                sameAmount(
                  other.amount.amount,
                  negate(row.amount.amount, row.amount.currency),
                  row.amount.currency,
                ) &&
                daysBetween(other.transaction_date, row.transaction_date) <= suggestionWindow,
            )
            .map((other) => shown(other, all, on));
        })
        // Closest first, then by ID, as the backend orders them.
        .sort(
          (a, b) =>
            daysBetween(a.transaction_date, row.transaction_date) -
              daysBetween(b.transaction_date, row.transaction_date) ||
            a.imported_transaction_id.localeCompare(b.imported_transaction_id),
        );
      return response.untyped(
        await withExactAmounts(
          response(200).json({ legs, imported_transactions: importedTransactions }),
        ),
      );
    }),

    http.post(`${rowPath}/keep`, async ({ params, response }) => {
      const found = findRow(db, params.household_id, params.imported_transaction_id);
      if (found === undefined) {
        return response(404).json(notFound);
      }
      if (found.row.state !== "SUSPECTED_DUPLICATE") {
        return response(409).json(
          conflict(
            "imported-transaction-not-suspected-duplicate",
            "Not a Suspected duplicate",
            "Only a Suspected duplicate can be kept.",
          ),
        );
      }
      // A Suspected duplicate in a month not open yet can still be kept.
      const refusedForMonth = monthRefusal(found.state, found.accountId, found.row, false);
      if (refusedForMonth !== undefined) {
        return response(409).json(refusedForMonth);
      }
      const kept = save(db, found.accountId, { ...found.row, state: "PENDING" });
      return response.untyped(await withExactAmounts(response(200).json(kept)));
    }),

    http.post(`${rowPath}/discard`, async ({ params, response }) => {
      const found = findRow(db, params.household_id, params.imported_transaction_id);
      if (found === undefined) {
        return response(404).json(notFound);
      }
      if (found.row.state === "DISCARDED") {
        return response(409).json(
          conflict(
            "imported-transaction-already-discarded",
            "Imported transaction already Discarded",
            "The Imported transaction is already Discarded.",
          ),
        );
      }
      if (found.row.state === "ACCEPTED") {
        return response(409).json(
          conflict(
            "imported-transaction-already-accepted",
            "Imported transaction already Accepted",
            "The Imported transaction is booked in the Ledger: reverse its Transaction first.",
          ),
        );
      }
      // A Suspected duplicate in a month not open yet can still be Discarded.
      const refusedForMonth = monthRefusal(
        found.state,
        found.accountId,
        found.row,
        found.row.state === "PENDING",
      );
      if (refusedForMonth !== undefined) {
        return response(409).json(refusedForMonth);
      }
      const discarded = save(db, found.accountId, { ...found.row, state: "DISCARDED" });
      return response.untyped(await withExactAmounts(response(200).json(discarded)));
    }),

    http.get(
      "/realms/{realm_id}/households/{household_id}/notifications",
      ({ params, response }) => {
        const state = db.read();
        return isMember(state, params.household_id)
          ? response(200).json({ items: state.notifications?.[params.household_id] ?? [] })
          : response(404).json(notFound);
      },
    ),

    http.post(
      "/realms/{realm_id}/households/{household_id}/notifications/{notification_id}/read",
      ({ params, response }) => {
        const state = db.read();
        const all = state.notifications?.[params.household_id] ?? [];
        const notification = isMember(state, params.household_id)
          ? all.find(({ notification_id }) => notification_id === params.notification_id)
          : undefined;
        if (notification === undefined) {
          return response(404).json(notFound);
        }
        const read = { ...notification, read: true };
        db.write({
          ...state,
          notifications: {
            ...state.notifications,
            [params.household_id]: all.map((item) =>
              item.notification_id === read.notification_id ? read : item,
            ),
          },
        });
        return response(200).json(read);
      },
    ),
  ];
}
