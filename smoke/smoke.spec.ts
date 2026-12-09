import { expect, test, type Browser, type Page } from "@playwright/test";

// The real-stack smoke test (`make local-smoke`, smoke/smoke.sh): this UI's
// image on a fresh local cluster, with wallet-accountant and Zitadel. Everything
// goes through the UI, nothing is seeded through the API. First the Realm
// (v0.18.0, ADR-0030): sign in, redeem the bootstrap Invitation code of the
// Realm `make local-bootstrap` created, naming it, and land in Realm settings;
// issue a Realm Invitation, which a second User, in a browser context of their
// own, redeems; make them an Operator, remove them as one, and revoke their
// Admission, which sends them to /register. Then create a Household and a bank
// Account, give it a Connection with a CSV mapping, import a statement, Accept
// its rows, and close the month. Then the second User, Unregistered since the revoke, joins the
// Household through an Invitation link. Then cash and an ATM Transfer: a
// cash Account whose Opening count is corrected, a cash purchase, an ATM
// withdrawal noted In transit, the bank's row Accepted as that Transfer (in
// last month, which is reopened for it), a cash month closed by a count after
// Record the difference…, and the bank leg reversed. Last, a card: a credit
// card Account whose statement carries the bank's names (a purchase whose
// Other party is the merchant, Accepted with a Category), then a repayment:
// the bank's repayment row Accepted together with the card's Payment row, the
// card leg reversed, and Payment Accepted again against the bank's leg left
// In transit. Then Match and Unmatch: a bank → card Transfer Accepted alone on
// each side across a month end, Matched once the bank's month is closed,
// Unmatched, and Matched again; last, an ATM row Accepted as a Transfer that
// records Wallet's leg, a Match Unmatch is turned off for.
//
// Every date is relative to last month, so it passes on any day of the month.
// The browser and this file both work in UTC (playwright.config.ts).

function env(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set; run the smoke test with make local-smoke`);
  }
  return value;
}

const base = env("WA_UI_BASE_URL");
const firstUser = { login: env("WA_UI_USER"), password: env("WA_UI_PASSWORD") };
const secondUser = { login: env("WA_UI_SECOND_USER"), password: env("WA_UI_SECOND_PASSWORD") };
type ZitadelUser = typeof firstUser;
const bootstrapCode = env("WA_BOOTSTRAP_CODE");
/** The Realm `make local-bootstrap` created, whose code bootstrapCode is. */
const realmId = env("WA_REALM_ID");
const realmPath = `/realms/${realmId}`;

const now = new Date();
const dayOfLastMonth = (day: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, day));
const lastMonth = dayOfLastMonth(1);
const thisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
const lastDayOfLastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));

const formatter = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
  return (date: Date) => format.format(date);
};
/** As the date input takes it: 10/01/2026. */
const usDate = formatter({ year: "numeric", month: "2-digit", day: "2-digit" });
/** As rows show it: Oct 2, 2026. */
const mediumDate = formatter({ dateStyle: "medium" });
/** October 1, 2026. */
const longDate = formatter({ dateStyle: "long" });
/** October 2026. */
const monthName = formatter({ month: "long", year: "numeric" });
const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const euros = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "EUR" }).format(cents / 100);

const realm = "Smoke realm";
const household = "Smoke home";
const firstName = "Smoke tester";
const secondName = "Smoke joiner";
const account = "Smoke current account";
const connection = "Bank export";
const rows = [
  { day: 2, description: "Salary payment", cents: 250_000, category: "Salary" },
  { day: 10, description: "Supermarket", cents: -2_340, category: "Groceries" },
  { day: 20, description: "Coffee", cents: -350, category: "Groceries" },
].map((row) => ({ ...row, date: dayOfLastMonth(row.day) }));
const rowsTotal = rows.reduce((total, row) => total + row.cents, 0);
const exportBalance = 300_000;
const openingBalance = exportBalance - rowsTotal;

/**
 * The bank's export: commas, ISO dates and decimal points, with no quoting
 * (the mock reads no quotes, the backend does). Every row is in last month.
 */
const statementFile = {
  name: "statement.csv",
  mimeType: "text/csv",
  buffer: Buffer.from(
    [
      "Date,Description,Amount,Reference",
      ...rows.map(
        (row, i) =>
          `${isoDate(row.date)},${row.description},${(row.cents / 100).toFixed(2)},SMOKE-${String(i + 1)}`,
      ),
    ].join("\n") + "\n",
  ),
};

/** "Oct 10, 2026, Supermarket, -€23.40", as the To review list names a row. */
const rowLabel = (row: { date: Date; description: string; cents: number }) =>
  [mediumDate(row.date), row.description, euros(row.cents)].join(", ");

// Cash: Wallet starts on the 1st of last month, so that month has ended and
// can close by a count. The ATM withdrawal is in last month on both sides.
const wallet = "Wallet";
const openingCount = 5_000;
const correctedCount = 6_000;
const purchase = { date: dayOfLastMonth(5), description: "Market stall", cents: -1_250 };
const atm = { date: dayOfLastMonth(25), cents: 10_000 };
const atmLeg = "Cash from the ATM";
const atmRow = { date: atm.date, description: "ATM Smoke Street", cents: -atm.cents };
const walletBooks = correctedCount + purchase.cents + atm.cents;
const cashCount = walletBooks - 750;
const exportBalanceWithAtm = exportBalance + atmRow.cents;

/** The bank's next export: only the ATM row, in last month. */
const atmStatementFile = {
  name: "statement-atm.csv",
  mimeType: "text/csv",
  buffer: Buffer.from(
    [
      "Date,Description,Amount,Reference",
      `${isoDate(atmRow.date)},${atmRow.description},${(atmRow.cents / 100).toFixed(2)},SMOKE-4`,
    ].join("\n") + "\n",
  ),
};

// A card, in last month. Its export carries the bank's names: a purchase
// whose Other party is the merchant, and a repayment: the bank pays the card,
// and each statement has its side. The bank's last month is open again by then.
const card = "Smoke card";
const cardConnection = "Card export";
const cardPurchase = {
  date: dayOfLastMonth(15),
  description: "Card purchase",
  cents: -1_050,
  payee: "SUMUP *CAFE LUA",
  merchant: "Cafe Lua",
  category: "Groceries",
};
const repaymentRow = { date: dayOfLastMonth(27), description: "Card repayment", cents: -20_000 };
const paymentRow = { date: dayOfLastMonth(28), description: "Payment", cents: 20_000 };
const cardExportBalance = 10_000;
const exportBalanceWithRepayment = exportBalanceWithAtm + repaymentRow.cents;

/** A one-row export in the bank's layout. */
const oneRowFile = (
  name: string,
  row: { date: Date; description: string; cents: number },
  reference: string,
) => ({
  name,
  mimeType: "text/csv",
  buffer: Buffer.from(
    [
      "Date,Description,Amount,Reference",
      `${isoDate(row.date)},${row.description},${(row.cents / 100).toFixed(2)},${reference}`,
    ].join("\n") + "\n",
  ),
});
const repaymentStatementFile = oneRowFile("statement-repayment.csv", repaymentRow, "SMOKE-5");

/** The card's export: the bank's layout, then Payer, Payee and Merchant, any of them empty. */
const cardStatementFile = {
  name: "card-statement.csv",
  mimeType: "text/csv",
  buffer: Buffer.from(
    [
      "Date,Description,Amount,Reference,Payer,Payee,Merchant",
      `${isoDate(cardPurchase.date)},${cardPurchase.description},${(cardPurchase.cents / 100).toFixed(2)},CARD-1,,${cardPurchase.payee},${cardPurchase.merchant}`,
      `${isoDate(paymentRow.date)},${paymentRow.description},${(paymentRow.cents / 100).toFixed(2)},CARD-2,,,`,
    ].join("\n") + "\n",
  ),
};

// Match and Unmatch: €500 leaves the bank on the last day of last month and
// reaches the card on the 1st of this one, each side Accepted alone.
const topUpRow = { date: lastDayOfLastMonth, description: "Card top-up", cents: -50_000 };
const topUpCardRow = { date: thisMonth, description: "Top-up received", cents: 50_000 };
const bankLastMonthClose = exportBalanceWithRepayment + topUpRow.cents;
const topUpStatementFile = oneRowFile("statement-top-up.csv", topUpRow, "SMOKE-6");
const cardTopUpStatementFile = {
  name: "card-statement-top-up.csv",
  mimeType: "text/csv",
  buffer: Buffer.from(
    [
      "Date,Description,Amount,Reference,Payer,Payee,Merchant",
      `${isoDate(topUpCardRow.date)},${topUpCardRow.description},${(topUpCardRow.cents / 100).toFixed(2)},CARD-3,,,`,
    ].join("\n") + "\n",
  ),
};
// An ATM withdrawal this month, with nothing noted in Wallet: its Accept
// records Wallet's leg, and the two can't be Unmatched.
const secondAtmRow = { date: thisMonth, description: "ATM Smoke Square", cents: -4_000 };
const secondAtmStatementFile = oneRowFile("statement-atm-2.csv", secondAtmRow, "SMOKE-7");

// The sidebar repeats some of what the page says, such as an Account's state.
const main = (page: Page) => page.getByRole("main");
const select = (page: Page, name: string) => page.getByRole("combobox", { name, exact: true });
const stat = (page: Page, term: string) =>
  page
    .getByRole("term")
    .filter({ hasText: new RegExp(`^${term}$`) })
    .locator("xpath=following-sibling::dd[1]");

/** Zitadel's v1 login: login name, then password; its optional prompts are skipped. */
async function signInAtZitadel(page: Page, user: ZitadelUser) {
  const config = (await (await page.request.get(`${base}/config.json`)).json()) as {
    oidc: { issuer: string };
  };
  const issuer = new URL(config.oidc.issuer);
  await page.waitForURL((url) => url.host === issuer.host);
  await page.locator("#loginName").fill(user.login);
  await page.locator("#submit-button").click();
  await page.locator("#password").fill(user.password);
  await page.locator("#submit-button").click();
  const skip = page.getByRole("button", { name: "Skip" });
  const left = page.waitForURL((url) => url.host !== issuer.host);
  await Promise.race([left, skip.waitFor()]);
  if (new URL(page.url()).host === issuer.host) {
    await skip.click();
  }
  await left;
}

async function pickColumn(page: Page, number: number, field: string) {
  await page
    .getByRole("button", { name: new RegExp(`^What column ${String(number)} holds`) })
    .click();
  await page.getByRole("menuitemradio", { name: field, exact: true }).click();
  await expect(page.getByRole("menu")).toBeHidden();
}

async function createCategory(page: Page, kind: "Expense" | "Income", name: string) {
  await page
    .getByRole("region", { name: kind })
    .getByRole("button", { name: "New Category" })
    .click();
  const dialog = page.getByRole("dialog", { name: `New ${kind} Category` });
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByRole("button", { name: "Create Category" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("region", { name: kind })).toContainText(name);
}

const accountNav = (page: Page, tab: string) =>
  page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: tab }).click();

/** The Account page's path, /realms/…/households/…/accounts/…, from the page's URL. */
const accountPath = (page: Page) =>
  /^\/realms\/[0-9a-f-]{36}\/households\/[0-9a-f-]{36}\/accounts\/[0-9a-f-]{36}/.exec(
    new URL(page.url()).pathname,
  )?.[0] ?? "";

/** A Transactions row, but not a reversal's. */
const transactionRow = (page: Page, text: string) =>
  page
    .locator("tbody tr")
    .filter({ hasText: text })
    .filter({ hasNot: page.getByText(/^Reversal of/) });

/** The Account's Transactions in the month of `month`. */
async function monthTransactions(page: Page, path: string, name: string, month: Date) {
  await page.goto(`${base}${path}/transactions?booking_month=${isoDate(month).slice(0, 7)}`);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

/** The Account's Transactions in last month. */
const lastMonthTransactions = (page: Page, path: string, name: string) =>
  monthTransactions(page, path, name, lastMonth);

/** Imports a statement after the first, from the Account's page, and checks its balance. */
async function importStatement(
  page: Page,
  path: string,
  file: { name: string; mimeType: string; buffer: Buffer },
  balance: number,
) {
  await page.goto(`${base}${path}`);
  await page.getByRole("link", { name: "Import statement", exact: true }).click();
  await page.getByLabel("Choose a file", { exact: true }).setInputFiles(file);
  await page
    .getByRole("textbox", { name: "Export balance (EUR)", exact: true })
    .fill((balance / 100).toFixed(2));
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("heading", { level: 3, name: "Statement imported" })).toBeVisible();
  await expect(main(page).getByText("Balance check: Passed")).toBeVisible();
  await expect(stat(page, "Imported")).toHaveText("1");
}

/** Closes last month, the open one, with its Statement balance. */
async function closeLastMonth(page: Page, path: string, balance: number) {
  const closing = monthName(lastMonth);
  await page.goto(`${base}${path}`);
  await openLastMonth(page);
  await expect(main(page).getByText(`Nothing stops ${closing} closing.`)).toBeVisible();
  await page
    .getByRole("textbox", { name: "Statement balance (EUR)" })
    .fill((balance / 100).toFixed(2));
  await page.getByRole("button", { name: `Close ${closing}` }).click();
  await expect(page.getByText(`${closing} closed. ${monthName(thisMonth)} is open.`)).toBeVisible();
}

/** Picks a Transfer in the row's Category picker and Accepts it. */
async function acceptAsTransfer(
  page: Page,
  row: { date: Date; description: string; cents: number },
  search: string,
  transfer: string,
) {
  const label = rowLabel(row);
  const picker = page.getByRole("combobox", { name: `Category for ${label}` });
  await picker.fill(search);
  await page.getByRole("option", { name: transfer }).click();
  await expect(picker).toHaveValue(transfer);
  await page.getByRole("button", { name: `Accept ${label}` }).click();
}

/**
 * The answer to the next Accept. To review hides an Accepted row before its
 * request is answered: a navigation straight after would cancel it.
 */
async function accepted(page: Page, accept: () => Promise<void>) {
  const answer = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      /\/imported-transactions\/[0-9a-f-]{36}\/accept$/.test(new URL(response.url()).pathname),
  );
  await accept();
  expect((await answer).ok()).toBe(true);
}

/** The row's ⋯ menu, opened. */
const openActions = (page: Page, text: string) =>
  transactionRow(page, text)
    .getByRole("button", { name: /^Actions for/ })
    .click();

/** Checks the row's Unmatch is turned off, saying why, and closes the menu. */
async function expectUnmatchTurnedOff(page: Page, text: string, why: string) {
  await openActions(page, text);
  const unmatch = page.getByRole("menuitem", { name: "Unmatch" });
  await expect(unmatch).toHaveAttribute("aria-disabled", "true");
  await expect(unmatch).toHaveAccessibleDescription(why);
  await page.keyboard.press("Escape");
  await expect(unmatch).toHaveCount(0);
}

const matchedBadge = (page: Page, text: string, other: string) =>
  transactionRow(page, text).getByRole("link", {
    name: `Matched: open the other leg on ${other}`,
  });
const inTransit = (page: Page, text: string) =>
  transactionRow(page, text).getByText("In transit", { exact: true });

/** Opens last month from the Account's Months tab. */
async function openLastMonth(page: Page) {
  const month = monthName(lastMonth);
  await accountNav(page, "Months");
  await page.getByRole("link", { name: month, exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: month, exact: true })).toBeVisible();
}

/** Reopens last month, the latest closed one, from its page. */
async function reopenLastMonth(page: Page) {
  const month = monthName(lastMonth);
  await openLastMonth(page);
  await page.getByRole("button", { name: `Reopen ${month}` }).click();
  await page
    .getByRole("dialog", { name: `Reopen ${month}?` })
    .getByRole("button", { name: "Reopen" })
    .click();
  await expect(page.getByText(`${month} is open again.`)).toBeVisible();
}

const recordSheet = (page: Page) => page.getByRole("dialog", { name: "Record a Transaction" });

async function pickOtherSide(page: Page, search: string, option: string) {
  await recordSheet(page).getByRole("combobox", { name: "Other side" }).fill(search);
  await page.getByRole("option", { name: option, exact: true }).click();
}

/** An Account's balance in cents, as the Household's Accounts list shows it. */
async function balanceOf(page: Page, householdPath: string, name: string) {
  await page.goto(`${base}${householdPath}`);
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name, exact: true }) });
  const text = (await row.getByRole("cell").last().textContent()) ?? "";
  const cents = Math.round(Number(text.replace(/[^0-9.-]/g, "")) * 100);
  expect(Number.isNaN(cents), `${name}'s balance reads "${text}"`).toBe(false);
  return cents;
}

/** The second User's own browser: no cookies or storage of the first's. */
const newContext = (browser: Browser) => browser.newContext({ locale: "en-US", timezoneId: "UTC" });

const openMembers = (page: Page) =>
  page
    .getByRole("navigation", { name: "Household" })
    .getByRole("link", { name: "Members" })
    .click();

/** The Members table's name cells, oldest member first. */
const memberNames = (page: Page) =>
  page.getByRole("table", { name: "Members" }).getByRole("row").locator("td:first-child");

/** A section of Realm settings, from its nav. */
const realmSettingsNav = (page: Page, section: string) =>
  page
    .getByRole("navigation", { name: "Realm settings" })
    .getByRole("link", { name: section, exact: true })
    .click();

const admissionsTable = (page: Page) => page.getByRole("table", { name: "Admissions" });
const admissionRow = (page: Page, name: string) =>
  admissionsTable(page).getByRole("row").filter({ hasText: name });
/** A row's action button, named "{action}: {member}". */
const admissionAction = (page: Page, action: string, member: string) =>
  page.getByRole("button", { name: `${action}: ${member}`, exact: true });
const operatorBadge = (page: Page, name: string) =>
  admissionRow(page, name).getByText("Operator", { exact: true });

test("a new User founds a Realm and admits, promotes, demotes and revokes a second; imports a statement and closes last month; the second joins the Household; cash and an ATM Transfer; a card's names and repayment; Match and Unmatch", async ({
  page,
  browser,
}) => {
  await test.step("sign in, redeem the bootstrap code naming the Realm, and land in Realm settings", async () => {
    await page.goto(`${base}/`);
    await signInAtZitadel(page, firstUser);

    await expect(page).toHaveURL(`${base}/register`);
    await page.getByRole("textbox", { name: "Invitation code" }).fill(bootstrapCode);
    await page.getByRole("textbox", { name: "Display name" }).fill(firstName);
    await page.getByRole("button", { name: "Redeem" }).click();

    // The backend's 422 realm-name-required asks for the Realm's name, keeping the code.
    const realmName = page.getByRole("textbox", { name: "Name your Realm" });
    await expect(realmName).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Invitation code" })).toHaveValue(bootstrapCode);
    await realmName.fill(realm);
    await page.getByRole("button", { name: "Redeem" }).click();

    // The Realm's first Operator, with no Household yet.
    await expect(page).toHaveURL(`${base}${realmPath}/settings/general`);
    await expect(page.getByRole("heading", { level: 1, name: "General" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Realm name" })).toHaveValue(realm);
    await expect(page.getByRole("link", { name: /^Back to/ })).toHaveCount(0);
  });

  let realmInvitationLink = "";
  await test.step("issue a Realm Invitation, and read the link once", async () => {
    await realmSettingsNav(page, "Invitations");
    await expect(page.getByRole("heading", { level: 1, name: "Invitations" })).toBeVisible();
    await page
      .getByRole("region", { name: "Open Invitations" })
      .getByRole("button", { name: "Invite someone" })
      .click();
    const dialog = page.getByRole("dialog", { name: `Invite someone to ${realm}` });
    await dialog.getByRole("button", { name: "Create Invitation" }).click();
    const link = dialog.getByRole("textbox", { name: "Invitation link" });
    await expect(link).not.toHaveValue("");
    realmInvitationLink = await link.inputValue();
    expect(realmInvitationLink.startsWith(`${base}/join?invitation_code=`)).toBe(true);
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(dialog).toBeHidden();
    const invitations = page.getByRole("table", { name: "Open Invitations" }).getByRole("row");
    await expect(invitations).toHaveCount(2);
    await expect(invitations.nth(1).getByRole("cell").first()).toHaveText("you");
  });

  const realmJoiner = await newContext(browser);
  try {
    const joiner = await realmJoiner.newPage();
    const admissions = `${base}${realmPath}/settings/admissions`;

    await test.step("a second User opens the Realm Invitation link, Redeems on /register and lands in the Realm", async () => {
      await joiner.goto(realmInvitationLink);
      await signInAtZitadel(joiner, secondUser);

      // Never a User: /join forwards to /register with the code.
      const code = new URL(realmInvitationLink).searchParams.get("invitation_code") ?? "";
      await expect(joiner).toHaveURL(`${base}/register?invitation_code=${code}`);
      await joiner.getByRole("textbox", { name: "Display name" }).fill(secondName);
      await joiner.getByRole("button", { name: "Redeem" }).click();

      // Admitted to the Realm only: offered to create a Household there.
      await expect(joiner).toHaveURL(`${base}${realmPath}`);
      await expect(
        joiner.getByRole("heading", { level: 1, name: "No Households yet" }),
      ).toBeVisible();
      await expect(joiner.getByText(realm, { exact: true }).first()).toBeVisible();
      await expect(joiner.getByRole("link", { name: "Realm settings" })).toHaveCount(0);
    });

    await test.step("the Operator sees both Admissions, and makes the second User an Operator", async () => {
      await page.goto(admissions);
      await expect(page.getByRole("heading", { level: 1, name: "Admissions" })).toBeVisible();
      const rows = admissionsTable(page).getByRole("row");
      await expect(rows).toHaveCount(3);
      await expect(rows.nth(1)).toContainText(`${firstName} (you)`);
      await expect(rows.nth(2)).toContainText(secondName);
      await expect(operatorBadge(page, firstName)).toBeVisible();
      await expect(operatorBadge(page, secondName)).toHaveCount(0);
      // The only Operator can't be removed as one.
      await expect(admissionAction(page, "Remove as Operator", firstName)).toBeDisabled();

      await admissionAction(page, "Make Operator", secondName).click();
      await expect(operatorBadge(page, secondName)).toBeVisible();
      await expect(admissionAction(page, "Revoke Admission", secondName)).toBeDisabled();
      await expect(admissionAction(page, "Remove as Operator", firstName)).toBeEnabled();

      // The new Operator can open Realm settings.
      await joiner.goto(`${base}${realmPath}/settings/general`);
      await expect(joiner.getByRole("heading", { level: 1, name: "General" })).toBeVisible();
      await expect(joiner.getByRole("textbox", { name: "Realm name" })).toHaveValue(realm);
    });

    await test.step("the Operator removes the second User as an Operator: Realm settings is closed to them", async () => {
      await admissionAction(page, "Remove as Operator", secondName).click();
      await expect(admissionAction(page, "Make Operator", secondName)).toBeVisible();
      await expect(operatorBadge(page, secondName)).toHaveCount(0);
      await expect(admissionAction(page, "Remove as Operator", firstName)).toBeDisabled();

      await joiner.goto(`${base}${realmPath}/settings/general`);
      await expect(joiner).toHaveURL(`${base}${realmPath}`);
      await expect(
        joiner.getByRole("heading", { level: 1, name: "No Households yet" }),
      ).toBeVisible();
    });

    await test.step("the Operator revokes the second User's Admission: they're sent to /register", async () => {
      await admissionAction(page, "Revoke Admission", secondName).click();
      const dialog = page.getByRole("alertdialog", { name: `Revoke ${secondName}'s Admission?` });
      await expect(dialog).toContainText(`every Household of theirs in ${realm}`);
      await dialog.getByRole("button", { name: "Revoke Admission" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(admissionRow(page, secondName)).toHaveCount(0);
      await expect(admissionsTable(page).getByRole("row")).toHaveCount(2);

      // Admitted nowhere now: wherever they were, the app sends them to redeem a new code.
      await joiner.reload();
      await expect(joiner).toHaveURL(`${base}/register?reason=no-admission`);
      await expect(joiner.getByRole("main")).toContainText(
        "You're no longer admitted to any Realm. Redeem a new Invitation to get back in.",
      );
    });
  } finally {
    await realmJoiner.close();
  }

  let householdPath = "";
  await test.step("create a Household in the Realm", async () => {
    await page.goto(`${base}${realmPath}`);
    await expect(page.getByRole("heading", { level: 1, name: "No Households yet" })).toBeVisible();
    await page.getByRole("link", { name: "Create Household" }).click();

    await expect(page).toHaveURL(`${base}${realmPath}/households/new`);
    // The form can render once more as the page's loader settles, dropping
    // what was typed: type again until both values hold.
    const name = page.getByRole("textbox", { name: "Name" });
    const currency = page.getByRole("combobox", { name: "Base currency" });
    await expect(async () => {
      await name.fill(household);
      await currency.fill("eur");
      await page.getByRole("option", { name: "EUR — Euro" }).click();
      await expect(name).toHaveValue(household, { timeout: 1_000 });
      await expect(currency).toHaveValue("EUR — Euro", { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await page.getByRole("button", { name: "Create Household" }).click();

    await expect(page).toHaveURL(new RegExp(`${realmPath}/households/[0-9a-f-]{36}$`));
    householdPath = new URL(page.url()).pathname;
    await expect(main(page).getByText("Add your first Account.")).toBeVisible();
  });

  await test.step("add a bank Account starting on the 1st of last month", async () => {
    await page.getByRole("main").getByRole("button", { name: "Add Account" }).click();
    const dialog = page.getByRole("dialog", { name: "Add Account" });
    await dialog.getByRole("textbox", { name: "Name" }).fill(account);
    await expect(dialog.getByRole("radio", { name: "Bank account" })).toBeChecked();
    await expect(dialog.getByRole("combobox", { name: "Account currency" })).toHaveValue(
      "EUR — Euro",
    );
    await dialog.getByRole("textbox", { name: "Start date" }).fill(usDate(lastMonth));
    await dialog.getByRole("button", { name: "Add Account" }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByRole("heading", { level: 1, name: account })).toBeVisible();
    await expect(
      main(page).getByText("Bank account · EUR · Awaiting first Statement import"),
    ).toBeVisible();
  });

  await test.step("create a Connection with a CSV mapping from the statement", async () => {
    await page.getByRole("link", { name: "Create a Connection" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill(connection);
    await page.getByLabel("Open a sample file").setInputFiles(statementFile);

    await expect(select(page, "Encoding")).toHaveValue("UTF_8");
    await expect(select(page, "Delimiter")).toHaveValue(",");
    await expect(
      page.getByRole("checkbox", { name: "The first line names the columns" }),
    ).toBeChecked();
    await expect(select(page, "Date format")).toHaveValue("YYYY-MM-DD");
    await expect(select(page, "Decimal separator")).toHaveValue(".");
    await pickColumn(page, 1, "Booking date");
    await pickColumn(page, 2, "Description");
    await pickColumn(page, 3, "Amount");
    await pickColumn(page, 4, "Bank transaction ID");

    // The backend reads the sample with the mapping.
    await page.getByRole("button", { name: "Read the sample" }).click();
    await expect(main(page).getByText("3 rows read · The first 3:")).toBeVisible();
    const read = page.getByRole("table", { name: "The first rows as they will read" });
    await expect(read.getByRole("row").nth(2)).toContainText(euros(rows[1]?.cents ?? 0));

    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(`Connection created: ${connection}.`)).toBeVisible();
  });

  await test.step("import the statement, which sets the Opening balance", async () => {
    await page.getByRole("link", { name: "Import the first statement" }).click();
    await expect(page.getByRole("heading", { level: 2 })).toHaveText("Import the first statement");
    await page.getByLabel("Choose a file", { exact: true }).setInputFiles(statementFile);
    const balance = (exportBalance / 100).toFixed(2);
    await page.getByRole("textbox", { name: "Export balance (EUR)", exact: true }).fill(balance);
    await page.getByRole("textbox", { name: "Export balance, again (EUR)" }).fill(balance);
    await page.getByRole("button", { name: "Preview" }).click();

    await expect(main(page).getByText(`Opening balance on ${longDate(lastMonth)}`)).toBeVisible();
    await expect(main(page).getByText(euros(openingBalance), { exact: true })).toBeVisible();
    await expect(
      main(page).getByText(
        `= Export balance ${euros(exportBalance)} − rows total ${euros(rowsTotal)}`,
      ),
    ).toBeVisible();
    await expect(stat(page, "Rows to import")).toHaveText(String(rows.length));

    await page.getByRole("button", { name: "Confirm and import" }).click();
    await expect(page.getByRole("heading", { level: 3, name: "Statement imported" })).toBeVisible();
    await expect(main(page).getByText("Balance check: Passed")).toBeVisible();
    await expect(stat(page, "Imported")).toHaveText(String(rows.length));
    await expect(stat(page, "Opening balance recorded")).toHaveText(euros(openingBalance));
  });

  await test.step("create Categories: a new Household has none to pick", async () => {
    await page
      .getByRole("navigation", { name: "Household" })
      .getByRole("link", { name: "Categories" })
      .click();
    await expect(page.getByRole("heading", { level: 1, name: "Categories" })).toBeVisible();
    await createCategory(page, "Expense", "Groceries");
    await createCategory(page, "Income", "Salary");
  });

  await test.step("Accept every row To review with a Category", async () => {
    await page
      .getByRole("navigation", { name: "Household" })
      .getByRole("link", { name: account })
      .click();
    await page
      .getByRole("navigation", { name: "Account" })
      .getByRole("link", { name: "To review" })
      .click();

    for (const row of rows) {
      const label = rowLabel(row);
      await page.getByRole("combobox", { name: `Category for ${label}` }).fill(row.category);
      await page.getByRole("option", { name: row.category, exact: true }).click();
      await page.getByRole("button", { name: `Accept ${label}` }).click();
      await expect(page.getByRole("button", { name: `Accept ${label}` })).toHaveCount(0);
    }
  });

  await test.step("close last month with the Export balance; the open month moves on", async () => {
    const closing = monthName(lastMonth);
    const opening = monthName(thisMonth);
    await page
      .getByRole("navigation", { name: "Account" })
      .getByRole("link", { name: "Months" })
      .click();
    await page.getByRole("link", { name: closing, exact: true }).click();
    await expect(page.getByRole("heading", { level: 2, name: closing })).toBeVisible();
    await expect(main(page).getByText(`Nothing stops ${closing} closing.`)).toBeVisible();

    await page
      .getByRole("textbox", { name: "Statement balance (EUR)" })
      .fill((exportBalance / 100).toFixed(2));
    await expect(
      main(page).getByText(`Computed balance ${euros(exportBalance)} · Difference ${euros(0)}`),
    ).toBeVisible();
    await page.getByRole("button", { name: `Close ${closing}` }).click();

    await expect(page).toHaveURL(new RegExp(`/months/${isoDate(thisMonth).slice(0, 7)}$`));
    await expect(page.getByText(`${closing} closed. ${opening} is open.`)).toBeVisible();
  });
  let invitationLink = "";
  await test.step("invite someone from Members, and read the link once", async () => {
    await openMembers(page);
    await expect(page.getByRole("heading", { level: 1, name: "Members" })).toBeVisible();
    await expect(memberNames(page)).toHaveText([`${firstName} (you)`]);

    await page
      .getByRole("region", { name: "Open Invitations" })
      .getByRole("button", { name: "Invite someone" })
      .click();
    const dialog = page.getByRole("dialog", { name: `Invite someone to ${household}` });
    await expect(dialog).toContainText(`They'll also be admitted to ${realm}.`);
    await dialog.getByRole("button", { name: "Create Invitation" }).click();
    const link = dialog.getByRole("textbox", { name: "Invitation link" });
    await expect(link).not.toHaveValue("");
    invitationLink = await link.inputValue();
    expect(invitationLink.startsWith(`${base}/join?invitation_code=`)).toBe(true);
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("table", { name: "Open Invitations" }).getByRole("row"),
    ).toHaveCount(2);
  });

  const second = await newContext(browser);
  try {
    const joiner = await second.newPage();
    await test.step("the second User, Unregistered since the revoke, opens the link, is sent to /register and Redeems", async () => {
      await joiner.goto(invitationLink);
      await signInAtZitadel(joiner, secondUser);

      // Admitted to no Realm: /join forwards to /register with the code.
      const code = new URL(invitationLink).searchParams.get("invitation_code") ?? "";
      await expect(joiner).toHaveURL(`${base}/register?invitation_code=${code}`);
      await expect(joiner.getByRole("textbox", { name: "Invitation code" })).toHaveValue(code);
      await joiner.getByRole("textbox", { name: "Display name" }).fill(secondName);
      await joiner.getByRole("button", { name: "Redeem" }).click();

      await expect(joiner).toHaveURL(`${base}${householdPath}`);
      await expect(joiner.getByRole("button", { name: /^Household/ })).toContainText(household);
    });

    await test.step("both Users see two members", async () => {
      await openMembers(joiner);
      await expect(memberNames(joiner)).toHaveText([firstName, `${secondName} (you)`]);

      await page.reload();
      await expect(memberNames(page)).toHaveText([`${firstName} (you)`, secondName]);
      // The Invitation was used up.
      await expect(page.getByRole("region", { name: "Open Invitations" })).toContainText(
        "No open Invitations.",
      );
    });
  } finally {
    await second.close();
  }

  await test.step("the first User's bell says the second joined", async () => {
    const bell = page.getByRole("button", { name: /^Notifications/ });
    // Raised as the join is projected: reload until it's there.
    await expect(async () => {
      await page.reload();
      await bell.click();
      await expect(
        page
          .getByRole("dialog", { name: "Notifications" })
          .getByRole("listitem")
          .filter({ hasText: `${secondName} joined the Household` }),
      ).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
  });

  let walletPath = "";
  await test.step("add a cash Account, Wallet, from the 1st of last month, and correct its Opening count", async () => {
    await page.goto(`${base}${householdPath}`);
    await page.getByRole("main").getByRole("button", { name: "Add Account" }).click();
    const dialog = page.getByRole("dialog", { name: "Add Account" });
    await dialog.getByRole("textbox", { name: "Name" }).fill(wallet);
    await dialog.getByRole("radio", { name: "Cash" }).check();
    await dialog.getByRole("textbox", { name: "Start date" }).fill(usDate(lastMonth));
    const count = (openingCount / 100).toFixed(2);
    await dialog.getByRole("textbox", { name: "Opening count (EUR)" }).fill(count);
    await dialog.getByRole("textbox", { name: "Opening count again (EUR)" }).fill(count);
    await dialog.getByRole("button", { name: "Add Account" }).click();

    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/transactions$/);
    await expect(page.getByRole("heading", { level: 1, name: wallet })).toBeVisible();
    await expect(main(page).getByText(`Cash · EUR · ${euros(openingCount)}`)).toBeVisible();
    walletPath = accountPath(page);

    await page.getByRole("button", { name: "More Account actions" }).click();
    await page.getByRole("menuitem", { name: "Correct opening count…" }).click();
    const correct = page.getByRole("dialog", { name: "Correct opening count" });
    const corrected = (correctedCount / 100).toFixed(2);
    await correct.getByRole("textbox", { name: "Opening count (EUR)" }).fill(corrected);
    await correct.getByRole("textbox", { name: "Opening count again (EUR)" }).fill(corrected);
    await correct.getByRole("button", { name: "Correct opening count" }).click();
    await expect(correct).toBeHidden();
    await expect(main(page).getByText(`Cash · EUR · ${euros(correctedCount)}`)).toBeVisible();
  });

  await test.step("record a cash purchase against Groceries", async () => {
    await page.getByRole("button", { name: "Record a Transaction" }).click();
    const sheet = recordSheet(page);
    await sheet
      .getByRole("textbox", { name: "Amount (EUR)" })
      .fill((purchase.cents / 100).toFixed(2));
    await pickOtherSide(page, "Groceries", "Groceries");
    await sheet.getByRole("textbox", { name: "Date" }).fill(usDate(purchase.date));
    await sheet.getByRole("textbox", { name: "Description" }).fill(purchase.description);
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(sheet).toBeHidden();

    await expect(
      page.getByRole("combobox", { name: `Category for ${rowLabel(purchase)}` }),
    ).toHaveValue("Groceries");
    await expect(
      main(page).getByText(`Cash · EUR · ${euros(correctedCount + purchase.cents)}`),
    ).toBeVisible();
  });

  await test.step("note an ATM withdrawal in Wallet as a Transfer from the bank: In transit", async () => {
    await page.getByRole("button", { name: "Record a Transaction" }).click();
    const sheet = recordSheet(page);
    await sheet.getByRole("textbox", { name: "Amount (EUR)" }).fill((atm.cents / 100).toFixed(2));
    await pickOtherSide(page, "smoke", `Transfer from ${account}`);
    await sheet.getByRole("textbox", { name: "Date" }).fill(usDate(atm.date));
    await sheet.getByRole("textbox", { name: "Description" }).fill(atmLeg);
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(sheet).toBeHidden();

    const leg = transactionRow(page, atmLeg);
    await expect(leg).toContainText(`Transfer from ${account}`);
    await expect(leg.getByText("In transit", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "In transit only (1)" })).toBeVisible();
    await expect(main(page).getByText(`Cash · EUR · ${euros(walletBooks)}`)).toBeVisible();
  });

  let bankPath = "";
  await test.step("reopen the bank's last month and import a statement with the ATM row", async () => {
    await page
      .getByRole("navigation", { name: "Household" })
      .getByRole("link", { name: account })
      .click();
    await expect(page.getByRole("heading", { level: 1, name: account })).toBeVisible();
    bankPath = accountPath(page);
    // Rows in a closed month aren't imported.
    await reopenLastMonth(page);

    await page.getByRole("link", { name: "Import statement", exact: true }).click();
    await page.getByLabel("Choose a file", { exact: true }).setInputFiles(atmStatementFile);
    await page
      .getByRole("textbox", { name: "Export balance (EUR)", exact: true })
      .fill((exportBalanceWithAtm / 100).toFixed(2));
    await page.getByRole("button", { name: "Import", exact: true }).click();

    await expect(page.getByRole("heading", { level: 3, name: "Statement imported" })).toBeVisible();
    await expect(main(page).getByText("Balance check: Passed")).toBeVisible();
    await expect(stat(page, "Imported")).toHaveText("1");
  });

  await test.step("Accept the ATM row as a Transfer to Wallet, picking the leg noted there", async () => {
    await accountNav(page, "To review");
    const label = rowLabel(atmRow);
    const picker = page.getByRole("combobox", { name: `Category for ${label}` });
    await picker.fill("wallet");
    await page.getByRole("option", { name: `Transfer to ${wallet}` }).click();
    await expect(picker).toHaveValue(`Transfer to ${wallet}`);
    await page.getByRole("button", { name: `Accept ${label}` }).click();

    const dialog = page.getByRole("dialog", { name: `Is this already in ${wallet}?` });
    await expect(dialog.getByRole("radio", { name: new RegExp(atmLeg) })).toBeChecked();
    await dialog.getByRole("button", { name: "Accept" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: `Accept ${label}` })).toHaveCount(0);

    // Wallet's leg is Matched: nothing new there, and it's no longer In transit.
    await lastMonthTransactions(page, walletPath, wallet);
    await expect(transactionRow(page, atmLeg)).not.toContainText("In transit");
    await expect(transactionRow(page, atmRow.description)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "In transit only (0)" })).toBeVisible();
  });

  await test.step("close the bank's last month again, with the new Export balance", async () => {
    const closing = monthName(lastMonth);
    await page.goto(`${base}${bankPath}`);
    await openLastMonth(page);
    await page
      .getByRole("textbox", { name: "Statement balance (EUR)" })
      .fill((exportBalanceWithAtm / 100).toFixed(2));
    await page.getByRole("button", { name: `Close ${closing}` }).click();
    await expect(
      page.getByText(`${closing} closed. ${monthName(thisMonth)} is open.`),
    ).toBeVisible();
  });

  await test.step("close Wallet's last month: a wrong count, Record the difference…, then it passes", async () => {
    const closing = monthName(lastMonth);
    await page.goto(`${base}${walletPath}`);
    await openLastMonth(page);
    await page
      .getByRole("textbox", { name: "Cash count (EUR)" })
      .fill((cashCount / 100).toFixed(2));
    await expect(page.getByRole("textbox", { name: "Counted on" })).toHaveValue(usDate(now));
    const closeButton = page.getByRole("button", { name: `Close ${closing}` });
    await closeButton.click();

    const refusal = page.getByRole("alert").filter({ hasText: `${closing} can't close yet` });
    await expect(refusal).toContainText("The count differs from the books");
    await expect(refusal.getByRole("definition")).toHaveText([
      euros(walletBooks),
      euros(cashCount),
      euros(cashCount - walletBooks),
    ]);

    await refusal.getByRole("button", { name: "Record the difference…" }).click();
    const sheet = recordSheet(page);
    await expect(sheet.getByRole("textbox", { name: "Amount (EUR)" })).toHaveValue(
      ((cashCount - walletBooks) / 100).toFixed(2),
    );
    await pickOtherSide(page, "Groceries", "Groceries");
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(main(page).getByText(`Nothing stops ${closing} closing.`)).toBeVisible();

    await closeButton.click();
    await expect(
      page.getByText(`${closing} closed. ${monthName(thisMonth)} is open.`),
    ).toBeVisible();
  });

  await test.step("reverse the bank leg, once its month is reopened: the row is back To review, Wallet's leg In transit", async () => {
    // From Wallet's leg, its Counterpart's Transactions in the leg's month.
    await lastMonthTransactions(page, walletPath, wallet);
    await transactionRow(page, atmLeg).getByRole("link", { name: account, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: account })).toBeVisible();
    const bankLeg = transactionRow(page, atmRow.description);
    await expect(bankLeg).toContainText(`Transfer to ${wallet}`);
    // Closed: nothing to reverse until it's reopened; only Unmatch is offered.
    await bankLeg.getByRole("button", { name: /^Actions for/ }).click();
    await expect(page.getByRole("menuitem")).toHaveText(["Unmatch"]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem")).toHaveCount(0);

    await reopenLastMonth(page);
    await lastMonthTransactions(page, bankPath, account);
    await bankLeg.getByRole("button", { name: /^Actions for/ }).click();
    await page.getByRole("menuitem", { name: "Reverse…" }).click();
    const dialog = page.getByRole("dialog", {
      name: new RegExp(`^Reverse "${atmRow.description}"`),
    });
    await expect(dialog).toContainText(
      `If ${wallet}'s side was recorded by this Accept, it's reversed too. If you noted it by hand, it stays, In transit.`,
    );
    await dialog.getByRole("button", { name: "Reverse" }).click();
    await expect(page.getByRole("dialog").filter({ hasText: "Reversed." })).toBeVisible();
    await expect(bankLeg.getByRole("link", { name: "Reversed" })).toBeVisible();

    await accountNav(page, "To review");
    await expect(page.getByRole("button", { name: `Accept ${rowLabel(atmRow)}` })).toBeVisible();

    await lastMonthTransactions(page, walletPath, wallet);
    const leg = transactionRow(page, atmLeg);
    await expect(leg.getByText("In transit", { exact: true })).toBeVisible();
    await expect(leg.getByRole("link", { name: "Reversed" })).toHaveCount(0);
  });

  let cardPath = "";
  await test.step("add a credit card Account with a Connection that maps the bank's names, and import its statement", async () => {
    await page.goto(`${base}${householdPath}`);
    await page.getByRole("main").getByRole("button", { name: "Add Account" }).click();
    const dialog = page.getByRole("dialog", { name: "Add Account" });
    await dialog.getByRole("textbox", { name: "Name" }).fill(card);
    await dialog.getByRole("radio", { name: "Credit card" }).check();
    await dialog.getByRole("textbox", { name: "Start date" }).fill(usDate(lastMonth));
    await dialog.getByRole("button", { name: "Add Account" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("heading", { level: 1, name: card })).toBeVisible();
    cardPath = accountPath(page);

    await page.getByRole("link", { name: "Create a Connection" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill(cardConnection);
    await page.getByLabel("Open a sample file").setInputFiles(cardStatementFile);
    await pickColumn(page, 1, "Booking date");
    await pickColumn(page, 2, "Description");
    await pickColumn(page, 3, "Amount");
    await pickColumn(page, 4, "Bank transaction ID");
    await pickColumn(page, 5, "Payer");
    await pickColumn(page, 6, "Payee");
    await pickColumn(page, 7, "Merchant");

    // The backend works out the Other party: the merchant, when the bank gave one.
    await page.getByRole("button", { name: "Read the sample" }).click();
    const read = page.getByRole("table", { name: "The first rows as they will read" });
    await expect(read.getByRole("columnheader")).toHaveText([
      "Line",
      "Booking date",
      "Description",
      "Other party",
      "Payee",
      "Merchant",
      "Bank transaction ID",
      "Amount",
    ]);
    await expect(read.getByRole("row").filter({ hasText: cardPurchase.description })).toContainText(
      `${cardPurchase.description}${cardPurchase.merchant}${cardPurchase.payee}${cardPurchase.merchant}`,
    );

    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(`Connection created: ${cardConnection}.`)).toBeVisible();

    await page.getByRole("link", { name: "Import the first statement" }).click();
    await page.getByLabel("Choose a file", { exact: true }).setInputFiles(cardStatementFile);
    const balance = (cardExportBalance / 100).toFixed(2);
    await page.getByRole("textbox", { name: "Export balance (EUR)", exact: true }).fill(balance);
    await page.getByRole("textbox", { name: "Export balance, again (EUR)" }).fill(balance);
    await page.getByRole("button", { name: "Preview" }).click();
    await page.getByRole("button", { name: "Confirm and import" }).click();
    await expect(page.getByRole("heading", { level: 3, name: "Statement imported" })).toBeVisible();
    await expect(main(page).getByText("Balance check: Passed")).toBeVisible();
    await expect(stat(page, "Imported")).toHaveText("2");
  });

  await test.step("the purchase is To review by its Other party, with the bank's names behind a button; Accept it", async () => {
    await accountNav(page, "To review");
    const label = rowLabel(cardPurchase);
    const row = page
      .getByRole("row")
      .filter({ has: page.getByRole("checkbox", { name: `Select ${label}` }) });
    await expect(row).toContainText(`${cardPurchase.merchant}${cardPurchase.description}`);

    await row.getByRole("button", { name: `Bank's names for ${cardPurchase.merchant}` }).click();
    const popover = page.getByRole("dialog", { name: "Names from the bank" });
    await expect(popover.getByRole("term")).toHaveText(["Payee", "Merchant"]);
    await expect(popover.getByRole("definition")).toHaveText([
      cardPurchase.payee,
      cardPurchase.merchant,
    ]);
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);

    await page.getByRole("combobox", { name: `Category for ${label}` }).fill(cardPurchase.category);
    await page.getByRole("option", { name: cardPurchase.category, exact: true }).click();
    await accepted(page, () => page.getByRole("button", { name: `Accept ${label}` }).click());
    await expect(page.getByRole("button", { name: `Accept ${label}` })).toHaveCount(0);
  });

  await test.step("import the bank statement whose row repays the card", async () => {
    await page.goto(`${base}${bankPath}`);
    await page.getByRole("link", { name: "Import statement", exact: true }).click();
    await page.getByLabel("Choose a file", { exact: true }).setInputFiles(repaymentStatementFile);
    await page
      .getByRole("textbox", { name: "Export balance (EUR)", exact: true })
      .fill((exportBalanceWithRepayment / 100).toFixed(2));
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect(page.getByRole("heading", { level: 3, name: "Statement imported" })).toBeVisible();
    await expect(main(page).getByText("Balance check: Passed")).toBeVisible();
    await expect(stat(page, "Imported")).toHaveText("1");
  });

  await test.step("Accept the repayment as a Transfer to the card, Accepting both rows", async () => {
    const bankBefore = await balanceOf(page, householdPath, account);
    const cardBefore = await balanceOf(page, householdPath, card);

    await page.goto(`${base}${bankPath}`);
    await accountNav(page, "To review");
    const label = rowLabel(repaymentRow);
    const picker = page.getByRole("combobox", { name: `Category for ${label}` });
    await picker.fill("card");
    await page.getByRole("option", { name: `Transfer to ${card}` }).click();
    await expect(picker).toHaveValue(`Transfer to ${card}`);
    await page.getByRole("button", { name: `Accept ${label}` }).click();

    const dialog = page.getByRole("dialog", { name: `Is this already in ${card}?` });
    await expect(dialog.getByText(`Pending in ${card}`)).toBeVisible();
    await expect(
      dialog.getByRole("radio", { name: new RegExp(`^${paymentRow.description}`) }),
    ).toBeChecked();
    await dialog.getByRole("button", { name: "Accept both" }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByText(
        `Accepted both: ${repaymentRow.description} and ${card}'s ${paymentRow.description}.`,
      ),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: `Accept ${label}` })).toHaveCount(0);

    // The card's row isn't To review any more.
    await page.goto(`${base}${cardPath}`);
    await accountNav(page, "To review");
    await expect(page.getByRole("button", { name: `Accept ${rowLabel(paymentRow)}` })).toHaveCount(
      0,
    );

    // Balances follow as the legs are projected: read again until they have.
    await expect(async () => {
      expect(await balanceOf(page, householdPath, account)).toBe(bankBefore + repaymentRow.cents);
      expect(await balanceOf(page, householdPath, card)).toBe(cardBefore + paymentRow.cents);
    }).toPass({ timeout: 30_000 });

    for (const [path, name] of [
      [bankPath, account],
      [cardPath, card],
    ] as const) {
      await lastMonthTransactions(page, path, name);
      await expect(page.getByRole("button", { name: "In transit only (0)" })).toBeVisible();
    }
  });

  await test.step("reverse the card leg: the bank leg is In transit, and Payment is back To review", async () => {
    await lastMonthTransactions(page, cardPath, card);
    const cardLeg = transactionRow(page, paymentRow.description);
    await expect(cardLeg).toContainText(`Transfer from ${account}`);
    await cardLeg.getByRole("button", { name: /^Actions for/ }).click();
    await page.getByRole("menuitem", { name: "Reverse…" }).click();
    const dialog = page.getByRole("dialog", {
      name: new RegExp(`^Reverse "${paymentRow.description}"`),
    });
    await expect(dialog).toContainText(
      `Its row goes back to To review. ${account}'s side stays Accepted, In transit.`,
    );
    await dialog.getByRole("button", { name: "Reverse" }).click();
    await expect(page.getByRole("dialog").filter({ hasText: "Reversed." })).toBeVisible();
    await expect(cardLeg.getByRole("link", { name: "Reversed" })).toBeVisible();

    await accountNav(page, "To review");
    await expect(
      page.getByRole("button", { name: `Accept ${rowLabel(paymentRow)}` }),
    ).toBeVisible();

    await lastMonthTransactions(page, bankPath, account);
    const bankLeg = transactionRow(page, repaymentRow.description);
    await expect(bankLeg).toContainText(`Transfer to ${card}`);
    await expect(bankLeg.getByText("In transit", { exact: true })).toBeVisible();
  });

  await test.step("Accept Payment again, Matching the bank's leg: nothing is In transit", async () => {
    await page.goto(`${base}${cardPath}`);
    await accountNav(page, "To review");
    const label = rowLabel(paymentRow);
    const picker = page.getByRole("combobox", { name: `Category for ${label}` });
    await picker.fill("smoke");
    await page.getByRole("option", { name: `Transfer from ${account}` }).click();
    await expect(picker).toHaveValue(`Transfer from ${account}`);
    await page.getByRole("button", { name: `Accept ${label}` }).click();

    const dialog = page.getByRole("dialog", { name: `Is this already in ${account}?` });
    await expect(
      dialog.getByRole("radio", { name: new RegExp(repaymentRow.description) }),
    ).toBeChecked();
    await dialog.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: `Accept ${label}` })).toHaveCount(0);

    for (const [path, name] of [
      [bankPath, account],
      [cardPath, card],
    ] as const) {
      await lastMonthTransactions(page, path, name);
      await expect(page.getByRole("button", { name: "In transit only (0)" })).toBeVisible();
    }
  });

  await test.step("Accept the ATM row again, Matching Wallet's leg in its closed month; Accept a top-up to the card alone", async () => {
    await importStatement(page, bankPath, topUpStatementFile, bankLastMonthClose);
    await accountNav(page, "To review");

    await acceptAsTransfer(page, atmRow, "wallet", `Transfer to ${wallet}`);
    const dialog = page.getByRole("dialog", { name: `Is this already in ${wallet}?` });
    await expect(dialog.getByRole("radio", { name: new RegExp(atmLeg) })).toBeChecked();
    await dialog.getByRole("button", { name: "Accept" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: `Accept ${rowLabel(atmRow)}` })).toHaveCount(0);

    // Nothing on the card to suggest: Accepted at once, alone.
    await accepted(page, () => acceptAsTransfer(page, topUpRow, "card", `Transfer to ${card}`));
    await expect(page.getByRole("button", { name: `Accept ${rowLabel(topUpRow)}` })).toHaveCount(0);

    await lastMonthTransactions(page, bankPath, account);
    await expect(matchedBadge(page, atmRow.description, wallet)).toBeVisible();
    await expect(inTransit(page, topUpRow.description)).toBeVisible();
  });

  await test.step("close last month on the bank and on the card", async () => {
    await closeLastMonth(page, bankPath, bankLastMonthClose);
    await closeLastMonth(page, cardPath, cardExportBalance);
  });

  await test.step("Accept the card's side of the top-up alone, this month: both legs In transit", async () => {
    await importStatement(
      page,
      cardPath,
      cardTopUpStatementFile,
      cardExportBalance + topUpCardRow.cents,
    );
    await accountNav(page, "To review");
    await acceptAsTransfer(page, topUpCardRow, "smoke", `Transfer from ${account}`);
    const dialog = page.getByRole("dialog", { name: `Is this already in ${account}?` });
    await expect(
      dialog.getByRole("radio", { name: new RegExp(topUpRow.description) }),
    ).toBeChecked();
    await dialog.getByRole("radio", { name: /^Accept alone/ }).check();
    await dialog.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("button", { name: `Accept ${rowLabel(topUpCardRow)}` }),
    ).toHaveCount(0);

    await monthTransactions(page, cardPath, card, thisMonth);
    await expect(inTransit(page, topUpCardRow.description)).toBeVisible();
    await lastMonthTransactions(page, bankPath, account);
    await expect(inTransit(page, topUpRow.description)).toBeVisible();
  });

  await test.step("Match the bank's leg, in its closed month, to the card's: both Matched, each opening the other", async () => {
    await expect(
      main(page).getByText(new RegExp(`^${monthName(lastMonth)} is closed: `)),
    ).toBeVisible();
    await openActions(page, topUpRow.description);
    await expect(page.getByRole("menuitem")).toHaveText(["Match…"]);
    await page.getByRole("menuitem", { name: "Match…" }).click();
    const dialog = page.getByRole("dialog", { name: `Match this leg to ${card}'s` });
    await expect(dialog.getByRole("radio", { name: rowLabel(topUpCardRow) })).toBeChecked();
    await dialog.getByRole("button", { name: "Match" }).click();
    await expect(
      page.getByText(`Matched with ${card}'s ${mediumDate(topUpCardRow.date)} leg.`),
    ).toBeVisible();
    await expect(inTransit(page, topUpRow.description)).toHaveCount(0);

    const highlighted = page.locator('tbody tr[aria-current="true"]');
    await matchedBadge(page, topUpRow.description, card).click();
    await expect(page.getByRole("heading", { level: 1, name: card })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`booking_month=${isoDate(thisMonth).slice(0, 7)}`));
    await expect(highlighted).toContainText(topUpCardRow.description);

    await highlighted
      .getByRole("link", { name: `Matched: open the other leg on ${account}` })
      .click();
    await expect(page.getByRole("heading", { level: 1, name: account })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`booking_month=${isoDate(lastMonth).slice(0, 7)}`));
    await expect(highlighted).toContainText(topUpRow.description);
  });

  await test.step("Unmatch from the card: both legs In transit again, the bank's month still closed", async () => {
    await monthTransactions(page, cardPath, card, thisMonth);
    await openActions(page, topUpCardRow.description);
    await page.getByRole("menuitem", { name: "Unmatch" }).click();
    const dialog = page.getByRole("dialog", { name: "Unmatch these legs?" });
    await dialog.getByRole("button", { name: "Unmatch" }).click();
    await expect(page.getByText("Unmatched. Both legs are In transit again.")).toBeVisible();
    await expect(inTransit(page, topUpCardRow.description)).toBeVisible();

    await lastMonthTransactions(page, bankPath, account);
    await expect(inTransit(page, topUpRow.description)).toBeVisible();
    await expect(
      main(page).getByText(new RegExp(`^${monthName(lastMonth)} is closed: `)),
    ).toBeVisible();
    // Nothing was reversed.
    await expect(page.getByText(/^Reversal of Card top-up/)).toHaveCount(0);
  });

  await test.step("Match them again, from the card's leg", async () => {
    await monthTransactions(page, cardPath, card, thisMonth);
    await openActions(page, topUpCardRow.description);
    await page.getByRole("menuitem", { name: "Match…" }).click();
    const dialog = page.getByRole("dialog", { name: `Match this leg to ${account}'s` });
    await expect(dialog.getByRole("radio")).toHaveCount(1);
    await dialog.getByRole("button", { name: "Match" }).click();
    await expect(
      page.getByText(`Matched with ${account}'s ${mediumDate(topUpRow.date)} leg.`),
    ).toBeVisible();
    await expect(matchedBadge(page, topUpCardRow.description, account)).toBeVisible();

    await lastMonthTransactions(page, bankPath, account);
    await expect(matchedBadge(page, topUpRow.description, card)).toBeVisible();
  });

  await test.step("an ATM row Accepted as a Transfer records Wallet's leg: Unmatch is turned off on both", async () => {
    await importStatement(
      page,
      bankPath,
      secondAtmStatementFile,
      bankLastMonthClose + secondAtmRow.cents,
    );
    await accountNav(page, "To review");
    // Nothing In transit in Wallet for it: Accepted at once, with Wallet's leg.
    await accepted(page, () =>
      acceptAsTransfer(page, secondAtmRow, "wallet", `Transfer to ${wallet}`),
    );
    await expect(
      page.getByRole("button", { name: `Accept ${rowLabel(secondAtmRow)}` }),
    ).toHaveCount(0);

    await monthTransactions(page, bankPath, account, thisMonth);
    await expect(matchedBadge(page, secondAtmRow.description, wallet)).toBeVisible();
    await expectUnmatchTurnedOff(
      page,
      secondAtmRow.description,
      "Reversing either leg reverses the other. Reverse one instead.",
    );

    await monthTransactions(page, walletPath, wallet, thisMonth);
    await expect(matchedBadge(page, secondAtmRow.description, account)).toBeVisible();
    await expectUnmatchTurnedOff(
      page,
      secondAtmRow.description,
      "This cash leg was recorded with its bank row. Reverse that row instead.",
    );
  });
});
