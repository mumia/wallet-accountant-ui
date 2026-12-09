import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { monthOf, type Month } from "../../lib/month";
import type { BudgetsSearch } from "../../lib/search";
import { AddBudgetPicker } from "./add-budget-picker";
import { BudgetDialogs, type BudgetDialog } from "./budget-dialogs";
import { MonthTab } from "./month-tab";
import { PlansTab } from "./plans-tab";
import { januaryOf, searchForTab, tabOf, type BudgetsTab } from "./view-search";
import { YearTab } from "./year-tab";
import { useRealmId } from "../../lib/realm-id";

/**
 * The Budgets page (budgets spec, "The Budgets page and the Plans tab"): its
 * tabs, kept in the search params, and the plan dialogs every tab opens. It
 * opens on the Month tab for the current month.
 */
export function BudgetsPage({
  householdId,
  search,
}: {
  householdId: string;
  search: BudgetsSearch;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("budgets");
  const { api } = useApi();
  const navigate = useNavigate();
  // The route's loader has fetched it.
  const { data: categories } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/categories",
    { params: { path: { realm_id: realmId, household_id: householdId } } },
  );
  const [dialog, setDialog] = useState<BudgetDialog | null>(null);
  const currentMonth = monthOf(new Date());
  const currentYear = Number(currentMonth.slice(0, 4));
  const tab = tabOf(search);
  const viewedMonth = search.month ?? currentMonth;
  const viewedYear = search.year ?? currentYear;
  // Changes start from the month being viewed: the Year tab's January; on
  // Plans, the current month.
  const month =
    tab === "month" ? viewedMonth : tab === "year" ? januaryOf(viewedYear) : currentMonth;
  const show = (next: BudgetsSearch) => {
    void navigate({
      to: "/realms/$realmId/households/$householdId/budgets",
      params: { realmId, householdId },
      search: next,
    });
  };
  // No month or year is the current one.
  const showMonth = (shown: Month | undefined) => {
    show({
      tab: "month",
      ...(shown === undefined ? {} : { month: shown }),
      ...(search.year === undefined ? {} : { year: search.year }),
    });
  };
  const showYear = (shown: number | undefined) => {
    show({
      tab: "year",
      ...(search.month === undefined ? {} : { month: search.month }),
      ...(shown === undefined ? {} : { year: shown }),
    });
  };
  const addBudget = (
    <AddBudgetPicker
      householdId={householdId}
      roots={categories.items}
      month={month}
      onPick={(category) => {
        setDialog({ type: "change", category, month });
      }}
    />
  );

  return (
    <div className="mx-auto grid max-w-4xl gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        {addBudget}
      </div>
      <Tabs
        value={tab}
        onValueChange={(next: string) => {
          show(searchForTab(search, next as BudgetsTab, currentMonth));
        }}
      >
        <TabsList variant="line" aria-label={t("tabs.label")}>
          <TabsTrigger value="month" className="min-h-11 px-3">
            {t("tabs.month")}
          </TabsTrigger>
          <TabsTrigger value="year" className="min-h-11 px-3">
            {t("tabs.year")}
          </TabsTrigger>
          <TabsTrigger value="plans" className="min-h-11 px-3">
            {t("tabs.plans")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="month" className="pt-2">
          <MonthTab
            householdId={householdId}
            month={viewedMonth}
            currentMonth={currentMonth}
            onMonth={showMonth}
            onDialog={setDialog}
          />
        </TabsContent>
        <TabsContent value="year" className="pt-2">
          <YearTab
            householdId={householdId}
            year={viewedYear}
            currentYear={currentYear}
            onYear={showYear}
            onDialog={setDialog}
          />
        </TabsContent>
        <TabsContent value="plans" className="pt-2">
          <PlansTab
            householdId={householdId}
            roots={categories.items}
            month={month}
            addBudget={addBudget}
            onDialog={setDialog}
          />
        </TabsContent>
      </Tabs>
      <BudgetDialogs
        householdId={householdId}
        dialog={dialog}
        onClose={() => {
          setDialog(null);
        }}
      />
    </div>
  );
}
