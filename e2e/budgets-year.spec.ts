import { expect, test, type Locator, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// The Year tab of "Home" in the default mock scenario (src/mocks/db.ts): in
// 2026, Salary €3,200.00 a month, Food €1,100.00 a month with December's
// €1,500.00, Car insurance €1,200.00 a year; Housing and Transport have
// Transactions and no Budget.
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const budgets = `${home}/budgets`;

const side = (page: Page, name: "Income" | "Expense") => page.getByRole("region", { name });
const row = (section: Locator, name: string) =>
  section
    .getByRole("row")
    .filter({ has: section.page().getByRole("rowheader", { name: new RegExp(`^${name}\\b`) }) });
const yearField = (page: Page) => page.getByRole("textbox", { name: "Year shown" });
const monthField = (page: Page) => page.getByRole("group", { name: "Month shown" });

// The current month is December 2026.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
});

test("switching tabs keeps the year both ways", async ({ page }) => {
  await page.goto(`${budgets}?month=2027-03`);
  await page.getByRole("tab", { name: "Year" }).click();
  await expect(page).toHaveURL(/tab=year/);
  await expect(yearField(page)).toHaveValue("2027");

  await page.getByRole("button", { name: "Previous year" }).click();
  await page.getByRole("button", { name: "Previous year" }).click();
  await expect(yearField(page)).toHaveValue("2025");
  await expect(page.getByRole("button", { name: "This year" })).toBeVisible();

  await page.getByRole("tab", { name: "Month" }).click();
  await expect(monthField(page).getByRole("combobox", { name: "Month" })).toHaveValue("03");
  await expect(monthField(page).getByRole("textbox", { name: "Year" })).toHaveValue("2025");

  // The Yearly badge opens the month's year, and back keeps the month.
  await page.goto(`${budgets}?month=2026-11`);
  await row(side(page, "Expense"), "Car insurance")
    .getByRole("link", { name: "Yearly: see 2026" })
    .click();
  await expect(page.getByRole("tab", { name: "Year" })).toHaveAttribute("aria-selected", "true");
  await expect(yearField(page)).toHaveValue("2026");
  await expect(page.getByRole("button", { name: "This year" })).toBeHidden();
  await page.getByRole("tab", { name: "Month" }).click();
  await expect(monthField(page).getByRole("combobox", { name: "Month" })).toHaveValue("11");
});

test("the year field, the arrows and This year move the year, without limit", async ({ page }) => {
  await page.goto(`${budgets}?tab=year`);
  await expect(yearField(page)).toHaveValue("2026");
  await yearField(page).fill("2019");
  await expect(page).toHaveURL(/year=2019/);
  await expect(page.getByText("Nothing planned or spent in 2019.")).toBeVisible();
  await page.getByRole("button", { name: "Previous year" }).click();
  await expect(yearField(page)).toHaveValue("2018");
  // Later years keep the plans in force.
  await yearField(page).fill("2031");
  await expect(row(side(page, "Income"), "Salary").getByRole("cell").first()).toHaveText(
    "€38,400.00",
  );
  await page.getByRole("button", { name: "This year" }).click();
  await expect(page).not.toHaveURL(/year=/);
  await expect(yearField(page)).toHaveValue("2026");
});

test("plans monthly and yearly roots alike, with the net, and without bars or menus", async ({
  page,
}) => {
  await page.goto(`${budgets}?tab=year&year=2026`);

  const income = side(page, "Income");
  await expect(income.getByRole("columnheader")).toHaveText([
    "Category",
    "Planned",
    "Actual",
    "Remaining",
  ]);
  await expect(row(income, "Salary").getByRole("cell").first()).toHaveText("€38,400.00");

  const expense = side(page, "Expense");
  const car = row(expense, "Car insurance");
  await expect(car.getByRole("cell")).toHaveText(["€1,200.00", "€0.00", "€1,200.00 left"]);
  // A plain Yearly badge, not a link; no row menus.
  await expect(car.getByText("Yearly", { exact: true })).toBeVisible();
  await expect(car.getByRole("link")).toHaveCount(0);
  await expect(expense.getByRole("button", { name: /^Actions for/ })).toHaveCount(0);

  // Some month's plan is an override: a badge without a tooltip.
  const food = row(expense, "Food");
  await expect(food.getByRole("cell").first()).toHaveText("€13,300.00");
  await expect(food.getByText("Override", { exact: true })).toBeVisible();
  await expect(food.getByRole("button", { name: "Override" })).toHaveCount(0);
  await expect(row(expense, "Total").getByRole("cell").first()).toHaveText("€14,500.00");

  // Kept counts December's Rent bank row, from the Scheduled transaction fixtures.
  await expect(page.getByText("Planned to keep €23,900.00 · Kept €19,448.24")).toBeVisible();

  // Add a Budget from the Not budgeted group starts in the year's January.
  await row(expense, "Transport")
    .getByRole("button", { name: "Add a Budget to Transport" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Add a Budget: Transport" });
  const from = dialog.getByRole("group", { name: "From" });
  await expect(from.getByRole("combobox", { name: "Month" })).toHaveValue("01");
  await expect(from.getByRole("textbox", { name: "Year" })).toHaveValue("2026");
});

test("axe passes with the notes and an open breakdown", async ({ page }) => {
  await page.goto(`${budgets}?tab=year&year=2026`);
  await expect(page.getByRole("list", { name: "Notes on these numbers" })).toBeVisible();
  const expense = side(page, "Expense");
  await expense.getByRole("button", { name: "Food", exact: true }).click();
  await expect(row(expense, "Groceries")).toBeVisible();
  await expectAccessible(page);
});
