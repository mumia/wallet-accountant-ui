import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// "Home" in the default mock scenario (src/mocks/db.ts). Its one Rule
// application so far: Ana, no longer a member, applied a Rule deleted since
// to four of Main's rows on 2026-11-05 and undid it the next day. Main's
// Accepted rows include October's Eetcafé de Jaren (Food) and De Jaren Deli
// (Groceries), which a description "jaren" Rule in Eating out recategorises.
const homeId = "0190f5f2-7c00-7000-8000-000000000001";
const home = `/realms/0190f5f2-7c00-7000-8000-000000000a01/households/${homeId}`;
const applications = `${home}/rules/applications`;

const toasts = (page: Page) => page.getByRole("region", { name: /Notifications/ });
const rows = (page: Page) => page.getByRole("row").filter({ has: page.getByRole("cell") });
const rowOf = (page: Page, name: string) =>
  page.getByRole("row").filter({ has: page.getByRole("cell", { name, exact: true }) });

async function pickCategory(page: Page, category: string) {
  const picker = page.getByRole("combobox", { name: "Category" });
  await picker.fill(category.split(" › ").at(-1) ?? category);
  await page.getByRole("option", { name: category, exact: true }).click();
}

/**
 * Creates a Rule whose description contains `text`, in `category`, applied
 * to the `count` past Transactions its preview shows; back on the Rules list.
 */
async function applyNewRule(
  page: Page,
  name: string,
  text: string,
  category: string,
  count: number,
) {
  await page.goto(`${home}/rules/new`);
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await page.getByRole("combobox", { name: "Other party" }).selectOption("Any");
  await page.getByRole("combobox", { name: "Description" }).selectOption("contains");
  await page.getByRole("textbox", { name: "Description text" }).fill(text);
  await pickCategory(page, category);
  await page.getByRole("checkbox", { name: "Also recategorise past Transactions" }).check();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: new RegExp(`^${String(count)} past`) }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Rules" })).toBeVisible();
}

test("Undo in the toast after a write restores the Transactions and says how many", async ({
  page,
}) => {
  await applyNewRule(page, "Jaren", "jaren", "Food › Eating out", 2);
  await expect(toasts(page).getByText("Rule saved. 2 Transactions recategorised.")).toBeVisible();

  await toasts(page).getByRole("button", { name: "Undo" }).click();

  await expect(toasts(page).getByText("Restored 2, left 0 as they are.")).toBeVisible();
  await expect(toasts(page).getByRole("button", { name: "See why" })).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Rules sections" })
    .getByRole("link", { name: "Applications" })
    .click();
  const jaren = rowOf(page, "Jaren");
  await expect(jaren).toContainText(/Undone .*by Sam/);
  await expect(jaren.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
});

test("the Applications tab lists them newest first, filters by Rule and keeps a deleted Rule's", async ({
  page,
}) => {
  await applyNewRule(page, "Jaren", "jaren", "Food › Eating out", 2);
  await page.goto(applications);

  await expect(page.getByRole("link", { name: "Applications", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(rows(page)).toHaveCount(2);
  const jaren = rows(page).nth(0);
  await expect(jaren).toContainText("Jaren");
  await expect(jaren).toContainText("by Sam");
  await expect(jaren.getByRole("cell").nth(2)).toHaveText("2");
  await expect(jaren).toContainText("Applied");
  await expect(jaren.getByRole("button", { name: /^Undo Jaren, applied / })).toBeVisible();
  const deleted = rows(page).nth(1);
  await expect(deleted).toContainText("a deleted Rule");
  await expect(deleted).toContainText(/Nov 5, 2026.*by a former member/);
  await expect(deleted).toContainText(/Undone Nov 6, 2026.*by a former member/);
  await expect(deleted.getByRole("button")).toHaveCount(0);
  await expectAccessible(page);

  const filter = page.getByRole("combobox", { name: "Rule" });
  await filter.selectOption({ label: "Jaren" });
  await expect(page).toHaveURL(/rule_id=/);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("Jaren");
  await expect(filter.getByRole("option").nth(2)).toHaveText(
    /^a deleted Rule, applied Nov 5, 2026/,
  );
  await filter.selectOption({ index: 2 });
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("a deleted Rule");
  await filter.selectOption({ label: "All Rules" });
  await expect(rows(page)).toHaveCount(2);
});

test("an application's page shows each Transaction's outcome", async ({ page }) => {
  await page.goto(applications);
  await page.getByRole("link", { name: "a deleted Rule" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: /^a deleted Rule: applied Nov 5, 2026/ }),
  ).toBeVisible();
  await expect(page.getByText("by a former member · 4 Transactions")).toBeVisible();
  await expect(page.getByText(/^Undone Nov 6, 2026.* by a former member$/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);

  const grand = rowOf(page, "Grand Café de Jaren");
  await expect(grand).toContainText("Oct 9, 2026");
  await expect(grand).toContainText("-€22.50");
  await expect(grand.getByRole("cell").nth(3)).toContainText("Food › Eating out");
  await expect(grand.getByRole("cell").nth(3)).toContainText("Learned");
  await expect(grand.getByRole("cell").nth(4)).toHaveText("Food");
  await expect(grand.getByRole("cell").nth(5)).toHaveText("Restored");
  await expect(rowOf(page, "Eetcafé de Jaren").getByRole("cell").nth(5)).toHaveText(
    "Left as is: its month is closed",
  );
  await expect(rowOf(page, "De Jaren Deli").getByRole("cell").nth(5)).toHaveText(
    "Left as is: changed since",
  );
  await expect(rowOf(page, "Jumbo").getByRole("cell").nth(5)).toHaveText(
    "Left as is: no longer Accepted",
  );
  await expectAccessible(page);

  await page.getByRole("link", { name: "Applications" }).first().click();
  await expect(page).toHaveURL(new RegExp(`${applications}$`));
});

test("Undo on the tab asks first; one that leaves some says why", async ({ page }) => {
  await applyNewRule(page, "Jaren", "jaren", "Food › Eating out", 2);
  // A second Rule recategorises De Jaren Deli again, so the first undo leaves it.
  await applyNewRule(page, "Deli", "deli", "Food › Groceries", 1);
  await page.goto(applications);

  await rowOf(page, "Jaren")
    .getByRole("button", { name: /^Undo Jaren/ })
    .click();
  const dialog = page.getByRole("alertdialog", { name: "Undo this Rule application?" });
  await expect(dialog).toContainText("Transactions changed since keep their Category.");
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Undo" }).click();

  await expect(dialog).toBeHidden();
  await expect(toasts(page).getByText("Restored 1, left 1 as they are.")).toBeVisible();
  await expect(rowOf(page, "Jaren")).toContainText(/Undone .*by Sam/);
  await toasts(page).getByRole("button", { name: "See why" }).click();

  await expect(page.getByRole("heading", { level: 1, name: /^Jaren: applied / })).toBeVisible();
  await expect(rowOf(page, "Eetcafé de Jaren").getByRole("cell").nth(5)).toHaveText("Restored");
  await expect(rowOf(page, "De Jaren Deli").getByRole("cell").nth(5)).toHaveText(
    "Left as is: changed since",
  );
});

test("Undo of an application undone elsewhere says so and hides Undo", async ({ page }) => {
  await applyNewRule(page, "Jaren", "jaren", "Food › Eating out", 2);
  await page.goto(applications);
  const jaren = rowOf(page, "Jaren");
  await expect(jaren.getByRole("button", { name: /^Undo Jaren/ })).toBeVisible();

  // Another tab undoes it first.
  await page.evaluate(async (householdId) => {
    const response = await fetch(
      `/api/realms/0190f5f2-7c00-7000-8000-000000000a01/households/${householdId}/rule-applications`,
    );
    const { items } = (await response.json()) as { items: { rule_application_id: string }[] };
    const [latest] = items;
    if (latest === undefined) {
      throw new Error("No Rule application");
    }
    await fetch(
      `/api/realms/0190f5f2-7c00-7000-8000-000000000a01/households/${householdId}/rule-applications/${latest.rule_application_id}/undo`,
      { method: "POST", headers: { "Idempotency-Key": crypto.randomUUID() } },
    );
  }, homeId);
  await jaren.getByRole("button", { name: /^Undo Jaren/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Undo" }).click();

  await expect(toasts(page).getByText("This Rule application was already undone")).toBeVisible();
  await expect(jaren).toContainText(/Undone .*by Sam/);
  await expect(jaren.getByRole("button", { name: /^Undo Jaren/ })).toHaveCount(0);
});
