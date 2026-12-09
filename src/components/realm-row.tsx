import { useNavigate } from "@tanstack/react-router";
import { ChevronsUpDownIcon, SettingsIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "cn";
import { useApi } from "../api/context";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { useRealmId } from "../lib/realm-id";
import { UnreadBadge, useRealmNotifications } from "./realm-notifications";

/**
 * The Realm row (realms spec, "The Realm row and the switcher"): the current
 * Realm's name, always. With two or more Realms it opens a dropdown of them,
 * Operator ones marked, the current one checked; choosing one goes to that
 * Realm, whose index opens its last or first Household. For an Operator of
 * the current Realm it also offers Realm settings, with the unread Realm
 * Notification count (polled only for them), so it opens for them even
 * with one Realm.
 *
 * Used in the sidebar header, above the Household switcher, and on a Realm
 * with no Households. `onSwitch` runs before leaving (the drawer closes).
 */
export function RealmRow({
  onSwitch,
  className,
}: {
  onSwitch?: () => void;
  /** Extra classes for the row, such as the sidebar's hover colours. */
  className?: string;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("realms");
  const { api } = useApi();
  const navigate = useNavigate();
  // The Realm's layout route has read both.
  const { data: realms } = api.useSuspenseQuery("get", "/realms");
  const { data: realm } = api.useSuspenseQuery("get", "/realms/{realm_id}", {
    params: { path: { realm_id: realmId } },
  });
  // The list names the Realm; a list read before an Admission falls back on the Realm itself.
  const current = realms.items.find(({ id }) => id === realmId) ?? realm;
  const switchable = realms.items.length >= 2;
  const operator = current.is_operator;
  // Polled only while the User is an Operator here.
  const { unread } = useRealmNotifications(realmId);

  const label = (
    <span className="grid min-w-0 flex-1 text-left leading-tight">
      <span className="text-xs text-muted-foreground">{t("row.realm")}</span>
      <span className="truncate font-medium">{current.name}</span>
    </span>
  );
  const row = "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm";

  if (!switchable && !operator) {
    return <div className={cn(row, className)}>{label}</div>;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          row,
          "outline-hidden ring-ring hover:bg-accent hover:text-accent-foreground focus-visible:ring-2",
          className,
        )}
      >
        {label}
        <ChevronsUpDownIcon aria-hidden="true" className="ml-auto size-4 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        {switchable && (
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("row.realms")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={realmId}
              onValueChange={(id: string) => {
                onSwitch?.();
                void navigate({ to: "/realms/$realmId", params: { realmId: id } });
              }}
            >
              {realms.items.map(({ id, name, is_operator }) => (
                // The shell stays mounted across Realms, so the menu closes itself.
                <DropdownMenuRadioItem key={id} value={id} closeOnClick>
                  <span className="truncate">{name}</span>
                  {is_operator && (
                    <span className="ml-auto rounded-md border px-1.5 text-xs text-muted-foreground">
                      {t("row.operator")}
                    </span>
                  )}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        )}
        {switchable && operator && <DropdownMenuSeparator />}
        {operator && (
          <DropdownMenuItem
            onClick={() => {
              onSwitch?.();
              void navigate({ to: "/realms/$realmId/settings/general", params: { realmId } });
            }}
          >
            <SettingsIcon aria-hidden="true" />
            {t("row.settings")}
            <UnreadBadge count={unread} />
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
