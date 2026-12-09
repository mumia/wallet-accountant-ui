import { expect, test, type Page } from "@playwright/test";

import { comboboxListOpen, expectAccessible } from "./axe";
import { lastWrite, recordRuleWrites, writeCount } from "./rule-writes";

// "Home" in the default mock scenario (src/mocks/db.ts) has four Rules:
// Bol.com, Bol.com household, Online shops and Salary. "Cabin" has none.
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const cabin =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000002";

const navigation = (page: Page) => page.getByRole("navigation", { name: "Household" });
const rowOf = (page: Page, name: string) =>
  page.getByRole("row").filter({ has: page.getByRole("cell", { name, exact: true }) });

async function rowAction(page: Page, name: string, action: string) {
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: action }).click();
}

async function pickCategory(page: Page, category: string) {
  const picker = page.getByRole("combobox", { name: "Category" });
  await picker.fill(category.split(" › ").at(-1) ?? category);
  await page.getByRole("option", { name: category, exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await recordRuleWrites(page);
});

test("the nav leads to Rules after Categories, which lists them with their conditions", async ({
  page,
}) => {
  await page.goto(home);

  const links = navigation(page).getByRole("link");
  await expect(links.filter({ hasText: /^(Categories|Rules)$/ })).toHaveText([
    "Categories",
    "Rules",
  ]);
  await navigation(page).getByRole("link", { name: "Rules" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Rules" })).toBeVisible();
  await expect(page.getByRole("row").nth(1)).toContainText("Bol.com");
  await expect(rowOf(page, "Bol.com household")).toContainText(
    "Other party is Bol.com · money out",
  );
  await expect(rowOf(page, "Online shops")).toContainText("Description contains order");
  await expect(rowOf(page, "Salary")).toContainText(
    "Description starts with salary · money in · Main",
  );
  await expect(rowOf(page, "Bol.com household")).toContainText("Housing");
  await expect(page.getByRole("switch", { name: "Enabled: Salary" })).toBeChecked();
  await expectAccessible(page);
});

test("a Household with no Rules says what they're for", async ({ page }) => {
  await page.goto(`${cabin}/rules`);

  await expect(
    page.getByText("No Rules yet. Rules suggest a Category for rows in To review."),
  ).toBeVisible();
  await expectAccessible(page);
});

test("creates a Rule, which the list then shows", async ({ page }) => {
  await page.goto(`${home}/rules`);
  await page.getByRole("link", { name: "New Rule" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New Rule" })).toBeVisible();
  await expect(navigation(page).getByRole("link", { name: "Rules" })).toHaveAttribute(
    "data-active",
  );

  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Supermarket");
  await page.getByRole("textbox", { name: "Other party text" }).fill("  Mercadona ");
  await page.getByRole("radio", { name: "Money out" }).check();
  await pickCategory(page, "Food › Groceries");
  await expectAccessible(page);

  await page.getByRole("button", { name: "Create" }).click();
  const { body } = await lastWrite(page, "POST");
  expect(body).toMatchObject({
    name: "Supermarket",
    enabled: true,
    conditions: { party: { operator: "CONTAINS", value: "Mercadona" }, direction: "OUT" },
  });
  expect(body).not.toHaveProperty("apply_retroactively");
  await expect(page.getByRole("heading", { level: 1, name: "Rules" })).toBeVisible();
  await expect(rowOf(page, "Supermarket")).toContainText(
    "Other party contains Mercadona · money out",
  );
  await expect(rowOf(page, "Supermarket")).toContainText("Food › Groceries");
});

test("the form checks what it can before sending, and a taken name shows on Name", async ({
  page,
}) => {
  await page.goto(`${home}/rules/new`);

  await page.getByRole("combobox", { name: "Other party" }).selectOption("Any");
  await page.getByRole("button", { name: "Create" }).click();
  const name = page.getByRole("textbox", { name: "Name", exact: true });
  await expect(name).toHaveAccessibleDescription("Give the Rule a name");
  await expect(page.getByRole("group", { name: "Conditions" })).toContainText(
    "Add an Other party or description condition",
  );
  await expect(page.getByRole("combobox", { name: "Category" })).toHaveAccessibleDescription(
    /Pick a Category/,
  );
  expect(await writeCount(page)).toBe(0);
  await expectAccessible(page);

  await page.getByRole("combobox", { name: "Description" }).selectOption("starts with");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("textbox", { name: "Description text" })).toHaveAccessibleDescription(
    "Enter the text to compare with",
  );

  // Past the client's checks, the backend refuses the name another Rule has.
  await name.fill(" bol.cóm ");
  await page.getByRole("textbox", { name: "Description text" }).fill("trf");
  await pickCategory(page, "Transport");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(name).toHaveAccessibleDescription(
    'The Household already has a Rule named "bol.cóm", ignoring case and accents.',
  );
  await expect(name).toBeFocused();
  await expectAccessible(page);
});

test("the Category picker offers no Internal Categories, follows the direction and clears a misfit", async ({
  page,
}) => {
  await page.goto(`${home}/rules/new`);
  const picker = page.getByRole("combobox", { name: "Category" });

  await picker.click();
  await expect(page.getByRole("option", { name: "Salary" })).toBeVisible();
  await expect(page.getByRole("option", { name: "Food › Groceries" })).toBeVisible();
  await expect(page.getByRole("option", { name: "Uncategorised" })).toHaveCount(0);
  await expectAccessible(page, comboboxListOpen);
  await page.keyboard.press("Escape");

  await page.getByRole("radio", { name: "Money in" }).check();
  await picker.click();
  await expect(page.getByRole("option", { name: "Salary" })).toBeVisible();
  await expect(page.getByRole("option", { name: "Food › Groceries" })).toHaveCount(0);
  await page.getByRole("option", { name: "Salary" }).click();
  await expect(picker).toHaveValue("Salary");

  // Either keeps it; money out doesn't take an Income Category.
  await page.getByRole("radio", { name: "Either" }).check();
  await expect(picker).toHaveValue("Salary");
  await page.getByRole("radio", { name: "Money out" }).check();
  await expect(picker).toHaveValue("");
});

test("disables and enables a Rule from the list", async ({ page }) => {
  await page.goto(`${home}/rules`);
  const enabled = page.getByRole("switch", { name: "Enabled: Online shops" });

  await enabled.click();
  expect((await lastWrite(page, "PATCH")).body).toEqual({ enabled: false });
  await expect(enabled).not.toBeChecked();

  await page.reload();
  await expect(enabled).not.toBeChecked();
  await enabled.click();
  const dialog = page.getByRole("dialog", { name: "Also recategorise past Transactions?" });
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Enable only" }).click();
  expect((await lastWrite(page, "PATCH")).body).toEqual({ enabled: true });
  await expect(enabled).toBeChecked();
});

test("renames a Rule, which saves without a preview", async ({ page }) => {
  await page.goto(`${home}/rules`);
  await rowAction(page, "Salary", "Edit");

  await expect(page.getByRole("heading", { level: 1, name: "Edit Rule" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Description" })).toHaveValue("STARTS_WITH");
  await expect(page.getByRole("textbox", { name: "Description text" })).toHaveValue("salary");
  await expect(page.getByRole("combobox", { name: "Category" })).toHaveValue("Salary");
  await expectAccessible(page);

  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Pay");
  await page.getByRole("switch", { name: "Enabled" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  expect((await lastWrite(page, "PATCH")).body).toEqual({ name: "Pay", enabled: false });

  await expect(page.getByRole("heading", { level: 1, name: "Rules" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Enabled: Pay" })).not.toBeChecked();
});

test("leaving the form with changes asks first", async ({ page }) => {
  await page.goto(`${home}/rules/new`);
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Half done");

  await page.getByRole("link", { name: "Cancel" }).click();
  const leave = page.getByRole("dialog", { name: "Leave without saving?" });
  await leave.getByRole("button", { name: "Stay" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New Rule" })).toBeVisible();

  await page.getByRole("link", { name: "Cancel" }).click();
  await leave.getByRole("button", { name: "Leave" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Rules" })).toBeVisible();
});

test("deletes a Rule after saying past Transactions keep their Categories", async ({ page }) => {
  await page.goto(`${home}/rules`);
  await rowAction(page, "Bol.com household", "Delete…");

  const dialog = page.getByRole("alertdialog", { name: "Delete Rule" });
  await expect(dialog).toContainText(
    "Delete the Rule Bol.com household? Past Transactions keep their Categories.",
  );
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Delete" }).click();
  expect((await lastWrite(page, "DELETE")).path).toMatch(/\/rules\/[^/]+$/);

  await expect(dialog).toBeHidden();
  await expect(rowOf(page, "Bol.com household")).toHaveCount(0);
  await expect(rowOf(page, "Bol.com")).toHaveCount(1);
});
