import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import { cn } from "cn";
import { EllipsisIcon, LockIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { errorStatus } from "../../api/problem";
import { unwrap } from "../../api/unwrap";
import { CategoryPicker } from "../../components/category-picker";
import { errorText } from "../../components/error-text";
import { mediumDate, rowLabel } from "../../components/row-label";
import { useErrorToast } from "../../components/toaster";
import { useWindowRows } from "../../components/use-window-rows";
import { Button } from "../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import {
  flattenCategories,
  isUncategorised,
  signOf,
  type CategoryNode,
  type FlatCategory,
} from "../../lib/categories";
import { formatDateShort, type IsoDate } from "../../lib/date";
import { formatMonth, monthOf, type Month } from "../../lib/month";
import { formatMoney } from "../../lib/money";
import {
  isInTransit,
  isMatched,
  isTransferLeg,
  transferWay,
  unmatchBlock,
} from "../../lib/transfers";
import { MatchDialog } from "./match-dialog";
import { ReverseDialog } from "./reverse-dialog";
import { UnmatchDialog } from "./unmatch-dialog";
import { transactionsKey, useChangeCategory, type AccountTransaction } from "./transactions-query";
import { useRealmId } from "../../lib/realm-id";

const features = tableFeatures({});
const column = createColumnHelper<typeof features, AccountTransaction>();
const rowHeight = 57;
const columnCount = 5;

/** A reversal or a reversed original: muted, its Category fixed, never Uncategorised. */
export function isReversalPair(transaction: AccountTransaction): boolean {
  return (
    transaction.reversal_of_transaction_id !== undefined ||
    transaction.reversed_by_transaction_id !== undefined
  );
}

/**
 * The Opening balance Transaction, recognised by its Internal "Opening
 * balance" Category: only voiding the first Statement import changes it.
 */
function isOpeningBalance(
  transaction: AccountTransaction,
  category: FlatCategory | undefined,
): boolean {
  return category === undefined
    ? transaction.category_name === "Opening balance"
    : category.kind === "INTERNAL" && category.name === "Opening balance";
}

/** What a row's ⋯ menu offers, in order. */
export type RowAction = "match" | "unmatch" | "reverse";

/**
 * A row's ⋯ menu (standalone-match spec, "The row menu"): Match… on an In
 * transit leg and Unmatch on a Matched one, in any month; Reverse… last, only
 * in the Account's open month and never on a reversal pair or the Opening
 * balance. Nothing to offer, no menu.
 */
export function rowActions(
  transaction: AccountTransaction,
  openMonth: Month,
  openingBalance: boolean,
): RowAction[] {
  const reversible =
    monthOf(transaction.booking_date) === openMonth &&
    !isReversalPair(transaction) &&
    !openingBalance;
  return [
    ...(isInTransit(transaction) ? (["match"] as const) : []),
    ...(isMatched(transaction) ? (["unmatch"] as const) : []),
    ...(reversible ? (["reverse"] as const) : []),
  ];
}

const rowId = (transactionId: string) => `transaction-${transactionId}`;

const linkClass = "text-xs font-medium underline-offset-4 hover:underline";
const badgeClass = cn(linkClass, "rounded-full border px-2 py-0.5");

/**
 * The Transaction list (spec, "Transactions"): Booking date (with the
 * Transaction date under it when different), Description, signed Amount, a
 * Category picker that saves on pick, and a row menu with Match… and Reverse…
 * where they apply (`rowActions`). A Transaction Matched to an Occurrence has a badge ("Rent · 1 Mar")
 * linking to its Scheduled transaction (scheduled-transactions spec, ticket 06). Rows before the Account's open month are in a closed month: locked,
 * and their picker never offers Uncategorised. `highlighted` is brought into
 * view and focused. `virtual` renders only the rows near the viewport, for all
 * months.
 */
export function TransactionsTable({
  householdId,
  accountId,
  transactions,
  categories,
  openMonth,
  highlighted,
  virtual = false,
  onNearEnd,
}: {
  householdId: string;
  accountId: string;
  transactions: AccountTransaction[];
  categories: CategoryNode[] | undefined;
  /** The Account's open month: the only one whose Transactions can be reversed; earlier ones are closed. */
  openMonth: Month;
  /** A Transaction to highlight, from `transaction_id` in the URL. */
  highlighted?: string | undefined;
  virtual?: boolean;
  /** Called when the last rows come near the viewport, to load more. */
  onNearEnd?: () => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("transactions");
  const { mutate: changeCategory } = useChangeCategory(householdId, accountId);
  const [reversing, setReversing] = useState<AccountTransaction | undefined>();
  const [matching, setMatching] = useState<AccountTransaction | undefined>();
  const [unmatching, setUnmatching] = useState<AccountTransaction | undefined>();
  const kinds = useMemo(
    () => new Map(flattenCategories(categories ?? []).map((category) => [category.id, category])),
    [categories],
  );
  // flexRender renders each `cell` as a component type, so new columns remount
  // every cell, losing what is being typed in a picker. They must not depend on
  // the rows: a cell reads other rows through its `table`.
  const columns = useMemo(
    () =>
      column.columns([
        column.accessor("booking_date", {
          header: () => t("columns.date"),
          cell: ({ row: { original } }) => (
            <div className="grid">
              <span>{mediumDate(original.booking_date)}</span>
              {original.transaction_date !== original.booking_date && (
                <span className="text-xs text-muted-foreground">
                  {t("transactionDate", { date: mediumDate(original.transaction_date) })}
                </span>
              )}
            </div>
          ),
        }),
        column.accessor("description", {
          header: () => t("columns.description"),
          cell: ({ row: { original }, table: current }) => {
            const reversedBy = original.reversed_by_transaction_id;
            const reversalOf = original.reversal_of_transaction_id;
            const scheduled = original.scheduled_match;
            const originalRow =
              reversalOf === undefined
                ? undefined
                : current.getRowModel().rowsById[reversalOf]?.original;
            return (
              <div className="grid justify-items-start gap-0.5">
                <span className="whitespace-normal">{original.description}</span>
                {reversedBy !== undefined && (
                  <TransactionLink
                    householdId={householdId}
                    accountId={accountId}
                    transactionId={reversedBy}
                    badge
                  >
                    {t("reversed")}
                  </TransactionLink>
                )}
                {reversalOf !== undefined && (
                  <TransactionLink
                    householdId={householdId}
                    accountId={accountId}
                    transactionId={reversalOf}
                  >
                    {originalRow === undefined
                      ? t("reversalOfUnknown")
                      : t("reversalOf", { row: rowLabel(originalRow) })}
                  </TransactionLink>
                )}
                {scheduled !== undefined && (
                  <Link
                    to="/realms/$realmId/households/$householdId/scheduled/$scheduledTransactionId"
                    params={{
                      realmId,
                      householdId,
                      scheduledTransactionId: scheduled.scheduled_transaction_id,
                    }}
                    className={badgeClass}
                  >
                    {t("scheduledMatch", {
                      name: scheduled.name,
                      date: formatDateShort(
                        scheduled.occurrence_date as IsoDate,
                        new Date().getFullYear(),
                      ),
                    })}
                  </Link>
                )}
              </div>
            );
          },
        }),
        column.accessor("amount", {
          header: () => <span className="block text-right">{t("columns.amount")}</span>,
          cell: ({ row: { original } }) => {
            const month = monthOf(original.booking_date);
            const closed = month < openMonth;
            return (
              <span className="flex items-center justify-end gap-1.5 tabular-nums">
                {closed && (
                  <span title={t("closed", { month: formatMonth(month) })}>
                    <LockIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
                    <span className="sr-only">{t("closed", { month: formatMonth(month) })}</span>
                  </span>
                )}
                {formatMoney(original.amount)}
              </span>
            );
          },
        }),
        column.accessor("category_id", {
          header: () => t("columns.category"),
          cell: ({ row: { original } }) => {
            // A Transfer leg's other side is always Account transfer.
            if (isTransferLeg(original)) {
              return (
                <TransferLegCell
                  householdId={householdId}
                  accountId={accountId}
                  transaction={original}
                />
              );
            }
            const category = kinds.get(original.category_id);
            // The Opening balance, reversals and reversed rows can't change Category.
            const fixed =
              isReversalPair(original) ||
              category === undefined ||
              (category.kind === "INTERNAL" && !isUncategorised(category));
            if (fixed || categories === undefined) {
              return <span>{original.category_name}</span>;
            }
            // A closed month's Transactions never go back to Uncategorised.
            const closed = monthOf(original.booking_date) < openMonth;
            return (
              <div className="min-w-56">
                <CategoryPicker
                  id={`category-${original.transaction_id}`}
                  label={{ text: t("categoryFor", { row: rowLabel(original) }) }}
                  categories={categories}
                  includeUncategorised={!closed || isUncategorised(category)}
                  sign={signOf(original.amount.amount)}
                  value={original.category_id}
                  onValueChange={(categoryId) => {
                    const picked = categoryId === null ? undefined : kinds.get(categoryId);
                    if (picked === undefined || picked.id === original.category_id) {
                      return;
                    }
                    changeCategory({
                      transaction: original,
                      categoryId: picked.id,
                      categoryName: picked.name,
                      uncategorised: isUncategorised(picked),
                      rowLabel: rowLabel(original),
                    });
                  }}
                />
              </div>
            );
          },
        }),
        column.display({
          id: "actions",
          header: () => <span className="sr-only">{t("columns.actions")}</span>,
          cell: ({ row: { original } }) => {
            const actions = rowActions(
              original,
              openMonth,
              isOpeningBalance(original, kinds.get(original.category_id)),
            );
            if (actions.length === 0) {
              return null;
            }
            return (
              <RowMenu
                householdId={householdId}
                accountId={accountId}
                transaction={original}
                actions={actions}
                openMonth={openMonth}
                onMatch={setMatching}
                onUnmatch={setUnmatching}
                onReverse={setReversing}
              />
            );
          },
        }),
      ]),
    [accountId, categories, changeCategory, householdId, kinds, openMonth, realmId, t],
  );

  const table = useTable({
    features,
    columns,
    data: transactions,
    getRowId: (transaction) => transaction.transaction_id,
  });
  const rows = table.getRowModel().rows;

  // All months: only the rows near the viewport are in the page.
  const { bodyRef, indexes, before, after, scrollToIndex } = useWindowRows({
    count: rows.length,
    estimate: rowHeight,
    virtual,
    onNearEnd,
  });
  const shown = indexes.map((index) => rows[index]).filter((row) => row !== undefined);

  // The highlighted row is brought into view and focused once, when it is
  // first rendered (a virtual list may need to scroll to it first).
  const toFocus = useRef(highlighted);
  useEffect(() => {
    toFocus.current = highlighted;
  }, [highlighted]);
  useEffect(() => {
    const target = toFocus.current;
    if (target === undefined) {
      return;
    }
    const element = document.getElementById(rowId(target));
    if (element !== null) {
      toFocus.current = undefined;
      element.scrollIntoView({ block: "center" });
      element.focus({ preventScroll: true });
      return;
    }
    const index = rows.findIndex(({ id }) => id === target);
    if (index !== -1) {
      scrollToIndex(index);
    }
  });

  return (
    <>
      <MatchDialog
        householdId={householdId}
        accountId={accountId}
        leg={matching}
        onClose={() => {
          setMatching(undefined);
        }}
      />
      <UnmatchDialog
        householdId={householdId}
        accountId={accountId}
        leg={unmatching}
        onClose={() => {
          setUnmatching(undefined);
        }}
      />
      <ReverseDialog
        householdId={householdId}
        accountId={accountId}
        transaction={reversing}
        onClose={() => {
          setReversing(undefined);
        }}
      />
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => (
                <TableHead key={header.id} className="first:pl-4 last:pr-4">
                  <table.FlexRender header={header} />
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody ref={bodyRef}>
          {before > 0 && (
            <tr aria-hidden="true">
              <td colSpan={columnCount} style={{ height: before }} />
            </tr>
          )}
          {shown.map((row) => (
            <TableRow
              key={row.id}
              id={rowId(row.id)}
              style={{ height: rowHeight }}
              {...(row.id === highlighted
                ? { tabIndex: -1, "aria-current": "true" as const, "data-highlighted": "" }
                : {})}
              className={cn(
                isReversalPair(row.original) && "text-muted-foreground",
                "data-highlighted:bg-primary/10 data-highlighted:outline-none",
              )}
            >
              {row.getAllCells().map((cell) => (
                <TableCell key={cell.id} className="first:pl-4 last:pr-4">
                  <table.FlexRender cell={cell} />
                </TableCell>
              ))}
            </TableRow>
          ))}
          {after > 0 && (
            <tr aria-hidden="true">
              <td colSpan={columnCount} style={{ height: after }} />
            </tr>
          )}
        </TableBody>
      </Table>
    </>
  );
}

/**
 * A row's ⋯ menu, offering `actions` (`rowActions`). Unmatch on a Match that
 * can't be removed is turned off, its reason (`unmatchBlock`) under it and
 * as its description; in a closed month the reason adds that it must be
 * reopened first, as Reverse… isn't offered there.
 */
function RowMenu({
  householdId,
  accountId,
  transaction,
  actions,
  openMonth,
  onMatch,
  onUnmatch,
  onReverse,
}: {
  householdId: string;
  accountId: string;
  transaction: AccountTransaction;
  actions: RowAction[];
  openMonth: Month;
  onMatch: (leg: AccountTransaction) => void;
  onUnmatch: (leg: AccountTransaction) => void;
  onReverse: (transaction: AccountTransaction) => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("transactions");
  const { api } = useApi();
  const reasonId = useId();
  const accounts = api.useQuery("get", "/realms/{realm_id}/households/{household_id}/accounts", {
    params: { path: { realm_id: realmId, household_id: householdId } },
  }).data?.items;
  const accountOf = (id: string | undefined) =>
    accounts?.find(({ account_id }) => account_id === id);
  const block = unmatchBlock(
    transaction,
    accountOf(accountId),
    accountOf(transaction.counterpart_account_id),
  );
  const month = monthOf(transaction.booking_date);
  const reason =
    block === undefined
      ? undefined
      : [
          t(`unmatch.blocked.${block}`),
          ...(month < openMonth ? [t("unmatch.monthClosed", { month: formatMonth(month) })] : []),
        ].join(" ");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("actionsFor", { row: rowLabel(transaction) })}
          />
        }
      >
        <EllipsisIcon aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {actions.includes("match") && (
          <DropdownMenuItem
            onClick={() => {
              onMatch(transaction);
            }}
          >
            {t("match.menu")}
          </DropdownMenuItem>
        )}
        {actions.includes("unmatch") &&
          (reason === undefined ? (
            <DropdownMenuItem
              onClick={() => {
                onUnmatch(transaction);
              }}
            >
              {t("unmatch.menu")}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              disabled
              aria-describedby={reasonId}
              className="max-w-72 flex-col items-start gap-0.5"
            >
              {t("unmatch.menu")}
              {/* Its description, not part of its name. */}
              <span
                id={reasonId}
                aria-hidden="true"
                className="text-xs whitespace-normal text-muted-foreground"
              >
                {reason}
              </span>
            </DropdownMenuItem>
          ))}
        {actions.includes("reverse") && (
          <>
            {actions.length > 1 && <DropdownMenuSeparator />}
            <DropdownMenuItem
              variant="destructive"
              onClick={() => {
                onReverse(transaction);
              }}
            >
              {t("reverse.menu")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Links to another Transaction of the list, highlighting it there: a reversed
 * original to its reversal ("Reversed", as a badge), a reversal to its original.
 */
function TransactionLink({
  householdId,
  accountId,
  transactionId,
  badge = false,
  children,
}: {
  householdId: string;
  accountId: string;
  transactionId: string;
  badge?: boolean;
  children: string;
}) {
  const realmId = useRealmId();
  return (
    <Link
      to="/realms/$realmId/households/$householdId/accounts/$accountId/transactions"
      params={{ realmId, householdId, accountId }}
      search={(previous) => ({ ...previous, transaction_id: transactionId })}
      className={badge ? badgeClass : cn(linkClass, "underline")}
    >
      {children}
    </Link>
  );
}

/**
 * A Transfer leg's Category cell (spec, "Transfer legs in Transactions"):
 * fixed text, "Transfer to Wallet" for money out or "Transfer from Bank" for
 * money in, the Counterpart's name linking to its Transactions in the leg's
 * month, and an In transit badge until the leg is Matched, a Matched badge
 * once it is (standalone-match spec, "Matched legs in Transactions").
 */
function TransferLegCell({
  householdId,
  accountId,
  transaction,
}: {
  householdId: string;
  accountId: string;
  transaction: AccountTransaction;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("transactions");
  const { api } = useApi();
  const accounts = api.useQuery("get", "/realms/{realm_id}/households/{household_id}/accounts", {
    params: { path: { realm_id: realmId, household_id: householdId } },
  });
  const counterpartId = transaction.counterpart_account_id ?? "";
  const counterpart = accounts.data?.items.find(({ account_id }) => account_id === counterpartId);
  const way = transferWay(signOf(transaction.amount.amount));
  return (
    <div className="grid justify-items-start gap-0.5">
      {counterpart === undefined ? (
        <span>{transaction.category_name}</span>
      ) : (
        <span>
          <Trans
            t={t}
            i18nKey={way === "from" ? "leg.from" : "leg.to"}
            values={{ account: counterpart.name }}
            components={{
              account: (
                <Link
                  to="/realms/$realmId/households/$householdId/accounts/$accountId/transactions"
                  params={{ realmId, householdId, accountId: counterpartId }}
                  search={{ booking_month: monthOf(transaction.booking_date) }}
                  className="font-medium underline underline-offset-4"
                />
              ),
            }}
          />
        </span>
      )}
      {isInTransit(transaction) && (
        <span className="rounded-full border px-2 py-0.5 text-xs font-medium">
          {t("leg.inTransit")}
        </span>
      )}
      {isMatched(transaction) && (
        <MatchedBadge
          householdId={householdId}
          accountId={accountId}
          transaction={transaction}
          counterpartName={counterpart?.name ?? transaction.category_name}
        />
      )}
    </div>
  );
}

/**
 * A Matched leg's badge (standalone-match spec, "Matched legs in
 * Transactions"), linking to the other leg. Its Booking date, and so the month
 * to open, is only known from `getMatch`, read on click, never per row: a
 * click opens the Counterpart's Transactions in that month with the other leg
 * highlighted. Opened in a new tab, the link shows the Counterpart in this
 * leg's month. A Match removed meanwhile (404) says so and reads this
 * Account's rows again.
 */
function MatchedBadge({
  householdId,
  accountId,
  transaction,
  counterpartName,
}: {
  householdId: string;
  accountId: string;
  transaction: AccountTransaction;
  counterpartName: string;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("transactions");
  const { t: tCommon } = useTranslation();
  const { fetchClient } = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const errorToast = useErrorToast();
  const opening = useRef(false);
  const counterpartId = transaction.counterpart_account_id ?? "";
  const matchId = transaction.match_id ?? "";

  const open = async () => {
    if (opening.current) {
      return;
    }
    opening.current = true;
    try {
      const match = unwrap(
        await fetchClient.GET("/realms/{realm_id}/households/{household_id}/matches/{match_id}", {
          params: { path: { realm_id: realmId, household_id: householdId, match_id: matchId } },
        }),
      );
      const other = match.legs.find(({ account_id }) => account_id !== accountId);
      if (other === undefined) {
        return;
      }
      await navigate({
        to: "/realms/$realmId/households/$householdId/accounts/$accountId/transactions",
        params: { realmId, householdId, accountId: other.account_id },
        search: {
          booking_month: monthOf(other.booking_date),
          transaction_id: other.transaction_id,
        },
      });
    } catch (error) {
      if (errorStatus(error) === 404) {
        errorToast(t("match.removed"));
        void queryClient.invalidateQueries({
          queryKey: transactionsKey(realmId, householdId, accountId),
        });
        return;
      }
      const { title, detail } = errorText(error, tCommon);
      errorToast(t("match.openFailed"), detail === undefined ? title : `${title}: ${detail}`);
    } finally {
      opening.current = false;
    }
  };

  return (
    <Link
      to="/realms/$realmId/households/$householdId/accounts/$accountId/transactions"
      params={{ realmId, householdId, accountId: counterpartId }}
      search={{ booking_month: monthOf(transaction.booking_date) }}
      aria-label={t("match.badgeLabel", { account: counterpartName })}
      className={badgeClass}
      onClick={(event) => {
        // A new tab or window keeps the plain link.
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        event.preventDefault();
        void open();
      }}
    >
      {t("match.badge")}
    </Link>
  );
}
