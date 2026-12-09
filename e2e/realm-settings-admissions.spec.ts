import { expect, test, type Locator, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// Realm settings' Admissions (realms spec, "Realm settings: Admissions"). The
// User, Sam, is the only Operator of "The Examples", admitted 2026-01-01; Rui
// (2026-05-02), the only member of Beach house, and Ana (2026-05-20), in no
// Household, are admitted too, as no Operator.
const examples = "/realms/0190f5f2-7c00-7000-8000-000000000a01";
const admissions = `${examples}/settings/admissions`;
const householdPage = new RegExp(`^.*${examples}/households/[^/]+$`);

const table = (page: Page) => page.getByRole("table", { name: "Admissions" });
const row = (page: Page, name: RegExp) => table(page).getByRole("row", { name });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const operatorBadge = (row: Locator) => row.getByText("Operator", { exact: true });

test("an Operator sees everyone admitted, oldest first, with what they may do to each", async ({
  page,
}) => {
  await page.goto(`${admissions}?mock-scenario=household`);

  await expect(page.getByRole("heading", { level: 1, name: "Admissions" })).toBeVisible();
  await expect(table(page).getByRole("columnheader")).toHaveText(["Name", "Admitted", "Actions"]);
  const rows = table(page).getByRole("row");
  await expect(rows.nth(1)).toContainText("Sam (you)");
  await expect(rows.nth(1)).toContainText("Jan 1, 2026");
  await expect(operatorBadge(rows.nth(1))).toBeVisible();
  await expect(rows.nth(2)).toContainText("Rui");
  await expect(rows.nth(2)).toContainText("May 2, 2026");
  await expect(operatorBadge(rows.nth(2))).toHaveCount(0);
  await expect(rows.nth(3)).toContainText("Ana");

  // The only Operator: Remove as Operator off with the reason, Revoke with the hint.
  const sam = button(page, "Remove as Operator: Sam");
  await expect(sam).toBeDisabled();
  await expect(sam).toHaveAccessibleDescription(
    "The Realm needs an Operator: make someone else one first.",
  );
  await expect(button(page, "Revoke Admission: Sam")).toBeDisabled();
  await expect(button(page, "Revoke Admission: Sam")).toHaveAccessibleDescription(
    "Remove as Operator first",
  );
  await expect(row(page, /Sam/).getByRole("button", { name: /^Make Operator/ })).toHaveCount(0);

  // A non-Operator: Make Operator and Revoke Admission, no Remove as Operator.
  await expect(button(page, "Make Operator: Rui")).toBeEnabled();
  await expect(button(page, "Revoke Admission: Rui")).toBeEnabled();
  await expect(row(page, /Rui/).getByRole("button", { name: /^Remove as Operator/ })).toHaveCount(
    0,
  );

  await expectAccessible(page);
});

test("someone with no name shows as no name", async ({ page }) => {
  await page.goto(`${admissions}?mock-scenario=unnamed`);

  await expect(table(page).getByRole("row").nth(1)).toContainText("No name (you)");
});

test("an Operator makes another an Operator, then removes them as one", async ({ page }) => {
  await page.goto(`${admissions}?mock-scenario=household`);
  // The seeded unread one; each change raises another, read again soon after.
  const notificationsLink = page.getByRole("link", { name: /^Notifications/ });
  await expect(notificationsLink).toHaveAccessibleName("Notifications 1 unread");

  await button(page, "Make Operator: Rui").click();

  await expect(operatorBadge(row(page, /Rui/))).toBeVisible();
  await expect(notificationsLink).toHaveAccessibleName("Notifications 2 unread");
  await expect(button(page, "Revoke Admission: Rui")).toBeDisabled();
  await expect(button(page, "Revoke Admission: Rui")).toHaveAccessibleDescription(
    "Remove as Operator first",
  );
  // Two Operators: either may be removed.
  await expect(button(page, "Remove as Operator: Sam")).toBeEnabled();

  await button(page, "Remove as Operator: Rui").click();

  await expect(button(page, "Make Operator: Rui")).toBeVisible();
  await expect(button(page, "Remove as Operator: Sam")).toBeDisabled();
  await expect(notificationsLink).toHaveAccessibleName("Notifications 3 unread");
});

test("an Operator removes themselves as Operator, asked first, and leaves Realm settings", async ({
  page,
}) => {
  await page.goto(`${admissions}?mock-scenario=household`);
  await button(page, "Make Operator: Ana").click();
  await expect(button(page, "Remove as Operator: Sam")).toBeEnabled();

  await button(page, "Remove as Operator: Sam").click();
  const dialog = page.getByRole("alertdialog", { name: "Remove yourself as Operator?" });
  await expect(dialog).toContainText("You'll lose Realm settings for The Examples");
  await expectAccessible(page);

  // Cancelling changes nothing.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(operatorBadge(row(page, /Sam/))).toBeVisible();

  await button(page, "Remove as Operator: Sam").click();
  await dialog.getByRole("button", { name: "Remove me as Operator" }).click();

  await expect(page).toHaveURL(householdPage);
  await expect(page.getByText("You're no longer an Operator of The Examples.")).toBeVisible();
  // The Realm row no longer offers Realm settings: with one Realm it isn't a menu.
  await expect(page.getByRole("button", { name: /^Realm/ })).toHaveCount(0);
});

test("an Operator revokes an Admission, told it removes them from their Households", async ({
  page,
}) => {
  await page.goto(`${admissions}?mock-scenario=household`);

  await button(page, "Revoke Admission: Ana").click();
  const dialog = page.getByRole("alertdialog", { name: "Revoke Ana's Admission?" });
  await expect(dialog).toContainText("every Household of theirs in The Examples");
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Revoke Admission" }).click();

  await expect(dialog).toHaveCount(0);
  await expect(row(page, /Ana/)).toHaveCount(0);
  await expect(table(page).getByRole("row")).toHaveCount(3);
});

test("revoking the last member of a Household is refused, naming the Household", async ({
  page,
}) => {
  await page.goto(`${admissions}?mock-scenario=household`);

  await button(page, "Revoke Admission: Rui").click();
  const dialog = page.getByRole("alertdialog", { name: "Revoke Rui's Admission?" });
  await dialog.getByRole("button", { name: "Revoke Admission" }).click();

  await expect(dialog.getByRole("alert")).toContainText("Last member");
  await expect(dialog.getByRole("alert")).toContainText('the Household "Beach house"');
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(row(page, /Rui/)).toBeVisible();
});
