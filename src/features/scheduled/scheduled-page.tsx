import { Link, useNavigate } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { buttonVariants } from "../../components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs";
import type { ScheduledSearch } from "../../lib/search";
import { defaultPeriod } from "./occurrences-model";
import { OccurrencesTab } from "./occurrences-tab";
import { ScheduledTransactionsTab } from "./scheduled-transactions-tab";
import { useRealmId } from "../../lib/realm-id";

/** The page's tabs, the first the default. */
const shownTabs = ["occurrences", "scheduled-transactions", "forecast"] as const;
type ShownTab = (typeof shownTabs)[number];

export const tabOf = (search: Pick<ScheduledSearch, "tab">): ShownTab =>
  shownTabs.find((tab) => tab === search.tab) ?? shownTabs[0];

/**
 * The Scheduled page (spec, "The Scheduled page, its list and the create
 * page"): its tabs, kept in the search params. The Forecast tab is another
 * feature's, so the route hands it in.
 */
export function ScheduledPage({
  householdId,
  search,
  forecast,
}: {
  householdId: string;
  search: ScheduledSearch;
  forecast: ReactNode;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("scheduled");
  const navigate = useNavigate();
  const tab = tabOf(search);
  const show = (next: ScheduledSearch) => {
    void navigate({
      to: "/realms/$realmId/households/$householdId/scheduled",
      params: { realmId, householdId },
      search: next,
    });
  };

  return (
    <div className="mx-auto grid max-w-5xl gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <Link
          to="/realms/$realmId/households/$householdId/scheduled/new"
          params={{ realmId, householdId }}
          search={search.account === undefined ? {} : { account: search.account }}
          className={buttonVariants({ variant: "outline" })}
        >
          <PlusIcon aria-hidden="true" />
          {t("add")}
        </Link>
      </div>
      <Tabs
        value={tab}
        onValueChange={(next: string) => {
          show({ ...search, tab: next as ShownTab, occurrence: undefined });
        }}
      >
        <TabsList variant="line" aria-label={t("tabs.label")}>
          <TabsTrigger value="occurrences" className="min-h-11 px-3">
            {t("tabs.occurrences")}
          </TabsTrigger>
          <TabsTrigger value="scheduled-transactions" className="min-h-11 px-3">
            {t("tabs.scheduledTransactions")}
          </TabsTrigger>
          <TabsTrigger value="forecast" className="min-h-11 px-3">
            {t("tabs.forecast")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="occurrences" className="pt-2">
          <OccurrencesTab
            householdId={householdId}
            period={search.until ?? defaultPeriod}
            highlight={search.occurrence}
            onPeriod={(until) => {
              show({ ...search, until, occurrence: undefined });
            }}
            accountId={search.account}
            onAccount={(account) => {
              show({ ...search, account, occurrence: undefined });
            }}
          />
        </TabsContent>
        <TabsContent value="scheduled-transactions" className="pt-2">
          <ScheduledTransactionsTab
            householdId={householdId}
            accountId={search.account}
            onAccount={(account) => {
              show({
                tab: "scheduled-transactions",
                ...(search.until === undefined ? {} : { until: search.until }),
                ...(account === undefined ? {} : { account }),
                ...(search.forecast_account === undefined
                  ? {}
                  : { forecast_account: search.forecast_account }),
              });
            }}
          />
        </TabsContent>
        <TabsContent value="forecast" className="pt-2">
          {forecast}
        </TabsContent>
      </Tabs>
    </div>
  );
}
