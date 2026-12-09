import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";
import { lastWrite, recordRuleWrites, writesOf } from "./rule-writes";

// "Home" in the default mock scenario (src/mocks/db.ts). Main's Accepted
// rows include October's Jumbo (Groceries), Eetcafé de Jaren (Food) and De
// Jaren Deli (Groceries), and November's Albert Heijn (Groceries); Jumbo of
// 2026-11-17 is pending. `?mock-history=60` adds 60 more Albert Heijn rows in
// Groceries.
const homeId = "0190f5f2-7c00-7000-8000-000000000001";
const home = `/realms/0190f5f2-7c00-7000-8000-000000000a01/households/${homeId}`;
/** Main's pending Jumbo, −12.35. */
const pendingJumbo = "0190f5f2-7c00-7000-8000-000000000505";

const rowOf = (page: Page, name: string) =>
  page.getByRole("row").filter({ has: page.getByRole("cell", { name, exact: true }) });
const toasts = (page: Page) => page.getByRole("region", { name: /Notifications/ });

async function pickCategory(page: Page, category: string) {
  const picker = page.getByRole("combobox", { name: "Category" });
  await picker.fill(category.split(" › ").at(-1) ?? category);
  await page.getByRole("option", { name: category, exact: true }).click();
}

/** Fills a new Rule: description contains `text`, in `category`. */
async function newRule(page: Page, name: string, text: string, category: string) {
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await page.getByRole("combobox", { name: "Other party" }).selectOption("Any");
  await page.getByRole("combobox", { name: "Description" }).selectOption("contains");
  await page.getByRole("textbox", { name: "Description text" }).fill(text);
  await pickCategory(page, category);
}

test.beforeEach(async ({ page }) => {
  await recordRuleWrites(page);
});

test("creates a Rule that recategorises past Transactions: preview, Load more, confirm", async ({
  page,
}) => {
  await page.goto(`${home}/rules/new?mock-history=60`);
  await newRule(page, "Albert Heijn", "albert", "Food › Eating out");
  await expect(page.getByRole("button", { name: "Create" })).toBeVisible();

  await page.getByRole("checkbox", { name: "Also recategorise past Transactions" }).check();
  await page.getByRole("button", { name: "Preview", exact: true }).click();

  const heading = page.getByRole("heading", {
    name: "61 past Transactions will be recategorised",
  });
  await expect(heading).toBeFocused();
  expect((await writesOf(page, "POST")).length).toBe(0);
  await expect(page.getByText("Showing 50 of 61")).toBeVisible();
  const latest = rowOf(page, "Albert Heijn");
  await expect(latest).toContainText("Main");
  await expect(latest).toContainText("Food › Groceries");
  await expect(latest).toContainText("Food › Eating out");
  await expectAccessible(page);

  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByText("Showing 61 of 61")).toBeVisible();
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);

  await page.getByRole("button", { name: "Confirm" }).click();
  expect((await lastWrite(page, "POST")).body).toMatchObject({
    name: "Albert Heijn",
    apply_retroactively: true,
    expected_count: 61,
  });
  await expect(toasts(page).getByText("Rule saved. 61 Transactions recategorised.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Rules" })).toBeVisible();
});

test("Back to edit returns to the form as it was", async ({ page }) => {
  await page.goto(`${home}/rules/new`);
  await newRule(page, "Jaren", "jaren", "Food › Eating out");
  await page.getByRole("checkbox", { name: "Also recategorise past Transactions" }).check();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "2 past Transactions will be recategorised" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Back to edit" }).click();

  await expect(page.getByRole("textbox", { name: "Description text" })).toHaveValue("jaren");
  await expect(page.getByRole("combobox", { name: "Category" })).toHaveValue("Food › Eating out");
  expect(await writesOf(page, "POST")).toEqual([]);
});

test("editing the conditions previews the change; the item says what it is now", async ({
  page,
}) => {
  await page.goto(`${home}/rules`);
  await page.getByRole("button", { name: "Actions for Bol.com", exact: true }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(page.getByRole("button", { name: "Save" })).toBeVisible();

  await page.getByRole("combobox", { name: "Other party" }).selectOption("Any");
  await page.getByRole("combobox", { name: "Description" }).selectOption("contains");
  await page.getByRole("textbox", { name: "Description text" }).fill("jaren");
  await pickCategory(page, "Food › Eating out");
  await page.getByRole("button", { name: "Preview changes" }).click();

  await expect(
    page.getByRole("heading", { name: "2 past Transactions will be recategorised" }),
  ).toBeVisible();
  await expect(rowOf(page, "De Jaren Deli")).toContainText("Food › Groceries");
  await expect(rowOf(page, "Eetcafé de Jaren")).toContainText("Food");
  await expectAccessible(page);

  await page.getByRole("button", { name: "Confirm" }).click();
  expect((await lastWrite(page, "PATCH")).body).toEqual({
    conditions: { description: { operator: "CONTAINS", value: "jaren" } },
    category_id: expect.any(String) as unknown,
    expected_count: 2,
  });
  await expect(toasts(page).getByText("Rule saved. 2 Transactions recategorised.")).toBeVisible();
});

test("a change that recategorises nothing says so and saves with a count of 0", async ({
  page,
}) => {
  await page.goto(`${home}/rules`);
  await page.getByRole("button", { name: "Actions for Bol.com", exact: true }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();

  await pickCategory(page, "Housing");
  await page.getByRole("button", { name: "Preview changes" }).click();

  await expect(page.getByRole("heading", { name: "No past Transactions change." })).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();
  expect((await lastWrite(page, "PATCH")).body).toEqual({
    category_id: expect.any(String) as unknown,
    expected_count: 0,
  });
  await expect(page.getByRole("heading", { level: 1, name: "Rules" })).toBeVisible();
});

test("a stale preview previews again with a notice, and saves nothing until confirmed", async ({
  page,
}) => {
  await page.goto(`${home}/rules/new`);
  await newRule(page, "Jumbo", "jumbo", "Food › Eating out");
  await page.getByRole("checkbox", { name: "Also recategorise past Transactions" }).check();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "1 past Transaction will be recategorised" }),
  ).toBeVisible();

  // Meanwhile the pending Jumbo is Accepted, in Groceries as Learned.
  await page.evaluate(
    async ({ household, row }) => {
      interface Node {
        category_id: string;
        name: string;
        children?: Node[];
      }
      const { items } = (await (
        await fetch(
          `/api/realms/0190f5f2-7c00-7000-8000-000000000a01/households/${household}/categories`,
        )
      ).json()) as {
        items: Node[];
      };
      const groceries = items
        .flatMap((node) => [node, ...(node.children ?? [])])
        .find(({ name }) => name === "Groceries");
      await fetch(
        `/api/realms/0190f5f2-7c00-7000-8000-000000000a01/households/${household}/imported-transactions/${row}/accept`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
          body: JSON.stringify({ category_id: groceries?.category_id }),
        },
      );
    },
    { household: homeId, row: pendingJumbo },
  );

  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(
    page.getByText(
      "Transactions changed since you previewed: now 2 instead of 1. Check again and confirm.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "2 past Transactions will be recategorised" }),
  ).toBeVisible();
  // The refused create was the only one: nothing retried it.
  expect(await writesOf(page, "POST")).toHaveLength(1);
  await expectAccessible(page);

  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(toasts(page).getByText("Rule saved. 2 Transactions recategorised.")).toBeVisible();
  expect((await lastWrite(page, "POST")).body).toMatchObject({ expected_count: 2 });
});

test("enabling from the list with Preview applies the Rule to past Transactions", async ({
  page,
}) => {
  await page.goto(`${home}/rules/new`);
  await newRule(page, "Jaren", "jaren", "Food › Eating out");
  await page.getByRole("switch", { name: "Enabled" }).click();
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Rules" })).toBeVisible();

  await page.getByRole("switch", { name: "Enabled: Jaren" }).click();
  const dialog = page.getByRole("dialog", { name: "Also recategorise past Transactions?" });
  await dialog.getByRole("button", { name: "Preview" }).click();

  await expect(
    page.getByRole("heading", { name: "2 past Transactions will be recategorised" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirm" }).click();
  expect((await lastWrite(page, "PATCH")).body).toEqual({
    enabled: true,
    apply_retroactively: true,
    expected_count: 2,
  });
  await expect(page.getByRole("switch", { name: "Enabled: Jaren" })).toBeChecked();
});
