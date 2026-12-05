import { Link, useMatchRoute } from "@tanstack/react-router";
import {
  CalendarClockIcon,
  FolderTreeIcon,
  LayoutListIcon,
  ListChecksIcon,
  PiggyBankIcon,
  PlusIcon,
  UsersIcon,
} from "lucide-react";
import { useEffect, useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { errorStatus } from "../../api/problem";
import { useAccountLabels } from "../../components/account-labels";
import { useOpenAddAccount } from "../../components/add-account";
import { MainProvided } from "../../components/main-landmark";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "../../components/ui/sidebar";
import { toReviewCount } from "../../lib/account-months";
import { saveLastHousehold } from "../../lib/last-household";
import { notificationsInterval } from "../../lib/notifications";
import { HouseholdSwitcher } from "./household-switcher";
import { NotAMemberError } from "./not-a-member";
import { NotificationsBell } from "./notifications-bell";
import { UserMenu } from "./user-menu";

/**
 * The shell around every screen of a Household (spec, "Screens and routes"): a
 * left sidebar, a drawer on narrow screens, with the Household switcher,
 * Accounts, Categories, Members, the Notifications bell and the User menu.
 */
export function HouseholdShell({
  householdId,
  children,
}: {
  householdId: string;
  children: ReactNode;
}) {
  const { t } = useTranslation("shell");
  const { api } = useApi();
  // The route's loader has fetched all three.
  const { data: household, error } = api.useSuspenseQuery("get", "/households/{household_id}", {
    params: { path: { household_id: householdId } },
  });
  const { data: households } = api.useSuspenseQuery("get", "/households");
  // A refetch (on focus, say) that gets 404 keeps the old data, so the query
  // doesn't throw: a member removed the User. The route's error screen says so.
  if (errorStatus(error) === 404) {
    throw new NotAMemberError(householdId);
  }

  useEffect(() => {
    saveLastHousehold(householdId);
  }, [householdId]);

  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarHeader>
          <div className="flex items-center gap-1">
            <HouseholdSwitcher current={household} households={households.items} />
            <NotificationsBell householdId={householdId} />
          </div>
        </SidebarHeader>
        <SidebarContent>
          <nav aria-label={t("navigation")}>
            <SidebarGroup>
              <SidebarMenu>
                <SidebarMenuItem>
                  <NavLink
                    to="/households/$householdId"
                    householdId={householdId}
                    icon={<LayoutListIcon aria-hidden="true" />}
                  >
                    {t("overview")}
                  </NavLink>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroup>
            <AccountsGroup householdId={householdId} />
            <SidebarGroup>
              <SidebarMenu>
                <SidebarMenuItem>
                  <NavLink
                    to="/households/$householdId/categories"
                    householdId={householdId}
                    icon={<FolderTreeIcon aria-hidden="true" />}
                  >
                    {t("categories")}
                  </NavLink>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  {/* The Rule form's pages are under Rules too. */}
                  <NavLink
                    to="/households/$householdId/rules"
                    householdId={householdId}
                    icon={<ListChecksIcon aria-hidden="true" />}
                    fuzzy
                  >
                    {t("rules")}
                  </NavLink>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <NavLink
                    to="/households/$householdId/budgets"
                    householdId={householdId}
                    icon={<PiggyBankIcon aria-hidden="true" />}
                  >
                    {t("budgets")}
                  </NavLink>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  {/* Adding one is under Scheduled too. */}
                  <NavLink
                    to="/households/$householdId/scheduled"
                    householdId={householdId}
                    icon={<CalendarClockIcon aria-hidden="true" />}
                    fuzzy
                    badge={<OverdueCount householdId={householdId} />}
                  >
                    {t("scheduled")}
                  </NavLink>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroup>
            <SidebarGroup>
              <SidebarMenu>
                <SidebarMenuItem>
                  <NavLink
                    to="/households/$householdId/members"
                    householdId={householdId}
                    icon={<UsersIcon aria-hidden="true" />}
                  >
                    {t("members")}
                  </NavLink>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroup>
          </nav>
        </SidebarContent>
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <UserMenu />
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <header className="flex h-12 items-center gap-2 border-b px-4">
          <SidebarTrigger />
          <span className="truncate font-medium md:hidden">{household.name}</span>
        </header>
        <div className="flex-1 p-4 md:p-6">
          <MainProvided>{children}</MainProvided>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

function NavLink({
  to,
  householdId,
  icon,
  fuzzy = false,
  badge,
  children,
}: {
  to:
    | "/households/$householdId"
    | "/households/$householdId/categories"
    | "/households/$householdId/rules"
    | "/households/$householdId/budgets"
    | "/households/$householdId/scheduled"
    | "/households/$householdId/members";
  householdId: string;
  icon: ReactNode;
  /** Whether the pages under `to` mark it current too. */
  fuzzy?: boolean;
  /** A count at the end of the link. */
  badge?: ReactNode;
  children: ReactNode;
}) {
  const matchRoute = useMatchRoute();
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenuButton
      isActive={matchRoute({ to, params: { householdId }, fuzzy }) !== false}
      render={
        <Link
          to={to}
          params={{ householdId }}
          activeOptions={{ exact: true }}
          onClick={() => {
            setOpenMobile(false);
          }}
        />
      }
    >
      {icon}
      <span>{children}</span>
      {badge}
    </SidebarMenuButton>
  );
}

/**
 * The Household's Overdue Occurrences (scheduled-transactions spec, "The nav
 * badge"), none at zero. Due ones don't count. It shares the Occurrences tab's
 * default read, so a write there refreshes it, and polls with the
 * Notifications.
 */
function OverdueCount({ householdId }: { householdId: string }) {
  const { t } = useTranslation("shell");
  const { api } = useApi();
  const { data } = api.useQuery(
    "get",
    "/households/{household_id}/occurrences",
    { params: { path: { household_id: householdId } } },
    { refetchInterval: notificationsInterval },
  );
  const count = data?.items.filter(({ state }) => state === "OVERDUE").length ?? 0;
  if (count === 0) {
    return null;
  }
  return (
    <span className="ml-auto rounded-md bg-sidebar-accent px-1.5 text-xs font-medium tabular-nums">
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{t("overdue", { count })}</span>
    </span>
  );
}

function AccountsGroup({ householdId }: { householdId: string }) {
  const { t } = useTranslation("shell");
  const { api } = useApi();
  const labels = useAccountLabels();
  const matchRoute = useMatchRoute();
  const { setOpenMobile } = useSidebar();
  const openAddAccount = useOpenAddAccount();
  const labelId = useId();
  const { data: accounts } = api.useSuspenseQuery("get", "/households/{household_id}/accounts", {
    params: { path: { household_id: householdId } },
  });

  return (
    <SidebarGroup>
      <SidebarGroupLabel id={labelId}>{t("accounts")}</SidebarGroupLabel>
      <SidebarMenu aria-labelledby={labelId}>
        {accounts.items.map((account) => {
          const params = { householdId, accountId: account.account_id };
          return (
            <SidebarMenuItem key={account.account_id}>
              <SidebarMenuButton
                size="lg"
                isActive={
                  matchRoute({
                    to: "/households/$householdId/accounts/$accountId",
                    params,
                    fuzzy: true,
                  }) !== false
                }
                render={
                  <Link
                    to="/households/$householdId/accounts/$accountId"
                    params={params}
                    onClick={() => {
                      setOpenMobile(false);
                    }}
                  />
                }
              >
                <span className="grid min-w-0 flex-1 leading-tight">
                  <span className="truncate font-medium">{account.name}</span>
                  <span className="truncate text-xs text-muted-foreground tabular-nums">
                    {labels.balance(account)}
                  </span>
                </span>
                {toReviewCount(account) > 0 && (
                  <span className="ml-auto rounded-md bg-sidebar-accent px-1.5 text-xs font-medium tabular-nums">
                    <span aria-hidden="true">{toReviewCount(account)}</span>
                    <span className="sr-only">
                      {t("toReview", { count: toReviewCount(account) })}
                    </span>
                  </span>
                )}
              </SidebarMenuButton>
            </SidebarMenuItem>
          );
        })}
        {accounts.items.length === 0 && (
          <SidebarMenuItem>
            <SidebarMenuButton
              size="sm"
              className="text-muted-foreground"
              onClick={() => {
                setOpenMobile(false);
                openAddAccount();
              }}
            >
              <PlusIcon aria-hidden="true" />
              <span>{t("addAccount")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        )}
      </SidebarMenu>
    </SidebarGroup>
  );
}
