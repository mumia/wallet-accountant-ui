import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// Main in the default mock scenario (src/mocks/db.ts) has Café de Jaren
// (−€18.00, Nov 19) Pending in its open month, November 2026. Each test gives
// Credit card (started Nov 1, 2026, open month November) its first statement,
// through a Connection whose mapping has a Transaction date: Payment (+€18.00,
// Nov 18) and Late payment (+€18.00, dated Nov 20 but booked Dec 1, so its
// month isn't open yet). Accepting Café de Jaren together with a pending row
// on the card books both (statement-transfers spec, "Accept both").
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const mainId = "0190f5f2-7c00-7000-8000-000000000101";
const cardId = "0190f5f2-7c00-7000-8000-000000000102";
const toReview = `${home}/accounts/${mainId}/to-review?booking_month=2026-11`;
const cardToReview = `${home}/accounts/${cardId}/to-review?booking_month=2026-11`;

const cafe = "Nov 19, 2026, Café de Jaren, -€18.00";
const payment = "Nov 18, 2026, Payment, €18.00";
const lateReason =
  "Credit card's December 2026 isn't open yet. Accept alone now, and Match it when that month opens.";

const rowOf = (page: Page, label: string) =>
  page.getByRole("row").filter({ has: page.getByRole("checkbox", { name: `Select ${label}` }) });
const dialogOf = (page: Page) =>
  page.getByRole("dialog", { name: "Is this already in Credit card?" });
const toastOf = (page: Page) => page.getByRole("region", { name: /Notifications/ });
/** A Transactions row with `text`, leaving out reversals. */
const legOf = (page: Page, text: string) =>
  page
    .locator("tbody tr")
    .filter({ hasText: text })
    .filter({ hasNot: page.getByText(/^Reversal of/) });

/** Opens Home, so the mock API serves the page, and confirms the card's first statement. */
async function start(page: Page) {
  await page.goto(home);
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
  await page.evaluate(
    async ({ home, cardId }) => {
      const connection = (await (
        await fetch(`/api${home}/accounts/${cardId}/connections`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "Card export",
            kind: "STATEMENT_FILE_IMPORT",
            csv_mapping: {
              encoding: "UTF_8",
              delimiter: ";",
              has_header_row: true,
              skip_leading_lines: 0,
              skip_trailing_lines: 0,
              date_format: "YYYY-MM-DD",
              decimal_separator: ".",
              thousands_separator: "",
              amount_layout: "SIGNED",
              positive_amount_means: "MONEY_IN",
              columns: {
                booking_date: { header: "Date" },
                transaction_date: { header: "Txn" },
                description: { header: "Description" },
                amount: { header: "Amount" },
                bank_transaction_id: { header: "Id" },
              },
            },
          }),
        })
      ).json()) as { connection_id: string };
      const imports = `/api${home}/connections/${connection.connection_id}/statement-imports`;
      const form = (extra: Record<string, string>) => {
        const body = new FormData();
        body.append(
          "file",
          new Blob(
            [
              [
                "Date;Txn;Description;Amount;Id",
                "2026-11-18;2026-11-18;Payment;18.00;C-1",
                "2026-12-01;2026-11-20;Late payment;18.00;C-2",
              ].join("\n"),
            ],
            { type: "text/csv" },
          ),
          "statement.csv",
        );
        body.append("export_balance", "36.00");
        for (const [name, value] of Object.entries(extra)) {
          body.append(name, value);
        }
        return body;
      };
      const preview = (await (
        await fetch(`${imports}/previews`, {
          method: "POST",
          body: form({ export_balance_confirmation: "36.00" }),
        })
      ).json()) as { preview_id: string };
      await fetch(imports, { method: "POST", body: form({ preview_id: preview.preview_id }) });
    },
    { home, cardId },
  );
}

/** Picks "Transfer to Credit card" for Café de Jaren and presses Accept: the dialog opens. */
async function openDialog(page: Page) {
  await page.goto(toReview);
  const picker = page.getByRole("combobox", { name: `Category for ${cafe}` });
  await picker.fill("credit");
  await page.getByRole("option", { name: "Transfer to Credit card" }).click();
  await page.getByRole("button", { name: `Accept ${cafe}` }).click();
  const dialog = dialogOf(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-05T10:00:00Z"));
});

test("Accept both books both rows and Matches them", async ({ page }) => {
  await start(page);
  const dialog = await openDialog(page);

  await expect(dialog.getByText("Pending in Credit card")).toBeVisible();
  const paymentChoice = dialog.getByRole("radio", { name: /^Payment/ });
  await expect(paymentChoice).toBeChecked();
  await expect(paymentChoice).toHaveAccessibleName(/Payment\s*Nov 18, 2026 · €18\.00/);
  const late = dialog.getByRole("radio", { name: /Late payment/ });
  await expect(late).toBeDisabled();
  await expect(late).toHaveAccessibleDescription(lateReason);
  await expect(dialog.getByRole("button", { name: "Accept both" })).toBeVisible();
  await expectAccessible(page);

  // Accept alone reads "Accept"; back on Payment, "Accept both".
  await dialog.getByRole("radio", { name: /^Accept alone/ }).check();
  await expect(dialog.getByRole("button", { name: "Accept", exact: true })).toBeVisible();
  await paymentChoice.check();

  await dialog.getByRole("button", { name: "Accept both" }).click();

  await expect(dialog).toBeHidden();
  await expect(
    toastOf(page).getByText("Accepted both: Café de Jaren and Credit card's Payment."),
  ).toBeVisible();
  await expect(rowOf(page, cafe)).toHaveCount(0);

  // The card's row isn't waiting for review any more; Late payment still is.
  await page.goto(cardToReview);
  await expect(page.getByRole("heading", { level: 1, name: "Credit card" })).toBeVisible();
  await expect(rowOf(page, payment)).toHaveCount(0);

  // Neither leg is In transit.
  await page.goto(`${home}/accounts/${cardId}/transactions?booking_month=2026-11`);
  const cardLeg = page.locator("tbody tr").filter({ hasText: "Transfer from Main" });
  await expect(cardLeg).toHaveCount(1);
  await expect(cardLeg).toContainText("Payment");
  await expect(cardLeg).not.toContainText("In transit");
  await page.goto(`${home}/accounts/${mainId}/transactions?booking_month=2026-11`);
  const mainLeg = page.locator("tbody tr").filter({ hasText: "Transfer to Credit card" });
  await expect(mainLeg).toHaveCount(1);
  await expect(mainLeg).not.toContainText("In transit");
});

test("a row taken first is refused, and the suggestions are read again", async ({ page }) => {
  await start(page);
  const dialog = await openDialog(page);
  await expect(dialog.getByRole("radio", { name: /^Payment/ })).toBeChecked();

  // Someone Accepts the card's Payment meanwhile.
  await page.evaluate(
    async ({ home, cardId }) => {
      const pending = (await (
        await fetch(`/api${home}/accounts/${cardId}/imported-transactions?state=PENDING`)
      ).json()) as { items: { imported_transaction_id: string; description: string }[] };
      const id = pending.items.find(
        ({ description }) => description === "Payment",
      )?.imported_transaction_id;
      await fetch(`/api${home}/imported-transactions/${id ?? ""}/accept`, { method: "POST" });
    },
    { home, cardId },
  );
  await dialog.getByRole("button", { name: "Accept both" }).click();

  await expect(dialog.getByRole("alert")).toContainText("Invalid Transfer");
  await expect(dialog.getByRole("radio", { name: /^Payment/ })).toHaveCount(0);
  // Late payment can't be paired yet, so Accept alone is picked.
  await expect(dialog.getByRole("radio", { name: /^Accept alone/ })).toBeChecked();
  // Nothing was booked: once the dialog is closed, Café de Jaren is still To review.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(rowOf(page, cafe)).toHaveCount(1);
});

// Reversing either leg of a Transfer Accepted both (statement-transfers spec,
// "Reversing a statement leg"): only that leg's row goes back To review; the
// other leg stays Accepted, In transit.
for (const side of [
  {
    name: "Main's leg",
    account: mainId,
    accountName: "Main",
    leg: "Transfer to Credit card",
    description: "Café de Jaren",
    counterpart: "Credit card",
    otherAccount: cardId,
    otherLeg: "Transfer from Main",
  },
  {
    name: "the card's leg",
    account: cardId,
    accountName: "Credit card",
    leg: "Transfer from Main",
    description: "Payment",
    counterpart: "Main",
    otherAccount: mainId,
    otherLeg: "Transfer to Credit card",
  },
]) {
  test(`reversing ${side.name} warns that the other side stays In transit`, async ({ page }) => {
    await start(page);
    const dialog = await openDialog(page);
    await dialog.getByRole("button", { name: "Accept both" }).click();
    await expect(dialog).toBeHidden();

    await page.goto(`${home}/accounts/${side.account}/transactions?booking_month=2026-11`);
    await expect(page.getByRole("heading", { level: 1, name: side.accountName })).toBeVisible();
    const leg = legOf(page, side.leg);
    await leg.getByRole("button", { name: /^Actions for/ }).click();
    await page.getByRole("menuitem", { name: "Reverse…" }).click();
    const reverse = page.getByRole("dialog", {
      name: new RegExp(`^Reverse "${side.description}"`),
    });
    await expect(reverse).toHaveAccessibleDescription(
      "A reversal with the opposite amount is recorded on the same date; both stay in the list. " +
        `Its row goes back to To review. ${side.counterpart}'s side stays Accepted, In transit.`,
    );
    await expectAccessible(page);
    await reverse.getByRole("button", { name: "Reverse" }).click();
    await expect(page.getByRole("dialog").filter({ hasText: "Reversed." })).toBeVisible();
    await expect(leg.getByRole("link", { name: "Reversed" })).toBeVisible();

    // The other leg is unmatched, not reversed.
    await page.goto(`${home}/accounts/${side.otherAccount}/transactions?booking_month=2026-11`);
    await expect(page.getByRole("heading", { level: 1, name: side.counterpart })).toBeVisible();
    const other = legOf(page, side.otherLeg);
    await expect(other.getByText("In transit", { exact: true })).toBeVisible();
    await expect(other.getByRole("link", { name: "Reversed" })).toHaveCount(0);

    // Only the reversed leg's row is back in To review.
    const mainReversed = side.account === mainId;
    await page.goto(toReview);
    await expect(page.getByRole("heading", { level: 1, name: "Main" })).toBeVisible();
    await expect(rowOf(page, cafe)).toHaveCount(mainReversed ? 1 : 0);
    await page.goto(cardToReview);
    await expect(page.getByRole("heading", { level: 1, name: "Credit card" })).toBeVisible();
    await expect(rowOf(page, payment)).toHaveCount(mainReversed ? 0 : 1);
  });
}
