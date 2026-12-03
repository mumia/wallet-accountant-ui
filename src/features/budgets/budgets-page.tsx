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

/**
 * The Budgets page (budgets spec, "The Budgets page and the Plans tab"): its
 * tabs, kept in the search params, and the plan dialogs every tab opens. It
 * opens on the Month tab for the current month. The Year tab comes with ticket
 * 06; until then `tab=year` shows the Month tab.
 */
export function BudgetsPage({
  householdId,
  search,
}: {
  householdId: string;
  search: BudgetsSearch;
}) {
  const { t } = useTranslation("budgets");
  const { api } = useApi();
  const navigate = useNavigate();
  // The route's loader has fetched it.
  const { data: categories } = api.useSuspenseQuery(
    "get",
    "/households/{household_id}/categories",
    { params: { path: { household_id: householdId } } },
  );
  const [dialog, setDialog] = useState<BudgetDialog | null>(null);
  const currentMonth = monthOf(new Date());
  const tab = search.tab === "plans" ? "plans" : "month";
  // Changes start from the month being viewed; on Plans, from the current month.
  const month = tab === "month" ? (search.month ?? currentMonth) : currentMonth;
  const showMonth = (shown: Month | undefined) => {
    void navigate({
      to: "/households/$householdId/budgets",
      params: { householdId },
      // No month is the current one.
      search: {
        tab: "month",
        ...(shown === undefined ? {} : { month: shown }),
        ...(search.year === undefined ? {} : { year: search.year }),
      },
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
          void navigate({
            to: "/households/$householdId/budgets",
            params: { householdId },
            search: { ...search, tab: next as NonNullable<BudgetsSearch["tab"]> },
          });
        }}
      >
        <TabsList variant="line" aria-label={t("tabs.label")}>
          <TabsTrigger value="month" className="min-h-11 px-3">
            {t("tabs.month")}
          </TabsTrigger>
          <TabsTrigger value="plans" className="min-h-11 px-3">
            {t("tabs.plans")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="month" className="pt-2">
          <MonthTab
            householdId={householdId}
            month={month}
            currentMonth={currentMonth}
            onMonth={showMonth}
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
