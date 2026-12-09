import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// Losing your place (realms spec): an Operator revokes the User's Admission
// from another browser (`?mock-revoke-me`, src/mocks/browser.ts).
const examples = "/realms/0190f5f2-7c00-7000-8000-000000000a01";
const neighbours = "/realms/0190f5f2-7c00-7000-8000-000000000a02";
const home = `${examples}/households/0190f5f2-7c00-7000-8000-000000000001`;
const flat = `${neighbours}/households/0190f5f2-7c00-7000-8000-000000000004`;

/** The Realm `/` goes back to (src/lib/last-location.ts). */
const lastRealm = (page: Page) =>
  page.evaluate(() => {
    const saved = window.localStorage.getItem("wallet-accountant.last-location");
    return ((saved === null ? {} : JSON.parse(saved)) as { lastRealmId?: string }).lastRealmId;
  });

test("revoked from one of two Realms: the Realm says so, and home is the other", async ({
  page,
}) => {
  await page.goto(`${flat}?mock-scenario=multi-realm`);
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
  expect(await lastRealm(page)).toBe("0190f5f2-7c00-7000-8000-000000000a02");

  await page.goto(`${flat}?mock-revoke-me`);

  await expect(
    page.getByRole("heading", { level: 1, name: "You're no longer admitted to this Realm" }),
  ).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Household" })).toBeHidden();
  await expectAccessible(page);
  expect(await lastRealm(page)).toBeUndefined();

  await page.getByRole("link", { name: "Go to your Realms" }).click();
  await expect(page).toHaveURL(home);
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
});

for (const [where, path] of [
  ["a Household", home],
  ["its Budgets", `${home}/budgets`],
  ["the Realm's own address", examples],
] as const) {
  test(`revoked from the last Realm on ${where}: sent to redeem a new code`, async ({ page }) => {
    await page.goto(`${home}?mock-scenario=household`);
    await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();

    await page.goto(`${path}?mock-revoke-me`);

    await expect(page).toHaveURL("/register?reason=no-admission");
    await expect(page.getByRole("heading", { name: "Join Wallet Accountant" })).toBeVisible();
    await expect(page.getByRole("main")).toContainText(
      "You're no longer admitted to any Realm. Redeem a new Invitation to get back in.",
    );
    await expectAccessible(page);
  });
}

test("demoted while in Realm settings: taken to the Realm, and told why", async ({ page }) => {
  await page.goto(`${home}?mock-scenario=household`);
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();

  // Another Operator demotes the User just before their next Operator-only call.
  await page.goto(`${examples}/settings/general?mock-demote-me`);
  await page.getByRole("textbox", { name: "Realm name" }).fill("The Silvas");
  await page.getByRole("button", { name: "Save" }).click();

  await expect(page).toHaveURL(home);
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
  await expect(page.getByText("You're no longer an Operator of this Realm.")).toBeVisible();
  // With one Realm and no Realm settings, the Realm row has nothing to open.
  await expect(page.getByRole("button", { name: /^Realm/ })).toHaveCount(0);
  await expectAccessible(page);

  await page.goto(`${examples}/settings/general`);
  await expect(page).toHaveURL(home);
});
