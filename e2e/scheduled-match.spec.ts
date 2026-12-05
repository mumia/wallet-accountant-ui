import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// "Home" in the default mock scenario has the Scheduled transactions of
// src/mocks/scheduled-fixtures.ts, dated from the clock. On 15 December 2026,
// Main's Rent rows are Matched to Rent's Occurrences up to Nov 1; its Dec 1
// row is suggested for Rent's Overdue Dec 1 Occurrence. Main's open month is
// November.
const home = "/households/0190f5f2-7c00-7000-8000-000000000001";
const mainId = "0190f5f2-7c00-7000-8000-000000000101";
const main = `${home}/accounts/${mainId}`;
const scheduled = `${home}/scheduled`;

const bodyRows = (page: Page) => page.locator("tbody tr:not([aria-hidden])");
/** Main's Rent row of the month shown: -€1,150.00, not its reversal. */
const rentRow = (page: Page) =>
  bodyRows(page).filter({ hasText: "-€1,150.00" }).filter({ hasNotText: "Reversal of" });
const overdue = (page: Page) => page.getByRole("table", { name: "Overdue", exact: true });
const overdueRent = (page: Page) =>
  overdue(page)
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name: "Rent", exact: true }) });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
});

test("a Matched Transaction has a badge that opens its Scheduled transaction", async ({ page }) => {
  await page.goto(`${main}/transactions?booking_month=2026-11`);
  const badge = rentRow(page).getByRole("link", { name: "Rent · Nov 1" });
  await expect(badge).toBeVisible();
  await expectAccessible(page);

  await badge.click();
  await expect(page).toHaveURL(`${scheduled}/0190f5f2-7c00-7000-8000-000000000f01`);
  await expect(page.getByRole("heading", { level: 1, name: "Rent" })).toBeVisible();
});

test("Confirming a suggestion gives its Transaction the badge", async ({ page }) => {
  await page.goto(`${main}/transactions?booking_month=2026-12`);
  await expect(rentRow(page)).toHaveCount(1);
  await expect(rentRow(page).getByRole("link", { name: /^Rent · / })).toHaveCount(0);

  await page.goto(scheduled);
  await overdueRent(page).getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Rent on Dec 1 is Matched.")).toBeVisible();

  await page.goto(`${main}/transactions?booking_month=2026-12`);
  await expect(rentRow(page).getByRole("link", { name: "Rent · Dec 1" })).toBeVisible();
});

test("Reversing a Matched Transaction brings its Occurrence back without a reload", async ({
  page,
}) => {
  await page.goto(`${main}/transactions?booking_month=2026-11`);
  await rentRow(page)
    .getByRole("button", { name: /^Actions for Nov 1, 2026/ })
    .click();
  await page.getByRole("menuitem", { name: "Reverse…" }).click();
  await page
    .getByRole("dialog", { name: 'Reverse "Rent", -€1,150.00 on Nov 1, 2026?' })
    .getByRole("button", { name: "Reverse" })
    .click();
  await expect(rentRow(page).getByRole("link", { name: "Reversed" })).toBeVisible();

  // Straight to the Scheduled page, in the app: the backend Unmatches a
  // moment later, and the page reads the Occurrences again by itself.
  await page
    .getByRole("navigation", { name: "Household" })
    .getByRole("link", { name: /^Scheduled/ })
    .click();
  // Rent's Dec 1 was Overdue already; Nov 1 joins it.
  await expect(overdueRent(page)).toHaveCount(2, { timeout: 8_000 });
  // And the reversed original loses its badge.
  await page.goBack();
  await expect(rentRow(page).getByRole("link", { name: "Rent · Nov 1" })).toHaveCount(0, {
    timeout: 8_000,
  });
});

test("the Account menu opens its Scheduled transactions", async ({ page }) => {
  await page.goto(`${main}/transactions`);
  await page.getByRole("button", { name: "More Account actions" }).click();
  await page.getByRole("menuitem", { name: "Scheduled transactions" }).click();

  await expect(page).toHaveURL(`${scheduled}?tab=scheduled-transactions&account=${mainId}`);
  await expect(
    page.getByRole("combobox", { name: "Account" }).locator("option:checked"),
  ).toHaveText("Main");
  await expect(page.getByRole("link", { name: "Rent", exact: true })).toBeVisible();
});
