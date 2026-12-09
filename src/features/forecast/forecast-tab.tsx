import { useSuspenseQuery } from "@tanstack/react-query";
import { useId, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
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
import { formatDateShort, type IsoDate } from "../../lib/date";
import { formatMoney, formatSignedMoney, signForDisplay, type Money } from "../../lib/money";
import { cn } from "cn";
import { ForecastChart } from "./forecast-chart";
import { headlineOf, type AccountForecast, type ForecastPoint } from "./forecast-model";
import { forecastQuery } from "./forecast-query";
import { useRealmId } from "../../lib/realm-id";

const dateText = (date: string) => formatDateShort(date as IsoDate);

/** One series the tab can show: the Household total, or an Account's. */
interface Shown {
  /** The Account, or undefined for the total. */
  accountId: string | undefined;
  name: string;
  series: readonly ForecastPoint[];
  lowest: ForecastPoint | undefined;
  account?: AccountForecast;
}

/**
 * The Forecast tab (spec, "The Forecast tab"): the Household total's or an
 * Account's daily balance for 12 months, its lowest point and first day below
 * zero, a chart, a table of every Account with notes on what the Forecast
 * leaves out, and what it counts.
 */
export function ForecastTab({
  householdId,
  accountId,
  onAccount,
}: {
  householdId: string;
  /** The `forecast_account` search param: the Account shown, the total when absent. */
  accountId: string | undefined;
  onAccount: (accountId: string | undefined) => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("scheduled");
  const { api } = useApi();
  const showingId = useId();
  const { data: forecast } = useSuspenseQuery(forecastQuery(api, realmId, householdId));
  const { data: accounts } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/accounts",
    {
      params: { path: { realm_id: realmId, household_id: householdId } },
    },
  );
  const accountNames = useMemo(
    () => new Map(accounts.items.map(({ account_id, name }) => [account_id, name])),
    [accounts],
  );
  const nameOf = (id: string) => accountNames.get(id) ?? t("list.deletedAccount");
  const notConverted = new Set(forecast.not_converted);

  const total: Shown = {
    accountId: undefined,
    name: t("forecast.total", { currency: forecast.currency }),
    series: forecast.total.series,
    lowest: forecast.total.lowest,
  };
  const options: Shown[] = [
    total,
    ...forecast.accounts.map((account) => ({
      accountId: account.account_id,
      name: nameOf(account.account_id),
      series: account.series,
      lowest: account.lowest,
      account,
    })),
  ];
  const shown = options.find((option) => option.accountId === accountId) ?? total;
  const headline = headlineOf(shown.series, shown.lowest);

  return (
    <div className="grid gap-4">
      <div className="grid w-full max-w-xs gap-2">
        <label htmlFor={showingId} className="text-sm font-medium">
          {t("forecast.showing")}
        </label>
        <NativeSelect
          id={showingId}
          className="w-full text-foreground"
          value={shown.accountId ?? ""}
          onChange={(event) => {
            onAccount(event.target.value === "" ? undefined : event.target.value);
          }}
        >
          {options.map((option) => (
            <NativeSelectOption key={option.accountId ?? ""} value={option.accountId ?? ""}>
              {option.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      <Card>
        <CardContent className="grid gap-3">
          {headline === undefined ? (
            <p>{t("forecast.noBalance")}</p>
          ) : (
            <>
              <h2 className="text-lg font-semibold tabular">
                {headline.kind === "lowest"
                  ? t("forecast.headline.lowest", {
                      amount: formatMoney(headline.lowest.balance),
                      date: dateText(headline.lowest.date),
                    })
                  : t("forecast.headline.belowZero", {
                      date: dateText(headline.first.date),
                      amount: formatMoney(headline.lowest.balance),
                      lowestDate: dateText(headline.lowest.date),
                    })}
              </h2>
              <ForecastChart
                key={shown.accountId ?? "total"}
                name={shown.name}
                series={shown.series}
                lowest={shown.lowest}
              />
            </>
          )}
        </CardContent>
      </Card>
      <Card className="py-0">
        <CardContent className="overflow-x-auto px-0">
          <Table aria-label={t("forecast.table.label")}>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">{t("forecast.table.account")}</TableHead>
                <TableHead className="text-right">{t("forecast.table.today")}</TableHead>
                <TableHead className="text-right">{t("forecast.table.lowest")}</TableHead>
                <TableHead className="text-right">{t("forecast.table.in12Months")}</TableHead>
                <TableHead className="pr-4">{t("forecast.table.notes")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {options.map((option) => {
                const selected = option.accountId === shown.accountId;
                const notes = option.account === undefined ? [] : notesOf(option.account);
                return (
                  <TableRow
                    key={option.accountId ?? ""}
                    data-state={selected ? "selected" : undefined}
                    className="cursor-pointer"
                    onClick={() => {
                      onAccount(option.accountId);
                    }}
                  >
                    <TableCell className="pl-4 font-medium whitespace-normal">
                      <button
                        type="button"
                        aria-pressed={selected}
                        className="min-h-11 text-left underline-offset-4 hover:underline"
                        onClick={(event) => {
                          event.stopPropagation();
                          onAccount(option.accountId);
                        }}
                      >
                        {option.accountId === undefined ? t("forecast.table.total") : option.name}
                      </button>
                    </TableCell>
                    <AmountCell point={option.series[0]} />
                    <AmountCell point={option.lowest} withDate />
                    <AmountCell point={option.series.at(-1)} />
                    <TableCell className="min-w-64 pr-4 whitespace-normal text-muted-foreground">
                      {notes.length > 0 && (
                        <ul className="grid gap-0.5">
                          {notes.map((note) => (
                            <li key={note}>{note}</li>
                          ))}
                        </ul>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">{t("forecast.footnote")}</p>
    </div>
  );

  function notesOf(account: AccountForecast): string[] {
    const notes: string[] = [];
    const { count, money_in, money_out } = account.pending;
    if (count > 0) {
      const parts = [
        ...(signForDisplay(money_in.amount) === 1 ? [formatSignedMoney(money_in)] : []),
        ...(signForDisplay(money_out.amount) === 1 ? [formatMoney(negated(money_out))] : []),
      ];
      notes.push(
        parts.length === 0
          ? t("forecast.notes.pendingNoAmount", { count })
          : t("forecast.notes.pending", { count, amounts: parts.join(", ") }),
      );
    }
    if (notConverted.has(account.account_id)) {
      notes.push(t("forecast.notes.notConverted", { currency: account.currency }));
    }
    if (account.balance === undefined) {
      notes.push(t("forecast.notes.noBalance"));
    }
    return notes;
  }
}

/** Money out, given as a positive amount, as the negative amount it moves. */
function negated(money: Money): Money {
  return { ...money, amount: `-${money.amount}` as Money["amount"] };
}

/** A balance in the table, with its date when asked; "—" with none. */
function AmountCell({
  point,
  withDate = false,
}: {
  point: ForecastPoint | undefined;
  withDate?: boolean;
}) {
  return (
    <TableCell className={cn("text-right tabular", point === undefined && "text-muted-foreground")}>
      {point === undefined ? (
        "—"
      ) : (
        <span className={cn(signForDisplay(point.balance.amount) === -1 && "text-destructive")}>
          {formatMoney(point.balance)}
          {withDate && (
            <span className="block text-xs text-muted-foreground">{dateText(point.date)}</span>
          )}
        </span>
      )}
    </TableCell>
  );
}
