import { describe, expect, it } from "vitest";

import type { Decimal } from "../../api/schema.gen";
import {
  dayAt,
  firstBelowZero,
  headlineOf,
  linearScale,
  monthStarts,
  moveCrosshair,
  stepPath,
  tablePoints,
  valueAxis,
  type ForecastPoint,
} from "./forecast-model";

const point = (date: string, amount: string): ForecastPoint => ({
  date,
  balance: { amount: amount as Decimal, currency: "EUR" },
});

/** Daily points from `from`, one per amount. */
function series(from: string, amounts: readonly string[]): ForecastPoint[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  return amounts.map((amount, day) =>
    point(new Date(start + day * 86_400_000).toISOString().slice(0, 10), amount),
  );
}

/** A year of daily points from `from`, all the same balance. */
const year = (from: string) => series(from, new Array<string>(366).fill("100.00"));

describe("firstBelowZero and the headline", () => {
  it("is the first day below zero, not the lowest", () => {
    const days = series("2027-03-21", ["12.00", "0.00", "-5.00", "-310.00", "-20.00"]);

    expect(firstBelowZero(days)).toEqual(point("2027-03-23", "-5.00"));
    expect(headlineOf(days, days[3])).toEqual({
      kind: "belowZero",
      first: point("2027-03-23", "-5.00"),
      lowest: point("2027-03-24", "-310.00"),
    });
  });

  it("counts zero itself as not below zero", () => {
    const days = series("2027-03-21", ["12.00", "0.00"]);

    expect(firstBelowZero(days)).toBeUndefined();
    expect(headlineOf(days, days[1])).toEqual({
      kind: "lowest",
      lowest: point("2027-03-22", "0.00"),
    });
  });

  it("reads a tiny negative amount exactly", () => {
    expect(firstBelowZero(series("2027-01-01", ["-0.000000000000000001"]))).toBeDefined();
  });

  it("has no headline for an Account without a balance", () => {
    expect(headlineOf([], undefined)).toBeUndefined();
  });
});

describe("linearScale", () => {
  it("maps the domain onto the range, either way round", () => {
    const y = linearScale([0, 1000], [200, 0]);

    expect(y(0)).toBe(200);
    expect(y(1000)).toBe(0);
    expect(y(250)).toBe(150);
    expect(y(-500)).toBe(300);
  });

  it("puts a one-value domain in the middle", () => {
    expect(linearScale([5, 5], [0, 100])(5)).toBe(50);
  });
});

describe("valueAxis", () => {
  it("rounds the bounds out to round ticks", () => {
    expect(valueAxis([4220, 5310.55, 6890])).toEqual({
      min: 4000,
      max: 7000,
      ticks: [4000, 5000, 6000, 7000],
      fractionDigits: 0,
      zeroLine: false,
    });
  });

  it("shows zero when the range crosses it", () => {
    const axis = valueAxis([-310, 1234.5]);

    expect(axis.zeroLine).toBe(true);
    expect(axis.min).toBeLessThanOrEqual(-310);
    expect(axis.max).toBeGreaterThanOrEqual(1234.5);
    expect(axis.ticks).toContain(0);
  });

  it("stretches to zero when the lowest balance nears it", () => {
    const axis = valueAxis([120, 1000]);

    expect(axis.min).toBe(0);
    expect(axis.zeroLine).toBe(true);
  });

  it("stretches to zero from below too", () => {
    const axis = valueAxis([-1000, -100]);

    expect(axis.max).toBe(0);
    expect(axis.zeroLine).toBe(true);
  });

  it("keeps away from zero when the balances are far from it", () => {
    expect(valueAxis([900, 1000]).zeroLine).toBe(false);
  });

  it("gives a flat series some height", () => {
    const axis = valueAxis([1802.1, 1802.1]);

    expect(axis.min).toBeLessThan(1802.1);
    expect(axis.max).toBeGreaterThan(1802.1);
  });

  it("gives decimals to a step below one", () => {
    const axis = valueAxis([1.1, 2.9]);

    expect(axis.fractionDigits).toBe(1);
    expect(axis.ticks).toEqual([1, 1.5, 2, 2.5, 3]);
  });
});

describe("stepPath", () => {
  it("holds each day's balance across its width, the last day included", () => {
    const x = (day: number) => day * 10;
    const y = (value: number) => 100 - value;

    expect(stepPath([50, 50, 20, 70], x, y)).toBe("M0,50H10V50H20V80H30V30H40");
  });

  it("rounds to two decimals", () => {
    expect(
      stepPath(
        [1, 2],
        (day) => day / 3,
        (value) => value / 3,
      ),
    ).toBe("M0,0.33H0.33V0.67H0.67");
  });

  it("is empty with no days", () => {
    expect(stepPath([], Number, Number)).toBe("");
  });
});

describe("monthStarts", () => {
  it("ticks the first of each month", () => {
    const days = series("2027-01-30", ["1", "1", "1", "1"]);

    expect(monthStarts(days)).toEqual([2]);
    expect(monthStarts(year("2026-12-15"))).toHaveLength(12);
  });
});

describe("moveCrosshair", () => {
  const days = year("2026-12-15");

  it("moves a day with the arrows and stops at either end", () => {
    expect(moveCrosshair(10, "ArrowRight", days)).toBe(11);
    expect(moveCrosshair(10, "ArrowLeft", days)).toBe(9);
    expect(moveCrosshair(0, "ArrowLeft", days)).toBe(0);
    expect(moveCrosshair(365, "ArrowRight", days)).toBe(365);
  });

  it("moves a month with PageDown and PageUp", () => {
    // 15 Dec 2026 → 15 Jan 2027, 31 days on.
    expect(moveCrosshair(0, "PageDown", days)).toBe(31);
    expect(moveCrosshair(31, "PageUp", days)).toBe(0);
    expect(moveCrosshair(10, "PageUp", days)).toBe(0);
    expect(moveCrosshair(360, "PageDown", days)).toBe(365);
  });

  it("lands on a shorter month's last day", () => {
    const fromJan31 = series("2027-01-31", new Array<string>(40).fill("1"));

    expect(fromJan31[moveCrosshair(0, "PageDown", fromJan31) ?? 0]?.date).toBe("2027-02-28");
  });

  it("goes to the ends with Home and End, and ignores other keys", () => {
    expect(moveCrosshair(100, "Home", days)).toBe(0);
    expect(moveCrosshair(100, "End", days)).toBe(365);
    expect(moveCrosshair(100, "Enter", days)).toBeUndefined();
  });
});

describe("dayAt", () => {
  it("finds the day under the pointer, within the series", () => {
    const invert = linearScale([0, 400], [0, 4]);

    expect(dayAt(150, invert, 4)).toBe(1);
    expect(dayAt(-20, invert, 4)).toBe(0);
    expect(dayAt(400, invert, 4)).toBe(3);
  });
});

describe("tablePoints", () => {
  it("reads the first day, the first of each month and the lowest point, in order", () => {
    const days = series("2027-01-30", ["10", "5", "8", "9", "7"]);

    expect(tablePoints(days, days[1])).toEqual([
      { point: point("2027-01-30", "10"), lowest: false },
      { point: point("2027-01-31", "5"), lowest: true },
      { point: point("2027-02-01", "8"), lowest: false },
    ]);
  });

  it("marks a first of the month that is the lowest point", () => {
    const days = series("2027-01-31", ["10", "5"]);

    expect(tablePoints(days, days[1])).toEqual([
      { point: point("2027-01-31", "10"), lowest: false },
      { point: point("2027-02-01", "5"), lowest: true },
    ]);
  });
});
