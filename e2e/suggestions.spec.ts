import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// Main in the default mock scenario (src/mocks/db.ts): the mock works out its
// pending rows' Category suggestions from Home's Rules and October's Accepted
// rows (src/mocks/category-suggestions.ts). Jumbo is Learned (Groceries);
// Bol.com is a Conflict (Groceries from the Rules Bol.com and Online shops,
// Housing from Bol.com household); Café de Jaren has three Similar (Eating
// out, Food, Groceries); NS Reizigers one Similar (Transport); the salary one
// Rule (Salary). Ikea, Tikkie, Cafe Lua and Vattenfall have none.
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const main = `${home}/accounts/0190f5f2-7c00-7000-8000-000000000101`;
const toReview = `${main}/to-review`;

const ikea = "Nov 2, 2026, Ikea, -€89.00";
const jumbo = "Nov 17, 2026, Jumbo, -€12.35";
const bol = "Nov 18, 2026, Bol.com order 4471, -€4.20";
const cafe = "Nov 19, 2026, Café de Jaren, -€18.00";
const ns = "Nov 20, 2026, NS Reizigers, -€6.40";
const salary = "Nov 25, 2026, Salary November, €2,400.00";

const picker = (page: Page, row: string) =>
  page.getByRole("combobox", { name: `Category for ${row}` });
const chips = (page: Page, row: string) =>
  page.getByRole("group", { name: `Suggested Categories for ${row}` });

interface Accept {
  row: string;
  body: unknown;
}

/**
 * Records each Accept the page sends, with its body: the mock answers in a
 * service worker, where Playwright doesn't see request bodies.
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const accepts: Accept[] = [];
    Object.assign(globalThis, { accepts });
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      if (input instanceof Request && input.method === "POST") {
        const match = /imported-transactions\/([^/]+)\/accept$/.exec(new URL(input.url).pathname);
        if (match?.[1] !== undefined) {
          const text = await input.clone().text();
          accepts.push({
            row: match[1],
            body: text === "" ? {} : (JSON.parse(text) as unknown),
          });
        }
      }
      return original(input, init);
    };
  });
});

const sentAccepts = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { accepts: Accept[] }).accepts);

test("a single suggestion pre-fills the row's picker, with a badge saying why", async ({
  page,
}) => {
  await page.goto(toReview);

  await expect(picker(page, jumbo)).toHaveValue("Food › Groceries");
  await expect(picker(page, jumbo)).toHaveAccessibleDescription("Learned");
  await expect(picker(page, ns)).toHaveValue("Transport");
  await expect(picker(page, ns)).toHaveAccessibleDescription("Similar");
  await expect(picker(page, salary)).toHaveValue("Salary");
  await expect(picker(page, salary)).toHaveAccessibleDescription("Rule: Salary");
  await expect(picker(page, ikea)).toHaveValue("Uncategorised");
  await expect(chips(page, ikea)).toHaveCount(0);

  // Picking another Category drops the badge.
  await picker(page, jumbo).fill("Eating out");
  await page.getByRole("option", { name: "Food › Eating out" }).click();
  await expect(picker(page, jumbo)).toHaveValue("Food › Eating out");
  await expect(picker(page, jumbo)).toHaveAccessibleDescription("");
  await expect(page.getByText("Learned", { exact: true })).toHaveCount(0);
});

test("a Conflict says so and pre-selects nothing; a chip picks", async ({ page }) => {
  await page.goto(toReview);

  await expect(picker(page, bol)).toHaveValue("Uncategorised");
  const row = page.getByRole("row").filter({ has: picker(page, bol) });
  await expect(row.getByText("Rules disagree: pick one.")).toBeVisible();
  const groceries = chips(page, bol).getByRole("button", {
    name: "Groceries, Rule: Bol.com, Online shops",
  });
  const housing = chips(page, bol).getByRole("button", {
    name: "Housing, Rule: Bol.com household",
  });
  await expect(groceries).toHaveAttribute("aria-pressed", "false");
  await expect(housing).toHaveAttribute("aria-pressed", "false");
  await expectAccessible(page);

  await housing.click();
  await expect(picker(page, bol)).toHaveValue("Housing");
  await expect(housing).toHaveAttribute("aria-pressed", "true");
  await expect(row.getByText("Rules disagree: pick one.")).toHaveCount(0);

  // Three Similar are alternatives, not a Conflict: no note, nothing pre-selected.
  await expect(picker(page, cafe)).toHaveValue("Uncategorised");
  await expect(chips(page, cafe).getByRole("button")).toHaveText([
    "Eating out, Similar",
    "Food, Similar",
    "Groceries, Similar",
  ]);
  await expect(chips(page, cafe).getByRole("button", { pressed: true })).toHaveCount(0);
  await chips(page, cafe).getByRole("button", { name: "Food, Similar" }).click();
  await expect(picker(page, cafe)).toHaveValue("Food");
  await expectAccessible(page);
});

test("select all, Accept with each row's Category: each sends its own", async ({ page }) => {
  await page.goto(toReview);
  await chips(page, bol)
    .getByRole("button", { name: /^Housing/ })
    .click();

  await page.getByRole("checkbox", { name: "Select all Pending rows" }).click();
  const bulk = page.getByRole("combobox", { name: "Category for the selected rows" });
  await expect(bulk).toHaveValue("Each row's Category");
  await page.getByRole("button", { name: "Accept", exact: true }).click();

  const toast = page.getByRole("region", { name: /Notifications/ });
  await expect(toast.getByText("9 Accepted")).toBeVisible();
  const accepts = await sentAccepts(page);
  const bodyOf = (id: string) => accepts.find(({ row }) => row.endsWith(id))?.body;
  const sent = await page.evaluate(async () => {
    const response = await fetch(
      "/api/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001/categories",
    );
    const { items } = (await response.json()) as {
      items: {
        category_id: string;
        name: string;
        children?: { category_id: string; name: string }[];
      }[];
    };
    return Object.fromEntries(
      items
        .flatMap((node) => [node, ...(node.children ?? [])])
        .map(({ category_id, name }) => [name, category_id]),
    );
  });
  expect(accepts).toHaveLength(9);
  // Jumbo (Learned), Bol.com (the chip), NS (Similar), the salary (Rule).
  expect(bodyOf("505")).toEqual({ category_id: sent["Groceries"] });
  expect(bodyOf("506")).toEqual({ category_id: sent["Housing"] });
  expect(bodyOf("508")).toEqual({ category_id: sent["Transport"] });
  expect(bodyOf("511")).toEqual({ category_id: sent["Salary"] });
  // Uncategorised for the rest, Café de Jaren's three Similar included.
  expect(bodyOf("507")).toEqual({ category_id: sent["Uncategorised"] });
  expect(bodyOf("501")).toEqual({ category_id: sent["Uncategorised"] });
});

test("a new Rule changes a pending row's suggestion; a pick survives a refetch", async ({
  page,
}) => {
  await page.goto(toReview);
  await expect(picker(page, ikea)).toHaveValue("Uncategorised");
  await page.getByRole("link", { name: "Rules", exact: true }).click();
  await page.getByRole("link", { name: "New Rule" }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Furniture");
  await page.getByRole("combobox", { name: "Other party", exact: true }).selectOption({
    label: "Any",
  });
  await page.getByRole("combobox", { name: "Description", exact: true }).selectOption({
    label: "contains",
  });
  await page.getByRole("textbox", { name: "Description text" }).fill("ikea");
  const category = page.getByRole("combobox", { name: "Category" });
  await category.fill("Housing");
  await page.getByRole("option", { name: "Housing", exact: true }).click();
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Rules" })).toBeVisible();

  // Back within the cache's freshness: the Rule write refreshed To review.
  await page.getByRole("link", { name: /^Main/ }).click();
  await page.getByRole("link", { name: "To review", exact: true }).click();
  await expect(picker(page, ikea)).toHaveValue("Housing");
  await expect(picker(page, ikea)).toHaveAccessibleDescription("Rule: Furniture");

  // A Keep refetches the lists: the member's pick stays.
  await picker(page, jumbo).fill("Eating out");
  await page.getByRole("option", { name: "Food › Eating out" }).click();
  await page.getByRole("button", { name: "Keep Nov 14, 2026, Shell Station 42, -€38.50" }).click();
  await expect(
    page.getByRole("combobox", { name: "Category for Nov 14, 2026, Shell Station 42, -€38.50" }),
  ).toBeVisible();
  await expect(picker(page, jumbo)).toHaveValue("Food › Eating out");
  await expect(picker(page, ikea)).toHaveValue("Housing");
});
