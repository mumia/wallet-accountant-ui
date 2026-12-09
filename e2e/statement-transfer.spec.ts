import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// Main in the default mock scenario (src/mocks/db.ts) has Café de Jaren
// (−€18.00, Nov 19) Pending in its open month, November 2026. Credit card
// (started Nov 1, 2026) awaits its first statement, through "Card
// statements". Accepting a row as a Transfer to a bank or card Account
// records only the row's leg (statement-transfers spec, "Accept as Transfer
// to a bank or card Account").
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const mainId = "0190f5f2-7c00-7000-8000-000000000101";
const cardId = "0190f5f2-7c00-7000-8000-000000000102";
const cardConnection = "0190f5f2-7c00-7000-8000-000000000201";
const toReview = `${home}/accounts/${mainId}/to-review?booking_month=2026-11`;

const cafe = "Nov 19, 2026, Café de Jaren, -€18.00";
const inTransitToast =
  "Accepted as a Transfer to Credit card. It waits In transit until Credit card's side is Accepted, or until you Match it to that side.";

const rowOf = (page: Page, label: string) =>
  page.getByRole("row").filter({ has: page.getByRole("checkbox", { name: `Select ${label}` }) });
const dialogOf = (page: Page) =>
  page.getByRole("dialog", { name: "Is this already in Credit card?" });
const toastOf = (page: Page) => page.getByRole("region", { name: /Notifications/ });

/**
 * Opens Home, so the mock API serves the page, and confirms Credit card's
 * first statement: one row, Payment (+€18.00, Nov 18, unless `amount` says
 * otherwise). With `acceptAlone`, that row is Accepted as a Transfer from
 * Main, so the card has an In transit leg naming Main.
 */
async function start(page: Page, { acceptAlone = false, amount = "18.00" } = {}) {
  await page.goto(home);
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
  await page.evaluate(
    async ({ home, cardId, cardConnection, mainId, acceptAlone, amount }) => {
      const imports = `/api${home}/connections/${cardConnection}/statement-imports`;
      const form = (extra: Record<string, string>) => {
        const body = new FormData();
        body.append(
          "file",
          new Blob([`Date;Description;Amount;Id\n2026-11-18;Payment;${amount};C-1`], {
            type: "text/csv",
          }),
          "statement.csv",
        );
        body.append("export_balance", amount);
        for (const [name, value] of Object.entries(extra)) {
          body.append(name, value);
        }
        return body;
      };
      const preview = (await (
        await fetch(`${imports}/previews`, {
          method: "POST",
          body: form({ export_balance_confirmation: amount }),
        })
      ).json()) as { preview_id: string };
      await fetch(imports, { method: "POST", body: form({ preview_id: preview.preview_id }) });
      if (!acceptAlone) {
        return;
      }
      const pending = (await (
        await fetch(`/api${home}/accounts/${cardId}/imported-transactions?state=PENDING`)
      ).json()) as { items: { imported_transaction_id: string }[] };
      await fetch(
        `/api${home}/imported-transactions/${pending.items[0]?.imported_transaction_id ?? ""}/accept`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ transfer_account_id: mainId }),
        },
      );
    },
    { home, cardId, cardConnection, mainId, acceptAlone, amount },
  );
}

async function pickCard(page: Page) {
  const picker = page.getByRole("combobox", { name: `Category for ${cafe}` });
  await picker.fill("credit");
  await page.getByRole("option", { name: "Transfer to Credit card" }).click();
  await expect(picker).toHaveValue("Transfer to Credit card");
}

/**
 * The Café de Jaren row's leg in Main's Transactions. Main's seed has other
 * Café de Jaren Transactions, so it's found by the Transfer it names.
 */
const cafeLeg = (rows: ReturnType<Page["locator"]>) =>
  rows.filter({ hasText: "Transfer to Credit card" });

/** An Account's November Transactions, as the member sees them. */
async function rowsOf(page: Page, accountId: string, name: string) {
  await page.goto(`${home}/accounts/${accountId}/transactions?booking_month=2026-11`);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return page.locator("tbody tr");
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-22T10:00:00Z"));
});

test("with nothing on the card, Accept leaves the row's leg In transit and books nothing on the card", async ({
  page,
}) => {
  // The card's only row is of another amount: nothing to Match or pair.
  await start(page, { amount: "25.00" });
  await page.goto(toReview);

  await pickCard(page);
  await page.getByRole("button", { name: `Accept ${cafe}` }).click();

  await expect(toastOf(page).getByText(inTransitToast)).toBeVisible();
  await expect(rowOf(page, cafe)).toHaveCount(0);
  await expect(dialogOf(page)).toHaveCount(0);

  const leg = cafeLeg(await rowsOf(page, mainId, "Main"));
  await expect(leg).toHaveCount(1);
  await expect(leg).toContainText("Café de Jaren");
  await expect(leg).toContainText("In transit");

  // The card's own row is still waiting, and nothing was recorded there.
  const card = await rowsOf(page, cardId, "Credit card");
  await expect(card.filter({ hasText: "Café de Jaren" })).toHaveCount(0);
});

test("the card's In transit leg is offered, and picking it Matches the two", async ({ page }) => {
  await start(page, { acceptAlone: true });
  await page.goto(toReview);

  await pickCard(page);
  await page.getByRole("button", { name: `Accept ${cafe}` }).click();

  const dialog = dialogOf(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(
    "Pick Credit card's side if it's already Accepted, so the Transfer is complete.",
  );
  const choices = dialog.getByRole("radiogroup", { name: "Is this already in Credit card?" });
  await expect(choices.getByRole("radio")).toHaveCount(2);
  await expect(dialog.getByRole("radio", { name: /Payment/ })).toBeChecked();
  await expect(
    dialog.getByRole("radio", {
      name: "Accept alone. It waits In transit until Credit card's side is Accepted.",
    }),
  ).toBeVisible();
  await expectAccessible(page);

  await dialog.getByRole("button", { name: "Accept" }).click();

  await expect(dialog).toBeHidden();
  await expect(toastOf(page).getByText("1 Accepted")).toBeVisible();

  const leg = cafeLeg(await rowsOf(page, mainId, "Main"));
  await expect(leg).toHaveCount(1);
  await expect(leg).toContainText("Café de Jaren");
  await expect(leg).not.toContainText("In transit");
  const card = await rowsOf(page, cardId, "Credit card");
  await expect(card.filter({ hasText: "Payment" })).not.toContainText("In transit");
});

test("Accept alone leaves both legs In transit, despite the suggestion", async ({ page }) => {
  await start(page, { acceptAlone: true });
  await page.goto(toReview);

  await pickCard(page);
  await page.getByRole("button", { name: `Accept ${cafe}` }).click();
  const dialog = dialogOf(page);
  await dialog
    .getByRole("radio", {
      name: "Accept alone. It waits In transit until Credit card's side is Accepted.",
    })
    .check();
  await dialog.getByRole("button", { name: "Accept" }).click();

  await expect(dialog).toBeHidden();
  await expect(toastOf(page).getByText(inTransitToast)).toBeVisible();

  const leg = cafeLeg(await rowsOf(page, mainId, "Main"));
  await expect(leg).toHaveCount(1);
  await expect(leg).toContainText("In transit");
  const card = await rowsOf(page, cardId, "Credit card");
  await expect(card.filter({ hasText: "Payment" })).toContainText("In transit");
});

test("a card that started after the row is still offered", async ({ page }) => {
  await page.goto(home);
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
  await page.evaluate(async (home) => {
    await fetch(`/api${home}/accounts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"name":"New card","kind":"CREDIT_CARD","currency":"EUR","start_date":"2026-11-21"}',
    });
  }, home);
  await page.goto(toReview);

  await page.getByRole("combobox", { name: `Category for ${cafe}` }).click();
  await expect(
    page.getByRole("group", { name: "Transfer" }).getByRole("option", {
      name: "Transfer to New card",
    }),
  ).toBeVisible();
});
