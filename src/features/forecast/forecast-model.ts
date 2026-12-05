// The Forecast tab's maths (spec, "The Forecast tab"): the headline, the
// chart's scales, its step path and month ticks, and how the crosshair moves.
// Pure, so they are unit-tested; the drawing is checked by e2e and axe.
import type { components } from "../../api/schema.gen";
import { signForDisplay } from "../../lib/money";

export type Forecast = components["schemas"]["Forecast"];
export type AccountForecast = components["schemas"]["AccountForecast"];
export type ForecastPoint = components["schemas"]["ForecastPoint"];

/** The first day whose balance is below zero, if any. */
export function firstBelowZero(series: readonly ForecastPoint[]): ForecastPoint | undefined {
  return series.find(({ balance }) => signForDisplay(balance.amount) === -1);
}

/**
 * What the headline says of a series: its lowest point, or, when any day is
 * below zero, the first such day as well. None for an Account without a balance.
 */
export type Headline =
  | { kind: "lowest"; lowest: ForecastPoint }
  | { kind: "belowZero"; first: ForecastPoint; lowest: ForecastPoint };

export function headlineOf(
  series: readonly ForecastPoint[],
  lowest: ForecastPoint | undefined,
): Headline | undefined {
  if (series.length === 0 || lowest === undefined) {
    return undefined;
  }
  const first = firstBelowZero(series);
  return first === undefined ? { kind: "lowest", lowest } : { kind: "belowZero", first, lowest };
}

/** A linear map from `domain` onto `range`; the middle of the range when the domain is one value. */
export function linearScale(
  [d0, d1]: readonly [number, number],
  [r0, r1]: readonly [number, number],
): (value: number) => number {
  if (d0 === d1) {
    return () => (r0 + r1) / 2;
  }
  const k = (r1 - r0) / (d1 - d0);
  return (value) => r0 + (value - d0) * k;
}

/** The y-axis: its bounds, round ticks, the decimals they need, and whether zero is in it. */
export interface ValueAxis {
  min: number;
  max: number;
  ticks: number[];
  fractionDigits: number;
  zeroLine: boolean;
}

/** How close to zero, as a share of the other end, a range counts as nearing it. */
const nearZeroShare = 0.15;

/** 1, 2 or 5 times a power of ten, at least `rough`. */
function niceStep(rough: number): number {
  const power = 10 ** Math.floor(Math.log10(rough));
  const unit = rough / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power;
}

/**
 * The y-axis for `values`: round bounds around them, about `tickCount` ticks,
 * stretched to zero when the values come within 15% of it, so the zero line
 * shows whenever the range crosses or nears zero.
 */
export function valueAxis(values: readonly number[], tickCount = 5): ValueAxis {
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (values.length === 0) {
    lo = 0;
    hi = 0;
  }
  if (lo > 0 && lo <= hi * nearZeroShare) {
    lo = 0;
  }
  if (hi < 0 && -hi <= -lo * nearZeroShare) {
    hi = 0;
  }
  if (lo === hi) {
    const pad = Math.max(Math.abs(lo) * 0.1, 1);
    lo = lo === 0 ? 0 : lo - pad;
    hi += pad;
  }
  const step = niceStep((hi - lo) / Math.max(tickCount - 1, 1));
  const fractionDigits = Math.max(0, -Math.floor(Math.log10(step)));
  const round = (value: number) => Number(value.toFixed(fractionDigits));
  const min = round(Math.floor(lo / step) * step);
  const max = round(Math.ceil(hi / step) * step);
  const ticks: number[] = [];
  for (let i = 0; min + i * step <= max + step / 2; i += 1) {
    ticks.push(round(min + i * step));
  }
  return { min, max, ticks, fractionDigits, zeroLine: min <= 0 && max >= 0 };
}

const at = (value: number) => String(Number(value.toFixed(2)));

/**
 * An SVG path of the daily balances as steps: day `i` holds its value from
 * `x(i)` to `x(i + 1)`, so the last day has its width too.
 */
export function stepPath(
  values: readonly number[],
  x: (day: number) => number,
  y: (value: number) => number,
): string {
  const [first] = values;
  if (first === undefined) {
    return "";
  }
  let path = `M${at(x(0))},${at(y(first))}`;
  values.forEach((value, day) => {
    if (day > 0) {
      path += `H${at(x(day))}V${at(y(value))}`;
    }
  });
  return `${path}H${at(x(values.length))}`;
}

/** The days of the series that are the first of a month: the x-axis' ticks. */
export function monthStarts(series: readonly ForecastPoint[]): number[] {
  return series.flatMap(({ date }, day) => (date.endsWith("-01") ? [day] : []));
}

/** The same day in the month `months` away, or that month's last day when it is shorter. */
function sameDayIn(date: string, months: number): string {
  const index = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(Number(date.slice(8, 10)), last);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;
}

/** The keys that move the crosshair. */
export const crosshairKeys = ["ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"];

/**
 * Where a key moves the crosshair from day `day` of the series: ←/→ a day,
 * PageUp/PageDown a month back or on, Home/End the first or last day; it
 * stops at either end. Undefined for any other key.
 */
export function moveCrosshair(
  day: number,
  key: string,
  series: readonly ForecastPoint[],
): number | undefined {
  const last = series.length - 1;
  const clamp = (target: number) => Math.min(Math.max(target, 0), last);
  const byMonth = (months: number) => {
    const date = series[day]?.date;
    if (date === undefined) {
      return day;
    }
    const target = sameDayIn(date, months);
    const found = series.findIndex((point) => point.date >= target);
    return found === -1 ? last : found;
  };
  switch (key) {
    case "ArrowLeft":
      return clamp(day - 1);
    case "ArrowRight":
      return clamp(day + 1);
    case "PageUp":
      return clamp(byMonth(-1));
    case "PageDown":
      return clamp(byMonth(1));
    case "Home":
      return 0;
    case "End":
      return clamp(last);
    default:
      return undefined;
  }
}

/** The day of the series nearest to `x`, inverting the chart's x scale. */
export function dayAt(x: number, invert: (x: number) => number, days: number): number {
  return Math.min(Math.max(Math.floor(invert(x)), 0), days - 1);
}

/**
 * The points the hidden table reads out: the first of each month (and the
 * first day, when it isn't one), and the lowest point, in date order.
 */
export function tablePoints(
  series: readonly ForecastPoint[],
  lowest: ForecastPoint | undefined,
): { point: ForecastPoint; lowest: boolean }[] {
  const days = new Set(monthStarts(series));
  days.add(0);
  const points = [...days]
    .sort((a, b) => a - b)
    .flatMap((day) => {
      const point = series[day];
      return point === undefined ? [] : [{ point, lowest: false }];
    });
  if (lowest === undefined || series.length === 0) {
    return points;
  }
  const same = points.find(({ point }) => point.date === lowest.date);
  if (same !== undefined) {
    same.lowest = true;
    return points;
  }
  return [...points, { point: lowest, lowest: true }].sort((a, b) =>
    a.point.date.localeCompare(b.point.date),
  );
}
