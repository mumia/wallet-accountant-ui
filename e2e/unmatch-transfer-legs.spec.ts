import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// Main in the default mock scenario (src/mocks/db.ts) has Café de Jaren
// (−€18.00, Nov 19) Pending in its open month, November 2026. Each test adds
// Wallet, a cash Account counted at €40.00 from 1 October, and Accepts Café de
// Jaren as a Transfer to it: Matched to a leg noted by hand (a Match that can
// be removed), or with its cash leg recorded by the Accept (one that can't).
// It notes Wallet's other legs through the API, and closes Wallet's October
// when it needs a closed month there.
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const mainId = "0190f5f2-7c00-7000-8000-000000000101";
const main = `${home}/accounts/${mainId}`;
const cafeRow = "0190f5f2-7c00-7000-8000-000000000507";

const rowOf = (page: Page, text: string) =>
  page
    .locator("tbody tr")
    .filter({ hasText: text })
    .filter({ hasNot: page.getByText(/^Reversal of/) });
const toast = (page: Page, text: string) => page.getByRole("dialog").filter({ hasText: text });
const unmatchDialog = (page: Page) => page.getByRole("dialog", { name: "Unmatch these legs?" });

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

/** Adds a cash Account counted at €40.00 from 1 October; returns its ID. */
async function addCash(page: Page, name: string) {
  const account = await apiCall(
    page,
    "POST",
    `${home}/accounts`,
    `{"name":"${name}","kind":"CASH","currency":"EUR","start_date":"2026-10-01","opening_count":{"amount":40.00,"currency":"EUR"},"opening_count_confirmation":{"amount":40.00,"currency":"EUR"}}`,
  );
  return account.account_id ?? "";
}

/** Notes a leg on `cash` naming `counterpart` (Main unless said); returns its ID. */
async function noteLeg(
  page: Page,
  cash: string,
  date: string,
  amount: string,
  description: string,
  counterpart = mainId,
) {
  const leg = await apiCall(
    page,
    "POST",
    `${home}/accounts/${cash}/transactions`,
    `{"date":"${date}","amount":{"amount":${amount},"currency":"EUR"},"description":"${description}","counterpart_account_id":"${counterpart}"}`,
  );
  return leg.transaction_id ?? "";
}

/** Opens Home and adds Wallet; returns its ID. */
async function start(page: Page) {
  await page.goto(home);
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
  return addCash(page, "Wallet");
}

/** Accepts Café de Jaren as a Transfer to Wallet, Matched to `leg` or with its cash leg recorded. */
async function acceptCafe(page: Page, wallet: string, leg?: string) {
  await apiCall(
    page,
    "POST",
    `${home}/imported-transactions/${cafeRow}/accept`,
    leg === undefined
      ? `{"transfer_account_id":"${wallet}"}`
      : `{"transfer_account_id":"${wallet}","match_transaction_id":"${leg}"}`,
  );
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

/** Opens the row's ⋯ menu and checks what it offers. */
async function openMenu(page: Page, text: string, items: (string | RegExp)[]) {
  await rowOf(page, text)
    .getByRole("button", { name: /^Actions for/ })
    .click();
  await expect(page.getByRole("menuitem")).toHaveText(items);
}

/** Opens the row's ⋯ menu, checks what it offers, and opens Unmatch's dialog. */
async function openUnmatch(page: Page, text: string, items: string[]) {
  await openMenu(page, text, items);
  await page.getByRole("menuitem", { name: "Unmatch" }).click();
  const dialog = unmatchDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Checks the row's Unmatch is turned off, saying why, and closes the menu. */
async function expectTurnedOff(page: Page, text: string, items: (string | RegExp)[], why: string) {
  await openMenu(page, text, items);
  const unmatch = page.getByRole("menuitem", { name: "Unmatch" });
  await expect(unmatch).toHaveAttribute("aria-disabled", "true");
  await expect(unmatch).toHaveAccessibleDescription(why);
  await expectAccessible(page);
  await unmatch.click({ force: true });
  await expect(unmatchDialog(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-22T10:00:00Z"));
});

test("Unmatch on confirm: both legs In transit again, on both Accounts", async ({ page }) => {
  const wallet = await start(page);
  const topUp = await noteLeg(page, wallet, "2026-11-19", "18", "Top-up");
  await acceptCafe(page, wallet, topUp);
  await openTransactions(page, main, "Main");
  const cafe = rowOf(page, "Transfer to Wallet");
  await expect(cafe.getByRole("link", { name: /^Matched/ })).toBeVisible();

  const dialog = await openUnmatch(page, "Transfer to Wallet", ["Unmatch", "Reverse…"]);
  await expect(dialog).toHaveAccessibleDescription(
    "Both go back to In transit. Nothing is reversed, and no balance changes.",
  );
  await expectAccessible(page);

  // Cancel changes nothing.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(cafe.getByRole("link", { name: /^Matched/ })).toBeVisible();

  await openUnmatch(page, "Transfer to Wallet", ["Unmatch", "Reverse…"]);
  const request = page.waitForRequest(
    (sent) => sent.method() === "DELETE" && sent.url().includes(`${home}/matches/`),
  );
  await dialog.getByRole("button", { name: "Unmatch" }).click();
  const sent = await request;
  expect(sent.headers()["idempotency-key"]).toBeTruthy();

  await expect(toast(page, "Unmatched. Both legs are In transit again.")).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(cafe.getByText("In transit", { exact: true })).toBeVisible();
  await expect(cafe.getByRole("link", { name: /^Matched/ })).toHaveCount(0);
  // Nothing is reversed.
  await expect(page.getByText(/^Reversal of/)).toHaveCount(0);

  await openTransactions(page, `${home}/accounts/${wallet}`, "Wallet");
  const leg = rowOf(page, "Top-up");
  await expect(leg.getByText("In transit", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Reversal of/)).toHaveCount(0);
});

test("in a closed month: Unmatch is offered without Reverse…, and works", async ({ page }) => {
  const wallet = await start(page);
  const topUp = await noteLeg(page, wallet, "2026-10-30", "18", "October top-up");
  await acceptCafe(page, wallet, topUp);
  await closeOctober(page, wallet, "58.00");
  await openTransactions(page, `${home}/accounts/${wallet}`, "Wallet", "2026-10");
  const leg = rowOf(page, "October top-up");
  await expect(leg.getByRole("link", { name: /^Matched/ })).toBeVisible();

  const dialog = await openUnmatch(page, "October top-up", ["Unmatch"]);
  await dialog.getByRole("button", { name: "Unmatch" }).click();

  await expect(toast(page, "Unmatched. Both legs are In transit again.")).toBeVisible();
  await expect(leg.getByText("In transit", { exact: true })).toBeVisible();
  await openTransactions(page, main, "Main");
  await expect(
    rowOf(page, "Transfer to Wallet").getByText("In transit", { exact: true }),
  ).toBeVisible();
});

test("a wrong pairing fixed: Unmatch, then Match to the right leg", async ({ page }) => {
  const wallet = await start(page);
  await noteLeg(page, wallet, "2026-11-19", "18", "Right top-up");
  const wrong = await noteLeg(page, wallet, "2026-11-21", "18", "Wrong top-up");
  await acceptCafe(page, wallet, wrong);
  await openTransactions(page, main, "Main");

  const dialog = await openUnmatch(page, "Transfer to Wallet", ["Unmatch", "Reverse…"]);
  await dialog.getByRole("button", { name: "Unmatch" }).click();
  await expect(toast(page, "Unmatched. Both legs are In transit again.")).toBeVisible();

  await openMenu(page, "Transfer to Wallet", ["Match…", "Reverse…"]);
  await page.getByRole("menuitem", { name: "Match…" }).click();
  const match = page.getByRole("dialog", { name: "Match this leg to Wallet's" });
  await expect(match.getByRole("radio")).toHaveCount(2);
  await match.getByRole("radio", { name: "Nov 19, 2026, Right top-up, €18.00" }).check();
  await match.getByRole("button", { name: "Match" }).click();
  await expect(toast(page, "Matched with Wallet's Nov 19, 2026 leg.")).toBeVisible();

  await openTransactions(page, `${home}/accounts/${wallet}`, "Wallet");
  await expect(rowOf(page, "Right top-up").getByRole("link", { name: /^Matched/ })).toBeVisible();
  await expect(rowOf(page, "Wrong top-up").getByText("In transit", { exact: true })).toBeVisible();
});

test("turned off for a cash leg the Accept recorded, and for its bank leg", async ({ page }) => {
  const wallet = await start(page);
  await acceptCafe(page, wallet);

  await openTransactions(page, main, "Main");
  await expectTurnedOff(
    page,
    "Transfer to Wallet",
    [/^Unmatch/, "Reverse…"],
    "Reversing either leg reverses the other. Reverse one instead.",
  );

  // Wallet's open month is October: November can't be reversed yet.
  await openTransactions(page, `${home}/accounts/${wallet}`, "Wallet");
  await expectTurnedOff(
    page,
    "Café de Jaren",
    [/^Unmatch/],
    "This cash leg was recorded with its bank row. Reverse that row instead.",
  );
});

test("turned off for cash ↔ cash, saying a closed month must be reopened first", async ({
  page,
}) => {
  const wallet = await start(page);
  const jar = await addCash(page, "Jar");
  await noteLeg(page, wallet, "2026-11-10", "-5", "To the jar", jar);
  await noteLeg(page, wallet, "2026-10-30", "-10", "October to the jar", jar);
  await closeOctober(page, wallet, "30.00");

  await openTransactions(page, `${home}/accounts/${wallet}`, "Wallet");
  await expectTurnedOff(
    page,
    "To the jar",
    [/^Unmatch/, "Reverse…"],
    "Cash legs are recorded together. Reverse one instead.",
  );

  await openTransactions(page, `${home}/accounts/${wallet}`, "Wallet", "2026-10");
  await expectTurnedOff(
    page,
    "October to the jar",
    [/^Unmatch/],
    "Cash legs are recorded together. Reverse one instead. October 2026 is closed: reopen it first.",
  );
});

test("an old row offers Unmatch on a Match that can't be removed: 409 says why", async ({
  page,
}) => {
  const wallet = await start(page);
  await acceptCafe(page, wallet);
  // Rows listed without match_inseparable, as before backend v0.17.0.
  await openTransactions(page, main, "Main", "2026-11&mock-old-rows");

  const dialog = await openUnmatch(page, "Transfer to Wallet", ["Unmatch", "Reverse…"]);
  await dialog.getByRole("button", { name: "Unmatch" }).click();

  await expect(
    dialog.getByRole("alert").filter({
      hasText: "Reversing either leg reverses the other. Reverse one instead.",
    }),
  ).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Unmatch" })).toHaveCount(0);
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    rowOf(page, "Transfer to Wallet").getByRole("link", { name: /^Matched/ }),
  ).toBeVisible();
});

test("a Match removed meanwhile: 404 says so, and the leg is In transit", async ({ page }) => {
  const wallet = await start(page);
  const topUp = await noteLeg(page, wallet, "2026-11-19", "18", "Top-up");
  await acceptCafe(page, wallet, topUp);
  await openTransactions(page, main, "Main");

  const dialog = await openUnmatch(page, "Transfer to Wallet", ["Unmatch", "Reverse…"]);
  // Wallet's leg is reversed elsewhere, which removes the Match.
  await apiCall(page, "POST", `${home}/transactions/${topUp}/reverse`);
  await dialog.getByRole("button", { name: "Unmatch" }).click();

  await expect(toast(page, "This Match was already removed.")).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(
    rowOf(page, "Transfer to Wallet").getByText("In transit", { exact: true }),
  ).toBeVisible();
});
