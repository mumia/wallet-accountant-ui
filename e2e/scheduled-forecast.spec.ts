import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// "Home" in the default mock scenario has the Scheduled transactions of
// src/mocks/scheduled-fixtures.ts, dated from the clock. On 15 December 2026
// the Forecast starts from Main's booked 1,234.50 plus the Overdue Salary's
// 3,000.00 (Rent's and Gym's are suggested, so they don't count), and
// Savings' 1,802.10: the total is lowest today, at 6,036.60. Main has 9
// pending rows and Savings 2; Credit card awaits its first import.
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const forecast = `${home}/scheduled?tab=forecast`;

const table = (page: Page) => page.getByRole("table", { name: "Forecast by Account" });
const rowOf = (page: Page, name: string) =>
  table(page)
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name, exact: true }) });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
});

test("the total's headline, chart, table and notes", async ({ page }) => {
  await page.goto(forecast);

  await expect(page.getByRole("tab", { name: "Forecast" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("combobox", { name: "Showing" })).toHaveValue("");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Lowest: €6,036.60 on Dec 15, 2026",
  );
  await expect(
    page.getByRole("slider", {
      name: "Forecast of Household total (EUR), Dec 15, 2026 to Dec 15, 2027",
    }),
  ).toBeVisible();
  await expect(page.getByTestId("lowest-marker")).toContainText("Dec 15, 2026 · €6,036.60");

  await expect(rowOf(page, "Household total")).toContainText("€6,036.60");
  await expect(rowOf(page, "Main")).toContainText("€4,234.50");
  await expect(rowOf(page, "Main")).toContainText(
    "9 pending rows (+€2,415.00, -€196.05) aren't in this Forecast",
  );
  await expect(rowOf(page, "Savings")).toContainText(
    "2 pending rows (+€202.10) aren't in this Forecast",
  );
  await expect(rowOf(page, "Credit card")).toContainText("No balance yet");
  await expect(
    page.getByText("The Forecast counts every Occurrence that isn't Matched, Skipped"),
  ).toBeVisible();
  await expectAccessible(page);
});

test("an Account with no balance yet shows the message, not a chart", async ({ page }) => {
  await page.goto(forecast);

  await page.getByRole("combobox", { name: "Showing" }).selectOption({ label: "Credit card" });

  await expect(page).toHaveURL(/forecast_account=0190f5f2-7c00-7000-8000-000000000102/);
  await expect(
    page.getByText("No balance yet. Import a Statement to see its Forecast."),
  ).toBeVisible();
  await expect(page.getByRole("slider")).toHaveCount(0);
  await expectAccessible(page);
});

test("clicking a row shows it in the chart", async ({ page }) => {
  await page.goto(forecast);

  await rowOf(page, "Savings").getByRole("button", { name: "Savings" }).click();

  await expect(page.getByRole("combobox", { name: "Showing" })).toHaveValue(
    "0190f5f2-7c00-7000-8000-000000000103",
  );
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Lowest: €1,802.10 on Dec 15, 2026",
  );
  await expect(page.getByRole("slider")).toHaveAccessibleName(/^Forecast of Savings,/);
});

test("the crosshair moves by keyboard and its value is announced", async ({ page }) => {
  await page.goto(forecast);
  const chart = page.getByRole("slider");

  await chart.focus();
  const status = page.locator("[aria-live=polite]").filter({ hasText: "·" });
  await expect(status).toHaveText("Dec 15, 2026 · €6,036.60");
  await chart.press("PageDown");
  await expect(status).toHaveText(/^Jan 15, 2027 · €/);
  await chart.press("ArrowLeft");
  await expect(status).toHaveText(/^Jan 14, 2027 · €/);
  await expect(page.getByTestId("crosshair")).toBeVisible();
});

test("skipping the Overdue Salary takes its 3,000.00 off today's balance", async ({ page }) => {
  await page.goto(`${home}/scheduled`);
  await page
    .getByRole("table", { name: "Overdue", exact: true })
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name: "Salary", exact: true }) })
    .getByRole("button", { name: "Skip" })
    .click();
  await expect(page.getByText("Salary on Nov 20 is Skipped.")).toBeVisible();

  await page.getByRole("tab", { name: "Forecast" }).click();

  await expect(rowOf(page, "Main")).toContainText("€1,234.50");
  await expect(rowOf(page, "Household total")).toContainText("€3,036.60");
});
