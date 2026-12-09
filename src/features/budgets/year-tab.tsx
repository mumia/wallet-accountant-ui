import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { formatMoney, signForDisplay, type Money } from "../../lib/money";
import type { BudgetDialog } from "./budget-dialogs";
import { BudgetView, categoryOf, toneClass, type ViewRows } from "./budget-view";
import { isEmpty } from "./month-view";
import { badgeClass } from "./plans-tab";
import { januaryOf, yearText } from "./view-search";
import { useRealmId } from "../../lib/realm-id";

/** The years the search params and the API take. */
const firstYear = 1;
const lastYear = 9999;

/**
 * The Year tab (budgets spec, "The Year tab"): the Month tab's layout for a
 * year, monthly and yearly roots alike planned, without bars or row menus,
 * and the year's net.
 */
export function YearTab({
  householdId,
  year,
  currentYear,
  onYear,
  onDialog,
}: {
  householdId: string;
  year: number;
  /** Where This year goes back to. */
  currentYear: number;
  /** Shows another year; undefined is the current one. */
  onYear: (year: number | undefined) => void;
  onDialog: (dialog: BudgetDialog) => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("budgets");
  const { api } = useApi();
  // The route's loader has fetched it.
  const { data: view } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/budget-years/{year}",
    { params: { path: { realm_id: realmId, household_id: householdId, year: yearText(year) } } },
  );
  const rows: ViewRows = {
    bars: false,
    badges: (root) => (
      <>
        {root.period === "YEARLY" && <span className={badgeClass}>{t("month.yearly")}</span>}
        {root.overridden && <span className={badgeClass}>{t("plans.overrideBadge")}</span>}
      </>
    ),
    // Changes start from the year's January.
    onAddBudget: (root) => {
      onDialog({ type: "change", category: categoryOf(root), month: januaryOf(year) });
    },
  };

  return (
    <div className="grid gap-4">
      <YearToolbar year={year} currentYear={currentYear} onYear={onYear} />
      <BudgetView view={view} empty={t("year.empty", { year: yearText(year) })} rows={rows} />
      {!isEmpty(view) && (
        <p className="border-t px-2 pt-3 font-medium tabular-nums">
          {t("year.plannedToKeep")} <Net money={view.planned_net} />
          {" · "}
          {t("year.kept")} <Net money={view.actual_net} />
        </p>
      )}
    </div>
  );
}

/** A net, in the warning colour when negative; its minus sign says so too. */
function Net({ money }: { money: Money }) {
  return (
    <span className={signForDisplay(money.amount) < 0 ? toneClass.warning : undefined}>
      {formatMoney(money)}
    </span>
  );
}

function YearToolbar({
  year,
  currentYear,
  onYear,
}: {
  year: number;
  currentYear: number;
  onYear: (year: number | undefined) => void;
}) {
  const { t } = useTranslation("budgets");
  const shown = yearText(year);
  const [text, setText] = useState(shown);
  // When the year changes from outside (the arrows, This year), the text follows.
  const [lastShown, setLastShown] = useState(shown);
  if (shown !== lastShown) {
    setLastShown(shown);
    setText(shown);
  }
  const step = (count: number) => {
    onYear(Math.min(lastYear, Math.max(firstYear, year + count)));
  };

  return (
    <div className="flex flex-wrap items-end gap-2">
      <Button
        variant="outline"
        size="icon"
        aria-label={t("year.previous")}
        disabled={year <= firstYear}
        onClick={() => {
          step(-1);
        }}
      >
        <ChevronLeftIcon aria-hidden="true" />
      </Button>
      <Input
        aria-label={t("year.picker")}
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        className="w-24 tabular-nums"
        value={text}
        onChange={(event) => {
          const typed = event.target.value.trim();
          setText(typed);
          if (/^\d{4}$/.test(typed) && typed !== "0000") {
            setLastShown(typed);
            onYear(Number(typed));
          }
        }}
        // A year left half typed goes back to the one shown.
        onBlur={() => {
          setText(shown);
        }}
      />
      <Button
        variant="outline"
        size="icon"
        aria-label={t("year.next")}
        disabled={year >= lastYear}
        onClick={() => {
          step(1);
        }}
      >
        <ChevronRightIcon aria-hidden="true" />
      </Button>
      {year !== currentYear && (
        <Button
          variant="ghost"
          onClick={() => {
            onYear(undefined);
          }}
        >
          {t("year.thisYear")}
        </Button>
      )}
    </div>
  );
}
