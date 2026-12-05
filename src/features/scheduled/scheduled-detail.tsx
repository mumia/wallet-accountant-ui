import { useQueries, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { Button, buttonVariants } from "../../components/ui/button";
import { Card, CardContent } from "../../components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { flattenCategories } from "../../lib/categories";
import { formatDateShort, todayUtc, type IsoDate } from "../../lib/date";
import { formatMoney, formatSignedMoney, signForDisplay } from "../../lib/money";
import { addMonths, formatMonth, type Month } from "../../lib/month";
import { monthTransactionsQuery } from "../../lib/account-transactions";
import { PickTransactionDialog, StateBadge, useOccurrenceWrites } from "./occurrence-actions";
import { DetailDialogs, type DetailDialog } from "./scheduled-detail-dialogs";
import {
  latestSettled,
  matchedMonths,
  occurrenceRange,
  rangeMonths,
  rangeStep,
  termAfter,
  termOn,
} from "./scheduled-detail-model";
import {
  scheduledOccurrencesQuery,
  scheduledTransactionQuery,
  type Occurrence,
} from "./scheduled-query";
import { ExpectsCell } from "./expects-cell";
import { isEnded, type TextContext } from "./scheduled-text";

/** "This Scheduled transaction was deleted.", with the way back to the list. */
export function ScheduledGone({ householdId }: { householdId: string }) {
  const { t } = useTranslation("scheduled");
  return (
    <div className="mx-auto grid max-w-2xl gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{t("detail.gone")}</h1>
      <p>
        <Link
          to="/households/$householdId/scheduled"
          params={{ householdId }}
          search={{ tab: "scheduled-transactions" }}
          className="underline underline-offset-4"
        >
          {t("detail.back")}
        </Link>
      </p>
    </div>
  );
}

/**
 * The Scheduled transaction's page (spec, "The Scheduled transaction's
 * page"): what it expects now and next, its terms, 12 months of its
 * Occurrences with what can be done to each, and its own actions.
 */
export function ScheduledDetail({
  householdId,
  scheduledTransactionId,
  from,
}: {
  householdId: string;
  scheduledTransactionId: string;
  /** The first month of Occurrences shown. */
  from: Month | undefined;
}) {
  const { t } = useTranslation("scheduled");
  const { api, fetchClient } = useApi();
  const navigate = useNavigate();
  const deleteHintId = useId();
  const today = todayUtc();
  const currentYear = Number(today.slice(0, 4));
  const short = (date: string) => formatDateShort(date as IsoDate, currentYear);
  const range = occurrenceRange(from, today);

  const params = { params: { path: { household_id: householdId } } };
  // The route's loader has read these; the Accounts come with the shell.
  const { data: scheduled } = useSuspenseQuery(
    scheduledTransactionQuery(api, householdId, scheduledTransactionId),
  );
  const { data: occurrenceList } = useSuspenseQuery(
    scheduledOccurrencesQuery(api, householdId, scheduledTransactionId, {
      from: range.fromDate,
      until: range.untilDate,
    }),
  );
  const occurrences = occurrenceList.items;
  const { data: accounts } = api.useSuspenseQuery(
    "get",
    "/households/{household_id}/accounts",
    params,
  );
  const { data: tree } = api.useSuspenseQuery(
    "get",
    "/households/{household_id}/categories",
    params,
  );
  const accountNames = useMemo(
    () => new Map(accounts.items.map(({ account_id, name }) => [account_id, name])),
    [accounts],
  );
  const categoryPaths = useMemo(
    () => new Map(flattenCategories(tree.items).map(({ id, path }) => [id, path.join(" › ")])),
    [tree],
  );
  const names: Pick<TextContext, "accountName" | "categoryName"> = {
    accountName: (id) => accountNames.get(id),
    categoryName: (id) => categoryPaths.get(id),
  };
  const accountName = accountNames.get(scheduled.account_id) ?? t("list.deletedAccount");

  // The Matched Occurrences' Transactions, for "Matched to 2 Mar · TRF …".
  const window = scheduled.matching_window_days;
  const ledgers = [
    scheduled.account_id,
    ...new Set(
      scheduled.terms.flatMap(({ counterpart_account_id }) =>
        counterpart_account_id === undefined ? [] : [counterpart_account_id],
      ),
    ),
  ];
  const monthsRead = useQueries({
    queries: ledgers.flatMap((accountId) =>
      matchedMonths(occurrences, window).map((month) =>
        monthTransactionsQuery(fetchClient, householdId, accountId, month),
      ),
    ),
  });
  const transactions = new Map(
    monthsRead
      .flatMap(({ data }) => data ?? [])
      .map((transaction) => [transaction.transaction_id, transaction]),
  );

  const settled = latestSettled(occurrences);
  const hasSettled = settled !== undefined;
  const now = termOn(scheduled.terms, today);
  const next = termAfter(scheduled.terms, today);

  const [dialog, setDialog] = useState<DetailDialog | null>(null);
  const [picking, setPicking] = useState<Occurrence>();
  const [problems, setProblems] = useState<ReadonlyMap<string, string>>(new Map());
  const writes = useOccurrenceWrites(householdId, (occurrence, message) => {
    setProblems((previous) => new Map(previous).set(occurrence.date, message));
  });
  const write = (input: Parameters<typeof writes.run>[0]) => {
    setProblems((previous) => {
      const rest = new Map(previous);
      rest.delete(input.occurrence.date);
      return rest;
    });
    writes.run(input);
  };

  const showFrom = (month: Month) => {
    void navigate({
      to: "/households/$householdId/scheduled/$scheduledTransactionId",
      params: { householdId, scheduledTransactionId },
      search: { from: month },
      replace: true,
    });
  };

  return (
    <div className="mx-auto grid max-w-5xl gap-6">
      <div className="grid gap-2">
        <Link
          to="/households/$householdId/scheduled"
          params={{ householdId }}
          search={{ tab: "scheduled-transactions" }}
          className={buttonVariants({ variant: "link", className: "justify-self-start px-0" })}
        >
          <ChevronLeftIcon aria-hidden="true" />
          {t("detail.back")}
        </Link>
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
          {scheduled.name}
          {isEnded(scheduled, today) && (
            <span className="rounded-md border px-1.5 text-sm font-normal text-muted-foreground">
              {t("list.ended")}
            </span>
          )}
        </h1>
        <p>
          {accountName}
          {now !== undefined && (
            <>
              {" · "}
              <ExpectsCell term={now} {...names} />
            </>
          )}
          {next !== undefined && (
            <>
              {" · "}
              {t("detail.then")} <ExpectsCell term={next} {...names} />{" "}
              {t("detail.thenFrom", { date: short(next.from_date) })}
            </>
          )}
        </p>
        <p className="text-sm text-muted-foreground">
          {[
            scheduled.end_date === undefined
              ? t("detail.noEnd")
              : t("detail.ends", { date: short(scheduled.end_date) }),
            t("detail.window", { count: window }),
            ...(settled === undefined ? [] : [t("detail.settled", { date: short(settled) })]),
          ].join(" · ")}
        </p>
        <div className="flex flex-wrap gap-2 pt-2">
          <Button
            variant="outline"
            onClick={() => {
              setDialog("change");
            }}
          >
            {t("detail.actions.change")}
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setDialog("edit");
            }}
          >
            {t("detail.actions.edit")}
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setDialog("end");
            }}
          >
            {t("detail.actions.end")}
          </Button>
          <Button
            variant="outline"
            disabled={hasSettled}
            aria-describedby={hasSettled ? deleteHintId : undefined}
            onClick={() => {
              setDialog("delete");
            }}
          >
            {t("detail.actions.delete")}
          </Button>
        </div>
        {hasSettled && (
          <p id={deleteHintId} className="text-sm text-muted-foreground">
            {t("detail.delete.refused", { name: scheduled.name })}
          </p>
        )}
      </div>

      <section aria-labelledby={`${deleteHintId}-terms`} className="grid gap-2">
        <h2 id={`${deleteHintId}-terms`} className="text-lg font-semibold">
          {t("detail.terms")}
        </h2>
        <ul className="grid gap-1">
          {scheduled.terms.map((term) => (
            <li key={term.from_date}>
              {t("detail.termFrom", { date: short(term.from_date) })}{" "}
              <ExpectsCell term={term} {...names} />
              {signForDisplay(term.tolerance.amount) !== 0 &&
                ` ${t("detail.tolerance", { amount: formatMoney(term.tolerance) })}`}
              {term.party !== undefined && ` ${t("detail.party", { party: term.party })}`}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby={`${deleteHintId}-occurrences`} className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id={`${deleteHintId}-occurrences`} className="text-lg font-semibold">
            {t("detail.occurrences")}
          </h2>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("detail.earlier")}
              onClick={() => {
                showFrom(addMonths(range.from, -rangeStep));
              }}
            >
              <ChevronLeftIcon aria-hidden="true" />
            </Button>
            <span className="text-sm tabular-nums" aria-live="polite">
              {t("detail.range", {
                from: formatMonth(range.from),
                until: formatMonth(addMonths(range.from, rangeMonths - 1)),
              })}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("detail.later")}
              onClick={() => {
                showFrom(addMonths(range.from, rangeStep));
              }}
            >
              <ChevronRightIcon aria-hidden="true" />
            </Button>
          </div>
        </div>
        {occurrences.length === 0 ? (
          <p className="text-muted-foreground">
            {t("detail.noOccurrences", {
              from: short(range.fromDate),
              until: short(range.untilDate),
            })}
          </p>
        ) : (
          <Card className="py-0">
            <CardContent className="overflow-x-auto px-0">
              <Table aria-label={t("detail.occurrences")}>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">{t("detail.columns.date")}</TableHead>
                    <TableHead className="text-right">{t("detail.columns.expected")}</TableHead>
                    <TableHead>{t("detail.columns.state")}</TableHead>
                    <TableHead className="pr-4">{t("detail.columns.details")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {occurrences.map((occurrence) => {
                    const matched =
                      occurrence.transaction_id === undefined
                        ? undefined
                        : transactions.get(occurrence.transaction_id);
                    const pending = writes.pending?.occurrence.date === occurrence.date;
                    const problem = problems.get(occurrence.date);
                    const { suggestion } = occurrence;
                    return (
                      <TableRow key={occurrence.date}>
                        <TableCell className="pl-4 align-top">{short(occurrence.date)}</TableCell>
                        <TableCell className="text-right align-top tabular-nums">
                          {formatSignedMoney(occurrence.expected_amount)}
                        </TableCell>
                        <TableCell className="align-top">
                          <StateBadge state={occurrence.state} />
                        </TableCell>
                        <TableCell className="grid gap-2 pr-4 whitespace-normal">
                          {occurrence.state === "MATCHED" && (
                            <div className="flex flex-wrap items-center gap-2">
                              <span>
                                {matched === undefined
                                  ? t("detail.matchedUnknown")
                                  : t("detail.matchedTo", {
                                      date: short(matched.transaction_date),
                                      description: matched.description,
                                    })}
                              </span>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={pending}
                                onClick={() => {
                                  write({ occurrence, write: "unmatch" });
                                }}
                              >
                                {t("occurrences.unmatch")}
                              </Button>
                            </div>
                          )}
                          {occurrence.state === "SKIPPED" && (
                            <div>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={pending}
                                onClick={() => {
                                  write({ occurrence, write: "unskip" });
                                }}
                              >
                                {t("occurrences.unskip")}
                              </Button>
                            </div>
                          )}
                          {occurrence.state !== "MATCHED" && occurrence.state !== "SKIPPED" && (
                            <>
                              {suggestion !== undefined && (
                                <span className="text-sm">
                                  {t("occurrences.suggested", {
                                    date: short(suggestion.transaction_date),
                                    amount: formatSignedMoney(suggestion.amount),
                                    description: suggestion.description,
                                  })}
                                </span>
                              )}
                              <div className="flex flex-wrap gap-2">
                                {suggestion !== undefined && (
                                  <Button
                                    size="sm"
                                    disabled={pending}
                                    onClick={() => {
                                      write({
                                        occurrence,
                                        write: "match",
                                        transactionId: suggestion.transaction_id,
                                      });
                                    }}
                                  >
                                    {t("occurrences.confirm")}
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={pending}
                                  onClick={() => {
                                    setPicking(occurrence);
                                  }}
                                >
                                  {t("occurrences.pick")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={pending}
                                  onClick={() => {
                                    write({ occurrence, write: "skip" });
                                  }}
                                >
                                  {t("occurrences.skip")}
                                </Button>
                              </div>
                            </>
                          )}
                          {problem !== undefined && (
                            <p role="alert" className="text-sm text-destructive">
                              {problem}
                            </p>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </section>

      <DetailDialogs
        householdId={householdId}
        scheduled={scheduled}
        settled={settled}
        dialog={dialog}
        onOpen={setDialog}
        onClose={() => {
          setDialog(null);
        }}
      />
      <PickTransactionDialog
        householdId={householdId}
        occurrence={picking}
        windowDays={window}
        categoryId={
          picking === undefined ? undefined : termOn(scheduled.terms, picking.date)?.category_id
        }
        accountName={accountName}
        onClose={() => {
          setPicking(undefined);
        }}
      />
    </div>
  );
}
