import { Link } from "@tanstack/react-router";
import { ChevronLeftIcon, ChevronRightIcon, EllipsisIcon } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { errorText } from "../../components/error-text";
import { MonthInput } from "../../components/month-input";
import { useErrorToast, useInfoToast } from "../../components/toaster";
import { Button } from "../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/ui/tooltip";
import { formatMoney } from "../../lib/money";
import { addMonths, formatMonth, type Month } from "../../lib/month";
import { cn } from "cn";
import { useClearOverride, type BudgetDialog } from "./budget-dialogs";
import { BudgetView, categoryOf, type ViewRows } from "./budget-view";
import type { BudgetRoot } from "./month-view";
import { recurringAt } from "./plan";
import { badgeClass } from "./plans-tab";
import { useRealmId } from "../../lib/realm-id";

/**
 * The Month tab (budgets spec, "The Month tab"): one month's Budgets against
 * its actuals, Income then Expense, with the notes saying when the numbers
 * aren't final, a bar under monthly Expense roots and a menu on each budgeted
 * root.
 */
export function MonthTab({
  householdId,
  month,
  currentMonth,
  onMonth,
  onDialog,
}: {
  householdId: string;
  month: Month;
  /** Where This month goes back to. */
  currentMonth: Month;
  /** Shows another month; undefined is the current one. */
  onMonth: (month: Month | undefined) => void;
  onDialog: (dialog: BudgetDialog) => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("budgets");
  const { api } = useApi();
  // The route's loader has fetched it.
  const { data: view } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/budget-months/{month}",
    { params: { path: { realm_id: realmId, household_id: householdId, month } } },
  );
  const year = month.slice(0, 4);
  const rows: ViewRows = {
    bars: true,
    badges: (root) => (
      <>
        {root.period === "YEARLY" && (
          <Link
            to="/realms/$realmId/households/$householdId/budgets"
            params={{ realmId, householdId }}
            // Keeps the month, for going back to it in the year chosen.
            search={{ tab: "year", year: Number(year), month }}
            className={cn(badgeClass, "underline-offset-2 hover:underline")}
            aria-label={t("month.yearlyLink", { year })}
          >
            {t("month.yearly")}
          </Link>
        )}
        {root.overridden && (
          <OverrideMarker householdId={householdId} categoryId={root.category_id} month={month} />
        )}
      </>
    ),
    menu: (root) =>
      root.period !== null && (
        <RowMenu
          householdId={householdId}
          root={root}
          period={root.period}
          month={month}
          onDialog={onDialog}
        />
      ),
    onAddBudget: (root) => {
      onDialog({ type: "change", category: categoryOf(root), month });
    },
  };

  return (
    <div className="grid gap-4">
      <MonthToolbar month={month} currentMonth={currentMonth} onMonth={onMonth} />
      <BudgetView view={view} empty={t("month.empty", { month: formatMonth(month) })} rows={rows} />
    </div>
  );
}

function MonthToolbar({
  month,
  currentMonth,
  onMonth,
}: {
  month: Month;
  currentMonth: Month;
  onMonth: (month: Month | undefined) => void;
}) {
  const { t } = useTranslation("budgets");
  const step = (count: number) => {
    onMonth(addMonths(month, count));
  };
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Button
        variant="outline"
        size="icon"
        aria-label={t("month.previous")}
        onClick={() => {
          step(-1);
        }}
      >
        <ChevronLeftIcon aria-hidden="true" />
      </Button>
      <MonthInput
        label={t("month.picker")}
        hideLabel
        value={month}
        onValueChange={(value) => {
          onMonth(value);
        }}
      />
      <Button
        variant="outline"
        size="icon"
        aria-label={t("month.next")}
        onClick={() => {
          step(1);
        }}
      >
        <ChevronRightIcon aria-hidden="true" />
      </Button>
      {month !== currentMonth && (
        <Button
          variant="ghost"
          onClick={() => {
            onMonth(undefined);
          }}
        >
          {t("month.thisMonth")}
        </Button>
      )}
    </div>
  );
}

/**
 * The Override badge: focusable, with the Recurring amount in its tooltip,
 * read from the Budget only once the badge is hovered or focused.
 */
function OverrideMarker({
  householdId,
  categoryId,
  month,
}: {
  householdId: string;
  categoryId: string;
  month: Month;
}) {
  const { t } = useTranslation("budgets");
  const descriptionId = useId();
  const [wanted, setWanted] = useState(false);
  const { budget, recurring } = useRecurringAmount(householdId, categoryId, month, wanted);
  const text =
    recurring === undefined
      ? budget.isError
        ? t("month.recurringFailed")
        : t("month.recurringLoading")
      : t("month.recurring", { amount: formatMoney(recurring) });

  return (
    <Tooltip
      onOpenChange={(open) => {
        if (open) {
          setWanted(true);
        }
      }}
    >
      <TooltipTrigger
        type="button"
        className={cn(badgeClass, "cursor-default focus-visible:ring-2 focus-visible:ring-ring")}
        aria-describedby={descriptionId}
        onFocus={() => {
          setWanted(true);
        }}
        onPointerEnter={() => {
          setWanted(true);
        }}
      >
        {t("plans.overrideBadge")}
      </TooltipTrigger>
      <span id={descriptionId} className="sr-only">
        {wanted ? text : ""}
      </span>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The Recurring amount in force at a month, from the Category's Budget, read
 * only once `wanted`: the Override marker's tooltip and the row menu share it.
 */
function useRecurringAmount(
  householdId: string,
  categoryId: string,
  month: Month,
  wanted: boolean,
) {
  const realmId = useRealmId();
  const { api } = useApi();
  const budget = api.useQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/budgets/{category_id}",
    { params: { path: { realm_id: realmId, household_id: householdId, category_id: categoryId } } },
    { enabled: wanted },
  );
  const recurring = budget.data === undefined ? undefined : recurringAt(budget.data, month)?.amount;
  return { budget, recurring };
}

/**
 * A budgeted root's ⋯ menu (budgets spec, "Row actions in the Month tab"):
 * ticket 03's dialogs for the month being viewed, and, on a monthly root, its
 * month's amount.
 */
function RowMenu({
  householdId,
  root,
  period,
  month,
  onDialog,
}: {
  householdId: string;
  root: BudgetRoot;
  period: string;
  month: Month;
  onDialog: (dialog: BudgetDialog) => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("budgets");
  const { t: tCommon } = useTranslation();
  const [opened, setOpened] = useState(false);
  const monthly = period === "MONTHLY";
  // Its Back to the Recurring amount item names the amount.
  const { recurring } = useRecurringAmount(
    householdId,
    root.category_id,
    month,
    opened && root.overridden,
  );
  const clear = useClearOverride(householdId);
  const toast = useInfoToast();
  const errorToast = useErrorToast();
  const category = categoryOf(root);
  const names = { category: root.name, month: formatMonth(month) };

  const clearOverride = () => {
    clear.mutate(
      {
        params: {
          path: {
            realm_id: realmId,
            household_id: householdId,
            category_id: root.category_id,
            month,
          },
        },
      },
      {
        onSuccess: () => {
          toast(t("toasts.overrideCleared", names));
        },
        onError: (error) => {
          const failure = errorText(error, tCommon);
          errorToast(
            t("toasts.clearFailed", { month: names.month }),
            failure.detail ?? failure.title,
          );
        },
      },
    );
  };

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) {
          setOpened(true);
        }
      }}
    >
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="size-11 sm:size-8"
            aria-label={t("month.actions", { category: root.name })}
          />
        }
      >
        <EllipsisIcon aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto">
        <DropdownMenuItem
          onClick={() => {
            onDialog({ type: "change", category, month });
          }}
        >
          {t("plans.changeBudget")}
        </DropdownMenuItem>
        {monthly && (
          <DropdownMenuItem
            onClick={() => {
              onDialog({ type: "override", category, month, fixedMonth: true });
            }}
          >
            {t(root.overridden ? "month.changeMonth" : "month.setMonth", names)}
          </DropdownMenuItem>
        )}
        {monthly && root.overridden && (
          <DropdownMenuItem disabled={clear.isPending} onClick={clearOverride}>
            {recurring === undefined
              ? t("plans.backToRecurring")
              : t("month.backToRecurring", { amount: formatMoney(recurring) })}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onClick={() => {
            onDialog({ type: "end", category, month });
          }}
        >
          {t("plans.endBudget")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
