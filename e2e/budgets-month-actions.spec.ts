import { expect, test, type Locator, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// The row menus of the Month tab of "Home" in the default mock scenario
// (src/mocks/db.ts): Food €1,100.00 a month with €1,500.00 for December 2026;
// Car insurance €1,200.00 a year.
const budgets =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001/budgets";

const expense = (page: Page) => page.getByRole("region", { name: "Expense" });
const row = (section: Locator, name: string) =>
  section
    .getByRole("row")
    .filter({ has: section.page().getByRole("rowheader", { name: new RegExp(`^${name}\\b`) }) });
const openMenu = async (page: Page, name: string) => {
  await row(expense(page), name)
    .getByRole("button", { name: `Actions for ${name}` })
    .click();
  return page.getByRole("menu");
};

// The current month is December 2026.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
});

test("from a row, go back to the Recurring amount and set this month's amount again", async ({
  page,
}) => {
  await page.goto(budgets);
  const food = row(expense(page), "Food");
  await expect(food.getByRole("button", { name: "Override" })).toBeVisible();

  const menu = await openMenu(page, "Food");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Change Budget…",
    "Change December 2026's amount…",
    "Back to the Recurring amount (€1,100.00)",
    "End Budget…",
  ]);
  await expectAccessible(page);

  await menu.getByRole("menuitem", { name: "Back to the Recurring amount (€1,100.00)" }).click();
  await expect(
    page.getByText("Food: December 2026 is back to the Recurring amount."),
  ).toBeVisible();
  await expect(food.getByRole("button", { name: "Override" })).toHaveCount(0);
  await expect(food.getByRole("cell").first()).toHaveText("€1,100.00");

  await (
    await openMenu(page, "Food")
  )
    .getByRole("menuitem", { name: "Set December 2026's amount…" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Set December 2026's amount: Food" });
  // The month is the one being viewed.
  await expect(dialog.getByRole("group", { name: "Month" })).toHaveCount(0);
  await dialog.getByRole("textbox", { name: "Amount for the month (EUR)" }).fill("1250");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  const marker = food.getByRole("button", { name: "Override" });
  await expect(marker).toBeVisible();
  await expect(food.getByRole("cell").first()).toHaveText("€1,250.00");
  await marker.focus();
  await expect(marker).toHaveAccessibleDescription("Recurring amount: €1,100.00");

  // With an override, the dialog changes it.
  await (
    await openMenu(page, "Food")
  )
    .getByRole("menuitem", { name: "Change December 2026's amount…" })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Change December 2026's amount: Food" }),
  ).toBeVisible();
});

test("a yearly root's menu has no month's amount", async ({ page }) => {
  await page.goto(budgets);
  const menu = await openMenu(page, "Car insurance");
  await expect(menu.getByRole("menuitem")).toHaveText(["Change Budget…", "End Budget…"]);
});

test("Change and End from a row start from the month being viewed", async ({ page }) => {
  await page.goto(`${budgets}?month=2026-11`);

  await (await openMenu(page, "Food")).getByRole("menuitem", { name: "Change Budget…" }).click();
  const change = page.getByRole("dialog", { name: "Change Budget: Food" });
  const from = change.getByRole("group", { name: "From" });
  await expect(from.getByRole("combobox", { name: "Month" })).toHaveValue("11");
  await expect(from.getByRole("textbox", { name: "Year" })).toHaveValue("2026");
  await page.keyboard.press("Escape");
  await expect(change).toBeHidden();

  await (await openMenu(page, "Food")).getByRole("menuitem", { name: "End Budget…" }).click();
  const end = page.getByRole("dialog", { name: "End Budget: Food" });
  const noBudgetFrom = end.getByRole("group", { name: "No Budget from" });
  await expect(noBudgetFrom.getByRole("combobox", { name: "Month" })).toHaveValue("11");
  await expect(noBudgetFrom.getByRole("textbox", { name: "Year" })).toHaveValue("2026");
  // December's override goes with it.
  await end.getByRole("button", { name: "End Budget" }).click();
  await end.getByRole("button", { name: "End Budget" }).click();
  await expect(end).toBeHidden();

  // Food now spends outside any Budget.
  await expect(
    row(expense(page), "Food").getByRole("button", { name: "Add a Budget to Food" }),
  ).toBeVisible();
});
