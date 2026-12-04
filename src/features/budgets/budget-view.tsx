// The layout the Month and Year tabs share (budgets spec, "The Month tab" and
// "The Year tab"): the notes, Income then Expense with the remaining amount in
// words, the Not budgeted group and the sub-Categories. What differs between
// the tabs (badges, bars, row menus) comes in as `ViewRows`.
import { ChevronDownIcon, ChevronRightIcon, InfoIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { formatMoney, formatMoneyWithCode, type Money } from "../../lib/money";
import { cn } from "cn";
import type { BudgetCategory } from "./budget-dialogs";
import {
  isEmpty,
  notes,
  progress,
  remainingWords,
  splitRoots,
  type BudgetMonth,
  type BudgetNode,
  type BudgetRoot,
  type BudgetSide,
  type Flow,
  type Note,
  type Side,
  type Tone,
} from "./month-view";

export const toneClass: Record<Tone, string> = {
  warning: "font-medium text-destructive",
  positive: "font-medium text-positive",
  plain: "",
};

/** Hidden below the breakpoint, where a row is two lines. */
const wideOnly = "hidden sm:table-cell";
const amountCell = "text-right tabular-nums";

/** What a tab adds to the shared rows. */
export interface ViewRows {
  /** The badges after a budgeted root's name. */
  badges: (root: BudgetRoot) => ReactNode;
  /** A budgeted root's row menu, in a last column; no column without it. */
  menu?: (root: BudgetRoot) => ReactNode;
  /** The progress bar under monthly Expense roots. */
  bars: boolean;
  /** Add a Budget on a root without one. */
  onAddBudget: (root: BudgetRoot) => void;
}

/** A month's or a year's view: what both share. */
export type View = Pick<
  BudgetMonth,
  "currency" | "income" | "expense" | "uncategorised" | "not_converted"
>;

/** The notes, then Income and Expense, or `empty` when neither has a root. */
export function BudgetView({ view, empty, rows }: { view: View; empty: string; rows: ViewRows }) {
  const { t } = useTranslation("budgets");
  const shownNotes = notes(view);
  return (
    <>
      {shownNotes.length > 0 && (
        <ul aria-label={t("month.notes")} className="grid gap-2">
          {shownNotes.map((note) => (
            <NoteItem
              key={note.kind === "notConverted" ? note.currency : note.kind}
              note={note}
              base={view.currency}
            />
          ))}
        </ul>
      )}
      {isEmpty(view) ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        (["INCOME", "EXPENSE"] as const).map((side) => (
          <SideTable
            key={side}
            side={side}
            data={side === "INCOME" ? view.income : view.expense}
            rows={rows}
          />
        ))
      )}
    </>
  );
}

function NoteItem({ note, base }: { note: Note; base: string }) {
  const { t, i18n } = useTranslation("budgets");
  // "62.15 money out and 120.00 money in", "USD 19.99 out".
  const flowParts = (
    flow: Flow,
    format: (money: Money) => string,
    key: "moneyFlow" | "foreignFlow",
  ) =>
    [
      flow.moneyOut === undefined ? [] : [t(`month.${key}.out`, { amount: format(flow.moneyOut) })],
      flow.moneyIn === undefined ? [] : [t(`month.${key}.in`, { amount: format(flow.moneyIn) })],
    ].flat();
  const list = (parts: string[]) =>
    new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(parts);
  let text: string;
  if (note.kind === "uncategorised") {
    const parts = flowParts(note.flow, (money) => formatMoney(money), "moneyFlow");
    text = t("month.uncategorised", { money: list(parts), count: parts.length });
  } else {
    const parts = flowParts(note.flow, (money) => formatMoneyWithCode(money), "foreignFlow");
    text = t("month.notConverted", { money: list(parts), base });
  }
  return (
    <li className="flex items-start gap-2 rounded-md border bg-muted/50 px-3 py-2 text-sm">
      <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{text}</span>
    </li>
  );
}

function SideTable({ side, data, rows }: { side: Side; data: BudgetSide; rows: ViewRows }) {
  const { t } = useTranslation("budgets");
  const headingId = useId();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (categoryId: string) => {
    const next = new Set(open);
    if (!next.delete(categoryId)) {
      next.add(categoryId);
    }
    setOpen(next);
  };
  if (data.categories.length === 0) {
    return null;
  }
  const { budgeted, notBudgeted, outsideAnyBudget } = splitRoots(data);
  const money = (amount: Money) => formatMoney(amount);
  const withMenu = rows.menu !== undefined;

  return (
    <section aria-labelledby={headingId} className="grid gap-2">
      <h2 id={headingId} className="text-lg font-semibold">
        {t(`kinds.${side}`)}
      </h2>
      <Table aria-labelledby={headingId} className="sm:table-fixed">
        {/* Below the breakpoint each row is two lines, without a header row. */}
        <TableHeader className="max-sm:sr-only">
          <TableRow className="hover:bg-transparent">
            <TableHead>{t("month.columns.category")}</TableHead>
            <TableHead className={cn(wideOnly, "w-32 text-right")}>
              {t("month.columns.planned")}
            </TableHead>
            <TableHead className={cn(wideOnly, "w-32 text-right")}>
              {t("month.columns.actual")}
            </TableHead>
            <TableHead className="text-right sm:w-40">{t("month.columns.remaining")}</TableHead>
            {withMenu && (
              <TableHead className="w-12">
                <span className="sr-only">{t("month.columns.actions")}</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {budgeted.map((root) => (
            <RootRows
              key={root.category_id}
              root={root}
              side={side}
              rows={rows}
              expanded={open.has(root.category_id)}
              onToggle={toggle}
            />
          ))}
          <TableRow className="font-medium hover:bg-transparent">
            <TableHead scope="row" className="whitespace-normal">
              {t("month.total")}
              <span className="block font-normal text-muted-foreground tabular-nums sm:hidden">
                {t("month.of", {
                  actual: money(data.actual_total),
                  planned: money(data.planned_total),
                })}
              </span>
            </TableHead>
            <TableCell className={cn(wideOnly, amountCell)}>{money(data.planned_total)}</TableCell>
            <TableCell className={cn(wideOnly, amountCell)}>{money(data.actual_total)}</TableCell>
            <TableCell />
            {withMenu && <TableCell />}
          </TableRow>
        </TableBody>
        {notBudgeted.length > 0 && (
          <TableBody>
            <TableRow className="hover:bg-transparent">
              <TableHead
                colSpan={withMenu ? 5 : 4}
                scope="colgroup"
                className="pt-4 text-muted-foreground"
              >
                {t("month.notBudgeted")}
              </TableHead>
            </TableRow>
            {notBudgeted.map((root) => (
              <RootRows
                key={root.category_id}
                root={root}
                side={side}
                rows={rows}
                expanded={open.has(root.category_id)}
                onToggle={toggle}
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11 sm:min-h-8"
                    aria-label={t("month.addBudgetTo", { category: root.name })}
                    onClick={() => {
                      rows.onAddBudget(root);
                    }}
                  >
                    {t("addBudget.button")}
                  </Button>
                }
              />
            ))}
          </TableBody>
        )}
      </Table>
      {notBudgeted.length > 0 && (
        <p className="px-2 text-sm text-muted-foreground">
          {t("month.outsideAnyBudget", { amount: money(outsideAnyBudget) })}
        </p>
      )}
    </section>
  );
}

export const categoryOf = (root: BudgetRoot): BudgetCategory => ({
  category_id: root.category_id,
  name: root.name,
});

/** A root's row, then its sub-Categories when open. */
function RootRows({
  root,
  side,
  rows,
  expanded,
  onToggle,
  action,
}: {
  root: BudgetRoot;
  side: Side;
  rows: ViewRows;
  expanded: boolean;
  onToggle: (categoryId: string) => void;
  /** In the Remaining column instead of the words: Add a Budget on a root without one. */
  action?: ReactNode;
}) {
  const { t } = useTranslation("budgets");
  const money = (amount: Money) => formatMoney(amount);
  const yearly = root.period === "YEARLY";
  const bar = rows.bars && side === "EXPENSE" ? progress(root) : undefined;
  const remaining = root.remaining === undefined ? undefined : remainingWords(side, root.remaining);
  const flowWord = side === "EXPENSE" ? "spent" : "received";
  // The second line below the breakpoint: "1,320.40 of 1,500.00", "0.00 spent · planned yearly", "45.00 spent".
  const narrow =
    root.planned === undefined
      ? t(yearly ? `month.${flowWord}Yearly` : `month.${flowWord}`, { actual: money(root.actual) })
      : t("month.of", { actual: money(root.actual), planned: money(root.planned) });
  const withMenu = rows.menu !== undefined;

  return (
    <>
      <TableRow>
        <TableHead scope="row" className="h-auto py-2 font-normal whitespace-normal">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {root.children.length > 0 ? (
              <Button
                variant="ghost"
                className="-ml-2 h-auto min-h-11 px-2 font-medium sm:min-h-9"
                aria-expanded={expanded}
                onClick={() => {
                  onToggle(root.category_id);
                }}
              >
                {expanded ? (
                  <ChevronDownIcon aria-hidden="true" />
                ) : (
                  <ChevronRightIcon aria-hidden="true" />
                )}
                {root.name}
              </Button>
            ) : (
              <span className="font-medium">{root.name}</span>
            )}
            {root.period !== null && rows.badges(root)}
          </div>
          <span className="block text-muted-foreground tabular-nums sm:hidden">{narrow}</span>
          {bar !== undefined && (
            <div aria-hidden="true" className="mt-1.5 h-1.5 w-full max-w-48 rounded-full bg-muted">
              <div
                className={cn("h-full rounded-full", bar.over ? "bg-destructive" : "bg-primary")}
                style={{ width: `${String(bar.share * 100)}%` }}
              />
            </div>
          )}
        </TableHead>
        <TableCell className={cn(wideOnly, amountCell)}>
          {root.planned === undefined
            ? root.period !== null && <Dash period={root.period} />
            : money(root.planned)}
        </TableCell>
        <TableCell className={cn(wideOnly, amountCell)}>{money(root.actual)}</TableCell>
        <TableCell className={amountCell}>
          {action ??
            (remaining === undefined ? (
              root.period !== null && <Dash period={root.period} />
            ) : (
              <span className={toneClass[remaining.tone]}>
                {t(`month.remaining.${remaining.word}`, { amount: money(remaining.amount) })}
              </span>
            ))}
        </TableCell>
        {withMenu && (
          <TableCell className="py-1 text-right">
            {root.period !== null && rows.menu?.(root)}
          </TableCell>
        )}
      </TableRow>
      {expanded && <ChildRows nodes={root.children} depth={1} withMenu={withMenu} />}
    </>
  );
}

/** "—" where a yearly root has no monthly plan, read out as such. */
function Dash({ period }: { period: string }) {
  const { t } = useTranslation("budgets");
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">
        {period === "YEARLY" ? t("month.plannedYearly") : t("month.notPlanned")}
      </span>
    </>
  );
}

function ChildRows({
  nodes,
  depth,
  withMenu,
}: {
  nodes: readonly BudgetNode[];
  depth: number;
  withMenu: boolean;
}) {
  return nodes.map((node) => (
    <ChildRow key={node.category_id} node={node} depth={depth} withMenu={withMenu} />
  ));
}

function ChildRow({
  node,
  depth,
  withMenu,
}: {
  node: BudgetNode;
  depth: number;
  withMenu: boolean;
}) {
  const money = formatMoney(node.actual);
  return (
    <>
      <TableRow className="text-muted-foreground">
        <TableHead
          scope="row"
          className="h-auto py-1.5 font-normal whitespace-normal text-muted-foreground"
          style={{ paddingLeft: `${String(depth * 1.5 + 0.5)}rem` }}
        >
          {node.name}
          <span className="block tabular-nums sm:hidden">{money}</span>
        </TableHead>
        <TableCell className={wideOnly} />
        <TableCell className={cn(wideOnly, amountCell)}>{money}</TableCell>
        <TableCell />
        {withMenu && <TableCell />}
      </TableRow>
      <ChildRows nodes={node.children} depth={depth + 1} withMenu={withMenu} />
    </>
  );
}
