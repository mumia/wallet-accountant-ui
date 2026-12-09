import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { CategoryPicker, counterpartOf, topLevel } from "../../components/category-picker";
import { errorText, useErrorText } from "../../components/error-text";
import { MonthField, type MonthChoice } from "../../components/month-field";
import { rowLabel } from "../../components/row-label";
import { rulesQuery } from "../../components/rules";
import { useErrorToast, useInfoToast } from "../../components/toaster";
import { Button, buttonVariants } from "../../components/ui/button";
import { Card, CardContent } from "../../components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { toReviewMonths } from "../../lib/account-months";
import { isCash } from "../../lib/account-query";
import {
  commonSign,
  fitsSign,
  flattenCategories,
  isUncategorised,
  signOf,
  type AmountSign,
  type CategoryNode,
} from "../../lib/categories";
import { formatMonth, monthOf, type Month } from "../../lib/month";
import { canTakeLegOn, takesPartInTransfers } from "../../lib/transfers";
import { isHandPicked, ruleFromRow } from "./make-a-rule";
import { shownCategory, suggestionHint, type CategorySuggestion } from "./category-suggestions";
import { ReviewTable } from "./review-table";
import {
  suggestionsParams,
  suggestionsPath,
  useAllRows,
  useDecide,
  usePendingPages,
  type Decision,
  type ImportedTransaction,
  type AcceptNote,
  type Outcome,
  type TransferChoice,
} from "./to-review-query";
import { TransferSuggestionsDialog, type Suggesting } from "./transfer-suggestions-dialog";
import { useRealmId } from "../../lib/realm-id";

interface ToReviewTabProps {
  householdId: string;
  accountId: string;
  bookingMonth: MonthChoice | undefined;
  suspectedOnly: boolean;
}

/**
 * The To review tab (spec, "To review"): the month field, Suspected duplicates
 * above Pending rows, each row's Accept, Keep and Discard, and bulk actions on
 * the selected rows.
 */
export function ToReviewTab({
  householdId,
  accountId,
  bookingMonth,
  suspectedOnly,
}: ToReviewTabProps) {
  const realmId = useRealmId();
  const { t } = useTranslation("toReview");
  const { api } = useApi();
  const navigate = useNavigate();
  const { data: account } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/accounts/{account_id}",
    { params: { path: { realm_id: realmId, household_id: householdId, account_id: accountId } } },
  );
  // The route's loader has fetched them already.
  const { data: accountMonths } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/accounts/{account_id}/months",
    { params: { path: { realm_id: realmId, household_id: householdId, account_id: accountId } } },
  );
  // No month means all months: rows To review may wait in months not open yet.
  const month = bookingMonth ?? "all";
  const months = useMemo(
    () => toReviewMonths(accountMonths.items, month === "all" ? undefined : month),
    [accountMonths, month],
  );
  const params = { realmId, householdId, accountId };

  if (account.awaiting_first_statement_import) {
    return (
      <Card>
        <CardContent className="grid justify-items-start gap-3">
          <p>{t("awaiting")}</p>
          <Link
            to="/realms/$realmId/households/$householdId/accounts/$accountId/statement-imports/new"
            params={params}
            className={buttonVariants()}
          >
            {t("importFirst")}
          </Link>
        </CardContent>
      </Card>
    );
  }

  const show = (search: { booking_month?: MonthChoice; state?: "SUSPECTED_DUPLICATE" }) =>
    navigate({
      to: "/realms/$realmId/households/$householdId/accounts/$accountId/to-review",
      params,
      search,
    });

  return (
    <section aria-label={t("title")} className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <MonthField
          value={month}
          months={months}
          onValueChange={(choice) =>
            void show({
              booking_month: choice,
              ...(suspectedOnly ? { state: "SUSPECTED_DUPLICATE" } : {}),
            })
          }
        />
        {suspectedOnly && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {t("suspectedOnly")}
            <Button variant="outline" size="sm" onClick={() => void show({ booking_month: month })}>
              {t("showEverything")}
            </Button>
          </p>
        )}
      </div>
      <ReviewLists
        // A new month or filter starts the lists and the selection over.
        key={`${month}-${String(suspectedOnly)}`}
        householdId={householdId}
        accountId={accountId}
        openMonth={account.open_month as Month}
        month={month === "all" ? undefined : month}
        suspectedOnly={suspectedOnly}
        onShowAll={() => void show({ booking_month: "all" })}
      />
    </section>
  );
}

const noTransfers: readonly TransferChoice[] = [];

function uncategorisedId(categories: CategoryNode[] | undefined): string | undefined {
  return flattenCategories(categories ?? []).find(isUncategorised)?.id;
}

/** Rows in API order: Booking date, then as they came. */
function byBookingDate(rows: ImportedTransaction[]): ImportedTransaction[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => a.row.booking_date.localeCompare(b.row.booking_date) || a.index - b.index)
    .map(({ row }) => row);
}

function ReviewLists({
  householdId,
  accountId,
  openMonth,
  month,
  suspectedOnly,
  onShowAll,
}: {
  householdId: string;
  accountId: string;
  openMonth: Month;
  month: Month | undefined;
  suspectedOnly: boolean;
  onShowAll: () => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("toReview");
  const { t: tCommon } = useTranslation();
  const { api, fetchClient } = useApi();
  const categories = api.useQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/categories",
    {
      params: { path: { realm_id: realmId, household_id: householdId } },
    },
  ).data?.items;
  const accounts = api.useQuery("get", "/realms/{realm_id}/households/{household_id}/accounts", {
    params: { path: { realm_id: realmId, household_id: householdId } },
  }).data?.items;
  // Names a suggestion's Rules; until they load, a Rule's badge says "Rule".
  const rules = useQuery(rulesQuery(fetchClient, realmId, householdId)).data;
  const queryClient = useQueryClient();
  const suspectedQuery = useAllRows(householdId, accountId, "SUSPECTED_DUPLICATE", month, true);
  const pendingMonth = useAllRows(
    householdId,
    accountId,
    "PENDING",
    month,
    month !== undefined && !suspectedOnly,
  );
  const pendingPages = usePendingPages(
    householdId,
    accountId,
    month === undefined && !suspectedOnly,
  );
  const decide = useDecide(householdId, accountId);
  const errorToast = useErrorToast();
  const infoToast = useInfoToast();
  const navigate = useNavigate();
  const suspectedHelpId = useId();

  // What the User did, shown at once, until the refetched lists say the same.
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [kept, setKept] = useState<ReadonlyMap<string, ImportedTransaction>>(new Map());
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [chosen, setChosen] = useState<ReadonlyMap<string, string>>(new Map());
  // A Category for every selected row, or none for each row's own.
  const [bulkCategory, setBulkCategory] = useState<string>();
  const [toDiscard, setToDiscard] = useState<ImportedTransaction[]>();
  const [suggesting, setSuggesting] = useState<Suggesting>();

  const uncategorised = uncategorisedId(categories);
  const flatCategories = useMemo(() => flattenCategories(categories ?? []), [categories]);
  const kindOf = (categoryId: string) => flatCategories.find(({ id }) => id === categoryId)?.kind;
  // Make a Rule (spec, "Make a Rule from a row"): the new Rule form, pre-filled from the row.
  const makeRule = (row: ImportedTransaction, categoryId: string | undefined) =>
    void navigate({
      to: "/realms/$realmId/households/$householdId/rules/new",
      params: { realmId, householdId },
      search: ruleFromRow(row, categoryId, kindOf),
    });
  // A Pending row booked after the open month waits for its month to open. A
  // Suspected duplicate there can still be kept or Discarded.
  const lockOf = (row: ImportedTransaction) => {
    const rowMonth = monthOf(row.booking_date);
    return row.state === "PENDING" && rowMonth > openMonth
      ? t("notOpenYet", { month: formatMonth(rowMonth) })
      : undefined;
  };
  // The member's pick, else the one suggestion, else Uncategorised: a
  // refetch moves only pre-selections, never a pick.
  const categoryOf = (row: ImportedTransaction) =>
    shownCategory(row, chosen.get(row.imported_transaction_id), uncategorised);
  const hintOf = (row: ImportedTransaction) => suggestionHint(row, categoryOf(row), uncategorised);
  const ruleNames = new Map((rules ?? []).map(({ rule_id, name }) => [rule_id, name]));
  const suggestionLabel = ({ source, rule_ids }: CategorySuggestion) => {
    switch (source) {
      case "RULE":
        return rules === undefined
          ? t("suggested.ruleUnnamed")
          : t("suggested.rule", {
              names: (rule_ids ?? [])
                .map((id) => ruleNames.get(id) ?? t("suggested.deletedRule"))
                .join(", "),
            });
      case "LEARNED":
        return t("suggested.learned");
      case "SIMILAR":
        return t("suggested.similar");
      default:
        return source;
    }
  };
  // A row is a Transfer with another cash, bank or credit card Account in its
  // currency (statement-transfers spec, "Accept as Transfer to a bank or card
  // Account"): cash first, then bank and card, each by name. A cash Account
  // must have started by the row's Transaction date, the date its leg is
  // booked on; a bank or card Account gets no leg from this Accept, so any
  // date fits it. A loan or crypto wallet takes no part, on either side: its
  // own rows get no Transfer group at all.
  // Built once per currency and cash start date, so each row's picker gets the
  // same list from render to render: the one for the latest start by the row's.
  const transfersByCurrency = useMemo(() => {
    const byCurrency = new Map<string, { from: string; list: TransferChoice[] }[]>();
    const own = accounts?.find(({ account_id }) => account_id === accountId);
    if (own !== undefined && !takesPartInTransfers(own)) {
      return byCurrency;
    }
    const others = (accounts ?? [])
      .filter((account) => account.account_id !== accountId && takesPartInTransfers(account))
      .sort((a, b) => Number(!isCash(a)) - Number(!isCash(b)) || a.name.localeCompare(b.name));
    for (const currency of new Set(others.map((account) => account.currency))) {
      const inCurrency = others.filter((account) => account.currency === currency);
      // "" comes before every date: before any cash Account started, only
      // bank and card Accounts are offered.
      const starts = [
        "",
        ...new Set(inCurrency.filter(isCash).map(({ start_date }) => start_date)),
      ].sort();
      byCurrency.set(
        currency,
        starts.map((from) => ({
          from,
          list: inCurrency.filter((account) => canTakeLegOn(account, from)),
        })),
      );
    }
    return byCurrency;
  }, [accounts, accountId]);
  const transfersOf = (row: ImportedTransaction): readonly TransferChoice[] =>
    (transfersByCurrency.get(row.amount.currency) ?? []).findLast(
      ({ from }) => from <= row.transaction_date,
    )?.list ?? noTransfers;

  const suspectedRows = (suspectedQuery.data ?? []).filter(
    ({ imported_transaction_id: id }) => !removed.has(id) && !kept.has(id),
  );
  const loadedPending =
    month === undefined
      ? (pendingPages.data?.pages.flatMap(({ items }) => items) ?? [])
      : (pendingMonth.data ?? []);
  const pendingIds = new Set(loadedPending.map(({ imported_transaction_id: id }) => id));
  const pendingRows = byBookingDate([
    ...loadedPending.filter(({ imported_transaction_id: id }) => !removed.has(id)),
    ...[...kept.values()].filter(({ imported_transaction_id: id }) => !pendingIds.has(id)),
  ]);
  const visible = new Map(
    [...suspectedRows, ...(suspectedOnly ? [] : pendingRows)].map((row) => [
      row.imported_transaction_id,
      row,
    ]),
  );
  const selectedRows = [...selected].flatMap((id) => {
    const row = visible.get(id);
    return row === undefined ? [] : [row];
  });
  // A bulk Category fits every selected row's sign (spec, "The sign rule"): a
  // selection mixing money out and in can only be Accepted as Uncategorised,
  // or each with its own Category, which the sign rule doesn't limit. A bulk
  // Category that stops fitting goes back to each row's own.
  const bulkSign = commonSign(selectedRows.map(({ amount }) => amount.amount));
  const bulkFits = (categoryId: string) => {
    const category = flattenCategories(categories ?? []).find(({ id }) => id === categoryId);
    return (
      category === undefined ||
      (bulkSign === "mixed" ? isUncategorised(category) : fitsSign(category, bulkSign))
    );
  };
  if (bulkCategory !== undefined && !bulkFits(bulkCategory)) {
    setBulkCategory(undefined);
  }

  /** Decides the rows; `note` tells a single Accept's toast what else happened. */
  const run = async (
    decision: Decision,
    rows: ImportedTransaction[],
    category?: string,
    note?: AcceptNote,
  ) => {
    const ids = rows.map(({ imported_transaction_id: id }) => id);
    const sent = (row: ImportedTransaction) =>
      decision === "accept" ? (category ?? categoryOf(row)) : undefined;
    // A single Accept's Category, which its toast may offer to make a Rule of.
    const [only] = rows;
    const accepted = rows.length === 1 && only !== undefined ? sent(only) : undefined;
    const without = (set: ReadonlySet<string>) =>
      new Set([...set].filter((id) => !ids.includes(id)));
    setBusy((current) => new Set([...current, ...ids]));
    if (decision === "keep") {
      setKept(
        (current) =>
          new Map([
            ...current,
            ...rows.map(
              (row) => [row.imported_transaction_id, { ...row, state: "PENDING" }] as const,
            ),
          ]),
      );
    } else {
      setRemoved((current) => new Set([...current, ...ids]));
    }
    const outcomes = await decide(decision, rows, sent);
    // The lists are refetched: they say what happened, and failed rows come back.
    setBusy(without);
    setRemoved(without);
    setKept((current) => new Map([...current].filter(([id]) => !ids.includes(id))));
    const failed = outcomes.filter(({ kind }) => kind === "failed");
    const failedIds = new Set(failed.map(({ row }) => row.imported_transaction_id));
    setSelected(
      (current) => new Set([...current].filter((id) => !ids.includes(id) || failedIds.has(id))),
    );
    report(decision, outcomes, note, accepted);
  };

  /**
   * Accept one row from its own button. A Transfer first asks for the
   * counterpart's suggestions: with none it Accepts at once, recording the
   * cash leg for a cash Account, or leaving the row's leg In transit for a
   * bank or card Account; with some the member picks in the dialog.
   */
  const acceptRow = async (row: ImportedTransaction) => {
    const counterpartId = counterpartOf(categoryOf(row) ?? null);
    const counterpart = transfersOf(row).find(({ account_id }) => account_id === counterpartId);
    if (counterpart === undefined) {
      await run("accept", [row]);
      return;
    }
    const id = row.imported_transaction_id;
    setBusy((current) => new Set([...current, id]));
    try {
      const { legs, imported_transactions: importedTransactions } = await queryClient.query({
        ...api.queryOptions(
          "get",
          suggestionsPath,
          suggestionsParams(realmId, householdId, id, counterpart.account_id),
        ),
        staleTime: 0,
      });
      if (legs.length === 0 && importedTransactions.length === 0) {
        await run(
          "accept",
          [row],
          undefined,
          isCash(counterpart) ? undefined : { inTransitTo: counterpart.name },
        );
      } else {
        setSuggesting({ row, counterpart });
      }
    } catch (error) {
      const { title, detail } = errorText(error, tCommon);
      errorToast(
        t("failed.accept", { row: rowLabel(row) }),
        detail === undefined ? title : `${title}: ${detail}`,
      );
    } finally {
      setBusy((current) => new Set([...current].filter((busyId) => busyId !== id)));
    }
  };

  const viewTransactions = {
    label: t("viewInTransactions"),
    onClick: () =>
      void navigate({
        to: "/realms/$realmId/households/$householdId/accounts/$accountId/transactions",
        params: { realmId, householdId, accountId },
      }),
  };

  /** `accepted`: the Category a single Accept sent. */
  const report = (
    decision: Decision,
    outcomes: Outcome[],
    note?: AcceptNote,
    accepted?: string,
  ) => {
    const done = outcomes.filter(({ kind }) => kind === "done").length;
    const failed = outcomes.filter((outcome) => outcome.kind === "failed");
    const conflicts = outcomes.filter((outcome) => outcome.kind === "conflict");
    if (outcomes.length === 1) {
      const [outcome] = outcomes;
      if (outcome === undefined) {
        return;
      }
      const label = rowLabel(outcome.row);
      if (outcome.kind === "done" && decision === "accept" && note !== undefined) {
        if ("inTransitTo" in note) {
          const way = signOf(outcome.row.amount.amount) === "in" ? "inTransitFrom" : "inTransitTo";
          infoToast(t(`outcome.${way}`, { account: note.inTransitTo }), viewTransactions);
        } else {
          infoToast(
            t("outcome.acceptedBoth", {
              row: outcome.row.description,
              account: note.pairedWith.account,
              other: note.pairedWith.description,
            }),
            viewTransactions,
          );
        }
      } else if (outcome.kind === "done" && decision === "accept") {
        // A Category the member chose is recorded as Manual: offer a Rule for it.
        const { row } = outcome;
        infoToast(
          t("outcome.accept", { count: 1 }),
          viewTransactions,
          undefined,
          isHandPicked(row, accepted, flatCategories)
            ? {
                label: t("makeRuleFromToast"),
                onClick: () => {
                  makeRule(row, accepted);
                },
              }
            : undefined,
        );
      } else if (outcome.kind === "conflict") {
        // Someone else decided it first: the server says how, and the row stays gone.
        infoToast(errorText(outcome.error, tCommon).title, undefined, label);
      } else if (outcome.kind === "failed") {
        const { title, detail } = errorText(outcome.error, tCommon);
        errorToast(
          t(`failed.${decision}`, { row: label }),
          detail === undefined ? title : `${title}: ${detail}`,
        );
      }
      return;
    }
    const summary = [
      ...(done > 0 ? [t(`outcome.${decision}`, { count: done })] : []),
      ...(failed.length > 0 ? [t("outcome.failed", { count: failed.length })] : []),
      ...(conflicts.length > 0 ? [t("outcome.conflict", { count: conflicts.length })] : []),
    ].join(", ");
    const [firstFailure] = failed;
    if (firstFailure !== undefined) {
      const { title, detail } = errorText(firstFailure.error, tCommon);
      errorToast(
        summary,
        `${rowLabel(firstFailure.row)}: ${detail === undefined ? title : `${title}: ${detail}`}`,
      );
    } else {
      infoToast(summary, decision === "accept" && done > 0 ? viewTransactions : undefined);
    }
  };

  const pendingLoading = suspectedOnly
    ? false
    : month === undefined
      ? pendingPages.isPending
      : pendingMonth.isPending;
  const loadError =
    suspectedQuery.error ??
    (suspectedOnly ? null : month === undefined ? pendingPages.error : pendingMonth.error);
  if (suspectedQuery.isPending || pendingLoading) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t("loading")}
      </p>
    );
  }
  if (loadError !== null) {
    return (
      <LoadFailed
        error={loadError}
        onRetry={() => {
          void suspectedQuery.refetch();
          void (month === undefined ? pendingPages.refetch() : pendingMonth.refetch());
        }}
      />
    );
  }

  const nothing = suspectedRows.length === 0 && (suspectedOnly || pendingRows.length === 0);
  const allSuspected =
    selectedRows.length > 0 && selectedRows.every(({ state }) => state === "SUSPECTED_DUPLICATE");
  const allPending =
    selectedRows.length > 0 && selectedRows.every(({ state }) => state === "PENDING");

  return (
    <>
      <BulkBar
        count={selectedRows.length}
        categories={categories}
        sign={bulkSign}
        category={bulkCategory ?? topLevel}
        onCategoryChange={(categoryId) => {
          setBulkCategory(categoryId === topLevel ? undefined : categoryId);
        }}
        canAccept={allPending}
        canKeep={allSuspected}
        // Without a bulk Category, each row with what its own picker shows.
        onAccept={() => void run("accept", selectedRows, bulkCategory)}
        onKeep={() => void run("keep", selectedRows)}
        onDiscard={() => {
          setToDiscard(selectedRows);
        }}
        onClear={() => {
          setSelected(new Set());
        }}
      />
      {nothing && (
        <Empty
          householdId={householdId}
          accountId={accountId}
          month={month}
          suspectedOnly={suspectedOnly}
          onShowAll={onShowAll}
        />
      )}
      {suspectedRows.length > 0 && (
        <section aria-labelledby={`${suspectedHelpId}-title`} className="grid gap-2">
          <h2 id={`${suspectedHelpId}-title`} className="text-lg font-semibold">
            {t("sections.suspected")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("suspectedHelp")}</p>
          <Card className="py-0">
            <CardContent className="px-0">
              <ReviewTable
                section="suspected"
                rows={suspectedRows}
                selected={selected}
                onSelectionChange={setSelected}
                busy={busy}
                onKeep={(row) => void run("keep", [row])}
                onDiscard={(row) => {
                  setToDiscard([row]);
                }}
              />
            </CardContent>
          </Card>
        </section>
      )}
      {!suspectedOnly && pendingRows.length > 0 && (
        <section aria-labelledby={`${suspectedHelpId}-pending`} className="grid gap-2">
          <h2 id={`${suspectedHelpId}-pending`} className="text-lg font-semibold">
            {t("sections.pending")}
          </h2>
          {month === undefined && (
            <p role="status" className="text-sm text-muted-foreground">
              {pendingPages.hasNextPage
                ? t("showingSoFar", { count: pendingRows.length })
                : t("showingAll", { count: pendingRows.length })}
            </p>
          )}
          <Card className="py-0">
            <CardContent className="px-0">
              <ReviewTable
                section="pending"
                rows={pendingRows}
                selected={selected}
                onSelectionChange={setSelected}
                busy={busy}
                categories={categories}
                categoryOf={categoryOf}
                transfersOf={transfersOf}
                lockOf={lockOf}
                onCategoryChange={(row, categoryId) => {
                  setChosen(
                    (current) => new Map([...current, [row.imported_transaction_id, categoryId]]),
                  );
                }}
                hintOf={hintOf}
                suggestionLabel={suggestionLabel}
                onAccept={(row) => void acceptRow(row)}
                onDiscard={(row) => {
                  setToDiscard([row]);
                }}
                onMakeRule={(row) => {
                  makeRule(row, categoryOf(row));
                }}
                virtual={month === undefined}
                onNearEnd={() => {
                  if (pendingPages.hasNextPage && !pendingPages.isFetchingNextPage) {
                    void pendingPages.fetchNextPage();
                  }
                }}
              />
            </CardContent>
          </Card>
        </section>
      )}
      <TransferSuggestionsDialog
        householdId={householdId}
        accountId={accountId}
        suggesting={suggesting}
        onClose={() => {
          setSuggesting(undefined);
        }}
        onAccepted={(row, note) => {
          setSuggesting(undefined);
          setSelected(
            (current) => new Set([...current].filter((id) => id !== row.imported_transaction_id)),
          );
          report("accept", [{ row, kind: "done" }], note);
        }}
      />
      <DiscardDialog
        rows={toDiscard}
        onCancel={() => {
          setToDiscard(undefined);
        }}
        onConfirm={(rows) => {
          setToDiscard(undefined);
          void run("discard", rows);
        }}
      />
    </>
  );
}

function BulkBar({
  count,
  categories,
  sign,
  category,
  onCategoryChange,
  canAccept,
  canKeep,
  onAccept,
  onKeep,
  onDiscard,
  onClear,
}: {
  count: number;
  categories: CategoryNode[] | undefined;
  sign: AmountSign | "mixed" | undefined;
  category: string | undefined;
  onCategoryChange: (categoryId: string) => void;
  canAccept: boolean;
  canKeep: boolean;
  onAccept: () => void;
  onKeep: () => void;
  onDiscard: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation("toReview");
  const labelId = useId();
  const hintId = useId();
  const mixed = sign === "mixed";
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className={
        count === 0
          ? "contents"
          : "flex flex-wrap items-center gap-2 rounded-lg border bg-muted/50 p-2"
      }
    >
      <span id={labelId} className="sr-only">
        {t("bulk.label")}
      </span>
      {/* Always in the page, so each change of the count is announced. */}
      <p role="status" className={count === 0 ? "sr-only" : "px-1 text-sm font-medium"}>
        {count > 0 ? t("selected", { count }) : ""}
      </p>
      {count > 0 && (
        <>
          {canAccept && categories !== undefined && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm">{t("bulk.acceptAs")}</span>
              <div className="min-w-56">
                <CategoryPicker
                  id="bulk-category"
                  label={{ text: t("bulk.categoryForSelected") }}
                  categories={categories}
                  topLevelLabel={t("bulk.eachRow")}
                  {...(mixed ? { kinds: [] } : { sign })}
                  value={category ?? null}
                  aria-describedby={mixed ? hintId : undefined}
                  onValueChange={(categoryId) => {
                    if (categoryId !== null) {
                      onCategoryChange(categoryId);
                    }
                  }}
                />
              </div>
              <Button size="sm" onClick={onAccept}>
                {t("bulk.accept")}
              </Button>
              {mixed && (
                <p id={hintId} className="basis-full px-1 text-sm text-muted-foreground">
                  {t("bulk.oneDirection")}
                </p>
              )}
            </div>
          )}
          {canKeep && (
            <Button size="sm" variant="outline" onClick={onKeep}>
              {t("bulk.keep")}
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onDiscard}>
            {t("bulk.discard")}
          </Button>
          <Button size="sm" variant="ghost" onClick={onClear}>
            {t("bulk.clear")}
          </Button>
        </>
      )}
    </div>
  );
}

/** One dialog for Discarding one row or many, since Discard is final. */
function DiscardDialog({
  rows,
  onCancel,
  onConfirm,
}: {
  rows: ImportedTransaction[] | undefined;
  onCancel: () => void;
  onConfirm: (rows: ImportedTransaction[]) => void;
}) {
  const { t } = useTranslation("toReview");
  const count = rows?.length ?? 0;
  return (
    <Dialog
      open={rows !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          onCancel();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("discardDialog.title", { count })}</DialogTitle>
          <DialogDescription>{t("discardDialog.description")}</DialogDescription>
        </DialogHeader>
        {rows !== undefined && count <= 5 && (
          <ul className="grid gap-1 text-sm">
            {rows.map((row) => (
              <li key={row.imported_transaction_id}>{rowLabel(row)}</li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            {t("discardDialog.cancel")}
          </DialogClose>
          <Button
            onClick={() => {
              if (rows !== undefined) {
                onConfirm(rows);
              }
            }}
          >
            {t("discardDialog.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Empty({
  householdId,
  accountId,
  month,
  suspectedOnly,
  onShowAll,
}: {
  householdId: string;
  accountId: string;
  month: Month | undefined;
  suspectedOnly: boolean;
  onShowAll: () => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("toReview");
  const params = { realmId, householdId, accountId };
  return (
    <Card>
      <CardContent className="grid justify-items-start gap-3">
        {suspectedOnly ? (
          // "Show everything" is beside the month field already.
          <p>{t("empty.noSuspected")}</p>
        ) : month === undefined ? (
          <>
            <p>{t("empty.none")}</p>
            <Link
              to="/realms/$realmId/households/$householdId/accounts/$accountId/transactions"
              params={params}
              className={buttonVariants({ variant: "outline" })}
            >
              {t("empty.goToTransactions")}
            </Link>
          </>
        ) : (
          <>
            <p>{t("empty.month", { month: formatMonth(month) })}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={onShowAll}>
                {t("empty.showAllMonths")}
              </Button>
              <Link
                to="/realms/$realmId/households/$householdId/accounts/$accountId/months/$bookingMonth"
                params={{ ...params, bookingMonth: month }}
                className={buttonVariants({ variant: "outline" })}
              >
                {t("empty.goToMonth", { month: formatMonth(month) })}
              </Link>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function LoadFailed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation();
  const { title, detail } = useErrorText(error);
  return (
    <Card>
      <CardContent className="grid justify-items-start gap-2">
        <div role="alert" className="grid gap-1">
          <p className="font-medium">{title}</p>
          {detail !== undefined && <p className="text-sm text-muted-foreground">{detail}</p>}
        </div>
        <Button variant="outline" onClick={onRetry}>
          {t("errors.tryAgain")}
        </Button>
      </CardContent>
    </Card>
  );
}
