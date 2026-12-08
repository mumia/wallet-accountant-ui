import { describe, expect, it } from "vitest";

import {
  absoluteForDisplay,
  areOpposite,
  differenceForDisplay,
  formatAxisAmount,
  formatDecimal,
  formatMoney,
  formatMoneyWithCode,
  parseAmountInput,
  plotValueForDisplay,
  shareForDisplay,
  signForDisplay,
  sumForDisplay,
} from "./money";

describe("formatMoney", () => {
  it.each([
    [{ amount: "1234.50", currency: "EUR" }, "€1,234.50"],
    [{ amount: "-3.50", currency: "EUR" }, "-€3.50"],
    [{ amount: "1235", currency: "JPY" }, "¥1,235"],
    [{ amount: "100.00", currency: "USD" }, "$100.00"],
  ] as const)("formats %j in en-US as %s", (money, text) => {
    expect(formatMoney(money, "en-US")).toBe(text);
  });

  it("keeps all 18 places of ETH exactly", () => {
    expect(formatMoney({ amount: "1.000000000000000001", currency: "ETH" }, "en-US")).toBe(
      "ETH\u00a01.000000000000000001",
    );
  });

  it("formats in the User's locale", () => {
    expect(formatMoney({ amount: "1234.50", currency: "EUR" }, "de-DE")).toBe("1.234,50\u00a0€");
  });

  it("formats a code Intl doesn't know after the amount", () => {
    expect(formatMoney({ amount: "5.0000", currency: "USDT" }, "en-US")).toBe("5.0000 USDT");
  });
});

describe("parseAmountInput", () => {
  it.each([
    ["1234.5", 2, "en-US", "1234.50"],
    ["1,234.56", 2, "en-US", "1234.56"],
    ["-3.5", 2, "en-US", "-3.50"],
    ["\u22123.5", 2, "en-US", "-3.50"],
    ["1.234,56", 2, "de-DE", "1234.56"],
    ["1\u202f234,56", 2, "fr-FR", "1234.56"],
    ["007", 2, "en-US", "7.00"],
    [".5", 2, "en-US", "0.50"],
    ["12.", 2, "en-US", "12.00"],
    ["-0", 2, "en-US", "0.00"],
    ["1235", 0, "en-US", "1235"],
    ["1.000000000000000001", 18, "en-US", "1.000000000000000001"],
    ["2.50000", 2, "en-US", "2.50"],
  ])("reads %s with %i places in %s as %s", (text, places, locale, amount) => {
    expect(parseAmountInput(text, places, locale)).toEqual({ kind: "ok", amount });
  });

  it("refuses more places than the currency has", () => {
    expect(parseAmountInput("1.234", 2, "en-US")).toEqual({ kind: "too-many-places", places: 2 });
    expect(parseAmountInput("1.5", 0, "en-US")).toEqual({ kind: "too-many-places", places: 0 });
  });

  it.each(["abc", "1.2.3", "--1", "1-", "-", ".", "1e3"])("refuses %s", (text) => {
    expect(parseAmountInput(text, 2, "en-US")).toEqual({ kind: "invalid" });
  });

  it("reads an empty field as empty", () => {
    expect(parseAmountInput("  ", 2, "en-US")).toEqual({ kind: "empty" });
  });
});

describe("formatDecimal", () => {
  it("groups without a currency, keeping every place", () => {
    expect(formatDecimal("-1234.50", "en-US")).toBe("-1,234.50");
  });
});

describe("differenceForDisplay", () => {
  it("subtracts exactly", () => {
    expect(
      differenceForDisplay(
        { amount: "0.30", currency: "EUR" },
        { amount: "0.10", currency: "EUR" },
      ),
    ).toEqual({ amount: "0.20", currency: "EUR" });
    expect(
      differenceForDisplay(
        { amount: "1.000000000000000001", currency: "ETH" },
        { amount: "2.000000000000000000", currency: "ETH" },
      ),
    ).toEqual({ amount: "-0.999999999999999999", currency: "ETH" });
  });

  it("refuses two currencies", () => {
    expect(() =>
      differenceForDisplay(
        { amount: "1.00", currency: "EUR" },
        { amount: "1.00", currency: "USD" },
      ),
    ).toThrow();
  });
});

describe("formatMoneyWithCode", () => {
  it.each([
    [{ amount: "19.99", currency: "USD" }, "USD\u00a019.99"],
    [{ amount: "5.0000", currency: "USDT" }, "USDT 5.0000"],
  ] as const)("formats %j in en-US as %s", (money, text) => {
    expect(formatMoneyWithCode(money, "en-US")).toBe(text);
  });
});

describe("signForDisplay and absoluteForDisplay", () => {
  it.each([
    ["-8.00", -1, "8.00"],
    ["0.00", 0, "0.00"],
    ["179.60", 1, "179.60"],
  ] as const)("%s has sign %i and is %s without it", (amount, sign, absolute) => {
    expect(signForDisplay(amount)).toBe(sign);
    expect(absoluteForDisplay({ amount, currency: "EUR" })).toEqual({
      amount: absolute,
      currency: "EUR",
    });
  });
});

describe("sumForDisplay", () => {
  it("adds amounts exactly, keeping the places", () => {
    expect(
      sumForDisplay(
        [
          { amount: "0.10", currency: "EUR" },
          { amount: "0.20", currency: "EUR" },
        ],
        { amount: "0.00", currency: "EUR" },
      ),
    ).toEqual({ amount: "0.30", currency: "EUR" });
  });

  it("is zero for none", () => {
    expect(sumForDisplay([], { amount: "0.00", currency: "EUR" })).toEqual({
      amount: "0.00",
      currency: "EUR",
    });
  });

  it("refuses another currency", () => {
    expect(() =>
      sumForDisplay([{ amount: "1.00", currency: "USD" }], { amount: "0.00", currency: "EUR" }),
    ).toThrow();
  });
});

describe("shareForDisplay", () => {
  it.each([
    ["870.40", "1100.00", 0.7913],
    ["0.00", "1100.00", 0],
    ["1108.00", "1100.00", 1],
    ["5.00", "0.00", 1],
    ["0.00", "0.00", 0],
  ] as const)("%s of %s is %d", (part, whole, share) => {
    expect(shareForDisplay(part, whole)).toBe(share);
  });
});

describe("plotValueForDisplay", () => {
  it.each([
    ["1234.50", 1234.5],
    ["-310.00", -310],
    ["1.000000000000000001", 1],
  ] as const)("places %s at %d", (amount, value) => {
    expect(plotValueForDisplay(amount)).toBe(value);
  });
});

describe("formatAxisAmount", () => {
  it.each([
    [1000, "EUR", 0, "€1,000"],
    [-500, "EUR", 0, "-€500"],
    [2.5, "EUR", 1, "€2.5"],
    [-0, "EUR", 0, "€0"],
    [10, "USDT", 0, "10 USDT"],
  ] as const)("labels %d %s as %s", (value, currency, digits, text) => {
    expect(formatAxisAmount(value, currency, digits, "en-US")).toBe(text);
  });
});

describe("areOpposite", () => {
  it.each([
    ["-500.00", "EUR", "500", "EUR", true],
    ["0.1", "EUR", "-0.10", "EUR", true],
    ["-500.00", "EUR", "-500.00", "EUR", false],
    ["-500.00", "EUR", "500.01", "EUR", false],
    ["-500.00", "EUR", "500.00", "USD", false],
  ] as const)("%s %s and %s %s: %s", (a, aCurrency, b, bCurrency, expected) => {
    expect(
      areOpposite({ amount: a, currency: aCurrency }, { amount: b, currency: bCurrency }),
    ).toBe(expected);
  });
});
