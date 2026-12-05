// Home's Scheduled transactions, dated relative to today, so `dev:mock` always
// shows a live work list and Forecast, and e2e (which pins the clock) knows
// the dates from its clock. Main's Rent rows on the 1st (`mainTransactions`
// in src/mocks/db.ts) are reused as Rent's bank rows; a month without one gets
// a generated row, so on a clock in November 2026 Main's Transactions stay
// exactly as they were.
import type { components, Decimal } from "../api/schema.gen";
import type { MockState, StoredTransaction } from "./db";
import {
  addDays,
  addMonths,
  occurrencesBetween,
  type ScheduledRecord,
  type StoredTerm,
} from "./scheduled";

type Category = components["schemas"]["Category"];
type Notification = components["schemas"]["Notification"];

const fixed = (n: number) => `0190f5f2-7c00-7000-8000-${n.toString(16).padStart(12, "0")}`;

/** The fixtures' Scheduled transaction IDs. */
export const fixtureScheduledIds = {
  rent: fixed(0xf01),
  salary: fixed(0xf02),
  phone: fixed(0xf03),
  gym: fixed(0xf04),
  toSavings: fixed(0xf05),
  carInsurance: fixed(0xf06),
  freelance: fixed(0xf07),
} as const;

/** Sport: the Gym's Category, a root with no Budget. */
export const sportCategoryId = fixed(0xe02);

/** The `MISSING_PAYMENT` Notification's ID: a UUIDv5, as the backend's are. */
export const missingPaymentNotificationId = "b841d7c6-433e-5012-bdea-319917c1920f";

const firstOfMonth = (date: string) => `${date.slice(0, 8)}01`;
const withDay = (date: string, day: number) => `${date.slice(0, 8)}${String(day).padStart(2, "0")}`;
const monthly = (day: number): StoredTerm["recurrence"] => ({
  kind: "MONTHLY",
  interval: 1,
  day_of_month: day,
});
const eur = (amount: string) => amount as Decimal;

/**
 * `state` (the `household` scenario) with Home's Scheduled transactions on
 * `today`, M being today's month:
 * - **Rent**: −1,150.00 on the 1st (tolerance 5.00, Party Lisbon Lettings,
 *   Category Rent) from 14 months before M (not before Main's start date),
 *   −1,200.00 from M + 2. Matched up to last month; this month's bank row
 *   is suggested.
 * - **Salary**: 3,000.00 on the 20th from last month; last month's is
 *   Overdue with no suggestion (Main's salary rows are 3,200.00), and has a
 *   `MISSING_PAYMENT` Notification.
 * - **Phone**: −20.00 monthly from today + 7 days: Upcoming.
 * - **Gym**: −35.00 monthly from yesterday, recorded today: Due, with
 *   yesterday's Basic-Fit row suggested by its Party. Never settled.
 * - **To Savings**: a Scheduled Transfer of −200.00 on the 26th, from the
 *   next 26th.
 * - **Car insurance**: −310.00 (tolerance 10.00) yearly from today + 45 days.
 * - **Freelance retainer**: 400.00 on the 1st from M − 8, ended at the end
 *   of M − 5, every Occurrence Skipped.
 */
export function withHomeScheduled(state: MockState, householdId: string, today: string): MockState {
  const accounts = state.accounts[householdId] ?? [];
  const main = accounts.find(({ name }) => name === "Main");
  const savings = accounts.find(({ name }) => name === "Savings");
  const categories = state.categories[householdId] ?? [];
  if (main === undefined || savings === undefined) {
    return state;
  }
  const sport: Category = { category_id: sportCategoryId, name: "Sport", kind: "EXPENSE" };
  const all = [...categories, sport];
  const category = (name: string) => {
    const found = all.find((candidate) => candidate.name === name);
    if (found === undefined) {
      throw new Error(`No Category ${name}`);
    }
    return found;
  };
  const month = firstOfMonth(today);
  const ledger: StoredTransaction[] = [...(state.transactions[main.account_id] ?? [])];
  let generated = 0;
  const row = (date: string, description: string, amount: string, named: string, party: string) => {
    generated += 1;
    const { category_id, name } = category(named);
    const transaction: StoredTransaction = {
      transaction_id: fixed(0xf100 + generated),
      booking_date: date,
      transaction_date: date,
      description,
      amount: { amount: eur(amount), currency: main.currency },
      category_id,
      category_name: name,
      party,
    };
    ledger.push(transaction);
    return transaction;
  };

  // Rent, its bank rows reused or generated.
  const rentCategory = category("Rent");
  const rentTerm = (from: string, amount: string): StoredTerm => ({
    from_date: from,
    amount: eur(amount),
    tolerance: eur("5.00"),
    category_id: rentCategory.category_id,
    party: "Lisbon Lettings",
    recurrence: monthly(1),
  });
  const rentStart = [addMonths(month, -14), firstOfMonth(main.start_date)].sort().at(-1) ?? month;
  const rent: ScheduledRecord = {
    scheduled_transaction_id: fixtureScheduledIds.rent,
    name: "Rent",
    account_id: main.account_id,
    currency: main.currency,
    matching_window_days: 5,
    terms: [rentTerm(rentStart, "-1150.00"), rentTerm(addMonths(month, 2), "-1200.00")],
    settlements: [],
    ever_settled: true,
  };
  const used = new Set<string>();
  const rentRow = (date: string) => {
    const found = ledger.find(
      (candidate) =>
        !used.has(candidate.transaction_id) &&
        candidate.category_id === rentCategory.category_id &&
        candidate.amount.amount === "-1150.00" &&
        candidate.reversed_by_transaction_id === undefined &&
        candidate.reversal_of_transaction_id === undefined &&
        Math.abs(Date.parse(candidate.transaction_date) - Date.parse(date)) <= 5 * 86_400_000,
    );
    const chosen =
      found ??
      row(
        [withDay(date, 2), today].sort()[0] ?? date,
        "TRF LISBON LETTINGS",
        "-1150.00",
        "Rent",
        "Lisbon Lettings",
      );
    used.add(chosen.transaction_id);
    return chosen;
  };
  for (const { date } of occurrencesBetween(rent, rentStart, addDays(month, -1))) {
    rent.settlements.push({ date, kind: "MATCHED", transaction_id: rentRow(date).transaction_id });
  }
  // This month's: left for the suggestion.
  rentRow(month);

  // Gym, with yesterday's row.
  const yesterday = addDays(today, -1);
  row(yesterday, "BASIC-FIT", "-35.00", "Uncategorised", "Basic-Fit");

  const lastMonth = addMonths(month, -1);
  const salaryDate = withDay(lastMonth, 20);
  const phoneStart = addDays(today, 7);
  const nextTwentySixth =
    withDay(today, 26) >= today ? withDay(today, 26) : withDay(addMonths(month, 1), 26);
  const term = (
    from: string,
    amount: string,
    rest: Partial<StoredTerm> & Pick<StoredTerm, "recurrence">,
  ): StoredTerm => ({ from_date: from, amount: eur(amount), tolerance: eur("0.00"), ...rest });
  const record = (
    id: string,
    name: string,
    terms: StoredTerm[],
    extra: Partial<ScheduledRecord> = {},
  ): ScheduledRecord => ({
    scheduled_transaction_id: id,
    name,
    account_id: main.account_id,
    currency: main.currency,
    matching_window_days: 5,
    terms,
    settlements: [],
    ever_settled: false,
    ...extra,
  });
  const freelanceStart = addMonths(month, -8);
  const freelance = record(
    fixtureScheduledIds.freelance,
    "Freelance retainer",
    [
      term(freelanceStart, "400.00", {
        category_id: category("Salary").category_id,
        party: "Studio Norte",
        recurrence: monthly(1),
      }),
    ],
    { end_date: addDays(addMonths(month, -4), -1), ever_settled: true },
  );
  freelance.settlements = occurrencesBetween(freelance, freelanceStart, today).map(({ date }) => ({
    date,
    kind: "SKIPPED" as const,
  }));

  const scheduled: ScheduledRecord[] = [
    rent,
    record(fixtureScheduledIds.salary, "Salary", [
      term(salaryDate, "3000.00", {
        category_id: category("Salary").category_id,
        party: "ACME Lda",
        recurrence: monthly(20),
      }),
    ]),
    record(fixtureScheduledIds.phone, "Phone", [
      term(phoneStart, "-20.00", {
        category_id: category("Housing").category_id,
        party: "MEO",
        recurrence: monthly(Number(phoneStart.slice(8, 10))),
      }),
    ]),
    record(fixtureScheduledIds.gym, "Gym", [
      term(yesterday, "-35.00", {
        category_id: sportCategoryId,
        party: "Basic-Fit",
        recurrence: monthly(Number(yesterday.slice(8, 10))),
      }),
    ]),
    record(fixtureScheduledIds.toSavings, "To Savings", [
      term(nextTwentySixth, "-200.00", {
        counterpart_account_id: savings.account_id,
        recurrence: monthly(26),
      }),
    ]),
    record(fixtureScheduledIds.carInsurance, "Car insurance", [
      term(addDays(today, 45), "-310.00", {
        tolerance: eur("10.00"),
        category_id: category("Car insurance").category_id,
        recurrence: { kind: "YEARLY" },
      }),
    ]),
    freelance,
  ];

  const missingPayment: Notification = {
    notification_id: missingPaymentNotificationId,
    kind: "MISSING_PAYMENT",
    scheduled_transaction_id: fixtureScheduledIds.salary,
    account_id: main.account_id,
    occurrence_date: salaryDate,
    expected_amount: { amount: eur("3000.00"), currency: main.currency },
    name: "Salary",
    // The hourly sweep after it turned Overdue.
    created_at: `${addDays(salaryDate, 6)}T00:12:09Z`,
    read: false,
  };
  const notifications = [...(state.notifications?.[householdId] ?? []), missingPayment].sort(
    (a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0),
  );

  return {
    ...state,
    categories: { ...state.categories, [householdId]: all },
    transactions: {
      ...state.transactions,
      [main.account_id]: ledger.sort((a, b) => a.booking_date.localeCompare(b.booking_date)),
    },
    scheduled: { ...state.scheduled, [householdId]: scheduled },
    notifications: { ...state.notifications, [householdId]: notifications },
  };
}
