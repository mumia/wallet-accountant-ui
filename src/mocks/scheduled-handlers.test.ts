// @vitest-environment node
// The Scheduled transaction and Forecast handlers over Home's fixtures
// (src/mocks/scheduled-fixtures.ts), on the test db's day: 2026-11-22.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { parseExactJson } from "../api/exact-json";
import type { components } from "../api/schema.gen";
import { fixtureToday, mockDb } from "../test/server";
import { fixtureScheduledIds as ids, missingPaymentNotificationId } from "./scheduled-fixtures";
import { occurrenceUnmatchDelay } from "./transaction-handlers";
import { seededRealm } from "./db";

type Occurrence = components["schemas"]["Occurrence"];
type OccurrenceList = components["schemas"]["OccurrenceList"];
type OccurrenceMatchResultList = components["schemas"]["OccurrenceMatchResultList"];
type ScheduledTransaction = components["schemas"]["ScheduledTransaction"];
type AccountTransactionPage = components["schemas"]["AccountTransactionPage"];
type NotificationList = components["schemas"]["NotificationList"];
type Forecast = components["schemas"]["Forecast"];

const api = "http://localhost/api";
const home = `/realms/${seededRealm.id}/households/0190f5f2-7c00-7000-8000-000000000001`;
const main = "0190f5f2-7c00-7000-8000-000000000101";
const creditCard = "0190f5f2-7c00-7000-8000-000000000102";
const savings = "0190f5f2-7c00-7000-8000-000000000103";

interface Reply<T> {
  status: number;
  body: T;
  text: string;
}

/** Sends `body` as written, so amounts stay exact JSON numbers. */
async function call<T>(method: string, path: string, body?: string): Promise<Reply<T>> {
  const response = await fetch(`${api}${home}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    ...(body === undefined ? {} : { body }),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (text === "" ? undefined : parseExactJson(text)) as T,
    text,
  };
}

const workList = async () => (await call<OccurrenceList>("GET", "/occurrences")).body.items;
const rentOf = (items: Occurrence[], date: string) =>
  items.find((item) => item.scheduled_transaction_id === ids.rent && item.date === date);

beforeAll(() => {
  // States and suggestions are worked out against today.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${fixtureToday}T10:00:00Z`) });
  mockDb.reset();
});

afterAll(() => {
  vi.useRealTimers();
});

describe("Home's fixtures", () => {
  it("make a work list with Overdue, Due and Upcoming Occurrences, two of them suggested", async () => {
    const items = await workList();
    expect(
      items.map(({ name, date, state, suggestion }) => [
        name,
        date,
        state,
        suggestion?.description,
      ]),
    ).toEqual([
      ["Salary", "2026-10-20", "OVERDUE", undefined],
      ["Rent", "2026-11-01", "OVERDUE", "Rent"],
      ["Salary", "2026-11-20", "DUE", undefined],
      ["Gym", "2026-11-21", "DUE", "BASIC-FIT"],
      ["To Savings", "2026-11-26", "UPCOMING", undefined],
      ["Phone", "2026-11-29", "UPCOMING", undefined],
      ["Rent", "2026-12-01", "UPCOMING", undefined],
      ["Salary", "2026-12-20", "UPCOMING", undefined],
      ["Gym", "2026-12-21", "UPCOMING", undefined],
    ]);
    expect(items.find(({ name }) => name === "To Savings")?.counterpart_account_id).toBe(savings);
  });

  it("list Rent's two terms and its Matched history", async () => {
    const rent = (await call<ScheduledTransaction>("GET", `/scheduled-transactions/${ids.rent}`))
      .body;
    expect(rent.terms.map(({ from_date, amount }) => [from_date, amount.amount])).toEqual([
      ["2026-01-01", "-1150.00"],
      ["2027-01-01", "-1200.00"],
    ]);
    expect(rent.next_occurrence).toBe("2026-12-01");
    const occurrences = (
      await call<OccurrenceList>(
        "GET",
        `/scheduled-transactions/${ids.rent}/occurrences?from=2026-01-01&until=2027-01-31`,
      )
    ).body.items;
    expect(occurrences.map(({ state }) => state)).toEqual([
      ...Array<string>(10).fill("MATCHED"),
      "OVERDUE",
      "UPCOMING",
      "UPCOMING",
    ]);
    expect(occurrences.at(-1)?.expected_amount.amount).toBe("-1200.00");
  });

  it("list the Scheduled transactions by name, the ended one with its end", async () => {
    const { body } = await call<{ items: ScheduledTransaction[] }>(
      "GET",
      "/scheduled-transactions",
    );
    expect(body.items.map(({ name }) => name)).toEqual([
      "Car insurance",
      "Freelance retainer",
      "Gym",
      "Phone",
      "Rent",
      "Salary",
      "To Savings",
    ]);
    const freelance = body.items.find(({ name }) => name === "Freelance retainer");
    expect(freelance?.end_date).toBe("2026-06-30");
    expect(freelance?.next_occurrence).toBeUndefined();
    const intoSavings = await call<{ items: ScheduledTransaction[] }>(
      "GET",
      `/scheduled-transactions?account_id=${savings}`,
    );
    expect(intoSavings.body.items.map(({ name }) => name)).toEqual(["To Savings"]);
  });

  it("hold a MISSING_PAYMENT Notification for the Overdue Salary", async () => {
    const { body } = await call<NotificationList>("GET", "/notifications");
    expect(body.items.find(({ kind }) => kind === "MISSING_PAYMENT")).toEqual({
      notification_id: missingPaymentNotificationId,
      kind: "MISSING_PAYMENT",
      scheduled_transaction_id: ids.salary,
      account_id: main,
      occurrence_date: "2026-10-20",
      expected_amount: { amount: "3000.00", currency: "EUR" },
      name: "Salary",
      created_at: "2026-10-26T00:12:09Z",
      read: false,
    });
  });
});

describe("Matching", () => {
  it("badges Matched Transactions in the Account's list", async () => {
    const { body } = await call<AccountTransactionPage>(
      "GET",
      `/accounts/${main}/transactions?booking_month=2026-10`,
    );
    const rent = body.items.find(({ description }) => description === "Rent");
    expect(rent?.scheduled_match).toEqual({
      scheduled_transaction_id: ids.rent,
      name: "Rent",
      occurrence_date: "2026-10-01",
    });
    expect(body.items.filter(({ scheduled_match }) => scheduled_match !== undefined)).toHaveLength(
      1,
    );
  });

  it("confirms all, and Unmatches a moment after its Transaction is reversed", async () => {
    const suggested = rentOf(await workList(), "2026-11-01")?.suggestion;
    const gym = (await workList()).find(({ name }) => name === "Gym");
    const confirmed = await call<OccurrenceMatchResultList>(
      "POST",
      "/occurrence-matches",
      JSON.stringify({
        items: [
          {
            scheduled_transaction_id: ids.rent,
            date: "2026-11-01",
            transaction_id: suggested?.transaction_id,
          },
          {
            scheduled_transaction_id: ids.gym,
            date: "2026-11-21",
            transaction_id: suggested?.transaction_id,
          },
          {
            scheduled_transaction_id: "0190f5f2-7c00-7000-8000-00000000dead",
            date: "2026-11-21",
            transaction_id: gym?.suggestion?.transaction_id,
          },
        ],
      }),
    );
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.items.map(({ outcome }) => outcome)).toEqual([
      "MATCHED",
      "TRANSACTION_ALREADY_MATCHED",
      "NOT_FOUND",
    ]);
    expect(rentOf(await workList(), "2026-11-01")).toBeUndefined();

    const reversed = await call<{ scheduled_match?: unknown }>(
      "POST",
      `/transactions/${suggested?.transaction_id ?? ""}/reverse`,
    );
    expect(reversed.status).toBe(201);
    // Eventual, as the backend's: still Matched straight after.
    expect(rentOf(await workList(), "2026-11-01")).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, occurrenceUnmatchDelay + 100));
    expect(rentOf(await workList(), "2026-11-01")).toMatchObject({ state: "OVERDUE" });
    expect(rentOf(await workList(), "2026-11-01")?.suggestion).toBeUndefined();
  });

  it("answers the refusals with the backend's statuses and problems", async () => {
    const gym = (await workList()).find(({ name }) => name === "Gym");
    const notACandidate = await call(
      "PUT",
      `/scheduled-transactions/${ids.salary}/occurrences/2026-11-20/match`,
      JSON.stringify({ transaction_id: gym?.suggestion?.transaction_id }),
    );
    expect(notACandidate).toMatchObject({
      status: 422,
      body: {
        type: "/problems/invalid-occurrence-match",
        title: "Invalid Occurrence match",
        status: 422,
        reason: "NOT_A_CANDIDATE",
      },
    });
    const skippedRent = await call(
      "PUT",
      `/scheduled-transactions/${ids.rent}/occurrences/2026-10-01/skip`,
    );
    expect(skippedRent).toMatchObject({
      status: 409,
      body: {
        reason: "OCCURRENCE_SETTLED",
        detail: "The Occurrence is already Matched to another Transaction, or Skipped.",
      },
    });
    const noSuch = await call(
      "PUT",
      `/scheduled-transactions/${ids.rent}/occurrences/2026-10-02/skip`,
    );
    expect(noSuch).toMatchObject({ status: 422, body: { reason: "NO_SUCH_OCCURRENCE" } });
  });

  it("Skips and Unskips", async () => {
    const path = `/scheduled-transactions/${ids.salary}/occurrences/2026-10-20/skip`;
    const skipped = await call<Occurrence>("PUT", path);
    expect(skipped.status).toBe(200);
    expect(skipped.body.state).toBe("SKIPPED");
    expect((await workList()).map(({ date }) => date)).not.toContain("2026-10-20");
    expect((await call("DELETE", path)).status).toBe(204);
    expect((await call("DELETE", path)).status).toBe(204);
    expect((await workList())[0]).toMatchObject({ date: "2026-10-20", state: "OVERDUE" });
  });
});

describe("Scheduled transaction commands", () => {
  it("create one, the defaults read back filled in", async () => {
    const created = await call<ScheduledTransaction>(
      "POST",
      "/scheduled-transactions",
      `{"name":" Water ","account_id":"${main}","category_id":"${await categoryId("Housing")}",` +
        `"amount":{"amount":-30.00,"currency":"EUR"},"recurrence":{"kind":"MONTHLY","interval":0,"day_of_month":0},` +
        `"start_date":"2026-12-15","occurrences":2}`,
    );
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      name: "Water",
      matching_window_days: 5,
      end_date: "2027-01-15",
      next_occurrence: "2026-12-15",
      terms: [
        {
          amount: { amount: "-30.00", currency: "EUR" },
          tolerance: { amount: "0.00", currency: "EUR" },
          recurrence: { kind: "MONTHLY", interval: 1, day_of_month: 15 },
        },
      ],
    });
    // Amounts leave as exact JSON numbers, as the backend sends them.
    expect(created.text).toContain('"amount":-30.00');
  });

  it("refuse with the backend's problems word for word", async () => {
    const blank = await call(
      "POST",
      "/scheduled-transactions",
      `{"name":"  ","account_id":"${main}","category_id":"${await categoryId("Housing")}",` +
        `"amount":{"amount":-30.00,"currency":"EUR"},"recurrence":{"kind":"ONCE"},"start_date":"2026-12-15"}`,
    );
    expect(blank).toMatchObject({
      status: 422,
      body: {
        type: "/problems/invalid-scheduled-transaction",
        title: "Invalid Scheduled transaction",
        status: 422,
        detail: "A Scheduled transaction's name can't be blank.",
        reason: "BLANK_NAME",
      },
    });
    const settled = await call(
      "POST",
      `/scheduled-transactions/${ids.rent}/changes`,
      `{"from_date":"2026-10-01","category_id":"${await categoryId("Rent")}",` +
        `"amount":{"amount":-1300.00,"currency":"EUR"},"recurrence":{"kind":"MONTHLY"}}`,
    );
    expect(settled).toMatchObject({ status: 422, body: { reason: "SETTLED_OCCURRENCE" } });
    const internal = await call(
      "POST",
      "/scheduled-transactions",
      `{"name":"X","account_id":"${main}","category_id":"${await categoryId("Account transfer")}",` +
        `"amount":{"amount":-30.00,"currency":"EUR"},"recurrence":{"kind":"ONCE"},"start_date":"2026-12-15"}`,
    );
    expect(internal.body).toEqual({
      type: "/problems/internal-category",
      title: "Internal Category",
      status: 422,
      detail:
        "Only an Income or Expense Category can be scheduled; Internal Categories belong to the system.",
    });
  });

  it("refuse to delete one ever settled, and delete one never settled", async () => {
    const refused = await call("DELETE", `/scheduled-transactions/${ids.rent}`);
    expect(refused).toEqual({
      status: 409,
      text: expect.any(String) as string,
      body: {
        type: "/problems/scheduled-transaction-settled",
        title: "Scheduled transaction settled",
        status: 409,
        detail:
          "One of its Occurrences was Matched or Skipped, so it can't be deleted: set its end date instead.",
      },
    });
    expect((await call("DELETE", `/scheduled-transactions/${ids.gym}`)).status).toBe(204);
    expect((await call("GET", `/scheduled-transactions/${ids.gym}`)).status).toBe(404);
    expect((await call("DELETE", `/scheduled-transactions/${ids.gym}`)).status).toBe(404);
  });

  it("end one by its end date, and remove the end with null", async () => {
    const path = `/scheduled-transactions/${ids.salary}`;
    const ended = await call<ScheduledTransaction>("PATCH", path, '{"end_date":"2026-11-25"}');
    expect(ended.body.end_date).toBe("2026-11-25");
    expect(ended.body.next_occurrence).toBeUndefined();
    const again = await call<ScheduledTransaction>("PATCH", path, '{"end_date":null}');
    expect(again.body.end_date).toBeUndefined();
    expect(again.body.next_occurrence).toBe("2026-12-20");
    const early = await call(
      "PATCH",
      `/scheduled-transactions/${ids.phone}`,
      '{"end_date":"2026-11-28"}',
    );
    expect(early).toMatchObject({ status: 422, body: { reason: "END_BEFORE_START" } });
  });

  it("refuse an until out of range with a 400", async () => {
    expect((await call("GET", "/occurrences?until=2026-11-21")).status).toBe(400);
    expect(
      (
        await call(
          "GET",
          `/scheduled-transactions/${ids.rent}/occurrences?from=2026-01-01&until=2028-01-02`,
        )
      ).status,
    ).toBe(400);
  });
});

describe("the Forecast", () => {
  it("runs a year from today, with no series for an Account awaiting its first import", async () => {
    const { status, body } = await call<Forecast>("GET", "/forecast");
    expect(status).toBe(200);
    expect(body.from).toBe(fixtureToday);
    expect(body.until).toBe("2027-11-22");
    expect(body.not_converted).toEqual([]);
    const card = body.accounts.find(({ account_id }) => account_id === creditCard);
    expect(card).toMatchObject({ series: [] });
    expect(card?.balance).toBeUndefined();
    const mainForecast = body.accounts.find(({ account_id }) => account_id === main);
    expect(mainForecast?.series).toHaveLength(366);
    expect(body.total.series).toHaveLength(366);
  });
});

async function categoryId(name: string): Promise<string> {
  const { body } = await call<{ items: components["schemas"]["CategoryNode"][] }>(
    "GET",
    "/categories",
  );
  const find = (nodes: components["schemas"]["CategoryNode"][]): string | undefined => {
    for (const node of nodes) {
      if (node.name === name) {
        return node.category_id;
      }
      const found = find(node.children ?? []);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  };
  return find(body.items) ?? "";
}
