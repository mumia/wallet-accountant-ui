import { PlusIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import type { CategoryNode } from "../../lib/categories";
import type { Month } from "../../lib/month";
import type { BudgetCategory } from "./budget-dialogs";
import { useBudgets } from "../../lib/budget-query";
import { periodAt } from "./plan";

const kinds = ["INCOME", "EXPENSE"] as const;

const byName = (a: CategoryNode, b: CategoryNode) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

/**
 * Add a Budget (budgets spec, "Plans tab"): every root Income and Expense
 * Category, Income first, those with a Budget in force this month marked.
 * Picking any opens Change Budget for it.
 */
export function AddBudgetPicker({
  householdId,
  roots,
  month,
  onPick,
}: {
  householdId: string;
  /** The Category tree's roots. */
  roots: readonly CategoryNode[];
  month: Month;
  onPick: (category: BudgetCategory) => void;
}) {
  const { t } = useTranslation("budgets");
  const budgets = useBudgets(householdId);
  const budgeted = new Set(
    budgets
      .filter((budget) => periodAt(budget, month) !== undefined)
      .map(({ category_id }) => category_id),
  );
  const groups = kinds
    .map((kind) => ({ kind, roots: roots.filter((root) => root.kind === kind).sort(byName) }))
    .filter((group) => group.roots.length > 0);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" />}>
        <PlusIcon aria-hidden="true" />
        {t("addBudget.button")}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        {groups.length === 0 && (
          <DropdownMenuItem disabled>{t("addBudget.noRoots")}</DropdownMenuItem>
        )}
        {groups.map((group) => (
          <DropdownMenuGroup key={group.kind}>
            <DropdownMenuLabel>{t(`kinds.${group.kind}`)}</DropdownMenuLabel>
            {group.roots.map((root) => (
              <DropdownMenuItem
                key={root.category_id}
                onClick={() => {
                  onPick({ category_id: root.category_id, name: root.name });
                }}
              >
                <span className="flex-1">{root.name}</span>
                {budgeted.has(root.category_id) && (
                  <span className="text-xs text-muted-foreground">{t("addBudget.hasBudget")}</span>
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
