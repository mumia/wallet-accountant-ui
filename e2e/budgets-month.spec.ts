import { expect, test, type Locator, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// The Month tab of "Home" in the default mock scenario (src/mocks/db.ts):
// Salary €3,200.00 a month; Food €1,100.00 a month and €1,500.00 for December
// 2026; Car insurance €1,200.00 a year; Housing (with Rent) and Transport have
// Transactions and no Budget. Main's Transactions run to November 2026, whose
// Uncategorised rows and USD 19.99 out leave it not final; on the pinned clock
// the Scheduled transaction fixtures (src/mocks/scheduled-fixtures.ts) add
// December's Rent bank row (€1,150.00) and yesterday's Basic-Fit row.
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const budgets = `${home}/budgets`;
const foodId = "0190f5f2-7c00-7000-8000-000000000300";

const side = (page: Page, name: "Income" | "Expense") => page.getByRole("region", { name });
const row = (section: Locator, name: string) =>
  section
    .getByRole("row")
    .filter({ has: section.page().getByRole("rowheader", { name: new RegExp(`^${name}\\b`) }) });
const monthField = (page: Page) => page.getByRole("group", { name: "Month shown" });

async function expectMonth(page: Page, month: string, year: string) {
  await expect(
    monthField(page).getByRole("combobox", { name: "Month" }).locator("option:checked"),
  ).toHaveText(month);
  await expect(monthField(page).getByRole("textbox", { name: "Year" })).toHaveValue(year);
}

// The current month is December 2026.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
});

test("opens on the current month; the arrows, the picker and This month move it, and the URL keeps it", async ({
  page,
}) => {
  await page.goto(budgets);
  await expect(page.getByRole("tab", { name: "Month" })).toHaveAttribute("aria-selected", "true");
  await expectMonth(page, "December", "2026");
  await expect(page.getByRole("button", { name: "This month" })).toBeHidden();

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page).toHaveURL(/month=2026-11/);
  await expectMonth(page, "November", "2026");
  await expect(row(side(page, "Expense"), "Transport")).toBeVisible();

  // Without limit: on past the last month with a Budget or a Transaction.
  await page.getByRole("button", { name: "Next month" }).click();
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(page).toHaveURL(/month=2027-01/);
  await expectMonth(page, "January", "2027");

  await monthField(page)
    .getByRole("combobox", { name: "Month" })
    .selectOption({ label: "October" });
  await monthField(page).getByRole("textbox", { name: "Year" }).fill("2026");
  await expect(page).toHaveURL(/month=2026-10/);
  await page.reload();
  await expectMonth(page, "October", "2026");
  await expect(row(side(page, "Income"), "Salary")).toContainText("€200.00 above plan");

  await page.getByRole("button", { name: "This month" }).click();
  await expect(page).not.toHaveURL(/month=/);
  await expectMonth(page, "December", "2026");
});

test("shows monthly and yearly roots with the remaining in words, the totals and an Override marker", async ({
  page,
}) => {
  const budgetReads: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes(`/budgets/${foodId}`)) {
      budgetReads.push(request.url());
    }
  });
  await page.goto(budgets);

  const income = side(page, "Income");
  await expect(income.getByRole("columnheader")).toHaveText([
    "Category",
    "Planned",
    "Actual",
    "Remaining",
    "Actions",
  ]);
  await expect(row(income, "Salary").getByRole("cell")).toHaveText([
    "€3,200.00",
    "€0.00",
    "€3,200.00 to come",
    "",
  ]);

  const expense = side(page, "Expense");
  // Yearly: no monthly plan, and a badge to the year it's planned in.
  const car = row(expense, "Car insurance");
  await expect(car.getByRole("cell")).toHaveText([
    "—Planned yearly",
    "€0.00",
    "—Planned yearly",
    "",
  ]);
  await expect(car.getByRole("link", { name: "Yearly: see 2026" })).toHaveAttribute(
    "href",
    `${budgets}?tab=year&year=2026&month=2026-12`,
  );

  const food = row(expense, "Food");
  await expect(food.getByRole("cell")).toHaveText(["€1,500.00", "€0.00", "€1,500.00 left", ""]);
  // December's Rent row is Housing's, which has no Budget.
  await expect(row(expense, "Total").getByRole("cell")).toHaveText([
    "€1,500.00",
    "€1,150.00",
    "",
    "",
  ]);
  // No net in the Month tab.
  await expect(page.getByText(/Planned to keep/)).toHaveCount(0);

  // December's amount is an override; the Recurring amount is read only when asked.
  const marker = food.getByRole("button", { name: "Override" });
  expect(budgetReads).toEqual([]);
  await marker.focus();
  await expect(marker).toHaveAccessibleDescription("Recurring amount: €1,100.00");
  await expect(page.getByText("Recurring amount: €1,100.00").last()).toBeVisible();
  expect(budgetReads).toHaveLength(1);
  await expectAccessible(page);
});

test("an Expense root over its plan reads over", async ({ page }) => {
  // October's Food spends €227.30; plan €100.00 for it from Plans.
  await page.goto(`${budgets}?tab=plans`);
  const food = page
    .getByRole("list", { name: "Budgets" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: "Food", exact: true }) });
  await food.getByRole("button", { name: "Food", exact: true }).click();
  await food.getByRole("button", { name: "Set a month's amount…" }).click();
  const dialog = page.getByRole("dialog", { name: "Set a month's amount: Food" });
  const month = dialog.getByRole("group", { name: "Month" });
  await month.getByRole("combobox", { name: "Month" }).selectOption({ label: "October" });
  await month.getByRole("textbox", { name: "Year" }).fill("2026");
  await dialog.getByRole("textbox", { name: "Amount for the month (EUR)" }).fill("100");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  await page.goto(`${budgets}?month=2026-10`);
  await expect(row(side(page, "Expense"), "Food")).toContainText("€127.30 over");
});

test("November: the notes, roots without a Budget, and a root's sub-Categories", async ({
  page,
}) => {
  await page.goto(`${budgets}?month=2026-11`);

  await expect(
    page.getByRole("list", { name: "Notes on these numbers" }).getByRole("listitem"),
  ).toHaveText([
    "€79.53 money out is still Uncategorised, so these numbers aren't final.",
    /^USD\s19\.99 out left out: not in EUR\.$/,
  ]);
  await expect(page.getByRole("link", { name: /Uncategorised/ })).toHaveCount(0);

  await expect(row(side(page, "Income"), "Salary")).toContainText("As planned");

  const expense = side(page, "Expense");
  await expect(expense.getByRole("rowheader")).toHaveText([
    /^Car insurance/,
    /^Food/,
    /^Total/,
    /^Housing/,
    /^Transport/,
  ]);
  await expect(expense.getByRole("columnheader", { name: "Not budgeted" })).toBeVisible();
  await expect(row(expense, "Transport").getByRole("cell")).toHaveText([
    "",
    "€111.67",
    "Add a Budget",
    "",
  ]);
  await expect(
    expense.getByText("Included in the total: €1,261.67 outside any Budget."),
  ).toBeVisible();

  // Sub-Categories, collapsed until opened.
  const food = expense.getByRole("button", { name: "Food", exact: true });
  await expect(food).toHaveAttribute("aria-expanded", "false");
  await expect(row(expense, "Groceries")).toHaveCount(0);
  await food.click();
  await expect(food).toHaveAttribute("aria-expanded", "true");
  await expect(row(expense, "Eating out")).toContainText("€34.20");
  await expect(row(expense, "Groceries")).toContainText("€104.79");
  await expectAccessible(page);
  await food.click();
  await expect(row(expense, "Groceries")).toHaveCount(0);

  // Add a Budget from a root without one starts from the month viewed.
  await row(expense, "Transport")
    .getByRole("button", { name: "Add a Budget to Transport" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Add a Budget: Transport" });
  const from = dialog.getByRole("group", { name: "From" });
  await expect(from.getByRole("combobox", { name: "Month" })).toHaveValue("11");
  await expect(from.getByRole("textbox", { name: "Year" })).toHaveValue("2026");
});

test("a month with nothing planned or spent says so", async ({ page }) => {
  await page.goto(`${budgets}?month=2025-06`);
  await expect(page.getByText("Nothing planned or spent in June 2025.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Income" })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Notes on these numbers" })).toHaveCount(0);
});

test("at phone width each root is two lines, without a header row or horizontal scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`${budgets}?month=2026-11`);

  const expense = side(page, "Expense");
  await expect(expense.getByRole("columnheader", { name: "Planned" })).toBeHidden();
  await expect(row(expense, "Food")).toContainText("€138.99 of €1,100.00");
  await expect(row(expense, "Food")).toContainText("€961.01 left");
  await expect(row(expense, "Car insurance")).toContainText("€0.00 spent · planned yearly");
  await expect(row(expense, "Transport")).toContainText("€111.67 spent");
  await expect(row(side(page, "Income"), "Salary")).toContainText("€3,200.00 of €3,200.00");

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await expectAccessible(page);
});
