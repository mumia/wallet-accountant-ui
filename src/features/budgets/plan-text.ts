// How a plan reads on screen: "€1,100.00 a month", "December 2028's €1,600.00".
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { formatMoney, type Decimal } from "../../lib/money";
import { formatMonth, type Month } from "../../lib/month";
import type { BudgetOverride } from "./plan";
import { useRealmId } from "../../lib/realm-id";

/** The Household's Base currency, which every Budget amount is in. */
export function useBaseCurrency(householdId: string): string {
  const realmId = useRealmId();
  const { api } = useApi();
  // The shell's loader has fetched it.
  const { data } = api.useSuspenseQuery("get", "/realms/{realm_id}/households/{household_id}", {
    params: { path: { realm_id: realmId, household_id: householdId } },
  });
  return data.base_currency;
}

export function usePlanText(currency: string) {
  const { t, i18n } = useTranslation("budgets");
  const money = (amount: Decimal) => formatMoney({ amount, currency });
  const month = (value: string) => formatMonth(value as Month);
  const list = (items: string[]) =>
    new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(items);
  return {
    money,
    month,
    /** "€1,100.00 a month", "€1,200.00 a year". */
    plan: (period: string, amount: Decimal) =>
      period === "MONTHLY" || period === "YEARLY"
        ? t(`perPeriod.${period}`, { amount: money(amount) })
        : t("perPeriod.other", { amount: money(amount), period }),
    /** "December 2028's €1,600.00 and November 2028's €100.00", for "This drops … overrides." */
    overrides: (overrides: readonly BudgetOverride[]) =>
      list(
        overrides.map((override) =>
          t("dialogs.dropped.item", {
            month: month(override.month),
            amount: formatMoney(override.amount),
          }),
        ),
      ),
  };
}
