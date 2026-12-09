import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// "Home" in the default mock scenario has the Scheduled transactions of
// src/mocks/scheduled-fixtures.ts, dated from the clock. On 15 December 2026,
// Next 30 days (until Jan 14, 2027) lists: Overdue, Salary (Nov 20, no
// suggestion) and Rent (Dec 1, its bank row suggested); Due, Gym (Dec 14,
// yesterday's Basic-Fit row suggested); Upcoming, Salary, Phone, To Savings,
// Rent and Gym. Car insurance falls on Jan 29, 2027.
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const scheduled = `${home}/scheduled`;
const fixed = (n: number) => `0190f5f2-7c00-7000-8000-${n.toString(16).padStart(12, "0")}`;
const ids = { rent: fixed(0xf01), salary: fixed(0xf02), gym: fixed(0xf04) };
/** Sport: Gym's Category. */
const sportCategoryId = fixed(0xe02);

const section = (page: Page, name: string | RegExp) =>
  page.getByRole("table", { name, exact: typeof name === "string" });
const rowOf = (page: Page, sectionName: string | RegExp, name: string) =>
  section(page, sectionName)
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name, exact: true }) });
const nameColumn = (page: Page, sectionName: string | RegExp) =>
  section(page, sectionName).getByRole("row").locator("td:nth-child(2) a");
const scheduledLink = (page: Page) =>
  page.getByRole("navigation", { name: "Household" }).getByRole("link", { name: /^Scheduled/ });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
});

test("the page opens on Overdue, Due and Upcoming, each in date order with its suggestion", async ({
  page,
}) => {
  await page.goto(scheduled);

  await expect(page.getByRole("tab", { name: "Occurrences" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "Overdue (2)",
    "Due (1)",
    "Upcoming, until Jan 14, 2027 (5)",
  ]);
  await expect(nameColumn(page, "Overdue")).toHaveText(["Salary", "Rent"]);
  await expect(nameColumn(page, "Due")).toHaveText(["Gym"]);
  await expect(nameColumn(page, /^Upcoming/)).toHaveText([
    "Salary",
    "Phone",
    "To Savings",
    "Rent",
    "Gym",
  ]);
  const rent = rowOf(page, "Overdue", "Rent");
  await expect(rent).toContainText("Dec 1");
  await expect(rent).toContainText("-€1,150.00");
  await expect(rent).toContainText("± €5.00");
  await expect(rent).toContainText(/Suggested: \w{3} \d+ · -€1,150\.00 · /);
  await expect(rowOf(page, "Overdue", "Salary")).not.toContainText("Suggested:");
  await expect(
    rowOf(page, "Overdue", "Salary").getByRole("button", { name: "Confirm" }),
  ).toHaveCount(0);
  await expect(rowOf(page, "Due", "Gym")).toContainText("Suggested:");
  // A Scheduled Transfer shows both Accounts.
  await expect(rowOf(page, /^Upcoming/, "To Savings")).toContainText("Main → Savings");
  await expect(page.getByRole("button", { name: "Confirm all 2 suggested Matches" })).toHaveText(
    "Confirm all (2)",
  );
  await expectAccessible(page);
});

test("Confirm on Rent takes it off the list and the nav count; Undo brings it back with its suggestion", async ({
  page,
}) => {
  await page.goto(scheduled);
  await expect(scheduledLink(page)).toHaveAccessibleName("Scheduled 2 Overdue Occurrences");

  await rowOf(page, "Overdue", "Rent").getByRole("button", { name: "Confirm" }).click();

  await expect(page.getByText("Rent on Dec 1 is Matched.")).toBeVisible();
  await expect(rowOf(page, "Overdue", "Rent")).toHaveCount(0);
  await expect(scheduledLink(page)).toHaveAccessibleName("Scheduled 1 Overdue Occurrence");

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Rent on Dec 1 is no longer Matched.")).toBeVisible();
  await expect(rowOf(page, "Overdue", "Rent")).toContainText("Suggested:");
  await expect(scheduledLink(page)).toHaveAccessibleName("Scheduled 2 Overdue Occurrences");
});

test("Skip, with Undo", async ({ page }) => {
  await page.goto(scheduled);
  await rowOf(page, "Overdue", "Salary").getByRole("button", { name: "Skip" }).click();

  await expect(page.getByText("Salary on Nov 20 is Skipped.")).toBeVisible();
  await expect(rowOf(page, "Overdue", "Salary")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(rowOf(page, "Overdue", "Salary")).toHaveCount(1);
});

test("Confirm all Matches the rest and keeps the stale one with its message", async ({ page }) => {
  await page.goto(scheduled);
  await expect(page.getByRole("button", { name: "Confirm all 2 suggested Matches" })).toBeVisible();

  // Meanwhile, Gym's suggested Basic-Fit row is Matched to a one-off made for it.
  await page.evaluate(
    async ({ home, gym, sport }) => {
      const json = async (response: Response) => {
        if (!response.ok) {
          throw new Error(`${String(response.status)} ${await response.text()}`);
        }
        return (await response.json()) as unknown;
      };
      const { items: accounts } = (await json(await fetch(`/api${home}/accounts`))) as {
        items: { account_id: string; name: string }[];
      };
      const main = accounts.find(({ name }) => name === "Main")?.account_id ?? "";
      const { items } = (await json(await fetch(`/api${home}/occurrences`))) as {
        items: {
          scheduled_transaction_id: string;
          suggestion?: { transaction_id: string; party?: string };
        }[];
      };
      const suggestion = items.find(
        ({ scheduled_transaction_id }) => scheduled_transaction_id === gym,
      )?.suggestion;
      const created = (await json(
        await fetch(`/api${home}/scheduled-transactions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "Gym day pass",
            account_id: main,
            // The row is Uncategorised: it fits by its Party, as Gym's does.
            category_id: sport,
            party: suggestion?.party,
            amount: { amount: "-35.00", currency: "EUR" },
            recurrence: { kind: "ONCE" },
            start_date: "2026-12-14",
          }),
        }),
      )) as { scheduled_transaction_id: string };
      await json(
        await fetch(
          `/api${home}/scheduled-transactions/${created.scheduled_transaction_id}/occurrences/2026-12-14/match`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ transaction_id: suggestion?.transaction_id }),
          },
        ),
      );
    },
    { home, gym: ids.gym, sport: sportCategoryId },
  );

  await page.getByRole("button", { name: "Confirm all 2 suggested Matches" }).click();

  await expect(page.getByText("1 Matched; 1 didn't go through.")).toBeVisible();
  await expect(rowOf(page, "Overdue", "Rent")).toHaveCount(0);
  await expect(rowOf(page, "Due", "Gym")).toContainText(
    "This Transaction was just Matched to another Occurrence.",
  );
  await expectAccessible(page);
});

test("Pick a Transaction refuses one outside the tolerance in the dialog", async ({ page }) => {
  await page.goto(scheduled);
  // Salary expects +€3,000.00; Main's salary rows are +€3,200.00.
  await rowOf(page, "Overdue", "Salary")
    .getByRole("button", { name: "Pick a Transaction…" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Pick a Transaction for Salary on Nov 20" });
  await expect(dialog.getByRole("table", { name: "Transactions" })).toBeVisible();
  await expectAccessible(page);

  await expect(dialog.getByText("Fits", { exact: true })).toHaveCount(0);
  await dialog
    .getByRole("row")
    .filter({ hasText: "+€3,200.00" })
    .getByRole("button", { name: /^Match / })
    .first()
    .click();

  await expect(
    dialog.getByText("This Transaction doesn't fit the Occurrence any more."),
  ).toBeVisible();
  await expect(dialog).toBeVisible();
});

test("Next 3 months lists Car insurance, and survives a reload", async ({ page }) => {
  await page.goto(scheduled);
  await expect(page.getByRole("link", { name: "Car insurance", exact: true })).toHaveCount(0);

  await page.getByRole("combobox", { name: "Period" }).selectOption({ label: "Next 3 months" });
  await expect(page).toHaveURL(/until=3-months/);
  await expect(page.getByRole("heading", { name: /^Upcoming, until Mar 15, 2027/ })).toBeVisible();
  await expect(rowOf(page, /^Upcoming/, "Car insurance")).toContainText("Jan 29, 2027");

  await page.reload();
  await expect(page.getByRole("combobox", { name: "Period" })).toHaveValue("3-months");
  await expect(rowOf(page, /^Upcoming/, "Car insurance")).toHaveCount(1);
});

test("?occurrence= highlights its row, or says it's settled with a link to its page", async ({
  page,
}) => {
  await page.goto(`${scheduled}?occurrence=${ids.salary}:2026-11-20`);
  await expect(rowOf(page, "Overdue", "Salary")).toHaveAttribute("aria-current", "true");
  await expect(rowOf(page, "Overdue", "Rent")).not.toHaveAttribute("aria-current", "true");

  // Rent on Nov 1 is Matched.
  await page.goto(`${scheduled}?occurrence=${ids.rent}:2026-11-01`);
  await expect(
    page.getByText("Rent on Nov 1 isn't in this list: it's Matched or Skipped."),
  ).toBeVisible();
  await page.getByRole("link", { name: "See Rent" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Rent" })).toBeVisible();
});
