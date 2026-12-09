import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// Home in the default mock scenario (src/mocks/db.ts) has seven Notifications,
// newest first: on the pinned clock, Salary's Missing payment (unread;
// src/mocks/scheduled-fixtures.ts dates it relative to today), then the mock User removed Ana (unread), a member with no name left
// (unread), Ana joined (read), Main's import found 1 Suspected duplicate
// (unread), a kind this build doesn't know, BALANCE_CHECK_FAILED (unread), and
// an older Suspected duplicates one (read).
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const main = `${home}/accounts/0190f5f2-7c00-7000-8000-000000000101`;

const bell = (page: Page) => page.getByRole("button", { name: /^Notifications/ });
const panel = (page: Page) => page.getByRole("dialog", { name: "Notifications" });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-05T10:00:00Z"));
});

test("the bell counts unread Notifications, and one opens its Suspected duplicates", async ({
  page,
}) => {
  await page.goto(home);
  await expect(bell(page)).toHaveAccessibleName("Notifications, 5 unread");
  await expect(bell(page)).toHaveText("5");

  await bell(page).click();
  await expect(panel(page).getByRole("listitem")).toHaveText([
    /^Unread: Salary \(\+€3,000\.00\) expected on Nov 20 hasn't arrivedNov 26, 2026/,
    /^Unread: You removed AnaNov 24, 2026/,
    /^Unread: A member left the HouseholdNov 23, 2026/,
    /^Ana joined the HouseholdNov 22, 2026/,
    /^Unread: 1 Suspected duplicate to review in MainNov 21, 2026/,
    /^Unread: BALANCE_CHECK_FAILEDNov 20, 2026/,
    /^2 Suspected duplicates to review in MainOct 15, 2026/,
  ]);
  // An unknown kind is shown as sent, with nowhere to go.
  await expect(panel(page).getByRole("button", { name: /BALANCE_CHECK_FAILED/ })).toHaveCount(0);
  await expectAccessible(page);

  await panel(page)
    .getByRole("button", { name: /^Unread: 1 Suspected duplicate to review in Main/ })
    .click();
  await expect(page).toHaveURL(`${main}/to-review?state=SUSPECTED_DUPLICATE`);
  await expect(panel(page)).toBeHidden();
  await expect(bell(page)).toHaveAccessibleName("Notifications, 4 unread");

  // Read for good.
  await page.reload();
  await expect(bell(page)).toHaveAccessibleName("Notifications, 4 unread");
  await bell(page).click();
  await expect(panel(page).getByRole("listitem").nth(4)).toHaveText(
    /^1 Suspected duplicate to review in Main/,
  );
});

test("a Missing payment Notification highlights its Occurrence and is read from then on", async ({
  page,
}) => {
  await page.goto(home);
  await bell(page).click();
  await panel(page)
    .getByRole("button", { name: /^Unread: Salary \(\+€3,000\.00\) expected on Nov 20/ })
    .click();
  await expect(page).toHaveURL(
    /\/scheduled\?tab=occurrences&occurrence=.+000000000f02.+2026-11-20$/,
  );
  await expect(panel(page)).toBeHidden();
  await expect(
    page
      .getByRole("table", { name: "Overdue", exact: true })
      .getByRole("row")
      .filter({ has: page.getByRole("link", { name: "Salary", exact: true }) }),
  ).toHaveAttribute("aria-current", "true");
  await expect(bell(page)).toHaveAccessibleName("Notifications, 4 unread");
});

test("a member Notification opens Members and is read from then on", async ({ page }) => {
  await page.goto(home);
  await bell(page).click();

  const members = panel(page).getByRole("button", { name: /^Ana joined the Household/ });
  await expect(members).toBeVisible();
  await expect(panel(page).getByRole("button", { name: /You removed Ana/ })).toBeVisible();

  await panel(page)
    .getByRole("button", { name: /^Unread: A member left the Household/ })
    .click();
  await expect(page).toHaveURL(`${home}/members`);
  await expect(page.getByRole("heading", { level: 1, name: "Members" })).toBeVisible();
  await expect(panel(page)).toBeHidden();
  await expect(bell(page)).toHaveAccessibleName("Notifications, 4 unread");

  await bell(page).click();
  await panel(page)
    .getByRole("button", { name: /^Unread: You removed Ana/ })
    .click();
  await expect(bell(page)).toHaveAccessibleName("Notifications, 3 unread");

  // Read for good: no unread mark on either.
  await page.reload();
  await expect(bell(page)).toHaveAccessibleName("Notifications, 3 unread");
  await bell(page).click();
  await expect(panel(page).getByRole("listitem").nth(1)).toHaveText(/^You removed Ana/);
  await expect(panel(page).getByRole("listitem").nth(2)).toHaveText(/^A member left the Household/);

  // A read one still opens Members.
  await page.goto(home);
  await bell(page).click();
  await panel(page)
    .getByRole("button", { name: /^Ana joined the Household/ })
    .click();
  await expect(page).toHaveURL(`${home}/members`);
  await expect(bell(page)).toHaveAccessibleName("Notifications, 3 unread");
});

test("a Statement import with Suspected duplicates shows up on the bell soon after", async ({
  page,
}) => {
  await page.goto(
    `${main}/statement-imports/new?connection_id=0190f5f2-7c00-7000-8000-000000000202`,
  );
  await page.getByLabel("Choose a file").setInputFiles({
    name: "week-47.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      ["Date;Description;Amount;Id", "2026-11-14;Shell Express;-38.50;NL-1114-09"].join("\n"),
    ),
  });
  await page.getByRole("textbox", { name: "Export balance (EUR)" }).fill("1000");
  await page.getByRole("button", { name: "Import" }).click();
  await expect(page.getByText("Statement imported")).toBeVisible();

  // Reread about 3 s after the import, well before the 60 s poll.
  await expect(bell(page)).toHaveAccessibleName("Notifications, 6 unread", { timeout: 8_000 });
});
