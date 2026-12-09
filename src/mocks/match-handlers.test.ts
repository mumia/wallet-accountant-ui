// @vitest-environment node
import { describe, expect, it } from "vitest";

import { parseExactJson } from "../api/exact-json";
import type { components, Decimal } from "../api/schema.gen";
import { mockDb } from "../test/server";
import { mockUserId, type StoredTransaction, seededRealm } from "./db";

const api = "http://localhost/api";
const home = "0190f5f2-7c00-7000-8000-000000000001";
const main = "0190f5f2-7c00-7000-8000-000000000101";
const savings = "0190f5f2-7c00-7000-8000-000000000103";

type Match = components["schemas"]["Match"];
type TransferProblem = components["schemas"]["TransferProblem"];
type TransactionList = components["schemas"]["AccountTransactionPage"];

async function call(method: string, path: string, body?: string) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    ...(body === undefined ? {} : { body }),
  });
  const text = await response.text();
  return {
    status: response.status,
    location: response.headers.get("Location"),
    body: text === "" ? undefined : parseExactJson(text),
  };
}

const match = (...ids: string[]) =>
  call(
    "POST",
    `/realms/${seededRealm.id}/households/${home}/matches`,
    JSON.stringify({ transaction_ids: ids }),
  );

let next = 0;

/** Books a leg on `accountId` naming `counterpart`, In transit unless `extra` says otherwise. */
function addLeg(
  accountId: string,
  counterpart: string | undefined,
  amount: string,
  extra: Partial<StoredTransaction> = {},
): string {
  next += 1;
  const id = `0190f5f2-7c00-7000-8000-${String(900000000000 + next)}`;
  const state = mockDb.read();
  const leg: StoredTransaction = {
    transaction_id: id,
    booking_date: "2026-09-30",
    transaction_date: "2026-09-30",
    description: "Transfer",
    amount: { amount: amount as Decimal, currency: "EUR" },
    category_id: "account-transfer",
    category_name: "Account transfer",
    ...(counterpart === undefined ? {} : { counterpart_account_id: counterpart }),
    ...extra,
  };
  mockDb.write({
    ...state,
    transactions: {
      ...state.transactions,
      [accountId]: [...(state.transactions[accountId] ?? []), leg],
    },
  });
  return id;
}

const legOf = (accountId: string, id: string) =>
  mockDb.read().transactions[accountId]?.find(({ transaction_id }) => transaction_id === id);

describe("matchTransferLegs", () => {
  it("Matches two In transit legs in closed months: 201 with Location, legs in Account ID order", async () => {
    const out = addLeg(main, savings, "-500.00");
    const into = addLeg(savings, main, "500");

    // Sent Savings' first: the stored Match doesn't depend on the order.
    const { status, location, body } = await match(into, out);

    expect(status).toBe(201);
    const created = body as Match;
    expect(location).toBe(
      `/realms/${seededRealm.id}/households/${home}/matches/${created.match_id}`,
    );
    expect(created).toMatchObject({
      kind: "ACCOUNT_TRANSFER",
      legs: [
        { transaction_id: out, account_id: main },
        { transaction_id: into, account_id: savings },
      ],
      confirmed_by: mockUserId,
    });
    expect(legOf(main, out)?.match_id).toBe(created.match_id);
    expect(legOf(savings, into)?.match_id).toBe(created.match_id);
    const listed = (
      await call(
        "GET",
        `/realms/${seededRealm.id}/households/${home}/accounts/${main}/transactions?in_transit=true`,
      )
    ).body as TransactionList;
    expect(listed.items.map(({ transaction_id }) => transaction_id)).not.toContain(out);
  });

  it("answers 200 with the same Match for two legs already Matched to each other, in either order", async () => {
    const out = addLeg(main, savings, "-20.00");
    const into = addLeg(savings, main, "20.00");
    const created = (await match(out, into)).body as Match;

    const again = await match(into, out);

    expect(again.status).toBe(200);
    expect(again.body).toEqual(created);
  });

  it("refuses the same ID twice as NOT_A_MATCHING_LEG, naming no leg", async () => {
    const out = addLeg(main, savings, "-20.00");

    const { status, body } = await match(out, out);

    expect(status).toBe(422);
    expect(body).toEqual({
      type: "/problems/invalid-transfer",
      title: "Invalid Transfer",
      status: 422,
      detail: "The legs aren't the two sides of one Transfer.",
      reason: "NOT_A_MATCHING_LEG",
    });
  });

  it("refuses what isn't a Transfer leg as NOT_A_TRANSFER_LEG, naming the first sent", async () => {
    const leg = addLeg(main, savings, "-20.00");
    const categorised = addLeg(main, undefined, "-20.00");
    const reversal = addLeg(savings, main, "20.00", { reversal_of_transaction_id: leg });
    const unknown = "0190f5f2-7c00-7000-8000-0000000fffff";

    for (const [ids, named] of [
      [[leg, categorised], categorised],
      [[unknown, categorised], unknown],
      [[reversal, leg], reversal],
    ] as const) {
      const { status, body } = await match(...ids);
      expect(status).toBe(422);
      expect(body).toMatchObject({ reason: "NOT_A_TRANSFER_LEG", transaction_id: named });
    }
  });

  it("refuses a leg Matched to another or reversed as LEG_NOT_IN_TRANSIT, naming it", async () => {
    const out = addLeg(main, savings, "-20.00");
    const taken = addLeg(savings, main, "20.00", { match_id: "another-match" });
    const reversed = addLeg(savings, main, "20.00", { reversed_by_transaction_id: "its-reversal" });

    const first = await match(out, taken);
    const second = await match(reversed, out);

    expect(first.status).toBe(422);
    expect(first.body).toMatchObject({
      reason: "LEG_NOT_IN_TRANSIT",
      transaction_id: taken,
      detail: "The leg isn't In transit: it is Matched to another leg, or reversed.",
    });
    expect((second.body as TransferProblem).transaction_id).toBe(reversed);
  });

  it("checks NOT_A_TRANSFER_LEG before LEG_NOT_IN_TRANSIT", async () => {
    const taken = addLeg(savings, main, "20.00", { match_id: "another-match" });
    const categorised = addLeg(main, undefined, "-20.00");

    const { body } = await match(taken, categorised);

    expect(body).toMatchObject({ reason: "NOT_A_TRANSFER_LEG", transaction_id: categorised });
  });

  it("refuses legs that don't name each other's Account, or whose amounts aren't opposite", async () => {
    const out = addLeg(main, savings, "-20.00");
    const notOpposite = addLeg(savings, main, "21.00");
    const sameSign = addLeg(savings, main, "-20.00");
    const otherAccount = addLeg(savings, "0190f5f2-7c00-7000-8000-000000000102", "20.00");
    const otherCurrency = addLeg(savings, main, "20.00", {
      amount: { amount: "20.00", currency: "USD" },
    });

    for (const other of [notOpposite, sameSign, otherAccount, otherCurrency]) {
      const { status, body } = await match(out, other);
      expect(status).toBe(422);
      expect(body).toMatchObject({ reason: "NOT_A_MATCHING_LEG" });
      expect((body as TransferProblem).transaction_id).toBeUndefined();
    }
    expect(legOf(main, out)?.match_id).toBeUndefined();
  });

  it("answers 400 for anything but two IDs", async () => {
    const out = addLeg(main, savings, "-20.00");

    const { status } = await match(out);

    expect(status).toBe(400);
  });

  it("lists In transit legs from every month without booking_month", async () => {
    const september = addLeg(main, savings, "-20.00");
    const november = addLeg(main, savings, "-30.00", {
      booking_date: "2026-11-02",
      transaction_date: "2026-11-02",
    });

    const listed = (
      await call(
        "GET",
        `/realms/${seededRealm.id}/households/${home}/accounts/${main}/transactions?in_transit=true`,
      )
    ).body as TransactionList;

    expect(listed.items.map(({ transaction_id }) => transaction_id)).toEqual(
      expect.arrayContaining([september, november]),
    );
  });
});

describe("getMatch", () => {
  const getMatch = (matchId: string) =>
    call("GET", `/realms/${seededRealm.id}/households/${home}/matches/${matchId}`);

  it("answers each leg with its Account and Booking date", async () => {
    const out = addLeg(main, savings, "-30.00", {
      booking_date: "2026-10-31",
      transaction_date: "2026-10-31",
    });
    const into = addLeg(savings, main, "30.00", {
      booking_date: "2026-11-02",
      transaction_date: "2026-11-02",
    });
    const created = (await match(out, into)).body as Match;

    const { status, body } = await getMatch(created.match_id);

    expect(status).toBe(200);
    expect(body).toEqual(created);
    expect((body as Match).legs).toEqual([
      { transaction_id: out, account_id: main, booking_date: "2026-10-31" },
      { transaction_id: into, account_id: savings, booking_date: "2026-11-02" },
    ]);
  });

  it("answers 404 once a leg is reversed, and for an unknown Match", async () => {
    const out = addLeg(main, savings, "-40.00", {
      booking_date: "2026-11-10",
      transaction_date: "2026-11-10",
    });
    const into = addLeg(savings, main, "40.00", {
      booking_date: "2026-11-10",
      transaction_date: "2026-11-10",
    });
    const created = (await match(out, into)).body as Match;
    expect(
      (
        await call(
          "POST",
          `/realms/${seededRealm.id}/households/${home}/transactions/${out}/reverse`,
        )
      ).status,
    ).toBe(201);

    expect((await getMatch(created.match_id)).status).toBe(404);
    expect((await getMatch(crypto.randomUUID())).status).toBe(404);
  });
});

describe("unmatchTransferLegs", () => {
  const unmatch = (matchId: string) =>
    call("DELETE", `/realms/${seededRealm.id}/households/${home}/matches/${matchId}`);
  const listed = async (accountId: string) =>
    (
      (
        await call(
          "GET",
          `/realms/${seededRealm.id}/households/${home}/accounts/${accountId}/transactions?booking_month=2026-09&limit=200`,
        )
      ).body as TransactionList
    ).items;

  /** Adds a cash Account to the Household, open in November. */
  function addCash(name: string): string {
    next += 1;
    const accountId = `0190f5f2-7c00-7000-8000-${String(800000000000 + next)}`;
    const state = mockDb.read();
    mockDb.write({
      ...state,
      accounts: {
        ...state.accounts,
        [home]: [
          ...(state.accounts[home] ?? []),
          {
            account_id: accountId,
            name,
            kind: "CASH",
            currency: "EUR",
            start_date: "2026-01-01",
            awaiting_first_statement_import: false,
            balance: { amount: "0", currency: "EUR" },
            open_month: "2026-11",
            pending: 0,
            suspected_duplicates: 0,
          },
        ],
      },
    });
    return accountId;
  }

  it("lists match_inseparable exactly with match_id", async () => {
    const out = addLeg(main, savings, "-60.00");
    const into = addLeg(savings, main, "60.00");
    const alone = addLeg(main, savings, "-61.00");
    await match(out, into);

    const rows = await listed(main);

    expect(rows.find(({ transaction_id }) => transaction_id === out)?.match_inseparable).toBe(
      false,
    );
    expect(rows.find(({ transaction_id }) => transaction_id === alone)).not.toHaveProperty(
      "match_inseparable",
    );
  });

  it("Unmatches in a closed month: 204, both legs In transit, the Match gone", async () => {
    // Savings' September is closed.
    const out = addLeg(main, savings, "-70.00");
    const into = addLeg(savings, main, "70.00");
    const created = (await match(out, into)).body as Match;

    expect((await unmatch(created.match_id)).status).toBe(204);

    expect(legOf(main, out)?.match_id).toBeUndefined();
    expect(legOf(savings, into)?.match_id).toBeUndefined();
    expect(
      (
        await call(
          "GET",
          `/realms/${seededRealm.id}/households/${home}/matches/${created.match_id}`,
        )
      ).status,
    ).toBe(404);
    expect((await unmatch(created.match_id)).status).toBe(404);
    expect((await match(out, into)).status).toBe(201);
  });

  it("answers 404 for an unknown Match", async () => {
    expect((await unmatch(crypto.randomUUID())).status).toBe(404);
  });

  it.each([
    ["a cash leg an Accept as Transfer recorded", "bankLeg"],
    ["cash ↔ cash", "cashCash"],
  ])("refuses %s with 409, flagged inseparable on both legs", async (_name, kind) => {
    const wallet = addCash("Wallet");
    const other = kind === "cashCash" ? addCash("Jar") : main;
    const matchId = crypto.randomUUID();
    const out = addLeg(other, wallet, "-80.00", { match_id: matchId });
    const into = addLeg(wallet, other, "80.00", {
      match_id: matchId,
      ...(kind === "bankLeg" ? { created_by_transfer: true } : {}),
    });

    const { status, body } = await unmatch(matchId);

    expect(status).toBe(409);
    expect(body).toMatchObject({ type: "/problems/match-inseparable", status: 409 });
    expect(legOf(wallet, into)?.match_id).toBe(matchId);
    for (const [accountId, id] of [
      [other, out],
      [wallet, into],
    ] as const) {
      expect(
        (await listed(accountId)).find(({ transaction_id }) => transaction_id === id)
          ?.match_inseparable,
      ).toBe(true);
    }
  });

  it("lists old rows without match_inseparable, as a backend before v0.17.0", async () => {
    const out = addLeg(main, savings, "-90.00");
    const into = addLeg(savings, main, "90.00");
    await match(out, into);
    mockDb.write({ ...mockDb.read(), oldRows: true });

    const row = (await listed(main)).find(({ transaction_id }) => transaction_id === out);

    mockDb.write({ ...mockDb.read(), oldRows: false });
    expect(row?.match_id).toBeDefined();
    expect(row).not.toHaveProperty("match_inseparable");
  });
});
