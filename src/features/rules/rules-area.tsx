import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { buttonVariants } from "../../components/ui/button";
import { useRealmId } from "../../lib/realm-id";

const tabClass =
  "inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-sm font-medium text-muted-foreground hover:text-foreground data-[status=active]:border-primary data-[status=active]:text-foreground";

/**
 * The Rules page's heading, New Rule and its tabs: the Rules themselves and
 * the Applications (rules-and-suggestions spec, "Applications and Undo").
 */
export function RulesArea({ householdId, children }: { householdId: string; children: ReactNode }) {
  const realmId = useRealmId();
  const { t } = useTranslation("rules");
  return (
    <div className="mx-auto grid max-w-5xl gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <Link
          to="/realms/$realmId/households/$householdId/rules/new"
          params={{ realmId, householdId }}
          className={buttonVariants({ variant: "outline" })}
        >
          <PlusIcon aria-hidden="true" />
          {t("newRule")}
        </Link>
      </div>
      <nav aria-label={t("tabs.label")} className="flex overflow-x-auto border-b">
        <Link
          to="/realms/$realmId/households/$householdId/rules"
          params={{ realmId, householdId }}
          activeOptions={{ exact: true }}
          className={tabClass}
        >
          {t("tabs.rules")}
        </Link>
        <Link
          to="/realms/$realmId/households/$householdId/rules/applications"
          params={{ realmId, householdId }}
          activeOptions={{ includeSearch: false }}
          className={tabClass}
        >
          {t("tabs.applications")}
        </Link>
      </nav>
      {children}
    </div>
  );
}
