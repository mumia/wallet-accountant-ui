// Which month and year the Budgets page shows, kept in its search params
// (budgets spec, "The Year tab"): switching between the Month and Year tabs
// keeps the year.
import type { BudgetsSearch } from "../../lib/search";
import type { Month } from "../../lib/month";

export type BudgetsTab = NonNullable<BudgetsSearch["tab"]>;

/** "2027", "0099": a year as the API writes it. */
export function yearText(year: number): string {
  return String(year).padStart(4, "0");
}

/** The year's January: where a change from the Year tab starts. */
export function januaryOf(year: number): Month {
  return `${yearText(year)}-01` as Month;
}

/** The tab shown: the Month tab unless the params say otherwise. */
export function tabOf(search: BudgetsSearch): BudgetsTab {
  return search.tab ?? "month";
}

/**
 * The params for another tab. Month → Year opens the month's year; Year →
 * Month opens the same month in the year chosen. The current month and year
 * are left out, as they are the default.
 */
export function searchForTab(
  search: BudgetsSearch,
  next: BudgetsTab,
  currentMonth: Month,
): BudgetsSearch {
  const month = search.month ?? currentMonth;
  const currentYear = Number(currentMonth.slice(0, 4));
  let year = search.year ?? currentYear;
  let shownMonth = month;
  const from = tabOf(search);
  if (from === "month" && next === "year") {
    year = Number(month.slice(0, 4));
  }
  if (from === "year" && next === "month") {
    shownMonth = `${yearText(year)}-${month.slice(5)}` as Month;
  }
  return {
    tab: next,
    ...(shownMonth === currentMonth ? {} : { month: shownMonth }),
    ...(year === currentYear ? {} : { year }),
  };
}
