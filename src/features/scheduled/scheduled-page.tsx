import { Link, useNavigate } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { buttonVariants } from "../../components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs";
import type { ScheduledSearch } from "../../lib/search";
import { defaultPeriod } from "./occurrences-model";
import { OccurrencesTab } from "./occurrences-tab";
import { ScheduledTransactionsTab } from "./scheduled-transactions-tab";

/** The tabs this build shows, the first the default. Forecast (ticket 07) joins them. */
const shownTabs = ["occurrences", "scheduled-transactions"] as const;
type ShownTab = (typeof shownTabs)[number];

export const tabOf = (search: Pick<ScheduledSearch, "tab">): ShownTab =>
  shownTabs.find((tab) => tab === search.tab) ?? shownTabs[0];

/**
 * The Scheduled page (spec, "The Scheduled page, its list and the create
 * page"): its tabs, kept in the search params.
 */
export function ScheduledPage({
  householdId,
  search,
}: {
  householdId: string;
  search: ScheduledSearch;
}) {
  const { t } = useTranslation("scheduled");
  const navigate = useNavigate();
  const tab = tabOf(search);
  const show = (next: ScheduledSearch) => {
    void navigate({
      to: "/households/$householdId/scheduled",
      params: { householdId },
      search: next,
    });
  };

  return (
    <div className="mx-auto grid max-w-5xl gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <Link
          to="/households/$householdId/scheduled/new"
          params={{ householdId }}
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
        </TabsList>
        <TabsContent value="occurrences" className="pt-2">
          <OccurrencesTab
            householdId={householdId}
            period={search.until ?? defaultPeriod}
            highlight={search.occurrence}
            onPeriod={(until) => {
              show({ ...search, until, occurrence: undefined });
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
              });
            }}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
