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
import { saveLastLocation } from "../../lib/last-location";
import { notificationsInterval } from "../../lib/notifications";
import { HouseholdSwitcher } from "./household-switcher";
import { NotAMemberError } from "./not-a-member";
import { RealmRow } from "../../components/realm-row";
import { NotificationsBell } from "./notifications-bell";
import { UserMenu } from "./user-menu";
import { useRealmId } from "../../lib/realm-id";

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
  const realmId = useRealmId();
  const { t } = useTranslation("shell");
  const { api } = useApi();
  // The route's loader has fetched all three.
  const { data: household, error } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}",
    {
      params: { path: { realm_id: realmId, household_id: householdId } },
    },
  );
  const { data: households } = api.useSuspenseQuery("get", "/realms/{realm_id}/households", {
    params: { path: { realm_id: realmId } },
  });
  // A refetch (on focus, say) that gets 404 keeps the old data, so the query
  // doesn't throw: a member removed the User. The route's error screen says so.
  if (errorStatus(error) === 404) {
    throw new NotAMemberError(realmId, householdId);
  }

  useEffect(() => {
    saveLastLocation(realmId, householdId);
  }, [realmId, householdId]);

  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarHeader>
          <SidebarRealmRow />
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
                    to="/realms/$realmId/households/$householdId"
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
                    to="/realms/$realmId/households/$householdId/categories"
                    householdId={householdId}
                    icon={<FolderTreeIcon aria-hidden="true" />}
                  >
                    {t("categories")}
                  </NavLink>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  {/* The Rule form's pages are under Rules too. */}
                  <NavLink
                    to="/realms/$realmId/households/$householdId/rules"
                    householdId={householdId}
                    icon={<ListChecksIcon aria-hidden="true" />}
                    fuzzy
                  >
                    {t("rules")}
                  </NavLink>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <NavLink
                    to="/realms/$realmId/households/$householdId/budgets"
                    householdId={householdId}
                    icon={<PiggyBankIcon aria-hidden="true" />}
                  >
                    {t("budgets")}
                  </NavLink>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  {/* Adding one is under Scheduled too. */}
                  <NavLink
                    to="/realms/$realmId/households/$householdId/scheduled"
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
                    to="/realms/$realmId/households/$householdId/members"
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

/** The Realm row in the sidebar, which closes the drawer when it switches Realms. */
function SidebarRealmRow() {
  const { setOpenMobile } = useSidebar();
  return (
    <RealmRow
      className="hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      onSwitch={() => {
        setOpenMobile(false);
      }}
    />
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
    | "/realms/$realmId/households/$householdId"
    | "/realms/$realmId/households/$householdId/categories"
    | "/realms/$realmId/households/$householdId/rules"
    | "/realms/$realmId/households/$householdId/budgets"
    | "/realms/$realmId/households/$householdId/scheduled"
    | "/realms/$realmId/households/$householdId/members";
  householdId: string;
  icon: ReactNode;
  /** Whether the pages under `to` mark it current too. */
  fuzzy?: boolean;
  /** A count at the end of the link. */
  badge?: ReactNode;
  children: ReactNode;
}) {
  const realmId = useRealmId();
  const matchRoute = useMatchRoute();
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenuButton
      isActive={matchRoute({ to, params: { realmId, householdId }, fuzzy }) !== false}
      render={
        <Link
          to={to}
          params={{ realmId, householdId }}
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
  const realmId = useRealmId();
  const { t } = useTranslation("shell");
  const { api } = useApi();
  const { data } = api.useQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/occurrences",
    { params: { path: { realm_id: realmId, household_id: householdId } } },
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
  const realmId = useRealmId();
  const { t } = useTranslation("shell");
  const { api } = useApi();
  const labels = useAccountLabels();
  const matchRoute = useMatchRoute();
  const { setOpenMobile } = useSidebar();
  const openAddAccount = useOpenAddAccount();
  const labelId = useId();
  const { data: accounts } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/accounts",
    {
      params: { path: { realm_id: realmId, household_id: householdId } },
    },
  );

  return (
    <SidebarGroup>
      <SidebarGroupLabel id={labelId}>{t("accounts")}</SidebarGroupLabel>
      <SidebarMenu aria-labelledby={labelId}>
        {accounts.items.map((account) => {
          const params = { realmId, householdId, accountId: account.account_id };
          return (
            <SidebarMenuItem key={account.account_id}>
              <SidebarMenuButton
                size="lg"
                isActive={
                  matchRoute({
                    to: "/realms/$realmId/households/$householdId/accounts/$accountId",
                    params,
                    fuzzy: true,
                  }) !== false
                }
                render={
                  <Link
                    to="/realms/$realmId/households/$householdId/accounts/$accountId"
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
