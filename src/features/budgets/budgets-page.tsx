import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { monthOf } from "../../lib/month";
import type { BudgetsSearch } from "../../lib/search";
import { AddBudgetPicker } from "./add-budget-picker";
import { BudgetDialogs, type BudgetDialog } from "./budget-dialogs";
import { PlansTab } from "./plans-tab";

/**
 * The Budgets page (budgets spec, "The Budgets page and the Plans tab"): its
 * tabs, kept in the search params, and the plan dialogs every tab opens. The
 * Month and Year tabs come with tickets 04 and 06; until then it opens on Plans.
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
  // Plans starts changes from the current month.
  const month = monthOf(new Date());
  const tab = "plans";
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
          <TabsTrigger value="plans" className="min-h-11 px-3">
            {t("tabs.plans")}
          </TabsTrigger>
        </TabsList>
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
