// @vitest-environment node
import { describe, expect, it } from "vitest";

import { parseExactJson } from "../api/exact-json";
import type { components } from "../api/schema.gen";
import { mockDb } from "../test/server";
import { seededRealm } from "./db";

const api = "http://localhost/api";
const home = "0190f5f2-7c00-7000-8000-000000000001";
const main = "0190f5f2-7c00-7000-8000-000000000101";
const savings = "0190f5f2-7c00-7000-8000-000000000103";
/** Main's Pending "Café de Jaren", −18.00, on 2026-11-19 (src/mocks/db.ts). */
const cafeRow = "0190f5f2-7c00-7000-8000-000000000507";

type Account = components["schemas"]["Account"];
type AccountTransaction = components["schemas"]["AccountTransaction"];
type ImportedTransaction = components["schemas"]["ImportedTransaction"];
type TransferSuggestionList = components["schemas"]["TransferSuggestionList"];

async function call(method: string, path: string, body?: string) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    ...(body === undefined ? {} : { body }),
  });
  return { status: response.status, body: parseExactJson(await response.text()) };
}

/** A cash Account counted at 40.00 on `startDate`, November 1, 2026 unless given. */
async function addCash(name = "Wallet", currency = "EUR", startDate = "2026-11-01") {
  const { body } = await call(
    "POST",
    `/realms/${seededRealm.id}/households/${home}/accounts`,
    `{"name":"${name}","kind":"CASH","currency":"${currency}","start_date":"${startDate}","opening_count":{"amount":40.00,"currency":"${currency}"},"opening_count_confirmation":{"amount":40.00,"currency":"${currency}"}}`,
  );
  return (body as Account).account_id;
}

/** A Transfer leg noted by hand on the cash Account, In transit until Matched. */
async function noteLeg(cash: string, date: string, amount = "18", counterpart = main) {
  const { body } = await call(
    "POST",
    `/realms/${seededRealm.id}/households/${home}/accounts/${cash}/transactions`,
    `{"date":"${date}","amount":{"amount":${amount},"currency":"EUR"},"description":"ATM","counterpart_account_id":"${counterpart}"}`,
  );
  return body as AccountTransaction;
}

const suggestions = (cash: string, row = cafeRow) =>
  call(
    "GET",
    `/realms/${seededRealm.id}/households/${home}/imported-transactions/${row}/transfer-suggestions?account_id=${cash}`,
  );

const accept = (body: string, row = cafeRow) =>
  call(
    "POST",
    `/realms/${seededRealm.id}/households/${home}/imported-transactions/${row}/accept`,
    body,
  );

const transactionsOfMonth = async (accountId: string, month: string) =>
  (
    (
      await call(
        "GET",
        `/realms/${seededRealm.id}/households/${home}/accounts/${accountId}/transactions?booking_month=${month}&limit=200`,
      )
    ).body as { items: AccountTransaction[] }
  ).items;

const transactionsOf = (accountId: string) => transactionsOfMonth(accountId, "2026-11");

const balanceOf = async (accountId: string) =>
  (
    (await call("GET", `/realms/${seededRealm.id}/households/${home}/accounts/${accountId}`))
      .body as Account
  ).balance;

const rowState = async (row = cafeRow) => {
  const { body } = await call(
    "GET",
    `/realms/${seededRealm.id}/households/${home}/accounts/${main}/imported-transactions?state=PENDING`,
  );
  return (body as { items: ImportedTransaction[] }).items.some(
    ({ imported_transaction_id }) => imported_transaction_id === row,
  )
    ? "PENDING"
    : "not pending";
};

describe("GET …/transfer-suggestions", () => {
  it("lists In transit legs naming the row's Account with the opposite amount, within 7 days, closest first", async () => {
    const wallet = await addCash();
    const later = await noteLeg(wallet, "2026-11-21");
    const closest = await noteLeg(wallet, "2026-11-18");
    await noteLeg(wallet, "2026-11-11"); // 8 days before
    await noteLeg(wallet, "2026-11-19", "17"); // another amount
    await noteLeg(wallet, "2026-11-19", "-18"); // the same sign as the row
    await noteLeg(wallet, "2026-11-19", "18", savings); // another Counterpart

    const { status, body } = await suggestions(wallet);

    expect(status).toBe(200);
    const { legs, imported_transactions } = body as TransferSuggestionList;
    expect(imported_transactions).toEqual([]);
    expect(legs.map(({ transaction_id }) => transaction_id)).toEqual([
      closest.transaction_id,
      later.transaction_id,
    ]);
    expect(legs[0]).toMatchObject({
      account_id: wallet,
      counterpart_account_id: main,
      amount: { amount: "18.00", currency: "EUR" },
    });
  });

  it("looks on every cash Account in the row's currency when none is named", async () => {
    const wallet = await addCash();
    const purse = await addCash("Purse");
    await addCash("Dollars", "USD");
    const inWallet = await noteLeg(wallet, "2026-11-18");
    const inPurse = await noteLeg(purse, "2026-11-19");

    const { status, body } = await call(
      "GET",
      `/realms/${seededRealm.id}/households/${home}/imported-transactions/${cafeRow}/transfer-suggestions`,
    );

    expect(status).toBe(200);
    const { legs } = body as TransferSuggestionList;
    expect(legs.map(({ transaction_id, account_id }) => [transaction_id, account_id])).toEqual([
      [inPurse.transaction_id, purse],
      [inWallet.transaction_id, wallet],
    ]);
  });

  it("leaves out a leg already Matched", async () => {
    const wallet = await addCash();
    const leg = await noteLeg(wallet, "2026-11-19");
    await accept(
      `{"transfer_account_id":"${wallet}","match_transaction_id":"${leg.transaction_id}"}`,
    );

    expect(((await suggestions(wallet)).body as TransferSuggestionList).legs).toEqual([]);
  });

  it("refuses an unknown Account", async () => {
    expect((await suggestions(crypto.randomUUID())).body).toMatchObject({
      reason: "UNKNOWN_ACCOUNT",
    });
  });
});

describe("POST …/accept with a Transfer", () => {
  it("records the bank leg and a cash leg on the row's Transaction date, Matched", async () => {
    const wallet = await addCash();

    const { status, body } = await accept(`{"transfer_account_id":"${wallet}"}`);

    expect(status).toBe(200);
    const accepted = body as ImportedTransaction;
    expect(accepted.state).toBe("ACCEPTED");
    const bankLeg = (await transactionsOf(main)).find(
      ({ transaction_id }) => transaction_id === accepted.transaction_id,
    );
    expect(bankLeg).toMatchObject({
      amount: { amount: "-18.00" },
      category_name: "Account transfer",
      counterpart_account_id: wallet,
      imported_transaction_id: cafeRow,
    });
    const cashLeg = (await transactionsOf(wallet)).find(
      ({ counterpart_account_id }) => counterpart_account_id === main,
    );
    expect(cashLeg).toMatchObject({
      booking_date: "2026-11-19",
      transaction_date: "2026-11-19",
      description: "Café de Jaren",
      amount: { amount: "18.00", currency: "EUR" },
      category_name: "Account transfer",
      created_by_transfer: true,
      match_id: bankLeg?.match_id,
    });
    expect(bankLeg?.match_id).toBeDefined();
    expect(await balanceOf(wallet)).toEqual({ amount: "58.00", currency: "EUR" });
  });

  it("Matches the given leg instead of recording one", async () => {
    const wallet = await addCash();
    // Noted 10 days away: there is no date window when the leg is given.
    const leg = await noteLeg(wallet, "2026-11-09");

    const { status } = await accept(
      `{"transfer_account_id":"${wallet}","match_transaction_id":"${leg.transaction_id}"}`,
    );

    expect(status).toBe(200);
    const legs = (await transactionsOf(wallet)).filter(
      ({ counterpart_account_id }) => counterpart_account_id === main,
    );
    expect(legs).toHaveLength(1);
    expect(legs[0]?.match_id).toBeDefined();
    expect(legs[0]?.created_by_transfer).toBeUndefined();
    expect(
      (await transactionsOf(main)).find(
        ({ imported_transaction_id }) => imported_transaction_id === cafeRow,
      )?.match_id,
    ).toBe(legs[0]?.match_id);
    expect(await balanceOf(wallet)).toEqual({ amount: "58.00", currency: "EUR" });
  });

  it.each([
    [
      "both a Category and a Transfer",
      (wallet: string) =>
        `{"category_id":"${crypto.randomUUID()}","transfer_account_id":"${wallet}"}`,
      "CATEGORY_AND_TRANSFER",
    ],
    [
      "a leg to Match without a Transfer",
      () => `{"match_transaction_id":"${crypto.randomUUID()}"}`,
      "MATCH_WITHOUT_TRANSFER",
    ],
    [
      "a leg that isn't the cash Account's",
      (wallet: string) =>
        `{"transfer_account_id":"${wallet}","match_transaction_id":"${crypto.randomUUID()}"}`,
      "NOT_A_MATCHING_LEG",
    ],
    ["the row's own Account", () => `{"transfer_account_id":"${main}"}`, "SAME_ACCOUNT"],
  ])("refuses %s, leaving the row To review", async (_, body, reason) => {
    const wallet = await addCash();

    const { status, body: problem } = await accept(body(wallet));

    expect(status).toBe(422);
    expect(problem).toMatchObject({ type: "/problems/invalid-transfer", reason });
    expect(await rowState()).toBe("PENDING");
    expect(await balanceOf(wallet)).toEqual({ amount: "40.00", currency: "EUR" });
  });

  it("refuses a leg with another amount as NOT_A_MATCHING_LEG", async () => {
    const wallet = await addCash();
    const leg = await noteLeg(wallet, "2026-11-19", "17");

    const { body } = await accept(
      `{"transfer_account_id":"${wallet}","match_transaction_id":"${leg.transaction_id}"}`,
    );

    expect(body).toMatchObject({ reason: "NOT_A_MATCHING_LEG" });
  });

  it("refuses a cash Account that started after the row's Transaction date, booking nothing", async () => {
    const late = await addCash("Late", "EUR", "2026-11-20");
    const mainBalance = await balanceOf(main);

    const { status, body } = await accept(`{"transfer_account_id":"${late}"}`);

    expect(status).toBe(422);
    expect(body).toMatchObject({
      type: "/problems/invalid-transfer",
      reason: "BEFORE_START_DATE",
      account_id: late,
      detail: expect.stringContaining(
        "The row's date, 2026-11-19, is before the cash Account's start date, 2026-11-20",
      ) as unknown,
    });
    expect(await rowState()).toBe("PENDING");
    expect(await balanceOf(late)).toEqual({ amount: "40.00", currency: "EUR" });
    expect(await balanceOf(main)).toEqual(mainBalance);
  });

  it("takes a cash Account that started on the row's Transaction date", async () => {
    const onTheDay = await addCash("On the day", "EUR", "2026-11-19");

    const { status } = await accept(`{"transfer_account_id":"${onTheDay}"}`);

    expect(status).toBe(200);
  });

  it("refuses a cash Account in another currency", async () => {
    const purse = await addCash("Purse", "USD");

    const { body } = await accept(`{"transfer_account_id":"${purse}"}`);

    expect(body).toMatchObject({ reason: "CURRENCY_MISMATCH" });
    expect(await rowState()).toBe("PENDING");
  });
});

describe("POST …/reverse on a Transfer leg", () => {
  const reverse = (transactionId: string) =>
    call(
      "POST",
      `/realms/${seededRealm.id}/households/${home}/transactions/${transactionId}/reverse`,
    );
  const legOn = async (accountId: string, counterpart: string) =>
    (await transactionsOf(accountId)).find(
      ({ counterpart_account_id, reversal_of_transaction_id }) =>
        counterpart_account_id === counterpart && reversal_of_transaction_id === undefined,
    );

  it("puts a bank leg's row back To review and reverses the cash leg the Accept recorded", async () => {
    const wallet = await addCash();
    await accept(`{"transfer_account_id":"${wallet}"}`);
    const bankLeg = await legOn(main, wallet);

    const { status } = await reverse(bankLeg?.transaction_id ?? "");

    expect(status).toBe(201);
    expect(await rowState()).toBe("PENDING");
    expect((await legOn(main, wallet))?.reversed_by_transaction_id).toBeDefined();
    const cashLeg = await legOn(wallet, main);
    expect(cashLeg?.reversed_by_transaction_id).toBeDefined();
    expect(cashLeg?.match_id).toBeUndefined();
    expect(await balanceOf(wallet)).toEqual({ amount: "40.00", currency: "EUR" });
  });

  it("leaves a cash leg noted by hand In transit when the bank leg is reversed", async () => {
    const wallet = await addCash();
    const noted = await noteLeg(wallet, "2026-11-19");
    await accept(
      `{"transfer_account_id":"${wallet}","match_transaction_id":"${noted.transaction_id}"}`,
    );

    await reverse((await legOn(main, wallet))?.transaction_id ?? "");

    expect(await rowState()).toBe("PENDING");
    const cashLeg = await legOn(wallet, main);
    expect(cashLeg?.reversed_by_transaction_id).toBeUndefined();
    expect(cashLeg?.match_id).toBeUndefined();
    expect(await balanceOf(wallet)).toEqual({ amount: "58.00", currency: "EUR" });
  });

  it("reverses a cash leg alone, leaving the bank leg Accepted, In transit", async () => {
    const wallet = await addCash();
    await accept(`{"transfer_account_id":"${wallet}"}`);

    const { status } = await reverse((await legOn(wallet, main))?.transaction_id ?? "");

    expect(status).toBe(201);
    expect(await rowState()).toBe("not pending");
    const bankLeg = await legOn(main, wallet);
    expect(bankLeg?.reversed_by_transaction_id).toBeUndefined();
    expect(bankLeg?.match_id).toBeUndefined();
    expect(await balanceOf(wallet)).toEqual({ amount: "40.00", currency: "EUR" });
  });

  it("reverses both legs of a cash ↔ cash Transfer", async () => {
    const wallet = await addCash();
    const purse = await addCash("Purse");
    await noteLeg(wallet, "2026-11-19", "-5", purse);

    const { status } = await reverse((await legOn(purse, wallet))?.transaction_id ?? "");

    expect(status).toBe(201);
    for (const [on, other] of [
      [wallet, purse],
      [purse, wallet],
    ] as const) {
      const leg = await legOn(on, other);
      expect(leg?.reversed_by_transaction_id).toBeDefined();
      expect(leg?.match_id).toBeUndefined();
      expect(await balanceOf(on)).toEqual({ amount: "40.00", currency: "EUR" });
    }
  });

  it("refuses when the other leg's month is closed, naming its Account, and reverses nothing", async () => {
    const wallet = await addCash("Wallet", "EUR", "2026-10-01");
    const purse = await addCash("Purse", "EUR", "2026-10-01");
    await noteLeg(wallet, "2026-10-15", "-5", purse);
    const closed = await call(
      "POST",
      `/realms/${seededRealm.id}/households/${home}/accounts/${purse}/months/2026-10/close`,
      `{"statement_balance":{"amount":45.00,"currency":"EUR"},"counted_on":"2026-11-01"}`,
    );
    expect(closed.status).toBe(200);
    const leg = (await transactionsOfMonth(wallet, "2026-10")).find(
      ({ counterpart_account_id }) => counterpart_account_id === purse,
    );

    const { status, body } = await reverse(leg?.transaction_id ?? "");

    expect(status).toBe(409);
    expect(body).toMatchObject({
      type: "/problems/month-closed",
      booking_month: "2026-10",
      account_id: purse,
    });
    const after = (await transactionsOfMonth(wallet, "2026-10")).find(
      ({ transaction_id }) => transaction_id === leg?.transaction_id,
    );
    expect(after?.reversed_by_transaction_id).toBeUndefined();
    expect(after?.match_id).toBe(leg?.match_id);
  });
});

describe("ImportedTransaction.account_id", () => {
  it("names the row's Account when listed and when Accepted", async () => {
    const { body } = await call(
      "GET",
      `/realms/${seededRealm.id}/households/${home}/accounts/${main}/imported-transactions`,
    );
    const { items } = body as { items: ImportedTransaction[] };
    expect(items.length).toBeGreaterThan(0);
    expect(items.every(({ account_id }) => account_id === main)).toBe(true);

    const accepted = await accept("{}");
    expect(accepted.body).toMatchObject({ imported_transaction_id: cafeRow, account_id: main });
  });
});

describe("ImportedTransaction.category_suggestions", () => {
  /** Main's Suspected duplicate of Shell (src/mocks/db.ts). */
  const duplicateRow = "0190f5f2-7c00-7000-8000-000000000504";
  /** Main's Pending "Jumbo", with a Learned suggestion. */
  const jumboRow = "0190f5f2-7c00-7000-8000-000000000505";

  const listed = async () =>
    (
      (
        await call(
          "GET",
          `/realms/${seededRealm.id}/households/${home}/accounts/${main}/imported-transactions`,
        )
      ).body as {
        items: ImportedTransaction[];
      }
    ).items;

  it("lists every pending row with its suggestions, an empty array when there are none", async () => {
    const items = await listed();
    const pending = items.filter(({ state }) => state === "PENDING");
    expect(pending.length).toBeGreaterThan(0);
    expect(pending.every(({ category_suggestions }) => Array.isArray(category_suggestions))).toBe(
      true,
    );
    const sources = (row: string) =>
      items
        .find(({ imported_transaction_id }) => imported_transaction_id === row)
        ?.category_suggestions?.map(({ source }) => source);
    expect(sources(jumboRow)).toEqual(["LEARNED"]);
    expect(sources(cafeRow)).toEqual(["SIMILAR", "SIMILAR", "SIMILAR"]);
    expect(sources("0190f5f2-7c00-7000-8000-000000000506")).toEqual(["RULE", "RULE"]);
    expect(sources("0190f5f2-7c00-7000-8000-000000000501")).toEqual([]);
  });

  it("leaves them out of every other state", async () => {
    const items = await listed();
    expect(
      items
        .filter(({ state }) => state !== "PENDING")
        .every(({ category_suggestions }) => category_suggestions === undefined),
    ).toBe(true);
  });

  it("leaves them out of a command's answer: Keep and Accept", async () => {
    const kept = await call(
      "POST",
      `/realms/${seededRealm.id}/households/${home}/imported-transactions/${duplicateRow}/keep`,
    );
    expect(kept.status).toBe(200);
    expect(kept.body).toMatchObject({ state: "PENDING" });
    expect(kept.body).not.toHaveProperty("category_suggestions");

    const accepted = await accept("{}", jumboRow);
    expect(accepted.body).not.toHaveProperty("category_suggestions");
  });
});

describe("loan and crypto wallet Accounts in Transfers", () => {
  const loanRow = "0190f5f2-7c00-7000-8000-00000000f001";

  /** A loan Account, with one pending −18.00 row on 2026-11-19 when `withRow`. */
  async function addLoan(kind = "LOAN", withRow = false) {
    const { body } = await call(
      "POST",
      `/realms/${seededRealm.id}/households/${home}/accounts`,
      `{"name":"Mortgage","kind":"${kind}","currency":"EUR","start_date":"2026-11-01"}`,
    );
    const loan = (body as Account).account_id;
    if (withRow) {
      const state = mockDb.read();
      mockDb.write({
        ...state,
        importedRows: {
          ...state.importedRows,
          [loan]: [
            {
              imported_transaction_id: loanRow,
              statement_import_id: "0190f5f2-7c00-7000-8000-00000000f002",
              state: "PENDING",
              line: 2,
              booking_date: "2026-11-19",
              transaction_date: "2026-11-19",
              amount: { amount: "-18.00", currency: "EUR" },
              description: "Repayment",
            },
          ],
        },
      });
    }
    return loan;
  }

  const refusedFor = (account: string) => ({
    status: 422,
    type: "/problems/invalid-transfer",
    reason: "ACCOUNT_KIND_NOT_SUPPORTED",
    account_id: account,
  });

  it.each(["LOAN", "CRYPTO_WALLET"])(
    "refuses a bank row Accepted as a Transfer to a %s",
    async (kind) => {
      const loan = await addLoan(kind);

      const { status, body } = await accept(`{"transfer_account_id":"${loan}"}`);

      expect(status).toBe(422);
      expect(body).toMatchObject(refusedFor(loan));
      expect(await rowState()).toBe("PENDING");
    },
  );

  it("refuses a loan row Accepted as a Transfer to cash, naming the loan", async () => {
    const wallet = await addCash();
    const loan = await addLoan("LOAN", true);

    const { body } = await accept(`{"transfer_account_id":"${wallet}"}`, loanRow);

    expect(body).toMatchObject(refusedFor(loan));
  });

  it("refuses suggestions for a loan row, with or without an Account named", async () => {
    const wallet = await addCash();
    const loan = await addLoan("LOAN", true);

    expect((await suggestions(wallet, loanRow)).body).toMatchObject(refusedFor(loan));
    expect(
      (
        await call(
          "GET",
          `/realms/${seededRealm.id}/households/${home}/imported-transactions/${loanRow}/transfer-suggestions`,
        )
      ).body,
    ).toMatchObject(refusedFor(loan));
  });

  it("refuses a cash leg naming a loan", async () => {
    const wallet = await addCash();
    const loan = await addLoan();

    const { status, body } = await call(
      "POST",
      `/realms/${seededRealm.id}/households/${home}/accounts/${wallet}/transactions`,
      `{"date":"2026-11-19","amount":{"amount":-5,"currency":"EUR"},"description":"To the loan","counterpart_account_id":"${loan}"}`,
    );

    expect(status).toBe(422);
    expect(body).toMatchObject(refusedFor(loan));
  });
});

describe("a bank or credit card counterpart", () => {
  /**
   * An In transit leg on Savings naming Main, +18.00 on `date`, as Accepting
   * Savings' own row alone would have recorded it.
   */
  function savingsLeg(date: string) {
    const state = mockDb.read();
    const transfer = (state.categories[home] ?? []).find(
      ({ kind, name }) => kind === "INTERNAL" && name === "Account transfer",
    );
    const leg: AccountTransaction = {
      transaction_id: crypto.randomUUID(),
      booking_date: date,
      transaction_date: date,
      description: "From Main",
      amount: { amount: "18.00", currency: "EUR" },
      category_id: transfer?.category_id ?? "",
      category_name: "Account transfer",
      counterpart_account_id: main,
    };
    mockDb.write({
      ...state,
      transactions: {
        ...state.transactions,
        [savings]: [...(state.transactions[savings] ?? []), leg],
      },
    });
    return leg;
  }

  it("records only the row's leg, In transit, and nothing on the counterpart", async () => {
    const savingsBefore = await balanceOf(savings);
    const savingsLegs = (await transactionsOf(savings)).length;

    const { status, body } = await accept(`{"transfer_account_id":"${savings}"}`);

    expect(status).toBe(200);
    const accepted = body as ImportedTransaction;
    expect(accepted.state).toBe("ACCEPTED");
    const rowLeg = (await transactionsOf(main)).find(
      ({ transaction_id }) => transaction_id === accepted.transaction_id,
    );
    expect(rowLeg).toMatchObject({
      counterpart_account_id: savings,
      category_name: "Account transfer",
    });
    expect(rowLeg?.match_id).toBeUndefined();
    expect(await balanceOf(savings)).toEqual(savingsBefore);
    expect(await transactionsOf(savings)).toHaveLength(savingsLegs);
  });

  it("Matches the counterpart's In transit leg, with no date window", async () => {
    const leg = savingsLeg("2026-11-01"); // 18 days before the row

    const { status, body } = await accept(
      `{"transfer_account_id":"${savings}","match_transaction_id":"${leg.transaction_id}"}`,
    );

    expect(status).toBe(200);
    const rowLeg = (await transactionsOf(main)).find(
      ({ transaction_id }) => transaction_id === (body as ImportedTransaction).transaction_id,
    );
    const matched = (await transactionsOf(savings)).find(
      ({ transaction_id }) => transaction_id === leg.transaction_id,
    );
    expect(rowLeg?.match_id).toBeDefined();
    expect(matched?.match_id).toBe(rowLeg?.match_id);
    expect(matched?.created_by_transfer).toBeUndefined();
  });

  it("suggests the counterpart's In transit legs, and looks on it when none is named", async () => {
    const leg = savingsLeg("2026-11-18");

    const named = (await suggestions(savings)).body as TransferSuggestionList;
    const all = (
      await call(
        "GET",
        `/realms/${seededRealm.id}/households/${home}/imported-transactions/${cafeRow}/transfer-suggestions`,
      )
    ).body as TransferSuggestionList;

    expect(named.legs.map(({ transaction_id }) => transaction_id)).toEqual([leg.transaction_id]);
    expect(all.legs.map(({ account_id }) => account_id)).toEqual([savings]);
  });

  it("has no start-date check: its side may already be in its Opening balance", async () => {
    // Credit card started on 2026-11-01; a row before it is still Accepted.
    const card = "0190f5f2-7c00-7000-8000-000000000102";
    const state = mockDb.read();
    mockDb.write({
      ...state,
      importedRows: {
        ...state.importedRows,
        [main]: (state.importedRows?.[main] ?? []).map((row) =>
          row.imported_transaction_id === cafeRow
            ? { ...row, transaction_date: "2026-10-30" }
            : row,
        ),
      },
    });

    const { status } = await accept(`{"transfer_account_id":"${card}"}`);

    expect(status).toBe(200);
  });
});

describe("Accept both: a pending row on the counterpart", () => {
  const card = "0190f5f2-7c00-7000-8000-000000000102";
  const cardRowId = (n: number) =>
    `0190f5f2-7c00-7000-8000-00000000c0${String(n).padStart(2, "0")}`;

  /**
   * Gives Credit card (open month November 2026) the rows, all pending unless
   * said, each booked on its Transaction date unless `booked` says otherwise.
   */
  function cardRows(
    ...rows: {
      n: number;
      date: string;
      booked?: string;
      amount?: string;
      state?: ImportedTransaction["state"];
    }[]
  ) {
    const state = mockDb.read();
    mockDb.write({
      ...state,
      importedRows: {
        ...state.importedRows,
        [card]: rows.map(
          ({ n, date, booked = date, amount = "18.00", state: rowState = "PENDING" }) => ({
            imported_transaction_id: cardRowId(n),
            statement_import_id: "0190f5f2-7c00-7000-8000-00000000c0ff",
            state: rowState,
            line: n + 1,
            booking_date: booked,
            transaction_date: date,
            amount: { amount: amount as `${number}`, currency: "EUR" },
            description: `Payment ${String(n)}`,
          }),
        ),
      },
    });
  }

  const pair = (n: number, extra = "") =>
    accept(
      `{"transfer_account_id":"${card}","match_imported_transaction_id":"${cardRowId(n)}"${extra}}`,
    );

  const cardRowState = async (n: number) => {
    const { body } = await call(
      "GET",
      `/realms/${seededRealm.id}/households/${home}/accounts/${card}/imported-transactions`,
    );
    return (body as { items: ImportedTransaction[] }).items.find(
      ({ imported_transaction_id }) => imported_transaction_id === cardRowId(n),
    )?.state;
  };

  it("suggests pending rows on the card: opposite amount, within a week, closest first", async () => {
    cardRows(
      { n: 1, date: "2026-11-21" },
      { n: 2, date: "2026-11-18" },
      { n: 3, date: "2026-11-11" }, // 8 days before
      { n: 4, date: "2026-11-19", amount: "17.00" },
      { n: 5, date: "2026-11-19", state: "SUSPECTED_DUPLICATE" },
      { n: 6, date: "2026-11-20", state: "ACCEPTED" },
    );

    const { body } = await suggestions(card);

    const rows = (body as TransferSuggestionList).imported_transactions;
    expect(rows.map(({ imported_transaction_id }) => imported_transaction_id)).toEqual([
      cardRowId(2),
      cardRowId(1),
    ]);
    expect(rows[0]).toMatchObject({ account_id: card, state: "PENDING" });
  });

  it("suggests a row in a month not open yet: the Accept says why it can't be paired", async () => {
    // Dated 5 days after Café de Jaren, but booked in December, not open yet.
    cardRows({ n: 1, date: "2026-11-24", booked: "2026-12-02" });

    const { body } = await suggestions(card);

    expect(
      (body as TransferSuggestionList).imported_transactions.map(
        ({ imported_transaction_id }) => imported_transaction_id,
      ),
    ).toEqual([cardRowId(1)]);
  });

  it("Accepts both rows, books both legs and Matches them", async () => {
    cardRows({ n: 1, date: "2026-11-18" });

    const { status, body } = await pair(1);

    expect(status).toBe(200);
    const accepted = body as ImportedTransaction;
    expect(accepted).toMatchObject({ imported_transaction_id: cafeRow, state: "ACCEPTED" });
    expect(await cardRowState(1)).toBe("ACCEPTED");
    const rowLeg = (await transactionsOf(main)).find(
      ({ transaction_id }) => transaction_id === accepted.transaction_id,
    );
    const cardLeg = (await transactionsOf(card)).find(
      ({ imported_transaction_id }) => imported_transaction_id === cardRowId(1),
    );
    expect(rowLeg?.match_id).toBeDefined();
    expect(cardLeg).toMatchObject({
      match_id: rowLeg?.match_id,
      counterpart_account_id: main,
      booking_date: "2026-11-18",
      description: "Payment 1",
      amount: { amount: "18.00", currency: "EUR" },
    });
    expect(cardLeg?.created_by_transfer).toBeUndefined();
  });

  it.each([
    [
      "a row on another Account",
      `"match_imported_transaction_id":"0190f5f2-7c00-7000-8000-000000000508"`,
    ],
    ["the row itself", `"match_imported_transaction_id":"${cafeRow}"`],
    ["another amount", `"match_imported_transaction_id":"${cardRowId(2)}"`],
    ["a row already Accepted", `"match_imported_transaction_id":"${cardRowId(3)}"`],
    ["a row that doesn't exist", `"match_imported_transaction_id":"${crypto.randomUUID()}"`],
  ])("refuses %s as NOT_A_MATCHING_ROW, booking nothing", async (_, match) => {
    cardRows(
      { n: 1, date: "2026-11-18" },
      { n: 2, date: "2026-11-18", amount: "17.00" },
      { n: 3, date: "2026-11-18", state: "ACCEPTED" },
    );
    const before = (await transactionsOf(main)).length;

    const { status, body } = await accept(`{"transfer_account_id":"${card}",${match}}`);

    expect(status).toBe(422);
    expect(body).toMatchObject({ reason: "NOT_A_MATCHING_ROW" });
    expect(await rowState()).toBe("PENDING");
    expect(await cardRowState(1)).toBe("PENDING");
    expect(await transactionsOf(main)).toHaveLength(before);
  });

  it.each([
    ["Main's", main, card],
    ["the card's", card, main],
  ])(
    "reverses %s leg alone: only its row goes back to pending, the other leg stays In transit",
    async (_, reversedOn, otherOn) => {
      cardRows({ n: 1, date: "2026-11-18" });
      await pair(1);
      const legOn = async (accountId: string, counterpart: string) =>
        (await transactionsOf(accountId)).find(
          ({ counterpart_account_id, reversal_of_transaction_id }) =>
            counterpart_account_id === counterpart && reversal_of_transaction_id === undefined,
        );
      const reversed = await legOn(reversedOn, otherOn);

      const { status } = await call(
        "POST",
        `/realms/${seededRealm.id}/households/${home}/transactions/${reversed?.transaction_id ?? ""}/reverse`,
      );

      expect(status).toBe(201);
      expect((await legOn(reversedOn, otherOn))?.reversed_by_transaction_id).toBeDefined();
      const other = await legOn(otherOn, reversedOn);
      expect(other?.reversed_by_transaction_id).toBeUndefined();
      expect(other?.match_id).toBeUndefined();
      const reversedMain = reversedOn === main;
      expect(await rowState()).toBe(reversedMain ? "PENDING" : "not pending");
      expect(await cardRowState(1)).toBe(reversedMain ? "ACCEPTED" : "PENDING");
    },
  );

  it("refuses both match fields as MATCH_LEG_AND_ROW", async () => {
    cardRows({ n: 1, date: "2026-11-18" });

    const { body } = await pair(1, `,"match_transaction_id":"${crypto.randomUUID()}"`);

    expect(body).toMatchObject({ status: 422, reason: "MATCH_LEG_AND_ROW" });
  });

  it("refuses a paired row in a month not open yet, naming the card", async () => {
    cardRows({ n: 1, date: "2026-11-24", booked: "2026-12-02" });

    const { status, body } = await pair(1);

    expect(status).toBe(409);
    expect(body).toMatchObject({
      type: "/problems/month-not-open-yet",
      booking_month: "2026-12",
      open_month: "2026-11",
      account_id: card,
    });
    expect(await rowState()).toBe("PENDING");
    expect(await cardRowState(1)).toBe("PENDING");
  });
});

describe("an Imported transaction's Other party", () => {
  /** Main's Pending "Bol.com order 4471", −4.20, on 2026-11-18, its Party Bol.com. */
  const bolRow = "0190f5f2-7c00-7000-8000-000000000506";
  const card = "0190f5f2-7c00-7000-8000-000000000102";
  const stored = (accountId: string) => mockDb.read().transactions[accountId] ?? [];

  it("goes onto the Transaction an Accept records", async () => {
    const { body } = await accept("", bolRow);

    const recorded = stored(main).find(
      ({ transaction_id }) => transaction_id === (body as ImportedTransaction).transaction_id,
    );
    expect(recorded).toMatchObject({ party: "Bol.com" });
  });

  it("goes onto both legs of a Transfer to cash", async () => {
    const wallet = await addCash();

    await accept(`{"transfer_account_id":"${wallet}"}`, bolRow);

    expect(
      stored(main).find(({ counterpart_account_id }) => counterpart_account_id === wallet),
    ).toMatchObject({ party: "Bol.com" });
    expect(
      stored(wallet).find(({ counterpart_account_id }) => counterpart_account_id === main),
    ).toMatchObject({ party: "Bol.com" });
  });

  it("stays each row's own when both rows are Accepted", async () => {
    const state = mockDb.read();
    mockDb.write({
      ...state,
      importedRows: {
        ...state.importedRows,
        [card]: [
          {
            imported_transaction_id: "0190f5f2-7c00-7000-8000-00000000c001",
            statement_import_id: "0190f5f2-7c00-7000-8000-00000000c0ff",
            state: "PENDING",
            line: 2,
            booking_date: "2026-11-18",
            transaction_date: "2026-11-18",
            amount: { amount: "4.20", currency: "EUR" },
            description: "Payment",
            party: "Main account",
          },
        ],
      },
    });

    await accept(
      `{"transfer_account_id":"${card}","match_imported_transaction_id":"0190f5f2-7c00-7000-8000-00000000c001"}`,
      bolRow,
    );

    expect(
      stored(main).find(({ counterpart_account_id }) => counterpart_account_id === card),
    ).toMatchObject({ party: "Bol.com" });
    expect(
      stored(card).find(({ counterpart_account_id }) => counterpart_account_id === main),
    ).toMatchObject({ party: "Main account" });
  });

  it("is on the In transit legs a Transfer suggestion lists", async () => {
    const wallet = await addCash();
    await call(
      "POST",
      `/realms/${seededRealm.id}/households/${home}/accounts/${wallet}/transactions`,
      `{"date":"2026-11-18","amount":{"amount":4.20,"currency":"EUR"},"description":"ATM","party":"Bol.com","counterpart_account_id":"${main}"}`,
    );

    const { body } = await suggestions(wallet, bolRow);

    expect((body as TransferSuggestionList).legs).toMatchObject([{ party: "Bol.com" }]);
  });
});
