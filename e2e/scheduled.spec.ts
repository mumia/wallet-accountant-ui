import { expect, test, type Page } from "@playwright/test";

import { comboboxListOpen, expectAccessible } from "./axe";

// "Home" in the default mock scenario has the Scheduled transactions of
// src/mocks/scheduled-fixtures.ts, dated from the clock: on 15 December 2026,
// Rent (-€1,150.00 on the 1st, Housing › Rent), Salary, Phone, Gym, To
// Savings (a Scheduled Transfer from Main on the 26th), Car insurance and
// Freelance retainer (ended in August). "Cabin" has none.
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const cabin =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000002";
const scheduled = `${home}/scheduled`;

const navigation = (page: Page) => page.getByRole("navigation", { name: "Household" });
const list = (page: Page) => page.getByRole("table", { name: "Scheduled transactions" });
const rowOf = (page: Page, name: string) =>
  list(page)
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: new RegExp(`^${name}`) }) });
const ends = (page: Page) => page.getByRole("group", { name: "Ends" });

async function pickCategory(page: Page, category: string) {
  const picker = page.getByRole("combobox", { name: "Category" });
  await picker.fill(category.split(" › ").at(-1) ?? category);
  await page.getByRole("option", { name: category, exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
});

test("the nav leads to Scheduled after Budgets, whose second tab lists every Scheduled transaction by name", async ({
  page,
}) => {
  await page.goto(home);
  const links = navigation(page).getByRole("link");
  // Scheduled carries its Overdue count (e2e/scheduled-occurrences.spec.ts).
  await expect(links.filter({ hasText: /^(Budgets|Scheduled)/ })).toHaveText([
    "Budgets",
    /^Scheduled/,
  ]);
  await navigation(page).getByRole("link", { name: "Scheduled" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Scheduled" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Occurrences" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("tab", { name: "Scheduled transactions" }).click();
  await expect(page).toHaveURL(/tab=scheduled-transactions/);
  await expect(list(page).getByRole("row").locator("td:first-child")).toHaveText([
    "Car insurance",
    "Freelance retainerEnded",
    "Gym",
    "Phone",
    "Rent",
    "Salary",
    "To Savings",
  ]);
  await expect(rowOf(page, "Freelance retainer")).toContainText("Ended");
  await expect(rowOf(page, "Rent")).not.toContainText("Ended");
  await expect(rowOf(page, "Rent")).toContainText("-€1,150.00 a month on the 1st · Housing › Rent");
  await expect(rowOf(page, "Rent")).toContainText("Jan 1, 2027");
  await expect(rowOf(page, "Salary")).toContainText("+€3,000.00 a month on the 20th · Salary");
  await expect(rowOf(page, "Freelance retainer")).toContainText("—");
  await expectAccessible(page);
});

test("filtering by Savings lists the Scheduled Transfer into it, and Add starts on Savings", async ({
  page,
}) => {
  await page.goto(`${scheduled}?tab=scheduled-transactions`);
  await page.getByRole("combobox", { name: "Account" }).selectOption({ label: "Savings" });

  await expect(page).toHaveURL(/account=/);
  await expect(list(page).getByRole("row").locator("td:first-child")).toHaveText(["To Savings"]);
  await expect(rowOf(page, "To Savings")).toContainText("-€200.00 a month on the 26th → Savings");
  // It is on Main.
  await expect(rowOf(page, "To Savings")).toContainText("Main");

  await page.getByRole("link", { name: "Add a Scheduled transaction" }).click();
  await expect(
    page.getByRole("combobox", { name: "Account" }).locator("option:checked"),
  ).toHaveText("Savings");
});

test("a Household with none shows the empty state", async ({ page }) => {
  await page.goto(`${cabin}/scheduled`);
  await expect(page.getByText(/^No Scheduled transactions yet\./)).toBeVisible();
  await expect(page.getByRole("link", { name: "Add a Scheduled transaction" })).toHaveCount(2);
  await expectAccessible(page);
});

test("Money in offers only Income Categories, and switching to Money out clears one", async ({
  page,
}) => {
  await page.goto(`${scheduled}/new`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Add a Scheduled transaction" }),
  ).toBeVisible();
  await expect(page.getByRole("radio", { name: "Money out" })).toBeChecked();
  await expectAccessible(page);

  await page.getByRole("radio", { name: "Money in" }).click();
  const picker = page.getByRole("combobox", { name: "Category" });
  await picker.click();
  await expect(page.getByRole("option", { name: "Salary", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "Housing › Rent" })).toBeHidden();
  await expectAccessible(page, comboboxListOpen);
  await page.getByRole("option", { name: "Salary", exact: true }).click();
  await expect(picker).toHaveValue("Salary");
  // The name fills itself from the Category.
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Salary");

  await page.getByRole("radio", { name: "Money out" }).click();
  await expect(picker).toHaveValue("");
});

test("a Scheduled Transfer to Savings is added signed and named after it", async ({ page }) => {
  await page.goto(`${scheduled}/new`);
  await page.getByRole("radio", { name: "A Transfer" }).click();
  await page.getByRole("combobox", { name: "To account" }).selectOption({ label: "Savings" });
  await expect(
    page.getByText("Main sees the amount; the other Account sees the opposite."),
  ).toBeVisible();
  await page.getByRole("textbox", { name: /^Amount/ }).fill("50");
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("To Savings");
  await page.getByRole("button", { name: "Add", exact: true }).click();

  await expect(page.getByText("To Savings is added.")).toBeVisible();
  // Add opens its page.
  await expect(page.getByRole("heading", { level: 1, name: "To Savings" })).toBeVisible();
  await expect(page.getByText("Main · -€50.00 a month on the 15th → Savings")).toBeVisible();

  await page.getByRole("link", { name: "Scheduled transactions" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Scheduled" })).toBeVisible();
  // Money out of Main: the fixture's -€200.00 on the 26th, and the new -€50.00 from today.
  await expect(rowOf(page, "To Savings")).toHaveCount(2);
  await expect(
    rowOf(page, "To Savings").filter({ hasText: "-€50.00 a month on the 15th → Savings" }),
  ).toHaveCount(1);
});

test("Monthly on day 31 previews the last day of shorter months", async ({ page }) => {
  await page.goto(`${scheduled}/new`);
  const start = page.getByRole("textbox", { name: "Starts on" });
  await start.fill("2027-01-15");
  await start.blur();
  await page.getByRole("textbox", { name: "Day of the month" }).fill("31");
  await expect(page.getByText("In shorter months, the last day.")).toBeVisible();
  await expect(page.getByText(/^First Occurrences:/)).toHaveText(
    "First Occurrences: Jan 31, 2027, Feb 28, 2027, Mar 31, 2027, Apr 30, 2027, May 31, 2027, Jun 30, 2027, …",
  );
});

test("an end before the start shows under Ends, and checks what it can before sending", async ({
  page,
}) => {
  await page.goto(`${scheduled}/new`);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Enter an amount.")).toBeVisible();
  await expect(page.getByText("Choose a Category.")).toBeVisible();
  await expectAccessible(page);

  await pickCategory(page, "Housing › Rent");
  await page.getByRole("textbox", { name: /^Amount/ }).fill("850");
  const start = page.getByRole("textbox", { name: "Starts on" });
  await start.fill("2027-01-01");
  await start.blur();
  await ends(page).getByRole("radio", { name: "On" }).click();
  const end = page.getByRole("textbox", { name: "End date" });
  await end.fill("2026-12-31");
  await end.blur();
  await page.getByRole("button", { name: "Add", exact: true }).click();

  await expect(ends(page).getByText("It must end on or after its start.")).toBeVisible();
  await expectAccessible(page);
});
