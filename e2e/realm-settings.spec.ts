import { expect, test, type Page } from "@playwright/test";

import { expectAccessible, menuOpen } from "./axe";

// Realm settings (realms spec, "Realm settings"), Operators only. Every
// scenario's Realm, "The Examples", holds Home and Cabin, and the User is its
// Operator; `member-only` is admitted to it as no Operator; `multi-realm` is
// also admitted to "The Neighbours" (Flat), as no Operator.
const examplesId = "0190f5f2-7c00-7000-8000-000000000a01";
const examples = `/realms/${examplesId}`;
const neighbours = "/realms/0190f5f2-7c00-7000-8000-000000000a02";
const home = `${examples}/households/0190f5f2-7c00-7000-8000-000000000001`;
const cabin = `${examples}/households/0190f5f2-7c00-7000-8000-000000000002`;
const flat = `${neighbours}/households/0190f5f2-7c00-7000-8000-000000000004`;
const general = `${examples}/settings/general`;

const sidebar = (page: Page) => page.locator("[data-slot=sidebar]");
const realmRow = (page: Page) => page.getByRole("button", { name: /^Realm/ });
const settingsNav = (page: Page) => page.getByRole("navigation", { name: "Realm settings" });
const nameField = (page: Page) => page.getByRole("textbox", { name: "Realm name" });

test("an Operator opens Realm settings from the Realm row, in the same shell", async ({ page }) => {
  await page.goto(`${cabin}?mock-scenario=household`);

  // One Realm: the row opens only for Realm settings.
  await realmRow(page).click();
  await expect(page.getByRole("menuitemradio")).toHaveCount(0);
  await expectAccessible(page, menuOpen);
  await page.getByRole("menuitem", { name: "Realm settings" }).click();

  await expect(page).toHaveURL(general);
  await expect(page.getByRole("heading", { level: 1, name: "General" })).toBeVisible();
  await expect(settingsNav(page).getByRole("link")).toHaveText([
    "General",
    "Admissions",
    "Invitations",
    /^Notifications/,
    "Back to Cabin",
  ]);
  await expect(settingsNav(page).getByRole("link", { name: "General" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("navigation", { name: "Household" })).toHaveCount(0);
  // The header stays: the Realm row, the Household switcher, the bell.
  await expect(page.getByRole("button", { name: /^Household/ })).toContainText("Cabin");
  await expect(sidebar(page).getByRole("button", { name: /^Notifications/ })).toBeVisible();
  await expectAccessible(page);

  for (const section of ["Admissions", "Invitations", "Notifications"]) {
    await settingsNav(page).getByRole("link", { name: section }).click();
    await expect(page).toHaveURL(`${examples}/settings/${section.toLowerCase()}`);
    await expect(page.getByRole("heading", { level: 1, name: section })).toBeVisible();
  }

  await settingsNav(page).getByRole("link", { name: "Back to Cabin" }).click();
  await expect(page).toHaveURL(cabin);
  await expect(page.getByRole("navigation", { name: "Household" })).toBeVisible();
});

test("/settings opens General", async ({ page }) => {
  await page.goto(`${examples}/settings?mock-scenario=household`);

  await expect(page).toHaveURL(general);
  await expect(page.getByRole("heading", { level: 1, name: "General" })).toBeVisible();
});

test("with two Realms, Realm settings is offered for the Realm the User is an Operator of", async ({
  page,
}) => {
  await page.goto(`${cabin}?mock-scenario=multi-realm`);
  await realmRow(page).click();
  await expect(page.getByRole("menuitemradio")).toHaveCount(2);
  await expect(page.getByRole("menuitem", { name: "Realm settings" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto(flat);
  await realmRow(page).click();
  await expect(page.getByRole("menuitemradio")).toHaveCount(2);
  await expect(page.getByRole("menuitem", { name: "Realm settings" })).toHaveCount(0);
});

test("an Operator's empty Realm links to Realm settings, which links to Create Household", async ({
  page,
}) => {
  await page.goto(`${examples}?mock-scenario=registered`);

  await page.getByRole("link", { name: "Realm settings" }).click();

  await expect(page).toHaveURL(general);
  await expect(page.getByRole("link", { name: /^Back to/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Household/ })).toHaveCount(0);

  await settingsNav(page).getByRole("link", { name: "Create Household" }).click();
  await expect(page).toHaveURL(`${examples}/households/new`);
});

test("someone admitted who isn't an Operator can't reach Realm settings, even by its address", async ({
  page,
}) => {
  await page.goto(`${home}?mock-scenario=member-only`);
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
  // One Realm, no Realm settings: nothing to open.
  await expect(realmRow(page)).toHaveCount(0);

  for (const section of ["general", "admissions", "invitations", "notifications"]) {
    await page.goto(`${examples}/settings/${section}`);
    await expect(page).toHaveURL(home);
    await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
  }

  await page.goto(`${neighbours}/settings/general`);
  await expect(
    page.getByRole("heading", { level: 1, name: "You're no longer admitted to this Realm" }),
  ).toBeVisible();
});

test("an Operator renames the Realm, and the Realm row follows", async ({ page }) => {
  await page.goto(`${general}?mock-scenario=household`);
  await expect(nameField(page)).toHaveValue("The Examples");

  // A name of only spaces is the backend's `invalid-realm`, on the field.
  await nameField(page).fill("   ");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(nameField(page)).toHaveAccessibleDescription(/The Realm's name must not be blank\./);
  await expect(nameField(page)).toHaveAttribute("aria-invalid", "true");
  await expectAccessible(page);

  await nameField(page).fill("The Silvas");
  await page.getByRole("button", { name: "Save" }).click();

  await expect(sidebar(page).getByText("The Silvas", { exact: true })).toBeVisible();
  await expect(nameField(page)).toHaveAttribute("aria-invalid", "false");
  await page.reload();
  await expect(nameField(page)).toHaveValue("The Silvas");
  await expect(sidebar(page).getByText("The Silvas", { exact: true })).toBeVisible();
});

test("an Operator copies the Realm ID, told what it's for", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`${general}?mock-scenario=household`);

  const id = page.getByRole("textbox", { name: "Realm ID" });
  await expect(id).toHaveValue(examplesId);
  await expect(id).toHaveAttribute("readonly");
  await expect(id).toHaveAccessibleDescription(/bootstrap --realm/);

  await page.getByRole("button", { name: "Copy Realm ID" }).click();

  await expect(page.getByRole("status").filter({ hasText: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(examplesId);
});

// Realm Notifications (realms spec, "Realm settings: Notifications" and
// "Polling"). The Examples' newest one is unread: the User became its Operator
// with a recovery code. Before that they made Rui an Operator, removed him
// again, and revoked a nameless User's Admission, all read.
const notifications = `${examples}/settings/notifications`;

test("a promotion shows with the badge, and following it marks it read", async ({ page }) => {
  await page.goto(`${cabin}?mock-scenario=household`);

  await realmRow(page).click();
  await expect(page.getByRole("menuitem", { name: "Realm settings" })).toHaveAccessibleName(
    "Realm settings 1 unread",
  );
  await expectAccessible(page, menuOpen);
  await page.getByRole("menuitem", { name: "Realm settings" }).click();
  const notificationsLink = settingsNav(page).getByRole("link", { name: /^Notifications/ });
  await expect(notificationsLink).toHaveAccessibleName("Notifications 1 unread");

  await notificationsLink.click();
  await expect(page).toHaveURL(notifications);
  await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
  const items = page.getByRole("main").getByRole("listitem");
  await expect(items).toHaveText([
    /^Unread: You became an Operator with a recovery code/,
    /^You removed Rui as an Operator/,
    /^You made Rui an Operator/,
    /^You revoked a User's Admission to the Realm/,
  ]);
  await expectAccessible(page);

  // Following one marks it read and opens Admissions.
  await page.getByRole("button", { name: /became an Operator with a recovery code/ }).click();
  await expect(page).toHaveURL(`${examples}/settings/admissions`);
  await expect(notificationsLink).toHaveAccessibleName("Notifications");
  await realmRow(page).click();
  await expect(page.getByRole("menuitem", { name: "Realm settings" })).toHaveAccessibleName(
    "Realm settings",
  );
  await page.keyboard.press("Escape");

  // Read for good: the mock keeps it.
  await page.goto(notifications);
  await expect(items.first()).toHaveText(/^You became an Operator with a recovery code/);
  await expect(notificationsLink).toHaveAccessibleName("Notifications");
});

test("Realm Notifications are read only for an Operator of the current Realm", async ({ page }) => {
  const reads: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/realms\/[^/]+\/notifications(\?|$)/.test(request.url())) {
      reads.push(request.url());
    }
  });
  const accounts = page.getByRole("heading", { level: 1, name: "Accounts" });

  // An Operator's Household page reads them, for the Realm row's badge.
  await page.goto(`${home}?mock-scenario=household`);
  await expect(accounts).toBeVisible();
  await expect.poll(() => reads.length).toBeGreaterThan(0);

  // Admitted, not an Operator: never.
  reads.length = 0;
  await page.goto(`${home}?mock-scenario=member-only`);
  await expect(accounts).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(reads).toEqual([]);

  // An Operator of another Realm, in one where they aren't: not for this one.
  await page.goto(`${flat}?mock-scenario=multi-realm`);
  await expect(accounts).toBeVisible();
  await realmRow(page).click();
  await expect(page.getByRole("menuitemradio")).toHaveCount(2);
  await page.waitForLoadState("networkidle");
  expect(reads).toEqual([]);
});

// Realm Invitations (realms spec, "Realm settings: Invitations").
const invitations = `${examples}/settings/invitations`;
const realmEmptyText =
  "No open Invitations to the Realm. An Invitation works once and expires 24 hours after it's issued.";
const openInvitations = (page: Page) => page.getByRole("region", { name: "Open Invitations" });
const invitationRows = (page: Page) =>
  page.getByRole("table", { name: "Open Invitations" }).getByRole("row");

test("an Operator issues a Realm Invitation, copies its link and code shown once, and revokes it", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`${invitations}?mock-scenario=household`);

  await expect(page.getByRole("heading", { level: 1, name: "Invitations" })).toBeVisible();
  await expect(openInvitations(page)).toContainText(realmEmptyText);
  await expectAccessible(page);

  await openInvitations(page).getByRole("button", { name: "Invite someone" }).click();
  const dialog = page.getByRole("dialog", { name: "Invite someone to The Examples" });
  await expect(dialog).toContainText(
    "Whoever opens the link is admitted to The Examples, and can then create a Household or be invited to one. Send it only to the person you mean.",
  );
  await expectAccessible(page);

  await dialog.getByRole("button", { name: "Create Invitation" }).click();
  const codeField = dialog.getByRole("textbox", { name: "Code" });
  await expect(codeField).not.toHaveValue("");
  const code = await codeField.inputValue();
  const link = `http://localhost:4173/join?invitation_code=${code}`;
  await expect(dialog.getByRole("textbox", { name: "Invitation link" })).toHaveValue(link);
  await expect(dialog).toContainText("You won't see this code again after you close this dialog.");
  await expectAccessible(page);

  await dialog.getByRole("button", { name: "Copy link" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await dialog.getByRole("button", { name: "Copy code" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);

  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
  await expect(invitationRows(page)).toHaveCount(2);
  await expect(invitationRows(page).nth(1).getByRole("cell").first()).toHaveText("you");
  await expect(page.locator("body")).not.toContainText(code);
  await expectAccessible(page);

  await invitationRows(page)
    .nth(1)
    .getByRole("button", { name: /^Revoke… the Invitation issued by you on / })
    .click();
  const revoke = page.getByRole("alertdialog", { name: "Revoke this Invitation?" });
  await expect(revoke).toContainText("Its link stops working at once.");
  await expectAccessible(page);
  await revoke.getByRole("button", { name: "Revoke" }).click();
  await expect(revoke).toBeHidden();
  await expect(openInvitations(page)).toContainText(realmEmptyText);
});
