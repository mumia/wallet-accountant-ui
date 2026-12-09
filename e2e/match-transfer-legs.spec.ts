import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// Main in the default mock scenario (src/mocks/db.ts) has Café de Jaren
// (−€18.00, Nov 19) Pending in its open month, November 2026. Each test adds
// Wallet, a cash Account counted at €40.00 from 1 October, and makes Café de
// Jaren an In transit leg to it: Accepted Matched to a leg noted by hand,
// which is then reversed. It notes Wallet's other legs through the API, and
// closes Wallet's October when it needs a closed month there.
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const mainId = "0190f5f2-7c00-7000-8000-000000000101";
const main = `${home}/accounts/${mainId}`;
const cafeRow = "0190f5f2-7c00-7000-8000-000000000507";
const cafeLabel = "Nov 19, 2026, Café de Jaren, -€18.00";

const rowOf = (page: Page, text: string) =>
  page
    .locator("tbody tr")
    .filter({ hasText: text })
    .filter({ hasNot: page.getByText(/^Reversal of/) });
const toast = (page: Page, text: string) => page.getByRole("dialog").filter({ hasText: text });

/** Calls the mock API as the page would, returning the JSON answer. */
async function apiCall(page: Page, method: string, path: string, json?: string) {
  return page.evaluate(
    async ({ method, path, json }) => {
      const response = await fetch(`/api${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        ...(json === undefined ? {} : { body: json }),
      });
      return (await response.json()) as { account_id?: string; transaction_id?: string };
    },
    { method, path, json },
  );
}

/** Notes a leg on Wallet naming Main; returns its ID. */
async function noteLeg(
  page: Page,
  wallet: string,
  date: string,
  amount: string,
  description: string,
) {
  const leg = await apiCall(
    page,
    "POST",
    `${home}/accounts/${wallet}/transactions`,
    `{"date":"${date}","amount":{"amount":${amount},"currency":"EUR"},"description":"${description}","counterpart_account_id":"${mainId}"}`,
  );
  return leg.transaction_id ?? "";
}

/** Opens Home, adds Wallet, and leaves Café de Jaren In transit to it; returns Wallet's ID. */
async function start(page: Page) {
  await page.goto(home);
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
  const wallet =
    (
      await apiCall(
        page,
        "POST",
        `${home}/accounts`,
        `{"name":"Wallet","kind":"CASH","currency":"EUR","start_date":"2026-10-01","opening_count":{"amount":40.00,"currency":"EUR"},"opening_count_confirmation":{"amount":40.00,"currency":"EUR"}}`,
      )
    ).account_id ?? "";
  const scaffold = await noteLeg(page, wallet, "2026-11-19", "18", "Scaffold");
  await apiCall(
    page,
    "POST",
    `${home}/imported-transactions/${cafeRow}/accept`,
    `{"transfer_account_id":"${wallet}","match_transaction_id":"${scaffold}"}`,
  );
  await apiCall(page, "POST", `${home}/transactions/${scaffold}/reverse`);
  return wallet;
}

/** Closes Wallet's October, counted on 1 November at `balance`. */
async function closeOctober(page: Page, wallet: string, balance: string) {
  await apiCall(
    page,
    "POST",
    `${home}/accounts/${wallet}/months/2026-10/close`,
    `{"statement_balance":{"amount":${balance},"currency":"EUR"},"counted_on":"2026-11-01"}`,
  );
}

async function openTransactions(page: Page, path: string, name: string, month = "2026-11") {
  await page.goto(`${path}/transactions?booking_month=${month}`);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

/** Opens the row's ⋯ menu, checks what it offers, and opens Match…. */
async function openMatch(page: Page, text: string, counterpart: string, items: string[]) {
  await rowOf(page, text)
    .getByRole("button", { name: /^Actions for/ })
    .click();
  await expect(page.getByRole("menuitem")).toHaveText(items);
  await page.getByRole("menuitem", { name: "Match…" }).click();
  const dialog = page.getByRole("dialog", { name: `Match this leg to ${counterpart}'s` });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-22T10:00:00Z"));
});

test("one candidate: picked, Matched on confirm, and both legs leave In transit", async ({
  page,
}) => {
  const wallet = await start(page);
  await noteLeg(page, wallet, "2026-11-20", "18", "Top-up");
  // Not candidates: the wrong amount, the same sign.
  await noteLeg(page, wallet, "2026-11-19", "20", "Too much");
  await noteLeg(page, wallet, "2026-11-19", "-18", "Wrong way");
  await openTransactions(page, main, "Main");
  const cafe = rowOf(page, "Transfer to Wallet");
  await expect(cafe.getByText("In transit", { exact: true })).toBeVisible();

  const dialog = await openMatch(page, "Transfer to Wallet", "Wallet", ["Match…", "Reverse…"]);
  await expect(dialog).toHaveAccessibleDescription(cafeLabel);
  const radios = dialog.getByRole("radio");
  await expect(radios).toHaveCount(1);
  await expect(dialog.getByRole("radio", { name: "Nov 20, 2026, Top-up, €18.00" })).toBeChecked();
  await expect(
    dialog.getByRole("radiogroup", { name: "Match this leg to Wallet's" }),
  ).toBeVisible();
  await expectAccessible(page);

  const request = page.waitForRequest(
    (sent) => sent.method() === "POST" && sent.url().endsWith(`${home}/matches`),
  );
  await dialog.getByRole("button", { name: "Match" }).click();
  const sent = await request;
  expect(sent.headers()["idempotency-key"]).toBeTruthy();

  await expect(toast(page, "Matched with Wallet's Nov 20, 2026 leg.")).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(cafe.getByText("In transit", { exact: true })).toHaveCount(0);
  await expect(cafe.getByRole("button", { name: /^Actions for/ })).toBeVisible();

  await openTransactions(page, `${home}/accounts/${wallet}`, "Wallet");
  await expect(rowOf(page, "Top-up").getByText("In transit", { exact: true })).toHaveCount(0);
  await expect(rowOf(page, "Too much").getByText("In transit", { exact: true })).toBeVisible();
});

test("several candidates: closest first and picked, a closed month's locked", async ({ page }) => {
  const wallet = await start(page);
  await noteLeg(page, wallet, "2026-10-30", "18", "October top-up");
  await noteLeg(page, wallet, "2026-11-21", "18", "Later top-up");
  await noteLeg(page, wallet, "2026-11-18", "18", "Earlier top-up");
  await closeOctober(page, wallet, "58.00");
  await openTransactions(page, main, "Main");

  const dialog = await openMatch(page, "Transfer to Wallet", "Wallet", ["Match…", "Reverse…"]);
  const radios = dialog.getByRole("radio");
  await expect(radios).toHaveCount(3);
  await expect(radios.nth(0)).toHaveAccessibleName("Nov 18, 2026, Earlier top-up, €18.00");
  await expect(radios.nth(1)).toHaveAccessibleName("Nov 21, 2026, Later top-up, €18.00");
  await expect(radios.nth(2)).toHaveAccessibleName("Oct 30, 2026, October top-up, €18.00, closed");
  await expect(radios.nth(0)).toBeChecked();
  await expectAccessible(page);

  // A leg in a closed month can be Matched too.
  await radios.nth(2).check();
  await dialog.getByRole("button", { name: "Match" }).click();
  await expect(toast(page, "Matched with Wallet's Oct 30, 2026 leg.")).toBeVisible();
});

test("no candidate: says why, and links to Wallet's legs In transit in every month", async ({
  page,
}) => {
  const wallet = await start(page);
  await noteLeg(page, wallet, "2026-11-19", "20", "Too much");
  await noteLeg(page, wallet, "2026-10-15", "25", "October stray");
  await openTransactions(page, main, "Main");

  const dialog = await openMatch(page, "Transfer to Wallet", "Wallet", ["Match…", "Reverse…"]);
  await expect(dialog).toContainText("No leg on Wallet is In transit for €18.00 to or from Main.");
  await expect(dialog.getByRole("radio")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Match" })).toHaveCount(0);
  await expectAccessible(page);

  await dialog.getByRole("link", { name: "See Wallet's legs In transit" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Wallet" })).toBeVisible();
  await expect(page).toHaveURL(/booking_month=all&in_transit=true/);
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(rowOf(page, "October stray")).toBeVisible();
  await expect(rowOf(page, "Too much")).toBeVisible();
});

test("a leg in a closed month offers only Match…, and Matches across the month end", async ({
  page,
}) => {
  const wallet = await start(page);
  await noteLeg(page, wallet, "2026-10-31", "18", "Month-end top-up");
  await closeOctober(page, wallet, "58.00");
  await openTransactions(page, `${home}/accounts/${wallet}`, "Wallet", "2026-10");
  const leg = rowOf(page, "Month-end top-up");
  await expect(leg.getByText("In transit", { exact: true })).toBeVisible();

  const dialog = await openMatch(page, "Month-end top-up", "Main", ["Match…"]);
  await expect(dialog.getByRole("radio", { name: cafeLabel })).toBeChecked();
  await dialog.getByRole("button", { name: "Match" }).click();

  await expect(toast(page, "Matched with Main's Nov 19, 2026 leg.")).toBeVisible();
  await expect(leg.getByText("In transit", { exact: true })).toHaveCount(0);
  // Matched in a closed month: only Unmatch is left to offer.
  await leg.getByRole("button", { name: /^Actions for/ }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Unmatch"]);
});

test("the picked leg taken elsewhere: the dialog stays open to pick another", async ({ page }) => {
  const wallet = await start(page);
  const earlier = await noteLeg(page, wallet, "2026-11-18", "18", "Earlier top-up");
  await noteLeg(page, wallet, "2026-11-21", "18", "Later top-up");
  await openTransactions(page, main, "Main");
  const dialog = await openMatch(page, "Transfer to Wallet", "Wallet", ["Match…", "Reverse…"]);
  await expect(dialog.getByRole("radio", { name: /Earlier top-up/ })).toBeChecked();

  // Reversed in another tab while the member chooses.
  await apiCall(page, "POST", `${home}/transactions/${earlier}/reverse`);
  await dialog.getByRole("button", { name: "Match" }).click();

  await expect(dialog.getByRole("alert")).toHaveText(
    "That leg was just Matched or reversed elsewhere. Pick another.",
  );
  await expect(dialog.getByRole("radio")).toHaveCount(1);
  await expect(dialog.getByRole("radio", { name: /Later top-up/ })).toBeChecked();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Match" }).click();
  await expect(toast(page, "Matched with Wallet's Nov 21, 2026 leg.")).toBeVisible();
});

test("this leg taken elsewhere: the dialog closes with a toast", async ({ page }) => {
  const wallet = await start(page);
  await noteLeg(page, wallet, "2026-11-18", "18", "Earlier top-up");
  const later = await noteLeg(page, wallet, "2026-11-21", "18", "Later top-up");
  await openTransactions(page, main, "Main");
  const cafe = rowOf(page, "Transfer to Wallet");
  const dialog = await openMatch(page, "Transfer to Wallet", "Wallet", ["Match…", "Reverse…"]);
  const cafeId = await page.evaluate(
    async ({ path }) => {
      const response = await fetch(`/api${path}`);
      const { items } = (await response.json()) as {
        items: { transaction_id: string; counterpart_account_id?: string }[];
      };
      return items.find(({ counterpart_account_id }) => counterpart_account_id !== undefined)
        ?.transaction_id;
    },
    { path: `${main}/transactions?booking_month=2026-11` },
  );

  // Another member Matches Café de Jaren to the later leg meanwhile.
  await apiCall(
    page,
    "POST",
    `${home}/matches`,
    JSON.stringify({ transaction_ids: [cafeId, later] }),
  );
  await dialog.getByRole("button", { name: "Match" }).click();

  await expect(toast(page, "This leg was just Matched or reversed elsewhere.")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Match this leg to Wallet's" })).toBeHidden();
  await expect(cafe.getByText("In transit", { exact: true })).toHaveCount(0);
});

test("All months: In transit only lists the legs from every month", async ({ page }) => {
  const wallet = await start(page);
  await noteLeg(page, wallet, "2026-10-30", "18", "October top-up");
  await noteLeg(page, wallet, "2026-11-20", "18", "November top-up");
  await openTransactions(page, `${home}/accounts/${wallet}`, "Wallet", "all");

  // Uncategorised only still needs a month; In transit only has no count here.
  const uncategorised = page.getByRole("button", { name: "Uncategorised only" });
  await expect(uncategorised).toBeDisabled();
  await expect(uncategorised).toHaveAccessibleDescription("Choose a month first");
  const chip = page.getByRole("button", { name: "In transit only", exact: true });
  await expect(chip).toBeEnabled();
  await expect(chip).not.toHaveAccessibleDescription(/./);

  await chip.click();
  await expect(page).toHaveURL(/booking_month=all&in_transit=true/);
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  // Not the reversed scaffold, nor its reversal, nor the Opening count.
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(rowOf(page, "October top-up")).toBeVisible();
  await expect(rowOf(page, "November top-up")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("2 Transactions");
  await expectAccessible(page);

  // Pressing it again shows everything, still across all months.
  await chip.click();
  await expect(page).not.toHaveURL(/in_transit/);
  await expect(page).toHaveURL(/booking_month=all/);
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  await expect(rowOf(page, "Scaffold")).toBeVisible();
});

test("All months: nothing In transit says so", async ({ page }) => {
  const wallet = await start(page);
  await page.goto(`${home}/accounts/${wallet}/transactions?booking_month=all&in_transit=true`);
  await expect(page.getByRole("heading", { level: 1, name: "Wallet" })).toBeVisible();

  await expect(page.getByText("Nothing on Wallet is In transit ✓")).toBeVisible();
  await expectAccessible(page);

  await page.getByRole("button", { name: "Show all Transactions" }).click();
  await expect(page).not.toHaveURL(/in_transit/);
  await expect(page).toHaveURL(/booking_month=all/);
  await expect(rowOf(page, "Scaffold")).toBeVisible();
});

const highlightedRow = (page: Page) => page.locator('tbody tr[aria-current="true"]');

/** Matches Café de Jaren, on Main in November, to Wallet's only candidate. */
async function matchCafe(page: Page) {
  await openTransactions(page, main, "Main");
  const dialog = await openMatch(page, "Transfer to Wallet", "Wallet", ["Match…", "Reverse…"]);
  await dialog.getByRole("button", { name: "Match" }).click();
  await expect(dialog).toBeHidden();
}

test("the Matched badge opens the other leg, highlighted in its own month, both ways", async ({
  page,
}) => {
  const wallet = await start(page);
  await noteLeg(page, wallet, "2026-10-30", "18", "October top-up");
  await matchCafe(page);

  const cafe = rowOf(page, "Transfer to Wallet");
  await expect(cafe.getByText("In transit", { exact: true })).toHaveCount(0);
  const badge = cafe.getByRole("link", { name: "Matched: open the other leg on Wallet" });
  await expect(badge).toHaveText("Matched");
  await expectAccessible(page);

  // Across the month end: Wallet's leg is in October.
  await badge.click();
  await expect(page.getByRole("heading", { level: 1, name: "Wallet" })).toBeVisible();
  await expect(page).toHaveURL(/booking_month=2026-10/);
  await expect(page).toHaveURL(/transaction_id=/);
  await expect(highlightedRow(page)).toContainText("October top-up");
  await expect(highlightedRow(page)).toBeFocused();
  await expectAccessible(page);

  await highlightedRow(page)
    .getByRole("link", { name: "Matched: open the other leg on Main" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Main" })).toBeVisible();
  await expect(page).toHaveURL(/booking_month=2026-11/);
  await expect(highlightedRow(page)).toContainText("Café de Jaren");
});

test("a Match removed meanwhile: the badge says so, and the leg is In transit again", async ({
  page,
}) => {
  const wallet = await start(page);
  const topUp = await noteLeg(page, wallet, "2026-11-20", "18", "Top-up");
  await openTransactions(page, main, "Main");
  // In transit: no badge yet.
  await expect(
    rowOf(page, "Transfer to Wallet").getByRole("link", { name: /^Matched/ }),
  ).toHaveCount(0);
  await matchCafe(page);
  const cafe = rowOf(page, "Transfer to Wallet");
  const badge = cafe.getByRole("link", { name: "Matched: open the other leg on Wallet" });
  await expect(badge).toBeVisible();

  // Wallet's leg is reversed elsewhere, which removes the Match.
  await apiCall(page, "POST", `${home}/transactions/${topUp}/reverse`);
  await badge.click();

  await expect(toast(page, "This Match was just removed.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Main" })).toBeVisible();
  await expect(cafe.getByText("In transit", { exact: true })).toBeVisible();
  await expect(badge).toHaveCount(0);

  // Reversed legs, and their reversals, have no badge.
  await openTransactions(page, `${home}/accounts/${wallet}`, "Wallet");
  await expect(rowOf(page, "Top-up")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Matched/ })).toHaveCount(0);
});
