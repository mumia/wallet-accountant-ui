import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// The mock API's data per tab (src/mocks/db.ts): `?mock-scenario=` starts over.
// Every scenario's Realm, "The Examples", holds Home and Cabin; `multi-realm`
// is admitted to "The Neighbours" too, with its Household "Flat".
const examples = "/realms/0190f5f2-7c00-7000-8000-000000000a01";
const neighbours = "/realms/0190f5f2-7c00-7000-8000-000000000a02";
const home = `${examples}/households/0190f5f2-7c00-7000-8000-000000000001`;
const cabin = `${examples}/households/0190f5f2-7c00-7000-8000-000000000002`;
const flat = `${neighbours}/households/0190f5f2-7c00-7000-8000-000000000004`;

const sidebar = (page: Page) => page.locator("[data-slot=sidebar]");
const realmSwitcher = (page: Page) => page.getByRole("button", { name: /^Realm/ });

async function switchRealm(page: Page, name: RegExp) {
  await realmSwitcher(page).click();
  await page.getByRole("menuitemradio", { name }).click();
}

async function switchHousehold(page: Page, name: string) {
  await page.getByRole("button", { name: /^Household/ }).click();
  await page.getByRole("menuitemradio", { name }).click();
}

test("with one Realm, the sidebar names it above the Household, with nothing to open", async ({
  page,
}) => {
  // Not an Operator, so no Realm settings either (e2e/realm-settings.spec.ts).
  await page.goto(`${home}?mock-scenario=member-only`);

  await expect(sidebar(page).getByText("The Examples", { exact: true })).toBeVisible();
  await expect(realmSwitcher(page)).toHaveCount(0);
  await expectAccessible(page);
});

test("with two Realms, the Realm row switches to the other Realm's last or first Household", async ({
  page,
}) => {
  await page.goto(`${cabin}?mock-scenario=multi-realm`);

  await realmSwitcher(page).click();
  await expect(page.getByRole("menuitemradio")).toHaveText([
    /^The Examples\s*Operator$/,
    /^The Neighbours$/,
  ]);
  await expect(page.getByRole("menuitemradio", { name: /^The Examples/ })).toBeChecked();
  await expectAccessible(page);
  await page.getByRole("menuitemradio", { name: /^The Neighbours/ }).click();

  // Never opened there: its first Household, and the Household switcher lists only its own.
  await expect(page).toHaveURL(flat);
  await expect(realmSwitcher(page)).toContainText("The Neighbours");
  await page.getByRole("button", { name: /^Household/ }).click();
  await expect(page.getByRole("menuitemradio")).toHaveText(["Flat"]);
  await page.keyboard.press("Escape");

  // Back to the Household last opened there, not its first.
  await switchRealm(page, /^The Examples/);
  await expect(page).toHaveURL(cabin);
  await expect(realmSwitcher(page)).toContainText("The Examples");
  await page.getByRole("button", { name: /^Household/ }).click();
  await expect(page.getByRole("menuitemradio")).toHaveText(["Home", "Cabin"]);
  await page.keyboard.press("Escape");
  await switchHousehold(page, "Home");
  await expect(page).toHaveURL(home);
});

test("a Realm with no Households of the User's is named on its empty state", async ({ page }) => {
  await page.goto(`${examples}?mock-scenario=registered`);

  await expect(page.getByRole("heading", { level: 1, name: "No Households yet" })).toBeVisible();
  await expect(page.getByRole("main").getByText("The Examples", { exact: true })).toBeVisible();
  // One Realm: its Operator's row opens only for Realm settings (e2e/realm-settings.spec.ts).
  await realmSwitcher(page).click();
  await expect(page.getByRole("menuitemradio")).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Realm settings" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expectAccessible(page);
});

test("from an empty Realm, the Realm row switches to another Realm", async ({ page }) => {
  // Admitted to "The Neighbours" by its Realm Invitation, with no Household there.
  await page.goto("/join?invitation_code=REALM-2026&mock-scenario=household");
  await page.getByRole("button", { name: "Join" }).click();
  await expect(page).toHaveURL(neighbours);
  await expect(page.getByRole("heading", { level: 1, name: "No Households yet" })).toBeVisible();
  await expect(realmSwitcher(page)).toContainText("The Neighbours");

  await realmSwitcher(page).click();
  await expect(page.getByRole("menuitemradio", { name: /^The Neighbours/ })).toBeChecked();
  await expectAccessible(page);
  await page.getByRole("menuitemradio", { name: /^The Examples/ }).click();

  await expect(page).toHaveURL(home);
  await expect(realmSwitcher(page)).toContainText("The Examples");
});

test.describe("on a narrow screen (320 px)", () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test("the Realm row is in the drawer, and switching closes it", async ({ page }) => {
    await page.goto(`${home}?mock-scenario=multi-realm`);
    await expect(realmSwitcher(page)).toBeHidden();

    await page.getByRole("button", { name: "Show or hide navigation" }).click();
    const drawer = page.getByRole("dialog", { name: "Navigation" });
    await expect(drawer.getByRole("button", { name: /^Realm/ })).toContainText("The Examples");
    await switchRealm(page, /^The Neighbours/);

    await expect(page).toHaveURL(flat);
    await expect(drawer).toBeHidden();
  });
});
