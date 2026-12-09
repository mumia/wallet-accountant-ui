import { expect, test, type Locator, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// "Home" in the default mock scenario (src/mocks/db.ts) has three Budgets:
// Salary €3,200.00 a month from January 2026; Food €1,000.00 a month from
// January 2026, €1,100.00 from April and €1,500.00 for December 2026; Car
// insurance €1,200.00 a year from January 2026. Housing and Transport have none.
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const budgets = `${home}/budgets`;
const plansTab = `${budgets}?tab=plans`;

const navigation = (page: Page) => page.getByRole("navigation", { name: "Household" });
const plans = (page: Page) => page.getByRole("list", { name: "Budgets" });
const planRow = (page: Page, name: string) =>
  plans(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name, exact: true }) });
const timelineOf = (page: Page, name: string) =>
  page.getByRole("list", { name: `Timeline of ${name}` });
const toasts = (page: Page) => page.getByRole("region", { name: /Notifications/ });

async function expand(page: Page, name: string) {
  const toggle = planRow(page, name).getByRole("button", { name, exact: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

async function setMonth(field: Locator, month: string, year: string) {
  await field.getByRole("combobox", { name: "Month" }).selectOption({ label: month });
  await field.getByRole("textbox", { name: "Year" }).fill(year);
}

// Changes start from the current month: December 2026.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
});

test("the nav leads to Budgets after Rules, whose Plans tab lists each Budget now and next", async ({
  page,
}) => {
  await page.goto(home);
  const links = navigation(page).getByRole("link");
  await expect(links.filter({ hasText: /^(Rules|Budgets)$/ })).toHaveText(["Rules", "Budgets"]);
  await navigation(page).getByRole("link", { name: "Budgets" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Budgets" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Month" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Plans" }).click();
  await expect(page.getByRole("tab", { name: "Plans" })).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/tab=plans/);
  await expect(planRow(page, "Car insurance")).toContainText("Expense");
  await expect(planRow(page, "Car insurance")).toContainText("€1,200.00 a year");
  // The Recurring amount, not December's override.
  await expect(planRow(page, "Food")).toContainText("€1,100.00 a month");
  await expect(planRow(page, "Salary")).toContainText("Income");
  await expect(timelineOf(page, "Food")).toBeHidden();

  await expand(page, "Food");
  await expect(timelineOf(page, "Food").getByRole("listitem")).toHaveText([
    "From January 2026: €1,000.00 a month",
    "From April 2026: €1,100.00 a month",
    /^December 2026: €1,500.00 instead of €1,100.00\s*Override\s*Back to the Recurring amount$/,
  ]);
  await expectAccessible(page);
});

test("adds a monthly Budget from Add a Budget", async ({ page }) => {
  await page.goto(plansTab);

  await page.getByRole("button", { name: "Add a Budget" }).click();
  await expect(page.getByRole("menuitem", { name: "Food has a Budget" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Transport", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "Add a Budget: Transport" });
  await expect(dialog.getByRole("radio", { name: "Monthly" })).toBeChecked();
  const from = dialog.getByRole("group", { name: "From" });
  await expect(from.getByRole("combobox", { name: "Month" })).toHaveValue("12");
  await expect(from.getByRole("textbox", { name: "Year" })).toHaveValue("2026");
  await expect(dialog).toContainText("Applies from December 2026 on.");
  const amount = dialog.getByRole("textbox", { name: "Amount a month (EUR)" });

  // Checked before anything is sent.
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(amount).toHaveAccessibleDescription("Enter an amount");
  await amount.fill("-5");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(amount).toHaveAccessibleDescription("An amount can't be negative");
  await expectAccessible(page);

  await amount.fill("150");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(toasts(page)).toContainText("Transport's Budget changes from December 2026.");
  await expect(planRow(page, "Transport")).toContainText("€150.00 a month");
});

test("changes a Budget from a later month, and the earlier plan stays", async ({ page }) => {
  await page.goto(plansTab);
  await expand(page, "Food");
  await planRow(page, "Food").getByRole("button", { name: "Change Budget…" }).click();

  const dialog = page.getByRole("dialog", { name: "Change Budget: Food" });
  const amount = dialog.getByRole("textbox", { name: "Amount a month (EUR)" });
  await expect(amount).toHaveValue("1,100.00");
  await setMonth(dialog.getByRole("group", { name: "From" }), "March", "2027");
  await amount.fill("1200");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  await expect(planRow(page, "Food")).toContainText(
    "€1,100.00 a month · €1,200.00 a month from March 2027",
  );
  await expect(timelineOf(page, "Food")).toContainText("From April 2026: €1,100.00 a month");
  await expect(timelineOf(page, "Food")).toContainText("From March 2027: €1,200.00 a month");
});

test("sets a month's amount and goes back to the Recurring amount", async ({ page }) => {
  await page.goto(plansTab);
  await expand(page, "Food");
  await planRow(page, "Food").getByRole("button", { name: "Set a month's amount…" }).click();

  const dialog = page.getByRole("dialog", { name: "Set a month's amount: Food" });
  await setMonth(dialog.getByRole("group", { name: "Month" }), "November", "2026");
  const amount = dialog.getByRole("textbox", { name: "Amount for the month (EUR)" });
  await expect(amount).toHaveAccessibleDescription(
    "The Recurring amount is €1,100.00. This month's amount stays even if that changes.",
  );
  await expectAccessible(page);
  await amount.fill("900");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  const november = timelineOf(page, "Food")
    .getByRole("listitem")
    .filter({ hasText: "November 2026" });
  await expect(november).toContainText("November 2026: €900.00 instead of €1,100.00");
  await november.getByRole("button", { name: "Back to the Recurring amount" }).click();
  await expect(toasts(page)).toContainText("Food: November 2026 is back to the Recurring amount.");
  await expect(november).toHaveCount(0);
});

test("a month's amount where the Budget is yearly shows NOT_MONTHLY on Month", async ({ page }) => {
  await page.goto(plansTab);
  await expand(page, "Car insurance");
  await planRow(page, "Car insurance")
    .getByRole("button", { name: "Set a month's amount…" })
    .click();

  const dialog = page.getByRole("dialog", { name: "Set a month's amount: Car insurance" });
  const amount = dialog.getByRole("textbox", { name: "Amount for the month (EUR)" });
  await expect(amount).toHaveAccessibleDescription("December 2026 has no monthly Budget.");
  await amount.fill("100");
  await dialog.getByRole("button", { name: "Save" }).click();

  const year = dialog.getByRole("group", { name: "Month" }).getByRole("textbox", { name: "Year" });
  await expect(year).toHaveAccessibleDescription(
    "Only a month with a monthly Budget has an override.",
  );
  await expect(year).toBeFocused();
  await expectAccessible(page);
});

test("a switch to yearly that drops an override is previewed, confirmed and reported", async ({
  page,
}) => {
  await page.goto(plansTab);
  await expand(page, "Food");

  // An override in 2027 for the switch to drop.
  await planRow(page, "Food").getByRole("button", { name: "Set a month's amount…" }).click();
  const override = page.getByRole("dialog", { name: "Set a month's amount: Food" });
  await setMonth(override.getByRole("group", { name: "Month" }), "December", "2027");
  await override.getByRole("textbox", { name: "Amount for the month (EUR)" }).fill("1600");
  await override.getByRole("button", { name: "Save" }).click();
  await expect(override).toBeHidden();

  await planRow(page, "Food").getByRole("button", { name: "Change Budget…" }).click();
  const dialog = page.getByRole("dialog", { name: "Change Budget: Food" });
  await dialog.getByRole("radio", { name: "Yearly" }).check();
  // Januaries only: the month is fixed and snaps to January.
  const from = dialog.getByRole("group", { name: "From" });
  await expect(from.getByRole("combobox", { name: "Month" })).toBeDisabled();
  await expect(from.getByRole("combobox", { name: "Month" })).toHaveValue("01");
  await expect(from.getByRole("textbox", { name: "Year" })).toHaveAccessibleDescription(
    "A year is either monthly or yearly, so this starts in a January.",
  );
  await from.getByRole("textbox", { name: "Year" }).fill("2027");
  await dialog.getByRole("textbox", { name: "Amount a year (EUR)" }).fill("15000");
  await expect(dialog).toContainText("This drops December 2027's €1,600.00 override.");
  await expectAccessible(page);

  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(
    dialog.getByRole("heading", {
      name: "This drops a Month override, and it won't come back",
    }),
  ).toBeFocused();
  await expect(dialog.getByRole("listitem")).toHaveText(["December 2027: €1,600.00"]);
  await expectAccessible(page);
  // Back keeps the draft.
  await dialog.getByRole("button", { name: "Back" }).click();
  await expect(dialog.getByRole("textbox", { name: "Amount a year (EUR)" })).toHaveValue(/^15,000/);
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.getByRole("button", { name: "Save" }).click();

  await expect(dialog).toBeHidden();
  await expect(toasts(page)).toContainText("Food's Budget changes from January 2027.");
  await expect(toasts(page)).toContainText("Dropped December 2027's €1,600.00 override.");
  await expect(planRow(page, "Food")).toContainText(
    "€1,100.00 a month · €15,000.00 a year from January 2027",
  );
  await expect(timelineOf(page, "Food")).not.toContainText("December 2027");
});

test("a refused change shows NOT_FROM_JANUARY on From", async ({ page }) => {
  await page.goto(plansTab);
  await expand(page, "Food");
  await planRow(page, "Food").getByRole("button", { name: "Change Budget…" }).click();

  // Yearly from January 2026 would leave April's monthly change switching mid-year.
  const dialog = page.getByRole("dialog", { name: "Change Budget: Food" });
  await dialog.getByRole("radio", { name: "Yearly" }).check();
  await dialog.getByRole("textbox", { name: "Amount a year (EUR)" }).fill("13000");
  // December's override is after April's change, which stays: nothing to confirm.
  await dialog.getByRole("button", { name: "Save" }).click();

  const year = dialog.getByRole("group", { name: "From" }).getByRole("textbox", { name: "Year" });
  await expect(year).toHaveAccessibleDescription(
    "A year is either monthly or yearly, so this starts in a January. A yearly Budget, or a switch between monthly and yearly, starts in a January: a year is either monthly or yearly.",
  );
  await expect(year).toBeFocused();
  await expectAccessible(page);
});

test("ends a Budget from a month on, keeping its past", async ({ page }) => {
  await page.goto(plansTab);
  await expand(page, "Salary");
  await planRow(page, "Salary").getByRole("button", { name: "End Budget…" }).click();

  const dialog = page.getByRole("dialog", { name: "End Budget: Salary" });
  const from = dialog.getByRole("group", { name: "No Budget from" });
  await setMonth(from, "March", "2027");
  await expect(dialog).toContainText(
    "March 2027 and later plan nothing. Past months keep their plans.",
  );
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "End Budget" }).click();

  await expect(dialog).toBeHidden();
  await expect(toasts(page)).toContainText("Salary's Budget ends from March 2027.");
  await expect(planRow(page, "Salary")).toContainText("€3,200.00 a month · ends from March 2027");
  await expect(timelineOf(page, "Salary").getByRole("listitem")).toHaveText([
    "From January 2026: €3,200.00 a month",
    "From March 2027: no Budget",
  ]);
});

test("a Household with no Budgets says what a Budget is", async ({ page }) => {
  await page.goto(
    "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000002/budgets?tab=plans",
  );

  await expect(
    page.getByText(
      "No Budgets yet. A Budget plans what a root Category should bring in or cost, per month or per year.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a Budget" })).toHaveCount(2);
  await expectAccessible(page);
});
