import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// Main in the default mock scenario (src/mocks/db.ts). Ikea has no Party and
// no suggestion; Vattenfall is a direct debit's Party, with no suggestion;
// Tikkie from Sam is money in, without a Party; Jumbo is Learned (Groceries).
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const main = `${home}/accounts/0190f5f2-7c00-7000-8000-000000000101`;
const toReview = `${main}/to-review`;

const ikea = "Nov 2, 2026, Ikea, -€89.00";
const jumbo = "Nov 17, 2026, Jumbo, -€12.35";
const tikkie = "Nov 20, 2026, Tikkie from Sam, €15.00";
const vattenfall = "Nov 26, 2026, Direct debit 88412, -€61.30";

const toastOf = (page: Page) => page.getByRole("region", { name: /Notifications/ });

async function pickRowCategory(page: Page, row: string, category: string) {
  const picker = page.getByRole("combobox", { name: `Category for ${row}` });
  await picker.fill(category.split(" › ").at(-1) ?? category);
  await page.getByRole("option", { name: category, exact: true }).click();
}

/** The new Rule form, as Make a Rule opens it. */
async function expectForm(
  page: Page,
  form: {
    name: string;
    party?: string;
    description?: string;
    direction: "Money in" | "Money out";
    category: string;
  },
) {
  await expect(page).toHaveURL(/\/rules\/new\?/);
  await expect(page.getByRole("heading", { name: "New Rule" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(form.name);
  for (const [field, value] of [
    ["Other party", form.party],
    ["Description", form.description],
  ] as const) {
    const operator = page.getByRole("combobox", { name: field, exact: true });
    if (value === undefined) {
      await expect(operator).toHaveValue("");
    } else {
      await expect(operator).toHaveValue("EQUALS");
      await expect(page.getByRole("textbox", { name: `${field} text` })).toHaveValue(value);
    }
  }
  await expect(page.getByRole("radio", { name: form.direction })).toBeChecked();
  await expect(page.getByRole("combobox", { name: "Category" })).toHaveValue(form.category);
  await expect(
    page.getByRole("checkbox", { name: "Also recategorise past Transactions" }),
  ).not.toBeChecked();
}

test("the row menu opens a new Rule for the row's Party, direction and Category", async ({
  page,
}) => {
  await page.goto(toReview);
  await pickRowCategory(page, vattenfall, "Housing");

  await page.getByRole("button", { name: `More actions for ${vattenfall}` }).click();
  const makeRule = page.getByRole("menuitem", { name: "Make a Rule…" });
  await expect(makeRule).toBeVisible();
  await expectAccessible(page);
  await makeRule.click();

  await expectForm(page, {
    name: "Vattenfall",
    party: "Vattenfall",
    direction: "Money out",
    category: "Housing",
  });
  await expectAccessible(page);
});

test("without a Party, the row menu's Rule is on the description; Uncategorised isn't kept", async ({
  page,
}) => {
  await page.goto(toReview);

  await page.getByRole("button", { name: `More actions for ${tikkie}` }).click();
  await page.getByRole("menuitem", { name: "Make a Rule…" }).click();

  await expectForm(page, {
    name: "Tikkie from Sam",
    description: "Tikkie from Sam",
    direction: "Money in",
    category: "",
  });
});

test("Accepting with a Category picked by hand offers Make a Rule", async ({ page }) => {
  await page.goto(toReview);
  await pickRowCategory(page, ikea, "Housing");
  await page.getByRole("button", { name: `Accept ${ikea}` }).click();

  const toast = toastOf(page);
  await expect(toast.getByRole("button", { name: "View in Transactions" })).toBeVisible();
  await toast.getByRole("button", { name: "Make a Rule" }).click();

  await expectForm(page, {
    name: "Ikea",
    description: "Ikea",
    direction: "Money out",
    category: "Housing",
  });
});

test("Accepting a suggestion doesn't offer Make a Rule", async ({ page }) => {
  await page.goto(toReview);
  await page.getByRole("button", { name: `Accept ${jumbo}` }).click();

  const toast = toastOf(page);
  await expect(toast.getByRole("button", { name: "View in Transactions" })).toBeVisible();
  await expect(toast.getByRole("button", { name: "Make a Rule" })).toHaveCount(0);
});
