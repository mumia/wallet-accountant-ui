import i18next from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import { initI18n } from "../app/i18n";
import {
  canTakeLegOn,
  isInTransit,
  isMatched,
  isTransferLeg,
  matchCandidates,
  reverseWarning,
  takesPartInTransfers,
  transferLabel,
  unmatchBlock,
  waitsForMonth,
} from "./transfers";

beforeAll(async () => {
  await initI18n();
});

describe("takesPartInTransfers", () => {
  it.each(["CASH", "BANK_ACCOUNT", "CREDIT_CARD"])("lets a %s Account take part", (kind) => {
    expect(takesPartInTransfers({ kind })).toBe(true);
  });

  it.each(["LOAN", "CRYPTO_WALLET", "PENSION_FUND"])(
    "keeps a %s Account out, a kind this build doesn't know included",
    (kind) => {
      expect(takesPartInTransfers({ kind })).toBe(false);
    },
  );
});

describe("canTakeLegOn", () => {
  const wallet = { kind: "CASH", start_date: "2026-11-27" } as const;

  it("refuses a cash leg before the cash Account's start date", () => {
    expect(canTakeLegOn(wallet, "2026-11-02")).toBe(false);
  });

  it("takes a cash leg on the start date and after it", () => {
    expect(canTakeLegOn(wallet, "2026-11-27")).toBe(true);
    expect(canTakeLegOn(wallet, "2026-11-28")).toBe(true);
  });

  it("takes any date on a statement Account, whose leg is In transit", () => {
    expect(canTakeLegOn({ kind: "BANK_ACCOUNT", start_date: "2026-11-27" }, "2026-11-02")).toBe(
      true,
    );
  });
});

describe("transferLabel", () => {
  const t = i18next.getFixedT("en", "common");

  it("names money out as a Transfer to the Counterpart", () => {
    expect(transferLabel(t, "out", "Bank")).toBe("Transfer to Bank");
  });

  it("names money in as a Transfer from the Counterpart", () => {
    expect(transferLabel(t, "in", "Bank")).toBe("Transfer from Bank");
  });

  it("names neither way while there's no amount", () => {
    expect(transferLabel(t, undefined, "Bank")).toBe("Transfer · Bank");
  });
});

describe("legs", () => {
  const leg = { counterpart_account_id: "bank" };

  it("is a leg when it names a Counterpart Account", () => {
    expect(isTransferLeg(leg)).toBe(true);
    expect(isTransferLeg({})).toBe(false);
  });

  it("is In transit until it's Matched", () => {
    expect(isInTransit(leg)).toBe(true);
    expect(isInTransit({ ...leg, match_id: "match" })).toBe(false);
  });

  it("isn't In transit once reversed, nor as a reversal", () => {
    expect(isInTransit({ ...leg, reversed_by_transaction_id: "reversal" })).toBe(false);
    expect(isInTransit({ ...leg, reversal_of_transaction_id: "original" })).toBe(false);
  });

  it("is never In transit when it isn't a leg", () => {
    expect(isInTransit({})).toBe(false);
  });
});

describe("isMatched", () => {
  const leg = { counterpart_account_id: "other" };

  it("is Matched once it has a Match, and not while In transit", () => {
    expect(isMatched({ ...leg, match_id: "match" })).toBe(true);
    expect(isMatched(leg)).toBe(false);
  });

  it("isn't Matched as either side of a reversal", () => {
    const matched = { ...leg, match_id: "match" };
    expect(isMatched({ ...matched, reversed_by_transaction_id: "reversal" })).toBe(false);
    expect(isMatched({ ...matched, reversal_of_transaction_id: "original" })).toBe(false);
  });

  it("is never Matched when it isn't a leg", () => {
    expect(isMatched({ match_id: "occurrence" })).toBe(false);
  });
});

describe("reverseWarning", () => {
  const bank = { kind: "BANK_ACCOUNT" as const, name: "Bank" };
  const wallet = { kind: "CASH" as const, name: "Wallet" };
  const purse = { kind: "CASH" as const, name: "Purse" };
  const card = { kind: "CREDIT_CARD" as const, name: "Card" };
  const matched = { counterpart_account_id: "other", match_id: "match" };
  // What else a leg carries, which doesn't change the warning.
  const accepted = { ...matched, imported_transaction_id: "row" };
  const recordedByAccept = { ...matched, created_by_transfer: true };

  it("warns of the row and the cash leg on a bank leg", () => {
    expect(reverseWarning(accepted, bank, wallet)).toEqual({
      kind: "bankLeg",
      counterpart: "Wallet",
    });
  });

  it("warns that the other side stays In transit, on either leg between statement Accounts", () => {
    expect(reverseWarning(accepted, bank, card)).toEqual({
      kind: "statementLeg",
      counterpart: "Card",
    });
    expect(reverseWarning(accepted, card, bank)).toEqual({
      kind: "statementLeg",
      counterpart: "Bank",
    });
  });

  it("warns that the bank leg stays, on a cash leg an Accept recorded", () => {
    expect(reverseWarning(recordedByAccept, wallet, bank)).toEqual({
      kind: "cashLeg",
      counterpart: "Bank",
    });
  });

  it("warns the same on a cash leg noted by hand", () => {
    expect(reverseWarning(matched, wallet, bank)).toEqual({ kind: "cashLeg", counterpart: "Bank" });
  });

  it("warns that both legs go, on either leg of a cash ↔ cash Transfer", () => {
    expect(reverseWarning(matched, wallet, purse)).toEqual({ kind: "both", counterpart: "Purse" });
    expect(reverseWarning(matched, purse, wallet)).toEqual({ kind: "both", counterpart: "Wallet" });
  });

  it("doesn't warn on a leg In transit", () => {
    expect(reverseWarning({ counterpart_account_id: "other" }, wallet, bank)).toEqual({
      kind: "none",
    });
    expect(reverseWarning({ counterpart_account_id: "other" }, bank, wallet)).toEqual({
      kind: "none",
    });
    expect(reverseWarning({ counterpart_account_id: "other" }, bank, card)).toEqual({
      kind: "none",
    });
  });

  it("doesn't warn on a Transaction that isn't a leg, nor before the Counterpart is known", () => {
    expect(reverseWarning({}, wallet, undefined)).toEqual({ kind: "none" });
    expect(reverseWarning(matched, wallet, undefined)).toEqual({ kind: "none" });
  });
});

describe("waitsForMonth", () => {
  const card = { open_month: "2026-11" };

  it("lets a row booked in its Account's Open month be paired now", () => {
    expect(waitsForMonth({ booking_date: "2026-11-30" }, card)).toBeUndefined();
  });

  it("makes a row booked after the Open month wait for its month", () => {
    expect(waitsForMonth({ booking_date: "2026-12-01" }, card)).toBe("2026-12");
  });
});

describe("matchCandidates", () => {
  const bank = "bank";
  const savings = "savings";
  const leg = {
    booking_date: "2026-03-31",
    amount: { amount: "-500.00" as const, currency: "EUR" },
  };
  const other = (
    id: string,
    date: string,
    extra: Partial<{
      amount: { amount: `${number}`; currency: string };
      counterpart_account_id: string;
      match_id: string;
      reversal_of_transaction_id: string;
      reversed_by_transaction_id: string;
    }> = {},
  ) => ({
    transaction_id: id,
    booking_date: date,
    amount: { amount: "500" as `${number}`, currency: "EUR" },
    counterpart_account_id: bank,
    ...extra,
  });
  const ids = (legs: { transaction_id: string }[]) =>
    legs.map(({ transaction_id }) => transaction_id);

  it("keeps only In transit legs naming this Account with exactly the opposite amount", () => {
    const legs = [
      other("kept", "2026-04-02"),
      other("kept-places", "2026-04-03", { amount: { amount: "500.000", currency: "EUR" } }),
      other("same-sign", "2026-04-02", { amount: { amount: "-500.00", currency: "EUR" } }),
      other("other-amount", "2026-04-02", { amount: { amount: "500.01", currency: "EUR" } }),
      other("other-currency", "2026-04-02", { amount: { amount: "500.00", currency: "USD" } }),
      other("other-account", "2026-04-02", { counterpart_account_id: savings }),
      other("matched", "2026-04-02", { match_id: "m" }),
      other("reversed", "2026-04-02", { reversed_by_transaction_id: "r" }),
      other("reversal", "2026-04-02", { reversal_of_transaction_id: "o" }),
    ];

    expect(ids(matchCandidates(leg, bank, legs))).toEqual(["kept", "kept-places"]);
  });

  it("puts the closest Booking date first, the earlier first on a tie, across months", () => {
    const legs = [
      other("far", "2026-01-15"),
      other("after", "2026-04-02"),
      other("before", "2026-03-29"),
      other("same-day", "2026-03-31"),
      other("next-year", "2027-03-31"),
    ];

    expect(ids(matchCandidates(leg, bank, legs))).toEqual([
      "same-day",
      "before",
      "after",
      "far",
      "next-year",
    ]);
  });

  it("offers nothing when no leg fits", () => {
    expect(
      matchCandidates(leg, bank, [other("x", "2026-04-02", { counterpart_account_id: savings })]),
    ).toEqual([]);
  });
});

describe("unmatchBlock", () => {
  const bank = { kind: "BANK_ACCOUNT" as const };
  const wallet = { kind: "CASH" as const };
  const purse = { kind: "CASH" as const };
  const inseparable = { match_inseparable: true };

  it("lets a Match that can be removed be Unmatched", () => {
    expect(unmatchBlock({ match_inseparable: false }, bank, bank)).toBeUndefined();
    expect(unmatchBlock({}, wallet, purse)).toBeUndefined();
  });

  it("says a cash leg an Accept recorded goes with its bank row", () => {
    expect(unmatchBlock({ ...inseparable, created_by_transfer: true }, wallet, bank)).toBe(
      "recordedWithBankRow",
    );
  });

  it("says cash legs are recorded together, on either leg of cash ↔ cash", () => {
    expect(unmatchBlock(inseparable, wallet, purse)).toBe("cashLegs");
    expect(unmatchBlock(inseparable, purse, wallet)).toBe("cashLegs");
  });

  it("says reversing either reverses the other, on the bank leg of such a cash leg", () => {
    expect(unmatchBlock(inseparable, bank, wallet)).toBe("reversingReverses");
  });

  it("falls back to the general reason while an Account is unknown", () => {
    expect(unmatchBlock(inseparable, wallet, undefined)).toBe("reversingReverses");
  });
});
