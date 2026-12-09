import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// "Home" in the default mock scenario (src/mocks/db.ts): Food €1,100.00 a
// month from April 2026 and Car insurance €1,200.00 a year are budgeted;
// Housing and Transport aren't. The mock merges a moved root's Budget a
// second after the move (ADR-0028).
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const categories = `${home}/categories`;

const toasts = (page: Page) => page.getByRole("region", { name: /Notifications/ });
const planRow = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Budgets" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name, exact: true }) });

async function openMove(page: Page, name: string, to: string) {
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: "Move…" }).click();
  const dialog = page.getByRole("dialog", { name: "Move Category" });
  await dialog.getByRole("combobox", { name: "Move to" }).fill(to);
  await page.getByRole("option", { name: to, exact: true }).click();
  return dialog;
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
});

test("moving a budgeted root under a budgeted one warns, and its plan merges", async ({ page }) => {
  await page.goto(categories);

  const dialog = await openMove(page, "Car insurance", "Food");
  const warning = "Car insurance's Budget will be added to Food's. Moving it back won't undo this.";
  await expect(dialog.getByRole("status")).toHaveText(warning);
  await expect(dialog.getByRole("combobox", { name: "Move to" })).toHaveAccessibleDescription(
    warning,
  );
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Move" }).click();
  await expect(dialog).toBeHidden();
  await expect(toasts(page)).toContainText("Car insurance moved. Budgets are being merged.");

  // In the app, without a reload: €1,200.00 a year is €100.00 a month more.
  await page
    .getByRole("navigation", { name: "Household" })
    .getByRole("link", { name: "Budgets" })
    .click();
  await page.getByRole("tab", { name: "Plans" }).click();
  await expect(planRow(page, "Food")).toContainText("€1,200.00 a month");
  await expect(planRow(page, "Car insurance")).toHaveCount(0);
});

test("a budgeted root moving under an unbudgeted one says its Budget moves there", async ({
  page,
}) => {
  await page.goto(categories);

  const dialog = await openMove(page, "Food", "Housing");
  await expect(dialog.getByRole("status")).toHaveText(
    "Food's Budget will move to Housing. Moving it back won't undo this.",
  );
});

test("an unbudgeted root, a sub-Category and a move to the top level show no warning", async ({
  page,
}) => {
  await page.goto(categories);

  let dialog = await openMove(page, "Transport", "Housing");
  await expect(dialog.getByRole("button", { name: "Move" })).toBeEnabled();
  await expect(dialog.getByRole("status")).toBeEmpty();
  await dialog.getByRole("button", { name: "Move" }).click();
  await expect(dialog).toBeHidden();
  await expect(toasts(page)).not.toContainText("Budgets are being merged.");

  dialog = await openMove(page, "Groceries", "Housing");
  await expect(dialog.getByRole("status")).toBeEmpty();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // A budgeted root's own destination, the top level.
  await page.getByRole("button", { name: "Actions for Food" }).click();
  await page.getByRole("menuitem", { name: "Move…" }).click();
  await expect(dialog.getByRole("combobox", { name: "Move to" })).toHaveValue("Top level");
  await expect(dialog.getByRole("button", { name: "Move" })).toBeEnabled();
  await expect(dialog.getByRole("status")).toBeEmpty();
});
