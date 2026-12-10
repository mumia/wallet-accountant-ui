import { Link, useMatchRoute } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  BellIcon,
  MailIcon,
  PlusIcon,
  SettingsIcon,
  UserCheckIcon,
} from "lucide-react";
import { useEffect, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { UnreadBadge, useRealmNotifications } from "../../components/realm-notifications";
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "../../components/ui/sidebar";
import { readLastLocation, saveLastLocation } from "../../lib/last-location";
import { useRealmId } from "../../lib/realm-id";
import { HouseholdSwitcher } from "./household-switcher";
import { NotificationsBell } from "./notifications-bell";
import { ShellFrame } from "./shell-frame";

/** A section of Realm settings, as its route. */
export type RealmSettingsSection =
  | "/realms/$realmId/settings/general"
  | "/realms/$realmId/settings/admissions"
  | "/realms/$realmId/settings/invitations"
  | "/realms/$realmId/settings/notifications";

/**
 * Realm settings' shell (realms spec, "Realm settings: Same shell"): the
 * sidebar header stays (the Realm row, and the Household switcher and bell of
 * the Realm's last Household), and the nav lists the sections instead of the
 * Household's, with **Back to {Household}** when there's one to go back to,
 * else **Create Household**, so a new Realm's Operator can leave settings.
 * The settings route has read the Realm's Households and checked the User is
 * an Operator.
 */
export function RealmSettingsShell({ children }: { children: ReactNode }) {
  const realmId = useRealmId();
  const { t } = useTranslation("realms");
  const { api } = useApi();
  const { data: households } = api.useSuspenseQuery("get", "/realms/{realm_id}/households", {
    params: { path: { realm_id: realmId } },
  });
  // The Household last opened here if it's still listed, else the first, as the Realm's index picks.
  const household = useMemo(() => {
    const last = readLastLocation().householdByRealm[realmId];
    return (
      households.items.find(({ household_id }) => household_id === last) ?? households.items[0]
    );
  }, [realmId, households]);

  const { unread } = useRealmNotifications(realmId);

  useEffect(() => {
    saveLastLocation(realmId);
  }, [realmId]);

  return (
    <ShellFrame
      header={
        household !== undefined && (
          <div className="flex items-center gap-1">
            <HouseholdSwitcher current={household} households={households.items} />
            <NotificationsBell householdId={household.household_id} />
          </div>
        )
      }
      nav={
        <nav aria-label={t("settings.navigation")}>
          <SidebarGroup>
            <SidebarMenu>
              <SidebarMenuItem>
                <SectionLink
                  to="/realms/$realmId/settings/general"
                  icon={<SettingsIcon aria-hidden="true" />}
                >
                  {t("settings.general")}
                </SectionLink>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SectionLink
                  to="/realms/$realmId/settings/admissions"
                  icon={<UserCheckIcon aria-hidden="true" />}
                >
                  {t("settings.admissions")}
                </SectionLink>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SectionLink
                  to="/realms/$realmId/settings/invitations"
                  icon={<MailIcon aria-hidden="true" />}
                >
                  {t("settings.invitations")}
                </SectionLink>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SectionLink
                  to="/realms/$realmId/settings/notifications"
                  icon={<BellIcon aria-hidden="true" />}
                  badge={<UnreadBadge count={unread} />}
                >
                  {t("settings.notifications")}
                </SectionLink>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
          <SidebarGroup>
            <SidebarMenu>
              <SidebarMenuItem>
                {household === undefined ? (
                  <CreateHouseholdLink>{t("settings.createHousehold")}</CreateHouseholdLink>
                ) : (
                  <BackLink householdId={household.household_id}>
                    {t("settings.backTo", { household: household.name })}
                  </BackLink>
                )}
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
        </nav>
      }
      title={t("settings.title")}
    >
      {children}
    </ShellFrame>
  );
}

function SectionLink({
  to,
  icon,
  badge,
  children,
}: {
  to: RealmSettingsSection;
  icon: ReactNode;
  /** A count at the end of the link. */
  badge?: ReactNode;
  children: ReactNode;
}) {
  const realmId = useRealmId();
  const matchRoute = useMatchRoute();
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenuButton
      isActive={matchRoute({ to, params: { realmId } }) !== false}
      render={
        <Link
          to={to}
          params={{ realmId }}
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

function BackLink({ householdId, children }: { householdId: string; children: ReactNode }) {
  const realmId = useRealmId();
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenuButton
      render={
        <Link
          to="/realms/$realmId/households/$householdId"
          params={{ realmId, householdId }}
          onClick={() => {
            setOpenMobile(false);
          }}
        />
      }
    >
      <ArrowLeftIcon aria-hidden="true" />
      <span className="truncate">{children}</span>
    </SidebarMenuButton>
  );
}

function CreateHouseholdLink({ children }: { children: ReactNode }) {
  const realmId = useRealmId();
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenuButton
      render={
        <Link
          to="/realms/$realmId/households/new"
          params={{ realmId }}
          onClick={() => {
            setOpenMobile(false);
          }}
        />
      }
    >
      <PlusIcon aria-hidden="true" />
      <span>{children}</span>
    </SidebarMenuButton>
  );
}
