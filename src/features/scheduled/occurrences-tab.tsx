import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { errorStatus } from "../../api/problem";
import { unwrap } from "../../api/unwrap";
import { errorText } from "../../components/error-text";
import { useErrorToast, useInfoToast } from "../../components/toaster";
import { Button, buttonVariants } from "../../components/ui/button";
import { Card, CardContent } from "../../components/ui/card";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { onAccount } from "../../lib/account-occurrences";
import { transactionsKey } from "../../lib/account-transactions";
import { formatDateShort, todayUtc, type IsoDate } from "../../lib/date";
import { formatMoney, formatSignedMoney, signForDisplay } from "../../lib/money";
import {
  PickTransactionDialog,
  StateBadge,
  SuggestionLine,
  useOccurrenceWrites,
} from "./occurrence-actions";
import {
  confirmAllItems,
  confirmAllResult,
  occurrenceKey,
  parseOccurrenceParam,
  periods,
  sectionsOf,
  untilOf,
  untilParam,
  type Period,
} from "./occurrences-model";
import { termOn } from "./scheduled-detail-model";
import {
  householdOccurrencesQuery,
  refreshAfterScheduledWrite,
  scheduledTransactionsQuery,
  type Occurrence,
} from "./scheduled-query";
import { useRealmId } from "../../lib/realm-id";

/**
 * The Occurrences tab (spec, "The Occurrences tab"): what is Overdue, Due and
 * coming up until the period's end, each with the Transaction suggested to
 * Match it, and Confirm, Pick a Transaction…, Skip, and Confirm all.
 * Filtered by an Account, it lists that Account's Occurrences, Scheduled
 * Transfers into or out of it included, and Confirm all sends only theirs.
 */
export function OccurrencesTab({
  householdId,
  period,
  highlight,
  onPeriod,
  accountId,
  onAccount: onAccountChange,
}: {
  householdId: string;
  period: Period;
  /** The `occurrence` search param: the Occurrence to scroll to and highlight. */
  highlight: string | undefined;
  onPeriod: (period: Period) => void;
  /** The `account` search param: the Account filter. */
  accountId: string | undefined;
  onAccount: (accountId: string | undefined) => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("scheduled");
  const { t: tCommon } = useTranslation();
  const { api, fetchClient } = useApi();
  const queryClient = useQueryClient();
  const infoToast = useInfoToast();
  const errorToast = useErrorToast();
  const periodId = useId();
  const accountFilterId = useId();
  const today = todayUtc();
  const currentYear = Number(today.slice(0, 4));
  const short = (date: string) => formatDateShort(date as IsoDate, currentYear);
  const until = untilOf(period, today);

  const path = { params: { path: { realm_id: realmId, household_id: householdId } } };
  // The route's loader has read these; the Accounts come with the shell.
  const { data: list } = useSuspenseQuery(
    householdOccurrencesQuery(api, realmId, householdId, untilParam(period, today)),
  );
  const { data: scheduledList } = useSuspenseQuery(
    scheduledTransactionsQuery(fetchClient, realmId, householdId),
  );
  const { data: accounts } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/accounts",
    path,
  );
  const accountNames = useMemo(
    () => new Map(accounts.items.map(({ account_id, name }) => [account_id, name])),
    [accounts],
  );
  const scheduledById = useMemo(
    () => new Map(scheduledList.map((one) => [one.scheduled_transaction_id, one])),
    [scheduledList],
  );
  const accountName = (id: string) => accountNames.get(id) ?? t("list.deletedAccount");

  const occurrences = onAccount(list.items, accountId);
  const filtered = accountId === undefined ? undefined : accountName(accountId);
  const sections = sectionsOf(occurrences);
  const toConfirm = confirmAllItems(occurrences);

  // Each row's message: a failed Confirm all's, kept until the next one, or a
  // single write's refusal, until that row is written again.
  const [messages, setMessages] = useState<ReadonlyMap<string, string>>(new Map());
  const setMessage = (key: string, message: string | undefined) => {
    setMessages((previous) => {
      const next = new Map(previous);
      if (message === undefined) {
        next.delete(key);
      } else {
        next.set(key, message);
      }
      return next;
    });
  };
  const writes = useOccurrenceWrites(householdId, (occurrence, message) => {
    setMessage(occurrenceKey(occurrence), message);
  });
  const write = (input: Parameters<typeof writes.run>[0]) => {
    setMessage(occurrenceKey(input.occurrence), undefined);
    writes.run(input);
  };
  const [picking, setPicking] = useState<Occurrence>();

  const confirmAll = useMutation({
    mutationFn: async (items: ReturnType<typeof confirmAllItems>) =>
      unwrap(
        await fetchClient.POST("/realms/{realm_id}/households/{household_id}/occurrence-matches", {
          params: { path: { realm_id: realmId, household_id: householdId } },
          body: { items },
        }),
      ),
    onSettled: () => {
      const ledgers = new Set(
        occurrences.flatMap(({ account_id, counterpart_account_id }) =>
          counterpart_account_id === undefined
            ? [account_id]
            : [account_id, counterpart_account_id],
        ),
      );
      return Promise.all([
        refreshAfterScheduledWrite(queryClient, householdId),
        ...[...ledgers].map((accountId) =>
          queryClient.invalidateQueries({
            queryKey: transactionsKey(realmId, householdId, accountId),
          }),
        ),
      ]);
    },
    onSuccess: ({ items }) => {
      const { matched, failed } = confirmAllResult(items, t);
      setMessages(failed);
      infoToast(
        failed.size === 0
          ? t("occurrences.confirmedAll", { count: matched })
          : t("occurrences.confirmedSome", { matched, failed: failed.size }),
      );
    },
    onError: (error) => {
      // Those before a 5xx may be Matched: the list is read again either way.
      const { title, detail } = errorText(error, tCommon);
      const status = errorStatus(error);
      errorToast(
        t("occurrences.confirmAllFailed"),
        status !== undefined && status >= 500
          ? t("occurrences.confirmAllFailedDetail")
          : detail === undefined
            ? title
            : `${title}: ${detail}`,
      );
    },
  });

  // `occurrence`: scroll to its row once, or say it isn't listed.
  const wanted = parseOccurrenceParam(highlight);
  const wantedKey =
    wanted === undefined ? undefined : `${wanted.scheduledTransactionId}:${wanted.date}`;
  const listed = wantedKey !== undefined && occurrences.some((o) => occurrenceKey(o) === wantedKey);
  const highlighted = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    highlighted.current?.scrollIntoView({ block: "center" });
  }, [wantedKey]);
  const notListed =
    wanted === undefined || listed ? undefined : scheduledById.get(wanted.scheduledTransactionId);

  const picked =
    picking === undefined ? undefined : scheduledById.get(picking.scheduled_transaction_id);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid w-full max-w-xs gap-2">
          <label htmlFor={periodId} className="text-sm font-medium">
            {t("occurrences.period")}
          </label>
          <NativeSelect
            id={periodId}
            className="w-full text-foreground"
            value={period}
            onChange={(event) => {
              onPeriod(event.target.value as Period);
            }}
          >
            {periods.map((id) => (
              <NativeSelectOption key={id} value={id}>
                {t(`occurrences.periods.${id}`)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="grid w-full max-w-xs gap-2">
          <label htmlFor={accountFilterId} className="text-sm font-medium">
            {t("list.filter")}
          </label>
          <NativeSelect
            id={accountFilterId}
            className="w-full text-foreground"
            value={accountId ?? ""}
            onChange={(event) => {
              const next = event.target.value;
              onAccountChange(next === "" ? undefined : next);
            }}
          >
            <NativeSelectOption value="">{t("list.allAccounts")}</NativeSelectOption>
            {accounts.items.map((account) => (
              <NativeSelectOption key={account.account_id} value={account.account_id}>
                {account.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="flex-1" />
        {toConfirm.length > 0 && (
          <Button
            aria-label={t("occurrences.confirmAllLabel", { count: toConfirm.length })}
            disabled={confirmAll.isPending}
            onClick={() => {
              confirmAll.mutate(toConfirm);
            }}
          >
            {t("occurrences.confirmAll", { count: toConfirm.length })}
          </Button>
        )}
      </div>

      {notListed !== undefined && wanted !== undefined && (
        <p role="status" className="text-sm">
          {t("occurrences.notListed", { name: notListed.name, date: short(wanted.date) })}{" "}
          <Link
            to="/realms/$realmId/households/$householdId/scheduled/$scheduledTransactionId"
            params={{ realmId, householdId, scheduledTransactionId: wanted.scheduledTransactionId }}
            className="underline underline-offset-4"
          >
            {t("occurrences.notListedLink", { name: notListed.name })}
          </Link>
        </p>
      )}

      {scheduledList.length === 0 ? (
        <Card>
          <CardContent className="grid justify-items-start gap-4">
            <p>{t("list.empty")}</p>
            <Link
              to="/realms/$realmId/households/$householdId/scheduled/new"
              params={{ realmId, householdId }}
              className={buttonVariants({ variant: "outline" })}
            >
              <PlusIcon aria-hidden="true" />
              {t("add")}
            </Link>
          </CardContent>
        </Card>
      ) : sections.length === 0 ? (
        <p className="text-muted-foreground">
          {filtered === undefined
            ? t("occurrences.empty", { date: short(until) })
            : t("occurrences.emptyFiltered", { account: filtered, date: short(until) })}
        </p>
      ) : (
        sections.map(({ state, items }) => {
          const headingId = `${periodId}-${state}`;
          const section = t(`occurrences.sections.${state}`, { date: short(until) });
          return (
            <section key={state} aria-labelledby={headingId} className="grid gap-2">
              <h2 id={headingId} className="text-lg font-semibold">
                {t("occurrences.sectionLabel", { section, count: items.length })}
              </h2>
              <Card className="py-0">
                <CardContent className="overflow-x-auto px-0">
                  <Table aria-label={section}>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-4">{t("occurrences.columns.date")}</TableHead>
                        <TableHead>{t("occurrences.columns.name")}</TableHead>
                        <TableHead>{t("occurrences.columns.account")}</TableHead>
                        <TableHead className="text-right">
                          {t("occurrences.columns.expected")}
                        </TableHead>
                        <TableHead className="pr-4">
                          <span className="sr-only">{t("occurrences.columns.actions")}</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {items.map((occurrence) => {
                        const key = occurrenceKey(occurrence);
                        const isWanted = key === wantedKey;
                        const pending =
                          writes.pending !== undefined &&
                          occurrenceKey(writes.pending.occurrence) === key;
                        const disabled = pending || confirmAll.isPending;
                        const message = messages.get(key);
                        const { suggestion, counterpart_account_id } = occurrence;
                        const moneyIn = signForDisplay(occurrence.expected_amount.amount) === 1;
                        const account =
                          counterpart_account_id === undefined
                            ? accountName(occurrence.account_id)
                            : moneyIn
                              ? `${accountName(counterpart_account_id)} → ${accountName(occurrence.account_id)}`
                              : `${accountName(occurrence.account_id)} → ${accountName(counterpart_account_id)}`;
                        return (
                          <TableRow
                            key={key}
                            ref={isWanted ? highlighted : undefined}
                            aria-current={isWanted ? "true" : undefined}
                            className={isWanted ? "bg-accent" : undefined}
                          >
                            <TableCell className="pl-4 align-top">
                              {short(occurrence.date)}
                            </TableCell>
                            <TableCell className="grid gap-1 whitespace-normal">
                              <span className="inline-flex flex-wrap items-center gap-2">
                                <Link
                                  to="/realms/$realmId/households/$householdId/scheduled/$scheduledTransactionId"
                                  params={{
                                    realmId,
                                    householdId,
                                    scheduledTransactionId: occurrence.scheduled_transaction_id,
                                  }}
                                  className="font-medium underline-offset-4 hover:underline"
                                >
                                  {occurrence.name}
                                </Link>
                                <StateBadge state={occurrence.state} />
                              </span>
                              {suggestion !== undefined && (
                                <SuggestionLine suggestion={suggestion} />
                              )}
                              {message !== undefined && (
                                <p role="alert" className="text-sm text-destructive">
                                  {message}
                                </p>
                              )}
                            </TableCell>
                            <TableCell className="align-top whitespace-normal">{account}</TableCell>
                            <TableCell className="text-right align-top tabular-nums">
                              {formatSignedMoney(occurrence.expected_amount)}
                              {signForDisplay(occurrence.tolerance.amount) !== 0 && (
                                <span className="block text-xs text-muted-foreground">
                                  {t("occurrences.tolerance", {
                                    amount: formatMoney(occurrence.tolerance),
                                  })}
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="pr-4 align-top">
                              <div className="flex flex-wrap justify-end gap-2">
                                {suggestion !== undefined && (
                                  <Button
                                    size="sm"
                                    disabled={disabled}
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
                                  disabled={disabled}
                                  onClick={() => {
                                    setPicking(occurrence);
                                  }}
                                >
                                  {t("occurrences.pick")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={disabled}
                                  onClick={() => {
                                    write({ occurrence, write: "skip" });
                                  }}
                                >
                                  {t("occurrences.skip")}
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </section>
          );
        })
      )}

      <PickTransactionDialog
        householdId={householdId}
        occurrence={picking}
        windowDays={picked?.matching_window_days ?? 0}
        categoryId={
          picking === undefined || picked === undefined
            ? undefined
            : termOn(picked.terms, picking.date)?.category_id
        }
        accountName={picking === undefined ? "" : accountName(picking.account_id)}
        onClose={() => {
          setPicking(undefined);
        }}
      />
    </div>
  );
}
