import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import { CalendarClockIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { accountWork } from "../../lib/account-occurrences";
import { useRealmId } from "../../lib/realm-id";

/**
 * Under the Account's header: its Overdue and Due Occurrences, Scheduled
 * Transfers into or out of it included, linking to the Occurrences tab
 * filtered by the Account. Nothing while it has neither. It shares the nav
 * badge's read, so it follows the Occurrence writes.
 */
export function AccountOccurrencesLink({
  householdId,
  accountId,
}: {
  householdId: string;
  accountId: string;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("accounts");
  const { api } = useApi();
  const { data } = api.useQuery("get", "/realms/{realm_id}/households/{household_id}/occurrences", {
    params: { path: { realm_id: realmId, household_id: householdId } },
  });
  const { overdue, due } = accountWork(data?.items ?? [], accountId);
  if (overdue + due === 0) {
    return null;
  }
  const parts = [
    ...(overdue > 0 ? [t("area.occurrences.overdue", { count: overdue })] : []),
    ...(due > 0 ? [t("area.occurrences.due", { count: due })] : []),
  ];
  return (
    <Link
      to="/realms/$realmId/households/$householdId/scheduled"
      params={{ realmId, householdId }}
      search={{ tab: "occurrences", account: accountId }}
      className={cn(
        "inline-flex items-center gap-1.5 justify-self-start text-sm underline-offset-4 hover:underline",
        overdue > 0 ? "font-medium text-destructive" : "text-muted-foreground",
      )}
    >
      <CalendarClockIcon aria-hidden="true" className="size-4" />
      {t("area.occurrences.summary", { parts: parts.join(" · ") })}
    </Link>
  );
}
