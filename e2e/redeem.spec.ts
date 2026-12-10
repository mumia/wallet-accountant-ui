import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// Redeeming every kind of code (realms spec, "Redeeming codes"), with the mock's
// fixed codes (src/mocks/db.ts), one per kind. Each works once.
const examples = "/realms/0190f5f2-7c00-7000-8000-000000000a01";
const neighbours = "/realms/0190f5f2-7c00-7000-8000-000000000a02";
// The Realm BOOTSTRAP-2026 founds.
const founded = "/realms/0190f5f2-7c00-7000-8000-000000000a03";
const beachHouse = `${examples}/households/0190f5f2-7c00-7000-8000-000000000003`;

const codeField = (page: Page) => page.getByRole("textbox", { name: "Invitation code" });
const realmNameField = (page: Page) => page.getByRole("textbox", { name: "Name your Realm" });
const displayNameField = (page: Page) => page.getByRole("textbox", { name: "Display name" });
const joinButton = (page: Page) => page.getByRole("button", { name: "Join" });
const redeemButton = (page: Page) => page.getByRole("button", { name: "Redeem" });
const explanation = "You're the first to join this Realm. Give it a name everyone in it will see.";

type RedeemPage = "register" | "join";

/** Opens `/register` or `/join` in `scenario` and presses its button with `code`. */
async function redeem(page: Page, on: RedeemPage, scenario: string, code: string) {
  await page.goto(`/${on}?mock-scenario=${scenario}`);
  await codeField(page).fill(code);
  if (on === "register") {
    await displayNameField(page).fill("Sam");
    await redeemButton(page).click();
  } else {
    await joinButton(page).click();
  }
}

const press = (page: Page, on: RedeemPage) =>
  (on === "register" ? redeemButton(page) : joinButton(page)).click();

for (const [on, scenario] of [
  ["register", "new-user"],
  ["join", "household"],
] as const) {
  test(`a bootstrap code on /${on} asks to name the Realm, then founds it`, async ({ page }) => {
    await redeem(page, on, scenario, "BOOTSTRAP-2026");

    // Revealed by the 422, with the code kept and no alert.
    await expect(realmNameField(page)).toBeVisible();
    await expect(realmNameField(page)).toBeFocused();
    await expect(realmNameField(page)).toHaveAccessibleDescription(explanation);
    await expect(codeField(page)).toHaveValue("BOOTSTRAP-2026");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expectAccessible(page);

    // Required before sending.
    await press(page, on);
    await expect(realmNameField(page)).toHaveAccessibleDescription(/Give the Realm a name/);

    // A blank name is the backend's `invalid-realm`, shown on the field.
    await realmNameField(page).fill("   ");
    await press(page, on);
    await expect(realmNameField(page)).toHaveAccessibleDescription(
      /The Realm's name must not be blank\./,
    );
    await expect(realmNameField(page)).toHaveAttribute("aria-invalid", "true");
    await expectAccessible(page);

    await realmNameField(page).fill("The Silvas");
    await press(page, on);

    // An Operator: Realm settings, with no Household to go back to, but one to create.
    await expect(page).toHaveURL(`${founded}/settings/general`);
    await expect(page.getByRole("textbox", { name: "Realm name" })).toHaveValue("The Silvas");
    await expect(page.getByRole("link", { name: /^Back to/ })).toHaveCount(0);
    await page.getByRole("link", { name: "Create Household" }).click();
    await expect(page).toHaveURL(`${founded}/households/new`);
    await page.goto("/");
    await expect(page).toHaveURL(founded);
  });

  test(`a Realm, recovery and Household code on /${on} each land where they lead`, async ({
    page,
  }) => {
    await redeem(page, on, scenario, "REALM-2026");
    await expect(page).toHaveURL(neighbours);
    await expect(realmNameField(page)).toHaveCount(0);

    // Recovery makes an Operator of The Examples, who lands in its Realm settings.
    await redeem(page, on, on === "register" ? "new-user" : "member-only", "RECOVERY-2026");
    await expect(page).toHaveURL(`${examples}/settings/general`);
    await expect(page.getByRole("heading", { level: 1, name: "General" })).toBeVisible();

    await redeem(page, on, scenario, on === "register" ? "WELCOME-2026" : "JOIN-BEACH-2026");
    await expect(page).toHaveURL(beachHouse);
  });
}

test("a Realm code for a Realm the User is in says so, and leads home", async ({ page }) => {
  await redeem(page, "join", "multi-realm", "REALM-2026");

  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Already admitted");
  await expect(alert).toContainText("The Invitation code is still unused.");
  await expect(page.getByRole("link", { name: "Go to your Households" })).toHaveCount(0);
  await expectAccessible(page);

  await page.getByRole("link", { name: "Go to your Realms" }).click();
  await expect(page).toHaveURL(new RegExp(`${examples}/households/`));
});

test("a recovery code for an Operator says so, and leads home", async ({ page }) => {
  await redeem(page, "join", "household", "RECOVERY-2026");

  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Already an Operator");
  await expect(alert).toContainText("The recovery code is still unused.");
  await expectAccessible(page);

  await page.getByRole("link", { name: "Go to your Realms" }).click();
  await expect(page).toHaveURL(new RegExp(`${examples}/households/`));
});
