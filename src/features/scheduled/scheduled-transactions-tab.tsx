import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useId, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { buttonVariants } from "../../components/ui/button";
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
import { flattenCategories } from "../../lib/categories";
import { formatDateShort, todayUtc, type IsoDate } from "../../lib/date";
import { scheduledTransactionsQuery } from "./scheduled-query";
import { ExpectsCell } from "./expects-cell";
import { isEnded, termInForce } from "./scheduled-text";
import { useRealmId } from "../../lib/realm-id";

/**
 * The Scheduled transactions tab (spec, "The Scheduled transactions tab"):
 * each one by name, with its Account, what it expects now and its next
 * Occurrence; `accountId` keeps those on that Account or moving money to or
 * from it.
 */
export function ScheduledTransactionsTab({
  householdId,
  accountId,
  onAccount,
}: {
  householdId: string;
  accountId: string | undefined;
  /** Shows another Account's, or all with undefined. */
  onAccount: (accountId: string | undefined) => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("scheduled");
  const { api, fetchClient } = useApi();
  const filterId = useId();
  const path = { params: { path: { realm_id: realmId, household_id: householdId } } };
  // The route's loader has read these; the Accounts come with the shell.
  const { data: list } = useSuspenseQuery(
    scheduledTransactionsQuery(fetchClient, realmId, householdId, accountId),
  );
  const { data: accounts } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/accounts",
    path,
  );
  const { data: tree } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/categories",
    path,
  );
  const accountNames = useMemo(
    () => new Map(accounts.items.map(({ account_id, name }) => [account_id, name])),
    [accounts],
  );
  const categoryPaths = useMemo(
    () => new Map(flattenCategories(tree.items).map(({ id, path }) => [id, path.join(" › ")])),
    [tree],
  );
  const today = todayUtc();
  const currentYear = Number(today.slice(0, 4));
  const filtered = accountId === undefined ? undefined : accountNames.get(accountId);

  return (
    <div className="grid gap-4">
      <div className="grid max-w-xs gap-2">
        <label htmlFor={filterId} className="text-sm font-medium">
          {t("list.filter")}
        </label>
        <NativeSelect
          id={filterId}
          className="w-full text-foreground"
          value={accountId ?? ""}
          onChange={(event) => {
            const next = event.target.value;
            onAccount(next === "" ? undefined : next);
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
      {list.length === 0 ? (
        <Card>
          <CardContent className="grid justify-items-start gap-4">
            <p>
              {filtered === undefined
                ? t("list.empty")
                : t("list.emptyFiltered", { account: filtered })}
            </p>
            <Link
              to="/realms/$realmId/households/$householdId/scheduled/new"
              params={{ realmId, householdId }}
              search={accountId === undefined ? {} : { account: accountId }}
              className={buttonVariants({ variant: "outline" })}
            >
              <PlusIcon aria-hidden="true" />
              {t("add")}
            </Link>
          </CardContent>
        </Card>
      ) : (
        <Card className="py-0">
          <CardContent className="overflow-x-auto px-0">
            <Table aria-label={t("list.label")}>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">{t("list.columns.name")}</TableHead>
                  <TableHead>{t("list.columns.account")}</TableHead>
                  <TableHead>{t("list.columns.expects")}</TableHead>
                  <TableHead className="pr-4">{t("list.columns.next")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((scheduled) => {
                  const term = termInForce(scheduled.terms, today);
                  return (
                    <TableRow key={scheduled.scheduled_transaction_id}>
                      <TableCell className="pl-4 font-medium whitespace-normal">
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <Link
                            to="/realms/$realmId/households/$householdId/scheduled/$scheduledTransactionId"
                            params={{
                              realmId,
                              householdId,
                              scheduledTransactionId: scheduled.scheduled_transaction_id,
                            }}
                            className="underline-offset-4 hover:underline"
                          >
                            {scheduled.name}
                          </Link>
                          {isEnded(scheduled, today) && (
                            <span className="rounded-md border px-1.5 text-xs font-normal text-muted-foreground">
                              {t("list.ended")}
                            </span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {accountNames.get(scheduled.account_id) ?? t("list.deletedAccount")}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {term !== undefined && (
                          <ExpectsCell
                            term={term}
                            accountName={(id) => accountNames.get(id)}
                            categoryName={(id) => categoryPaths.get(id)}
                          />
                        )}
                      </TableCell>
                      <TableCell className="pr-4">
                        {scheduled.next_occurrence === undefined
                          ? t("list.noNext")
                          : formatDateShort(scheduled.next_occurrence as IsoDate, currentYear)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
