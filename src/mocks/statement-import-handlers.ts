// The mock API's Statement imports: preview, upload and the list, with the
// backend's rules and its problems word for word
// (../wallet-accountant/internal/ingestion/adapters/http/statementimports.go).
import type { components, Decimal } from "../api/schema.gen";
import { hasBalanceColumn } from "../lib/csv-mapping";
import type { ImportedRow, MockDb, MockState } from "./db";
import { http, withExactAmounts } from "./http";
import {
  currencyPlaces as currencyPlacesOf,
  fileBalanceOf,
  withBalances,
  fingerprint,
  fromUnits,
  readStatementFile,
  toUnits,
} from "./statement-files";
import { addMonth, monthOf, monthWords, voidBlockedBy } from "./months";

type Problem = components["schemas"]["Problem"];
type StatementFileProblem = components["schemas"]["StatementFileProblem"];
type StatementImportConflictProblem = components["schemas"]["StatementImportConflictProblem"];
type StatementImport = components["schemas"]["StatementImport"];
type Account = components["schemas"]["Account"];
type Connection = components["schemas"]["Connection"];
type AccountTransaction = components["schemas"]["AccountTransaction"];
type MonthProblem = components["schemas"]["MonthProblem"];
type BankNames = components["schemas"]["BankNames"];

const notFound: Problem = { type: "about:blank", title: "Not Found", status: 404 };

const refused = (type: string, title: string, detail: string): StatementFileProblem => ({
  type: `/problems/${type}`,
  title,
  status: 422,
  detail,
});

const openingBalanceAlreadyRecorded: StatementImportConflictProblem = {
  type: "/problems/opening-balance-already-recorded",
  title: "Opening balance already recorded",
  status: 409,
  detail: "The Account already has its Opening balance from its first Statement import.",
};

interface Found {
  state: MockState;
  account: Account;
  connection: Connection;
}

/** The Connection and its Account, when the caller can see the Household. */
function find(db: MockDb, householdId: string, connectionId: string): Found | undefined {
  const state = db.read();
  const isMember =
    state.registered && state.households.some(({ household_id }) => household_id === householdId);
  if (!isMember) {
    return undefined;
  }
  for (const account of state.accounts[householdId] ?? []) {
    const connection = (state.connections[account.account_id] ?? []).find(
      (candidate) => candidate.connection_id === connectionId,
    );
    if (connection !== undefined) {
      return { state, account, connection };
    }
  }
  return undefined;
}

interface Upload {
  bytes: ArrayBuffer;
  /** Tells files apart; it is over the file read as UTF-8, whatever its encoding. */
  fileFingerprint: string;
  exportBalance: string;
  confirmation: string | undefined;
  previewId: string | undefined;
}

async function readUpload(request: Request): Promise<Upload> {
  const form = await request.formData();
  const file = form.get("file");
  const field = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : undefined;
  };
  return {
    bytes: file instanceof Blob ? await file.arrayBuffer() : new ArrayBuffer(0),
    fileFingerprint: fingerprint(file instanceof Blob ? await file.text() : ""),
    exportBalance: field("export_balance") ?? "",
    confirmation: field("export_balance_confirmation"),
    previewId: field("preview_id"),
  };
}

type Read =
  | { kind: "refused"; problem: StatementFileProblem }
  | { kind: "conflict"; problem: StatementImportConflictProblem }
  | {
      kind: "read";
      rows: {
        line: number;
        bookingDate: string;
        /** The file's Transaction date, or its Booking date when it has none. */
        transactionDate: string;
        description: string;
        party?: string;
        bankNames?: BankNames;
        amount: string;
        id?: string;
      }[];
      ignored: number;
      currencyPlaces: number;
    };

/**
 * What preview and upload share: the mapping, the file and the Export balance,
 * checked in the backend's order (`read` in its app/statementimports.go): the
 * mapping, then, without a balance column, the duplicate-file check, then the
 * Export balance and the file; with a balance column, the file's balance and
 * only then the duplicate-file check.
 */
function readFile({ state, account, connection }: Found, upload: Upload): Read {
  const currencyPlaces = currencyPlacesOf(account.currency);
  const mapping = connection.csv_mapping;
  if (mapping === undefined) {
    return {
      kind: "refused",
      problem: refused(
        "csv-mapping-required",
        "CSV mapping required",
        "The Connection needs a CSV mapping before a statement file can be imported.",
      ),
    };
  }
  const alreadyImported = (): Read | undefined => {
    const file = upload.fileFingerprint;
    const earlier = (state.statementImports?.[connection.connection_id] ?? []).find(
      (item) =>
        item.voided_at === undefined && state.statementFiles?.[item.statement_import_id] === file,
    );
    return earlier === undefined
      ? undefined
      : {
          kind: "conflict",
          problem: {
            type: "/problems/duplicate-statement-import",
            title: "Statement file already imported",
            status: 409,
            detail: `This file was already imported through the Connection as Statement import ${earlier.statement_import_id}.`,
            statement_import_id: earlier.statement_import_id,
          },
        };
  };
  const balanceColumn = hasBalanceColumn(mapping);
  const duplicate = balanceColumn ? undefined : alreadyImported();
  if (duplicate !== undefined) {
    return duplicate;
  }
  if (!/^-?\d+(\.\d+)?$/.test(upload.exportBalance)) {
    return {
      kind: "refused",
      problem: refused(
        "invalid-export-balance",
        "Invalid Export balance",
        "The Export balance must be a decimal number.",
      ),
    };
  }
  const [, fraction = ""] = upload.exportBalance.split(".");
  if (fraction.replace(/0+$/, "").length > currencyPlaces) {
    return {
      kind: "refused",
      problem: refused(
        "invalid-export-balance",
        "Invalid Export balance",
        "The Export balance has more decimal places than the Account currency.",
      ),
    };
  }
  const read = readStatementFile(upload.bytes, mapping, currencyPlaces);
  if (read.kind === "unreadable") {
    return {
      kind: "refused",
      problem: {
        ...refused(
          "unreadable-statement-file",
          "Unreadable statement file",
          "The statement file was not imported: every line listed in rows can't be read.",
        ),
        rows: read.rows,
      },
    };
  }
  if (read.kind === "empty") {
    return {
      kind: "refused",
      problem: refused(
        "empty-statement-file",
        "Empty statement file",
        "The statement file has no rows.",
      ),
    };
  }
  if (balanceColumn) {
    const refusal = fileBalanceRefusal(
      withBalances(read.rows),
      upload.exportBalance,
      account.currency,
      currencyPlaces,
    );
    if (refusal !== undefined) {
      return { kind: "refused", problem: refusal };
    }
    const duplicate = alreadyImported();
    if (duplicate !== undefined) {
      return duplicate;
    }
  }
  const kept = read.rows.filter((row) => row.bookingDate >= account.start_date);
  return {
    kind: "read",
    rows: kept.map((row) => ({
      line: row.line,
      bookingDate: row.bookingDate,
      transactionDate: row.transactionDate,
      description: row.description,
      ...(row.party === undefined ? {} : { party: row.party }),
      ...(row.bankNames === undefined ? {} : { bankNames: row.bankNames }),
      amount: row.amount,
      ...(row.bankTransactionId === undefined ? {} : { id: row.bankTransactionId }),
    })),
    ignored: read.rows.length - kept.length,
    currencyPlaces,
  };
}

/**
 * Why an Export balance fails the file's balance, as the backend words it, or
 * undefined when it is the file's balance.
 */
function fileBalanceRefusal(
  rows: Parameters<typeof fileBalanceOf>[0],
  exportBalance: string,
  currency: string,
  currencyPlaces: number,
): StatementFileProblem | undefined {
  const balance = fileBalanceOf(rows);
  if ("problem" in balance) {
    return refused(
      "file-balance-unknown",
      "File balance can't be worked out",
      `The file's balance can't be worked out, so its Export balance can't be checked: ${balance.problem}. Check the CSV mapping's balance column.`,
    );
  }
  // The file's balance is already written with the currency's places.
  const { amount: fileBalance, line } = balance;
  const typed = toUnits(exportBalance, currencyPlaces);
  if (typed === toUnits(fileBalance, currencyPlaces)) {
    return undefined;
  }
  return {
    ...refused(
      "export-balance-differs-from-file",
      "Export balance differs from the file",
      `The Export balance, ${fromUnits(typed, currencyPlaces)} ${currency}, isn't the file's balance, ${fileBalance} ${currency} (line ${String(line)}). Check it is the bank's booked balance.`,
    ),
    file_balance: fileBalance,
    line,
  };
}

const total = (amounts: string[], currencyPlaces: number) =>
  amounts.reduce((sum, amount) => sum + toUnits(amount, currencyPlaces), 0n);

function previewId(found: Found, upload: Upload): string {
  return fingerprint(
    [
      found.account.account_id,
      found.connection.connection_id,
      upload.fileFingerprint,
      upload.exportBalance,
      String(found.connection.csv_mapping_version ?? 0),
    ].join("|"),
  );
}

const money = (amount: string, currency: string) => ({ amount: amount as Decimal, currency });

const importsPath = "/households/{household_id}/connections/{connection_id}/statement-imports";

export function statementImportHandlers(db: MockDb) {
  return [
    http.post(`${importsPath}/{statement_import_id}/void`, async ({ params, response }) => {
      const found = find(db, params.household_id, params.connection_id);
      const item = found?.state.statementImports?.[params.connection_id]?.find(
        ({ statement_import_id }) => statement_import_id === params.statement_import_id,
      );
      if (found === undefined || item === undefined) {
        return response(404).json(notFound);
      }
      const { state, account } = found;
      const conflict = (type: string, title: string, detail: string): MonthProblem => ({
        type: `/problems/${type}`,
        title,
        status: 409,
        detail,
      });
      if (item.voided_at !== undefined) {
        return response(409).json(
          conflict(
            "statement-import-already-voided",
            "Statement import already voided",
            "The Statement import is already voided.",
          ),
        );
      }
      const blocks = voidBlockedBy(state, item);
      if (blocks.includes("NOT_LATEST")) {
        return response(409).json(
          conflict(
            "not-the-latest-statement-import",
            "Not the latest Statement import",
            "Only the Account's latest Statement import can be voided: void every later one first.",
          ),
        );
      }
      if (blocks.includes("HAS_ACCEPTED_ROWS")) {
        return response(409).json(
          conflict(
            "statement-import-has-accepted-rows",
            "Statement import has Accepted rows",
            "Some of the Statement import's Imported transactions are Accepted: reverse their Transactions first.",
          ),
        );
      }
      const allRows = state.importedRows?.[account.account_id] ?? [];
      const rows = allRows.filter(
        ({ statement_import_id }) => statement_import_id === item.statement_import_id,
      );
      if (blocks.includes("TOUCHES_CLOSED_MONTH")) {
        const month =
          [
            ...rows.map(({ booking_date }) => monthOf(booking_date)),
            ...(item.opening_balance === undefined ? [] : [monthOf(account.start_date)]),
          ]
            .filter((candidate) => candidate < account.open_month)
            .sort()[0] ?? addMonth(account.open_month, -1);
        const words = monthWords(month);
        return response(409).json({
          ...conflict(
            "statement-import-touches-closed-month",
            "Statement import touches a closed month",
            `This import has rows in ${words}, which is closed. Reopen ${words} first.`,
          ),
          booking_month: month,
          open_month: account.open_month,
        });
      }

      const voided: StatementImport = { ...item, voided_at: new Date().toISOString() };
      const first = item.opening_balance !== undefined;
      const places = currencyPlacesOf(account.currency);
      const changedAccount: Account = first
        ? { ...account, awaiting_first_statement_import: true }
        : {
            ...account,
            balance: money(
              fromUnits(
                toUnits(account.balance?.amount ?? "0", places) -
                  toUnits(item.rows_total.amount, places),
                places,
              ),
              account.currency,
            ),
          };
      if (first) {
        delete changedAccount.balance;
      }
      // The first import's Opening balance Transaction is reversed with it.
      const ledger = (state.transactions[account.account_id] ?? []).flatMap(
        (transaction): AccountTransaction[] => {
          const isOpening =
            first &&
            transaction.description === "Opening balance" &&
            transaction.category_name === "Opening balance" &&
            transaction.reversed_by_transaction_id === undefined &&
            transaction.reversal_of_transaction_id === undefined;
          if (!isOpening) {
            return [transaction];
          }
          const amount = transaction.amount.amount;
          const reversal: AccountTransaction = {
            ...transaction,
            transaction_id: crypto.randomUUID(),
            amount: {
              ...transaction.amount,
              amount: (amount.startsWith("-") ? amount.slice(1) : `-${amount}`) as typeof amount,
            },
            reversal_of_transaction_id: transaction.transaction_id,
          };
          return [
            { ...transaction, reversed_by_transaction_id: reversal.transaction_id },
            reversal,
          ];
        },
      );
      const householdId = params.household_id;
      db.write({
        ...state,
        accounts: {
          ...state.accounts,
          [householdId]: (state.accounts[householdId] ?? []).map((candidate) =>
            candidate.account_id === account.account_id ? changedAccount : candidate,
          ),
        },
        transactions: { ...state.transactions, [account.account_id]: ledger },
        statementImports: {
          ...state.statementImports,
          [params.connection_id]: (state.statementImports?.[params.connection_id] ?? []).map(
            (candidate) =>
              candidate.statement_import_id === item.statement_import_id ? voided : candidate,
          ),
        },
        importedRows: {
          ...state.importedRows,
          [account.account_id]: allRows.map((row) =>
            row.statement_import_id === item.statement_import_id
              ? { ...row, state: "DISCARDED" as const }
              : row,
          ),
        },
      });
      return response.untyped(
        await withExactAmounts(response(200).json({ ...voided, void_blocked_by: [] })),
      );
    }),

    http.get(importsPath, async ({ params, response }) => {
      const found = find(db, params.household_id, params.connection_id);
      if (found === undefined) {
        return response(404).json(notFound);
      }
      const items = (found.state.statementImports?.[params.connection_id] ?? []).map((item) => ({
        ...item,
        void_blocked_by: voidBlockedBy(found.state, item),
      }));
      return response.untyped(await withExactAmounts(response(200).json({ items })));
    }),

    http.post(`${importsPath}/previews`, async ({ params, request, response }) => {
      // Read the body first: the state read after it is the current one.
      const upload = await readUpload(request);
      const found = find(db, params.household_id, params.connection_id);
      if (found === undefined) {
        return response(404).json(notFound);
      }
      if (!found.account.awaiting_first_statement_import) {
        return response(409).json(openingBalanceAlreadyRecorded);
      }
      const read = readFile(found, upload);
      if (read.kind === "refused") {
        return response(422).json(read.problem);
      }
      if (read.kind === "conflict") {
        return response(409).json(read.problem);
      }
      const { currencyPlaces } = read;
      // With a balance column, the file's balance tests the Export balance: no confirmation.
      if (
        !hasBalanceColumn(found.connection.csv_mapping) &&
        (upload.confirmation === undefined ||
          toUnits(upload.confirmation, currencyPlaces) !==
            toUnits(upload.exportBalance, currencyPlaces))
      ) {
        return response(422).json(
          refused(
            "export-balance-mismatch",
            "Export balance entries differ",
            "The Export balance and its confirmation must be the same amount.",
          ),
        );
      }
      const rowsTotal = total(
        read.rows.map((row) => row.amount),
        currencyPlaces,
      );
      const exportUnits = toUnits(upload.exportBalance, currencyPlaces);
      const currency = found.account.currency;
      return response.untyped(
        await withExactAmounts(
          response(200).json({
            preview_id: previewId(found, upload),
            opening_balance: money(fromUnits(exportUnits - rowsTotal, currencyPlaces), currency),
            start_date: found.account.start_date,
            export_balance: money(fromUnits(exportUnits, currencyPlaces), currency),
            row_count: read.rows.length,
            rows_ignored_before_start_date: read.ignored,
            // A first import never meets a closed month.
            rows_ignored_in_closed_months: 0,
            rows_total: money(fromUnits(rowsTotal, currencyPlaces), currency),
          }),
        ),
      );
    }),

    http.post(importsPath, async ({ params, request, response }) => {
      // Read the body first: the state read after it is the current one.
      const upload = await readUpload(request);
      const found = find(db, params.household_id, params.connection_id);
      if (found === undefined) {
        return response(404).json(notFound);
      }
      const { state, account, connection } = found;
      const first = account.awaiting_first_statement_import;
      if (!first && upload.previewId !== undefined) {
        return response(409).json(openingBalanceAlreadyRecorded);
      }
      const read = readFile(found, upload);
      if (read.kind === "refused") {
        return response(422).json(read.problem);
      }
      if (read.kind === "conflict") {
        return response(409).json(read.problem);
      }
      if (first && upload.previewId === undefined) {
        return response(422).json(
          refused(
            "preview-required",
            "Preview required",
            "The Account's first Statement import needs the preview_id of its preview.",
          ),
        );
      }
      if (first && upload.previewId !== previewId(found, upload)) {
        return response(422).json(
          refused(
            "preview-mismatch",
            "Upload doesn't match its preview",
            "The file, the Export balance or the Connection's CSV mapping differs from the preview; preview it again.",
          ),
        );
      }

      const { currencyPlaces } = read;
      const currency = account.currency;
      const earlier = state.importedRows?.[account.account_id] ?? [];
      // Rows in a closed month are ignored, before any other test, and counted.
      const inClosedMonths = read.rows.filter(
        (row) => monthOf(row.bookingDate) < account.open_month,
      );
      const rows = read.rows.filter((row) => !inClosedMonths.includes(row));
      const repeats = rows.filter((row) =>
        earlier.some(
          (old) =>
            row.id !== undefined &&
            old.bank_transaction_id === row.id &&
            old.booking_date === row.bookingDate &&
            old.amount.amount === row.amount,
        ),
      );
      const fresh = rows.filter((row) => !repeats.includes(row));
      const suspected = fresh.filter((row) =>
        earlier.some(
          (old) =>
            old.state !== "DISCARDED" &&
            old.booking_date === row.bookingDate &&
            old.amount.amount === row.amount,
        ),
      );
      const rowsTotal = total(
        fresh.map((row) => row.amount),
        currencyPlaces,
      );
      const exportUnits = toUnits(upload.exportBalance, currencyPlaces);
      const balanceBefore = toUnits(account.balance?.amount ?? "0", currencyPlaces);
      const expected = balanceBefore + rowsTotal;
      if (!first && suspected.length === 0 && expected !== exportUnits) {
        const problem: StatementFileProblem = {
          ...refused(
            "balance-check-failed",
            "Balance check failed",
            `The Account's Opening balance and Imported transactions, with this file's new rows, come to ${fromUnits(expected, currencyPlaces)} ${currency}, but the Export balance is ${fromUnits(exportUnits, currencyPlaces)} ${currency} (difference ${fromUnits(exportUnits - expected, currencyPlaces)}). Nothing was imported: check the file, its mapping and the Export balance.`,
          ),
          expected_balance: money(fromUnits(expected, currencyPlaces), currency),
          export_balance: money(fromUnits(exportUnits, currencyPlaces), currency),
          difference: money(fromUnits(exportUnits - expected, currencyPlaces), currency),
        };
        return response.untyped(await withExactAmounts(response(422).json(problem)));
      }

      const statementImportId = crypto.randomUUID();
      const opening = exportUnits - rowsTotal;
      const recorded: StatementImport = {
        statement_import_id: statementImportId,
        connection_id: connection.connection_id,
        account_id: account.account_id,
        export_balance: money(fromUnits(exportUnits, currencyPlaces), currency),
        rows_imported: fresh.length,
        rows_skipped_as_certain_repeats: repeats.length,
        suspected_duplicates: suspected.length,
        rows_ignored_before_start_date: read.ignored,
        rows_ignored_in_closed_months: inClosedMonths.length,
        void_blocked_by: [],
        rows_total: money(fromUnits(rowsTotal, currencyPlaces), currency),
        balance_check: suspected.length > 0 ? "WAITING" : "PASSED",
        imported_at: new Date().toISOString(),
        ...(first ? { opening_balance: money(fromUnits(opening, currencyPlaces), currency) } : {}),
      };
      const newRows: ImportedRow[] = fresh.map((row) => {
        const resembled = suspected.includes(row)
          ? earlier.find(
              (old) =>
                old.state !== "DISCARDED" &&
                old.booking_date === row.bookingDate &&
                old.amount.amount === row.amount,
            )
          : undefined;
        return {
          imported_transaction_id: crypto.randomUUID(),
          statement_import_id: statementImportId,
          state: resembled === undefined ? "PENDING" : "SUSPECTED_DUPLICATE",
          line: row.line,
          booking_date: row.bookingDate,
          transaction_date: row.transactionDate,
          amount: money(row.amount, currency),
          description: row.description,
          ...(row.party === undefined ? {} : { party: row.party }),
          ...(row.bankNames === undefined ? {} : { bank_names: row.bankNames }),
          ...(row.id === undefined ? {} : { bank_transaction_id: row.id }),
          ...(resembled === undefined ? {} : { resembles_id: resembled.imported_transaction_id }),
        };
      });
      const changedAccount: Account = {
        ...account,
        awaiting_first_statement_import: false,
        balance: money(
          fromUnits(first ? exportUnits : balanceBefore + rowsTotal, currencyPlaces),
          currency,
        ),
      };
      const householdId = params.household_id;
      const openingCategory = (state.categories[householdId] ?? []).find(
        (category) => category.kind === "INTERNAL" && category.name === "Opening balance",
      );
      const transactions =
        first && openingCategory !== undefined
          ? [
              {
                transaction_id: crypto.randomUUID(),
                booking_date: account.start_date,
                transaction_date: account.start_date,
                description: "Opening balance",
                amount: money(fromUnits(opening, currencyPlaces), currency),
                category_id: openingCategory.category_id,
                category_name: openingCategory.name,
              },
              ...(state.transactions[account.account_id] ?? []),
            ]
          : state.transactions[account.account_id];
      db.write({
        ...state,
        accounts: {
          ...state.accounts,
          [householdId]: (state.accounts[householdId] ?? []).map((candidate) =>
            candidate.account_id === account.account_id ? changedAccount : candidate,
          ),
        },
        transactions: {
          ...state.transactions,
          ...(transactions === undefined ? {} : { [account.account_id]: transactions }),
        },
        statementImports: {
          ...state.statementImports,
          [connection.connection_id]: [
            ...(state.statementImports?.[connection.connection_id] ?? []),
            recorded,
          ],
        },
        statementFiles: { ...state.statementFiles, [statementImportId]: upload.fileFingerprint },
        importedRows: { ...state.importedRows, [account.account_id]: [...earlier, ...newRows] },
        // The backend raises it a little later; the mock at once.
        ...(suspected.length > 0
          ? {
              notifications: {
                ...state.notifications,
                [householdId]: [
                  {
                    notification_id: crypto.randomUUID(),
                    kind: "SUSPECTED_DUPLICATES_FOUND",
                    statement_import_id: statementImportId,
                    connection_id: connection.connection_id,
                    account_id: account.account_id,
                    suspected_duplicates: suspected.length,
                    created_at: new Date().toISOString(),
                    read: false,
                  },
                  ...(state.notifications?.[householdId] ?? []),
                ],
              },
            }
          : {}),
      });
      return response.untyped(await withExactAmounts(response(201).json(recorded)));
    }),
  ];
}
