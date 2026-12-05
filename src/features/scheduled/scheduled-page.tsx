import { Link, useNavigate } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { buttonVariants } from "../../components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs";
import type { ScheduledSearch } from "../../lib/search";
import { ScheduledTransactionsTab } from "./scheduled-transactions-tab";

/**
 * The tabs this build shows. Occurrences (ticket 05) and Forecast (ticket 07)
 * join them, and the page then opens on Occurrences.
 */
const shownTabs = ["scheduled-transactions"] as const;
type ShownTab = (typeof shownTabs)[number];

const tabOf = (search: ScheduledSearch): ShownTab =>
  shownTabs.find((tab) => tab === search.tab) ?? "scheduled-transactions";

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
          show({ ...search, tab: next as ShownTab });
        }}
      >
        <TabsList variant="line" aria-label={t("tabs.label")}>
          <TabsTrigger value="scheduled-transactions" className="min-h-11 px-3">
            {t("tabs.scheduledTransactions")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="scheduled-transactions" className="pt-2">
          <ScheduledTransactionsTab
            householdId={householdId}
            accountId={search.account}
            onAccount={(account) => {
              show({
                ...(search.tab === undefined ? {} : { tab: search.tab }),
                ...(account === undefined ? {} : { account }),
              });
            }}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
