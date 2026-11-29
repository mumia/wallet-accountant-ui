import { CircleAlertIcon, InfoIcon } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { FormAlert } from "../../components/form-alert";
import { mediumDate } from "../../components/row-label";
import { Alert, AlertDescription, AlertTitle } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { useOverflowsX } from "../../lib/hooks/use-overflows-x";
import { formatMoney } from "../../lib/money";
import type { CsvMappingTest } from "./connection-query";
import { GapRow } from "./gap-row";

/** How many unreadable lines are listed; the rest are counted. */
const shownUnreadable = 20;

/**
 * "How rows will read" (spec, "CSV mapping editor"): the backend's reading of
 * the sample with the unsaved mapping, never a second parser in the browser.
 */
export function MappingTest({
  hasSample,
  result,
  stale,
  pending,
  error,
  onRun,
}: {
  hasSample: boolean;
  /** The last reading, if any. */
  result: CsvMappingTest | undefined;
  /** The mapping changed since `result` was read. */
  stale: boolean;
  pending: boolean;
  error: unknown;
  onRun: () => void;
}) {
  const { t } = useTranslation("connections");
  if (!hasSample) {
    return <p className="text-sm text-muted-foreground">{t("test.needsSample")}</p>;
  }
  return (
    <div className="grid gap-4">
      <div>
        <Button type="button" variant="outline" disabled={pending} onClick={onRun}>
          {pending ? t("test.running") : t("test.run")}
        </Button>
      </div>
      <div aria-live="polite" className="grid gap-4">
        {error !== null && error !== undefined && <FormAlert error={error} />}
        {result !== undefined && stale && (
          <Alert>
            <InfoIcon aria-hidden="true" />
            <AlertDescription>{t("test.stale")}</AlertDescription>
          </Alert>
        )}
        {result !== undefined && <TestResult result={result} />}
      </div>
    </div>
  );
}

type ParsedRow = CsvMappingTest["rows"][number];

/** The first rows read, then the last ones, with a gap for those between. */
function TestResult({ result }: { result: CsvMappingTest }) {
  const { t } = useTranslation("connections");
  const {
    rows: first,
    last_rows: last,
    readable_row_count,
    unreadable_rows,
    file_balance,
    file_balance_problem,
  } = result;
  const rows = [...first, ...last];
  const captionId = useId();
  const [scrollerRef, scrolls] = useOverflowsX();
  const notShown = readable_row_count - rows.length;
  const has = {
    transactionDate: rows.some((row) => row.transaction_date !== row.booking_date),
    valueDate: rows.some((row) => row.value_date !== undefined),
    party: rows.some((row) => row.party !== undefined),
    payer: rows.some((row) => row.bank_names?.payer !== undefined),
    payee: rows.some((row) => row.bank_names?.payee !== undefined),
    merchant: rows.some((row) => row.bank_names?.merchant !== undefined),
    bankTransactionId: rows.some((row) => row.bank_transaction_id !== undefined),
    balance: rows.some((row) => row.balance !== undefined),
  };
  // Line, Booking date, Description and Amount, then the optional ones.
  const columnCount = 4 + Object.values(has).filter(Boolean).length;
  const rowOf = (row: ParsedRow) => (
    <TableRow key={row.line}>
      <TableCell className="tabular text-right">{row.line}</TableCell>
      <TableCell>{mediumDate(row.booking_date)}</TableCell>
      {has.transactionDate && <TableCell>{mediumDate(row.transaction_date)}</TableCell>}
      {has.valueDate && (
        <TableCell>{row.value_date === undefined ? "" : mediumDate(row.value_date)}</TableCell>
      )}
      <TableCell>{row.description}</TableCell>
      {has.party && <TableCell>{row.party ?? ""}</TableCell>}
      {has.payer && <TableCell>{row.bank_names?.payer ?? ""}</TableCell>}
      {has.payee && <TableCell>{row.bank_names?.payee ?? ""}</TableCell>}
      {has.merchant && <TableCell>{row.bank_names?.merchant ?? ""}</TableCell>}
      {has.bankTransactionId && <TableCell>{row.bank_transaction_id ?? ""}</TableCell>}
      <TableCell className="tabular text-right">{formatMoney(row.amount)}</TableCell>
      {has.balance && (
        <TableCell className="tabular text-right">
          {row.balance === undefined ? "" : formatMoney(row.balance)}
        </TableCell>
      )}
    </TableRow>
  );
  return (
    <div className="grid gap-4">
      <p className="text-sm">
        {t("test.readable", { count: readable_row_count })}
        {first.length > 0 && (
          <>
            {" · "}
            {last.length === 0
              ? t("test.first", { count: first.length })
              : t("test.firstAndLast", { first: first.length, count: last.length })}
          </>
        )}
      </p>
      {file_balance !== undefined && (
        <p className="text-sm">
          {t("test.fileBalance", {
            balance: formatMoney(file_balance.amount),
            line: file_balance.line,
          })}
        </p>
      )}
      {file_balance_problem !== undefined && (
        <Alert>
          <CircleAlertIcon aria-hidden="true" />
          <AlertTitle>{t("test.fileBalanceUnknown")}</AlertTitle>
          <AlertDescription>{file_balance_problem}</AlertDescription>
        </Alert>
      )}
      {first.length > 0 && (
        <div className="max-w-full min-w-0 rounded-lg border">
          {/* With the bank's names it is often wider than the editor. Only then is it a
              region that takes focus, so it scrolls by keyboard too. */}
          <Table
            containerProps={{
              ref: scrollerRef,
              className: "rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              ...(scrolls && { role: "region", "aria-labelledby": captionId, tabIndex: 0 }),
            }}
          >
            <TableCaption id={captionId} className="sr-only">
              {last.length === 0 ? t("test.tableCaption") : t("test.tableCaptionFirstAndLast")}
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead className="text-right">{t("test.columns.line")}</TableHead>
                <TableHead>{t("test.columns.bookingDate")}</TableHead>
                {has.transactionDate && <TableHead>{t("test.columns.transactionDate")}</TableHead>}
                {has.valueDate && <TableHead>{t("test.columns.valueDate")}</TableHead>}
                <TableHead>{t("test.columns.description")}</TableHead>
                {has.party && <TableHead>{t("test.columns.party")}</TableHead>}
                {has.payer && <TableHead>{t("test.columns.payer")}</TableHead>}
                {has.payee && <TableHead>{t("test.columns.payee")}</TableHead>}
                {has.merchant && <TableHead>{t("test.columns.merchant")}</TableHead>}
                {has.bankTransactionId && (
                  <TableHead>{t("test.columns.bankTransactionId")}</TableHead>
                )}
                <TableHead className="text-right">{t("test.columns.amount")}</TableHead>
                {has.balance && (
                  <TableHead className="text-right">{t("test.columns.balance")}</TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {first.map(rowOf)}
              {last.length > 0 && notShown > 0 && (
                <GapRow columns={columnCount}>{t("test.gap", { count: notShown })}</GapRow>
              )}
              {last.map(rowOf)}
            </TableBody>
          </Table>
        </div>
      )}
      {unreadable_rows.length > 0 && (
        <Alert variant="destructive">
          <CircleAlertIcon aria-hidden="true" />
          <AlertTitle>{t("test.unreadable", { count: unreadable_rows.length })}</AlertTitle>
          <AlertDescription className="grid gap-2">
            <div className="max-w-full overflow-x-auto">
              <table className="w-full text-left text-sm text-foreground">
                <caption className="sr-only">{t("test.unreadableCaption")}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="py-1 pr-4 font-medium">
                      {t("test.columns.line")}
                    </th>
                    <th scope="col" className="py-1 font-medium">
                      {t("test.columns.reason")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {unreadable_rows.slice(0, shownUnreadable).map((row) => (
                    <tr key={row.line}>
                      <td className="tabular py-1 pr-4 align-top">{row.line}</td>
                      <td className="py-1">{row.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {unreadable_rows.length > shownUnreadable && (
              <p>{t("test.more", { count: unreadable_rows.length - shownUnreadable })}</p>
            )}
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
