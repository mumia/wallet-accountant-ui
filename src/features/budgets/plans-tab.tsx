import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useErrorToast, useInfoToast } from "../../components/toaster";
import { Button } from "../../components/ui/button";
import { Card, CardContent } from "../../components/ui/card";
import { errorText } from "../../components/error-text";
import type { CategoryNode } from "../../lib/categories";
import type { Month } from "../../lib/month";
import { useClearOverride, type BudgetCategory, type BudgetDialog } from "./budget-dialogs";
import { useBudgets } from "../../lib/budget-query";
import { nowAndNext, timeline, type Budget, type TimelineEntry } from "./plan";
import { useBaseCurrency, usePlanText } from "./plan-text";
import { useRealmId } from "../../lib/realm-id";

export const badgeClass =
  "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium";

/**
 * The Plans tab (budgets spec, "Plans tab"): every Budget, ended ones
 * included, with what it plans now and next; each expands into its timeline
 * of changes and Month overrides, and the actions on it.
 */
export function PlansTab({
  householdId,
  roots,
  month,
  addBudget,
  onDialog,
}: {
  householdId: string;
  /** The Category tree's roots, which name each Budget's Category. */
  roots: readonly CategoryNode[];
  /** The current month, which "now" means and changes start from. */
  month: Month;
  /** Add a Budget, for the empty state. */
  addBudget: ReactNode;
  onDialog: (dialog: BudgetDialog) => void;
}) {
  const { t } = useTranslation("budgets");
  const budgets = useBudgets(householdId);
  const byId = new Map(roots.map((root) => [root.category_id, root]));
  // A Budget belongs to a root; one whose Category isn't a root any more is
  // being merged into its new root's (ADR-0028), and drops out of the list.
  const rows = budgets.flatMap((budget) => {
    const category = byId.get(budget.category_id);
    return category === undefined ? [] : [{ budget, category }];
  });

  if (rows.length === 0) {
    return (
      <Card>
        <CardContent className="grid justify-items-start gap-3">
          <p className="text-sm text-muted-foreground">{t("plans.empty")}</p>
          {addBudget}
        </CardContent>
      </Card>
    );
  }
  return (
    <Card className="py-2">
      <CardContent className="px-2">
        <ul aria-label={t("plans.list")} className="grid divide-y">
          {rows.map(({ budget, category }) => (
            <PlanRow
              key={budget.category_id}
              householdId={householdId}
              budget={budget}
              category={category}
              month={month}
              onDialog={onDialog}
            />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function PlanRow({
  householdId,
  budget,
  category,
  month,
  onDialog,
}: {
  householdId: string;
  budget: Budget;
  category: CategoryNode;
  month: Month;
  onDialog: (dialog: BudgetDialog) => void;
}) {
  const { t } = useTranslation("budgets");
  const currency = useBaseCurrency(householdId);
  const text = usePlanText(currency);
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const { now, next } = nowAndNext(budget, month);
  const nowText =
    now.kind === "amount"
      ? text.plan(now.period, now.amount)
      : now.kind === "ended"
        ? t("plans.now.ended", { month: text.month(now.from) })
        : t("plans.now.notStarted");
  const summary =
    next === undefined
      ? nowText
      : t("plans.nowAndNext", {
          now: nowText,
          next:
            next.kind === "end"
              ? t("plans.next.end", { month: text.month(next.from) })
              : t("plans.next.amount", {
                  plan: text.plan(next.period, next.amount),
                  month: text.month(next.from),
                }),
        });
  const target: BudgetCategory = { category_id: category.category_id, name: category.name };

  return (
    <li className="grid gap-2 py-1">
      <div className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 px-1">
        <Button
          variant="ghost"
          className="h-auto min-h-11 px-2 font-medium"
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={() => {
            setExpanded(!expanded);
          }}
        >
          {expanded ? (
            <ChevronDownIcon aria-hidden="true" />
          ) : (
            <ChevronRightIcon aria-hidden="true" />
          )}
          {category.name}
        </Button>
        {(category.kind === "INCOME" || category.kind === "EXPENSE") && (
          <span className={badgeClass}>{t(`kinds.${category.kind}`)}</span>
        )}
        <span className="text-sm text-muted-foreground tabular-nums">{summary}</span>
      </div>
      <div id={panelId} hidden={!expanded} className="grid gap-3 pb-2 pl-10">
        <ol aria-label={t("plans.timeline", { name: category.name })} className="grid gap-1">
          {timeline(budget).map((entry) => (
            <TimelineRow
              key={`${entry.kind}-${entry.month}`}
              householdId={householdId}
              category={target}
              entry={entry}
              currency={currency}
            />
          ))}
        </ol>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onDialog({ type: "change", category: target, month });
            }}
          >
            {t("plans.changeBudget")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onDialog({ type: "override", category: target, month });
            }}
          >
            {t("plans.setMonth")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onDialog({ type: "end", category: target, month });
            }}
          >
            {t("plans.endBudget")}
          </Button>
        </div>
      </div>
    </li>
  );
}

function TimelineRow({
  householdId,
  category,
  entry,
  currency,
}: {
  householdId: string;
  category: BudgetCategory;
  entry: TimelineEntry;
  currency: string;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("budgets");
  const text = usePlanText(currency);
  const textId = useId();
  const clear = useClearOverride(householdId);
  const toast = useInfoToast();
  const errorToast = useErrorToast();
  const { t: tCommon } = useTranslation();
  const month = text.month(entry.month);

  if (entry.kind === "change") {
    return (
      <li className="text-sm tabular-nums">
        {entry.amount === undefined
          ? t("plans.end", { month })
          : t("plans.change", { month, plan: text.plan(entry.period, entry.amount) })}
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-center gap-2 text-sm tabular-nums">
      <span id={textId}>
        {entry.recurring === undefined
          ? t("plans.overrideAlone", { month, amount: text.money(entry.amount) })
          : t("plans.override", {
              month,
              amount: text.money(entry.amount),
              recurring: text.money(entry.recurring),
            })}
      </span>
      <span className={badgeClass}>{t("plans.overrideBadge")}</span>
      <Button
        variant="link"
        size="sm"
        className="h-auto min-h-11 px-1"
        aria-describedby={textId}
        disabled={clear.isPending}
        onClick={() => {
          clear.mutate(
            {
              params: {
                path: {
                  realm_id: realmId,
                  household_id: householdId,
                  category_id: category.category_id,
                  month: entry.month,
                },
              },
            },
            {
              onSuccess: () => {
                toast(t("toasts.overrideCleared", { category: category.name, month }));
              },
              onError: (error) => {
                const failure = errorText(error, tCommon);
                errorToast(t("toasts.clearFailed", { month }), failure.detail ?? failure.title);
              },
            },
          );
        }}
      >
        {t("plans.backToRecurring")}
      </Button>
    </li>
  );
}
