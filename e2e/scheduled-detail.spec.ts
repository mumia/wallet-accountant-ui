import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "./axe";

// "Home" in the default mock scenario has the Scheduled transactions of
// src/mocks/scheduled-fixtures.ts, dated from the clock. On 15 December 2026:
// Rent is -€1,150.00 on the 1st, -€1,200.00 from Feb 1, 2027, Matched up to
// Nov 1, 2026, with Dec 1's bank row suggested; Phone is -€20.00 on the 22nd
// from Dec 22; Gym was never settled; Freelance retainer ended on Jul 31 with
// every Occurrence Skipped.
const home =
  "/realms/0190f5f2-7c00-7000-8000-000000000a01/households/0190f5f2-7c00-7000-8000-000000000001";
const scheduled = `${home}/scheduled`;
const fixed = (n: number) => `0190f5f2-7c00-7000-8000-${n.toString(16).padStart(12, "0")}`;
const ids = {
  rent: fixed(0xf01),
  phone: fixed(0xf03),
  gym: fixed(0xf04),
  freelance: fixed(0xf07),
};

const occurrences = (page: Page) => page.getByRole("table", { name: "Occurrences" });
const occurrenceRow = (page: Page, date: string) =>
  occurrences(page)
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: date, exact: true }) });
const terms = (page: Page) => page.getByRole("region", { name: "Terms" }).getByRole("listitem");

async function fillDate(page: Page, name: string, date: string) {
  const field = page.getByRole("textbox", { name, exact: true });
  await field.fill(date);
  await field.blur();
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
});

test("a list row leads to its page: now and next in words, terms and settled Occurrences", async ({
  page,
}) => {
  await page.goto(`${scheduled}?tab=scheduled-transactions`);
  await page.getByRole("link", { name: "Rent", exact: true }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Rent" })).toBeVisible();
  await expect(
    page.getByText(
      "Main · -€1,150.00 a month on the 1st · Housing › Rent · then -€1,200.00 a month on the 1st · Housing › Rent from Feb 1, 2027",
    ),
  ).toBeVisible();
  await expect(
    page.getByText("No end · Matching window ±5 days · Occurrences up to Nov 1 are settled"),
  ).toBeVisible();
  await expect(terms(page)).toHaveCount(2);
  await expect(terms(page).nth(1)).toHaveText(
    "From Feb 1, 2027: -€1,200.00 a month on the 1st · Housing › Rent (± €5.00) · Party Lisbon Lettings",
  );

  // 12 months from June.
  await expect(page.getByText("June 2026 – May 2027")).toBeVisible();
  await expect(occurrences(page).getByRole("row")).toHaveCount(13);
  await expect(occurrenceRow(page, "Nov 1")).toContainText("Matched");
  await expect(occurrenceRow(page, "Nov 1")).toContainText(/Matched to \w{3} \d+ · \S/);
  await expect(occurrenceRow(page, "Dec 1")).toContainText("Overdue");
  await expect(occurrenceRow(page, "Dec 1")).toContainText(/^.*Suggested: /);
  await expect(occurrenceRow(page, "Feb 1, 2027")).toContainText("-€1,200.00");
  await expectAccessible(page);

  await page.getByRole("button", { name: "Later months" }).click();
  await expect(page).toHaveURL(/from=2026-12/);
  await expect(page.getByText("December 2026 – November 2027")).toBeVisible();
});

test("changing Rent from Feb 1, 2027 with a new amount keeps two terms and the earlier amounts", async ({
  page,
}) => {
  await page.goto(`${scheduled}/${ids.rent}`);
  await page.getByRole("button", { name: "Change from a date…" }).click();
  const dialog = page.getByRole("dialog", { name: "Change Rent from a date" });
  // From starts at the next Occurrence, with the term in force then.
  await expect(dialog.getByRole("textbox", { name: "From", exact: true })).toHaveValue(
    "01/01/2027",
  );
  await expect(dialog.getByText("Filled with the term in force on Jan 1.")).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: /^Amount/ })).toHaveValue("1,150.00");
  await expectAccessible(page);

  await fillDate(page, "From", "2027-02-01");
  await expect(dialog.getByText("Filled with the term in force on Feb 1, 2027.")).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: /^Amount/ })).toHaveValue("1,200.00");
  await dialog.getByRole("textbox", { name: /^Amount/ }).fill("1250");
  await dialog.getByRole("button", { name: "Change", exact: true }).click();

  await expect(page.getByText("Rent is changed.")).toBeVisible();
  await expect(terms(page)).toHaveCount(2);
  await expect(terms(page).nth(0)).toContainText("-€1,150.00 a month on the 1st");
  await expect(terms(page).nth(1)).toContainText("From Feb 1, 2027: -€1,250.00 a month on the 1st");
  await expect(occurrenceRow(page, "Jan 1, 2027")).toContainText("-€1,150.00");
  await expect(occurrenceRow(page, "Feb 1, 2027")).toContainText("-€1,250.00");

  // The same term again changes nothing.
  await page.getByRole("button", { name: "Change from a date…" }).click();
  await fillDate(page, "From", "2027-02-01");
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await expect(page.getByText("Nothing changed.")).toBeVisible();
});

test("a change can't start on a settled date: the picker greys them out and From refuses it", async ({
  page,
}) => {
  await page.goto(`${scheduled}/${ids.rent}`);
  await page.getByRole("button", { name: "Change from a date…" }).click();
  const dialog = page.getByRole("dialog", { name: "Change Rent from a date" });
  await expect(
    dialog.getByText(
      "Occurrences up to Nov 1 are settled, so a change starts after that. Replaces every term from this date on; earlier Occurrences keep theirs.",
    ),
  ).toBeVisible();

  await fillDate(page, "From", "2026-11-01");
  await dialog.getByRole("button", { name: "Choose a date" }).click();
  await expect(page.getByRole("button", { name: "Sunday, November 1, 2026" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Monday, November 2, 2026" })).toBeEnabled();
  await page.keyboard.press("Escape");

  await dialog.getByRole("button", { name: "Change", exact: true }).click();
  await expect(
    dialog.getByText(
      "An Occurrence on or after this date is Matched or Skipped: choose a date after it.",
    ),
  ).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "From", exact: true })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expectAccessible(page);
});

test("ending Phone sets its end, and it shows Ended once the date passes", async ({ page }) => {
  await page.goto(`${scheduled}/${ids.phone}`);
  await page.getByRole("button", { name: "End…", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "End Phone" });
  // It starts on Dec 22, so that's the earliest end.
  await expect(
    dialog.getByRole("textbox", { name: "Last date an Occurrence can fall on" }),
  ).toHaveValue("12/22/2026");
  await expect(dialog.getByText("It stays listed, with its history.")).toBeVisible();
  await expectAccessible(page);

  await fillDate(page, "Last date an Occurrence can fall on", "2027-01-31");
  await dialog.getByRole("button", { name: "End", exact: true }).click();
  await expect(page.getByText("Phone ends on Jan 31, 2027.")).toBeVisible();
  await expect(page.getByText(/^Ends Jan 31, 2027 · Matching window/)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Phone");

  await page.clock.setFixedTime(new Date("2027-02-05T10:00:00Z"));
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("PhoneEnded");
});

test("Edit sends only what changed, and a blank end removes it", async ({ page }) => {
  await page.goto(`${scheduled}/${ids.freelance}`);
  await expect(page.getByText(/^Ends Jul 31 ·/)).toBeVisible();
  await page.getByRole("button", { name: "Edit name, window and end…" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Freelance retainer" });
  await expectAccessible(page);
  await dialog.getByRole("textbox", { name: "Name" }).fill("Studio Norte");
  await dialog.getByRole("button", { name: "Save" }).click();

  await expect(page.getByText("Studio Norte is saved.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Studio NorteEnded");

  await page.getByRole("button", { name: "Edit name, window and end…" }).click();
  await page.getByRole("textbox", { name: "Ends on" }).fill("");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/^No end · Matching window/)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Studio Norte");
});

test("Delete is disabled while a Match shows; elsewhere a Matched one offers End it instead", async ({
  page,
}) => {
  await page.goto(`${scheduled}/${ids.rent}`);
  await expect(page.getByRole("button", { name: "Delete…" })).toBeDisabled();
  await expect(
    page.getByText(
      "Rent has Matched or Skipped Occurrences, so it can't be deleted. End it instead: it stops, and keeps its history.",
    ),
  ).toBeVisible();

  // From December on, no Occurrence read is settled, but the server still refuses.
  await page.getByRole("button", { name: "Later months" }).click();
  await page.getByRole("button", { name: "Delete…" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete Rent?" });
  await expect(
    confirm.getByText("Use this for a mistake. To stop it, End it instead."),
  ).toBeVisible();
  await expectAccessible(page);
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();

  const refused = page.getByRole("alertdialog", { name: "Rent can't be deleted" });
  await expect(refused).toBeVisible();
  await expectAccessible(page);
  await refused.getByRole("button", { name: "End it instead" }).click();
  await expect(page.getByRole("dialog", { name: "End Rent" })).toBeVisible();
});

test("deleting Gym, never settled, returns to the list without it", async ({ page }) => {
  await page.goto(`${scheduled}/${ids.gym}`);
  await page.getByRole("button", { name: "Delete…" }).click();
  await page
    .getByRole("alertdialog", { name: "Delete Gym?" })
    .getByRole("button", { name: "Delete", exact: true })
    .click();

  await expect(page.getByText("Gym is deleted.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Scheduled" })).toBeVisible();
  const list = page.getByRole("table", { name: "Scheduled transactions" });
  await expect(list.getByRole("link", { name: "Rent", exact: true })).toBeVisible();
  await expect(list.getByRole("link", { name: "Gym", exact: true })).toHaveCount(0);

  await page.goto(`${scheduled}/${ids.gym}`);
  await expect(page.getByText("This Scheduled transaction was deleted.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Scheduled transactions" })).toBeVisible();
});

test("Unmatch and Unskip return an Occurrence to its date-derived state, with Undo", async ({
  page,
}) => {
  await page.goto(`${scheduled}/${ids.rent}`);
  await occurrenceRow(page, "Nov 1").getByRole("button", { name: "Unmatch" }).click();
  await expect(page.getByText("Rent on Nov 1 is no longer Matched.")).toBeVisible();
  await expect(occurrenceRow(page, "Nov 1")).toContainText("Overdue");
  await expect(occurrenceRow(page, "Nov 1")).toContainText("Pick a Transaction…");
  // Oct 1 is now the latest settled.
  await expect(page.getByText(/Occurrences up to Oct 1 are settled/)).toBeVisible();

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(occurrenceRow(page, "Nov 1")).toContainText("Matched");

  await page.goto(`${scheduled}/${ids.freelance}`);
  await occurrenceRow(page, "Jul 1").getByRole("button", { name: "Unskip" }).click();
  await expect(page.getByText("Freelance retainer on Jul 1 is expected again.")).toBeVisible();
  await expect(occurrenceRow(page, "Jul 1")).toContainText("Overdue");
});

test("Confirm Matches Rent's suggestion; Pick lists the Transactions near it", async ({ page }) => {
  await page.goto(`${scheduled}/${ids.rent}`);
  await occurrenceRow(page, "Dec 1").getByRole("button", { name: "Pick a Transaction…" }).click();
  const pick = page.getByRole("dialog", { name: "Pick a Transaction for Rent on Dec 1" });
  await expect(pick.getByRole("table", { name: "Transactions" })).toBeVisible();
  await expect(pick.getByText("Fits").first()).toBeVisible();
  await expectAccessible(page);
  await pick.getByRole("button", { name: "Cancel" }).click();

  await occurrenceRow(page, "Dec 1").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Rent on Dec 1 is Matched.")).toBeVisible();
  await expect(occurrenceRow(page, "Dec 1")).toContainText(/Matched to \w{3} \d+ · \S/);
});
