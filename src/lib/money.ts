// The money module (ADR-0002): the only code that reads an amount's digits.
// Amounts are exact decimal text (`Decimal`), formatted with Intl from the text
// itself and never turned into a JS number. big.js is used only here, only for
// figures shown to the User and never sent.
import Big from "big.js";

import { isDecimal } from "../api/exact-json";
import type { components, Decimal } from "../api/schema.gen";

export type { Decimal };
export type Money = components["schemas"]["Money"];

/** Digits after the decimal point; returned amounts always carry their currency's places. */
function fractionDigits(amount: Decimal): number {
  const point = amount.indexOf(".");
  return point === -1 ? 0 : amount.length - point - 1;
}

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(locale: string | undefined, options: Intl.NumberFormatOptions) {
  const cacheKey = JSON.stringify([locale, options]);
  let cached = formatters.get(cacheKey);
  if (cached === undefined) {
    cached = new Intl.NumberFormat(locale, options);
    formatters.set(cacheKey, cached);
  }
  return cached;
}

// Intl knows only three-letter (ISO 4217-shaped) codes; the contract allows up to five.
const intlCurrency = /^[A-Z]{3}$/;

/**
 * "€1,234.50", "-€3.50", "¥1,235", "ETH 1.000000000000000001": the locale's
 * format with every decimal place the amount carries, and a plain minus.
 */
export function formatMoney(money: Money, locale?: string): string {
  const digits = fractionDigits(money.amount);
  const places = { minimumFractionDigits: digits, maximumFractionDigits: digits };
  if (intlCurrency.test(money.currency)) {
    return formatter(locale, { style: "currency", currency: money.currency, ...places }).format(
      money.amount,
    );
  }
  return `${formatter(locale, places).format(money.amount)} ${money.currency}`;
}

/**
 * "+€3,000.00", "-€850.00": as `formatMoney`, with a plus on money in, for
 * amounts whose sign says whether money comes in or goes out.
 */
export function formatSignedMoney(money: Money, locale?: string): string {
  const text = formatMoney(money, locale);
  return signForDisplay(money.amount) === 1 ? `+${text}` : text;
}

/**
 * "USD 19.99": the currency's code instead of its symbol, for money in a
 * currency the reader must not mistake for another ("$" is many dollars).
 */
export function formatMoneyWithCode(money: Money, locale?: string): string {
  const digits = fractionDigits(money.amount);
  if (intlCurrency.test(money.currency)) {
    return formatter(locale, {
      style: "currency",
      currency: money.currency,
      currencyDisplay: "code",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(money.amount);
  }
  return `${money.currency} ${formatDecimal(money.amount, locale)}`;
}

/** An amount without its currency, in the locale's format: "1,234.50". */
export function formatDecimal(amount: Decimal, locale?: string): string {
  const digits = fractionDigits(amount);
  return formatter(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}

interface Separators {
  group: string;
  decimal: string;
}

function separators(locale: string | undefined): Separators {
  const parts = formatter(locale, {}).formatToParts(-12345.6);
  return {
    group: parts.find((part) => part.type === "group")?.value ?? ",",
    decimal: parts.find((part) => part.type === "decimal")?.value ?? ".",
  };
}

export type ParsedAmount =
  | { kind: "empty" }
  | { kind: "invalid" }
  | { kind: "too-many-places"; places: number }
  | { kind: "ok"; amount: Decimal };

const spaces = /[\s\u00a0\u202f]/g;
const minusSigns = /^[-\u2212]/;

/**
 * Reads what a User typed, in their locale ("1.234,56" in German): the locale's
 * group and decimal separators and a leading minus. Gives canonical decimal text
 * with the currency's places ("-1234.50"), or why it can't.
 */
export function parseAmountInput(
  text: string,
  decimalPlaces: number,
  locale?: string,
): ParsedAmount {
  const { group, decimal } = separators(locale);
  let typed = text.trim();
  if (typed === "") {
    return { kind: "empty" };
  }
  const negative = minusSigns.test(typed);
  typed = typed.replace(minusSigns, "");
  if (spaces.test(group)) {
    typed = typed.replace(spaces, "");
  } else {
    typed = typed.split(group).join("");
  }
  const [whole = "", fraction, ...rest] = typed.split(decimal);
  if (
    rest.length > 0 ||
    !/^\d*$/.test(whole) ||
    (fraction !== undefined && !/^\d*$/.test(fraction))
  ) {
    return { kind: "invalid" };
  }
  if (whole === "" && (fraction ?? "") === "") {
    return { kind: "invalid" };
  }
  const digits = (fraction ?? "").replace(/0+$/, "");
  if (digits.length > decimalPlaces) {
    return { kind: "too-many-places", places: decimalPlaces };
  }
  const integer = whole.replace(/^0+(?=\d)/, "") || "0";
  const padded = (fraction ?? "").padEnd(decimalPlaces, "0").slice(0, decimalPlaces);
  const unsigned = decimalPlaces > 0 ? `${integer}.${padded}` : integer;
  const isZero = /^[0.]+$/.test(unsigned);
  const amount = `${negative && !isZero ? "-" : ""}${unsigned}`;
  return isDecimal(amount) ? { kind: "ok", amount } : { kind: "invalid" };
}

/**
 * a − b, for display only (the Month close difference): never send the result.
 * Both carry the same currency, so the result keeps its places.
 */
export function differenceForDisplay(a: Money, b: Money): Money {
  if (a.currency !== b.currency) {
    throw new Error(`Can't subtract ${b.currency} from ${a.currency}`);
  }
  const places = Math.max(fractionDigits(a.amount), fractionDigits(b.amount));
  const amount = new Big(a.amount).minus(b.amount).toFixed(places);
  if (!isDecimal(amount)) {
    throw new Error(`big.js gave ${amount}`);
  }
  return { amount, currency: a.currency };
}

/** Whether an amount is below, at or above zero, for display only. */
export function signForDisplay(amount: Decimal): -1 | 0 | 1 {
  const sign = new Big(amount).cmp(0);
  return sign < 0 ? -1 : sign > 0 ? 1 : 0;
}

/** The amount without its sign, for display only: never send the result. */
export function absoluteForDisplay(money: Money): Money {
  const amount = money.amount.replace(/^-/, "");
  if (!isDecimal(amount)) {
    throw new Error(`Not an amount: ${amount}`);
  }
  return { ...money, amount };
}

/**
 * The sum of amounts in one currency, for display only: never send the result.
 * `zero` is the sum of none, and carries the places the sum keeps.
 */
export function sumForDisplay(amounts: readonly Money[], zero: Money): Money {
  let places = fractionDigits(zero.amount);
  let sum = new Big(zero.amount);
  for (const money of amounts) {
    if (money.currency !== zero.currency) {
      throw new Error(`Can't add ${money.currency} to ${zero.currency}`);
    }
    places = Math.max(places, fractionDigits(money.amount));
    sum = sum.plus(money.amount);
  }
  const amount = sum.toFixed(places);
  if (!isDecimal(amount)) {
    throw new Error(`big.js gave ${amount}`);
  }
  return { amount, currency: zero.currency };
}

/**
 * How much of `whole` `part` is, from 0 to 1, for a bar only: 1 when `part`
 * reaches or passes `whole`, and when `whole` is 0 and `part` isn't.
 */
export function shareForDisplay(part: Decimal, whole: Decimal): number {
  const of = new Big(whole);
  const amount = new Big(part);
  if (amount.lte(0)) {
    return 0;
  }
  if (amount.gte(of)) {
    return 1;
  }
  return Number(amount.div(of).toFixed(4));
}

/**
 * An amount as a JS number, for a chart's positions only (ADR-0002): close
 * enough to place a point, never shown as an amount and never sent.
 */
export function plotValueForDisplay(amount: Decimal): number {
  return Number(new Big(amount).toFixed(6));
}

/**
 * A chart's axis label: "€1,000", "-€500", "€2.5", a round number in a
 * currency with the `fractionDigits` its step needs, for display only.
 */
export function formatAxisAmount(
  value: number,
  currency: string,
  fractionDigits: number,
  locale?: string,
): string {
  const places = { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits };
  // -0 would print as "-€0".
  const shown = value === 0 ? 0 : value;
  if (intlCurrency.test(currency)) {
    return formatter(locale, { style: "currency", currency, ...places }).format(shown);
  }
  return `${formatter(locale, places).format(shown)} ${currency}`;
}

/**
 * Whether two amounts are exactly opposite in one currency (−500.00 and 500),
 * as the backend Matches two Transfer legs: a test, never a figure to send.
 */
export function areOpposite(a: Money, b: Money): boolean {
  return a.currency === b.currency && new Big(a.amount).plus(b.amount).eq(0);
}
