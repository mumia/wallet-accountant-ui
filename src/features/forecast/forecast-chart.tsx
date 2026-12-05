import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";

import { formatDateShort, type IsoDate } from "../../lib/date";
import { useWidth } from "../../lib/hooks/use-width";
import { formatAxisAmount, formatMoney, plotValueForDisplay } from "../../lib/money";
import {
  crosshairKeys,
  dayAt,
  linearScale,
  monthStarts,
  moveCrosshair,
  stepPath,
  tablePoints,
  valueAxis,
  type ForecastPoint,
} from "./forecast-model";

/** Until measured (and in tests), the chart draws at this width. */
const defaultWidth = 640;
const height = 260;
const margin = { top: 28, right: 16, bottom: 28, left: 76 };
/** The least room a month label needs, in pixels. */
const monthLabelRoom = 44;

const dateText = (date: string) => formatDateShort(date as IsoDate);
const monthText = (date: string) =>
  new Intl.DateTimeFormat(undefined, {
    month: "short",
    ...(date.slice(5, 7) === "01" ? { year: "numeric" } : {}),
  }).format(new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, 1));

/**
 * The Forecast chart (spec, "The Forecast tab"): the daily balances as a step
 * line over the 12 months, month ticks, the y-axis in the series' currency, a
 * zero line with the area below it tinted when the range crosses or nears
 * zero, a marker on the lowest point, and a crosshair moved by the pointer or,
 * focused, by ←/→ (a day) and PageUp/PageDown (a month), its value announced.
 * A visually hidden table reads the first of each month and the lowest point.
 */
export function ForecastChart({
  name,
  series,
  lowest,
}: {
  /** What the series is of: an Account's name, or the Household total. */
  name: string;
  series: readonly ForecastPoint[];
  lowest: ForecastPoint | undefined;
}) {
  const { t } = useTranslation("scheduled");
  const hintId = useId();
  const [ref, measured] = useWidth();
  const width = measured ?? defaultWidth;
  const [day, setDay] = useState<number>();

  const values = useMemo(
    () => series.map(({ balance }) => plotValueForDisplay(balance.amount)),
    [series],
  );
  const currency = series[0]?.balance.currency ?? "";
  const axis = useMemo(() => valueAxis(values), [values]);
  const plot = {
    left: margin.left,
    right: Math.max(width - margin.right, margin.left + 1),
    top: margin.top,
    bottom: height - margin.bottom,
  };
  const x = linearScale([0, series.length], [plot.left, plot.right]);
  const invertX = linearScale([plot.left, plot.right], [0, series.length]);
  const y = linearScale([axis.min, axis.max], [plot.bottom, plot.top]);
  const ticks = monthStarts(series);
  const labelEvery = Math.max(
    1,
    Math.ceil(monthLabelRoom / ((plot.right - plot.left) / Math.max(ticks.length, 1))),
  );
  const first = series[0];
  const last = series.at(-1);
  const lowestDay = lowest === undefined ? -1 : series.findIndex((p) => p.date === lowest.date);
  const shown = day === undefined ? undefined : series[day];
  const readout = (point: ForecastPoint) =>
    t("forecast.crosshair", { date: dateText(point.date), amount: formatMoney(point.balance) });

  if (first === undefined || last === undefined) {
    return null;
  }
  const label = t("forecast.chartLabel", {
    name,
    from: dateText(first.date),
    until: dateText(last.date),
  });
  const middle = (index: number) => (x(index) + x(index + 1)) / 2;

  const onPointer = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const scale = box.width === 0 ? 1 : width / box.width;
    setDay(dayAt((event.clientX - box.left) * scale, invertX, series.length));
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!crosshairKeys.includes(event.key)) {
      return;
    }
    event.preventDefault();
    const next = moveCrosshair(day ?? 0, event.key, series);
    if (next !== undefined) {
      setDay(next);
    }
  };

  // The lowest point's label sits above it, kept inside the chart.
  const lowestX = lowestDay === -1 ? 0 : middle(lowestDay);
  const lowestAnchor =
    lowestX < plot.left + 80 ? "start" : lowestX > plot.right - 80 ? "end" : "middle";

  return (
    <div className="grid gap-2">
      <p aria-live="polite" className="min-h-5 text-sm text-muted-foreground tabular">
        {shown === undefined ? "" : readout(shown)}
      </p>
      <div
        ref={ref}
        // The crosshair is a slider over the days, read out as "{date} · {amount}".
        role="slider"
        aria-label={label}
        aria-describedby={hintId}
        aria-valuemin={0}
        aria-valuemax={series.length - 1}
        aria-valuenow={day ?? 0}
        aria-valuetext={readout(shown ?? first)}
        tabIndex={0}
        onKeyDown={onKey}
        onFocus={() => {
          setDay((current) => current ?? 0);
        }}
        className="rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <svg
          aria-hidden="true"
          width={width}
          height={height}
          viewBox={`0 0 ${String(width)} ${String(height)}`}
          className="block max-w-full touch-none select-none"
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={() => {
            setDay(undefined);
          }}
        >
          {axis.zeroLine && axis.min < 0 && (
            <rect
              data-testid="below-zero"
              x={plot.left}
              y={y(0)}
              width={plot.right - plot.left}
              height={plot.bottom - y(0)}
              className="fill-destructive/10"
            />
          )}
          {axis.ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={plot.left}
                x2={plot.right}
                y1={y(tick)}
                y2={y(tick)}
                className="stroke-border"
              />
              <text
                x={plot.left - 8}
                y={y(tick)}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-muted-foreground text-xs tabular"
              >
                {formatAxisAmount(tick, currency, axis.fractionDigits)}
              </text>
            </g>
          ))}
          {axis.zeroLine && (
            <line
              data-testid="zero-line"
              x1={plot.left}
              x2={plot.right}
              y1={y(0)}
              y2={y(0)}
              strokeWidth={1.5}
              className="stroke-muted-foreground"
            />
          )}
          {ticks.map((tick, i) => {
            const point = series[tick];
            return (
              point !== undefined && (
                <g key={point.date}>
                  <line
                    x1={x(tick)}
                    x2={x(tick)}
                    y1={plot.bottom}
                    y2={plot.bottom + 4}
                    className="stroke-muted-foreground"
                  />
                  {i % labelEvery === 0 && (
                    <text
                      x={x(tick)}
                      y={plot.bottom + 18}
                      textAnchor="middle"
                      className="fill-muted-foreground text-xs"
                    >
                      {monthText(point.date)}
                    </text>
                  )}
                </g>
              )
            );
          })}
          <path
            data-testid="balance-line"
            d={stepPath(values, x, y)}
            fill="none"
            strokeWidth={2}
            className="stroke-primary"
          />
          {lowest !== undefined && lowestDay !== -1 && (
            <g data-testid="lowest-marker">
              <circle
                cx={lowestX}
                cy={y(values[lowestDay] ?? 0)}
                r={4}
                className="fill-background stroke-foreground"
                strokeWidth={2}
              />
              <text
                x={lowestX}
                y={Math.max(y(values[lowestDay] ?? 0) - 10, 12)}
                textAnchor={lowestAnchor}
                // A halo in the card's colour keeps it readable over the line.
                paintOrder="stroke"
                strokeWidth={4}
                strokeLinejoin="round"
                className="fill-foreground stroke-card text-xs font-medium tabular"
              >
                {readout(lowest)}
              </text>
            </g>
          )}
          {shown !== undefined && day !== undefined && (
            <g data-testid="crosshair">
              <line
                x1={middle(day)}
                x2={middle(day)}
                y1={plot.top}
                y2={plot.bottom}
                className="stroke-muted-foreground"
                strokeDasharray="3 3"
              />
              <circle cx={middle(day)} cy={y(values[day] ?? 0)} r={4} className="fill-primary" />
            </g>
          )}
        </svg>
      </div>
      <p id={hintId} className="sr-only">
        {t("forecast.chartHint")}
      </p>
      <table className="sr-only">
        <caption>{t("forecast.tableCaption", { name })}</caption>
        <thead>
          <tr>
            <th scope="col">{t("forecast.tableDate")}</th>
            <th scope="col">{t("forecast.tableBalance")}</th>
          </tr>
        </thead>
        <tbody>
          {tablePoints(series, lowest).map(({ point, lowest: isLowest }) => (
            <tr key={point.date}>
              <th scope="row">
                {isLowest
                  ? t("forecast.tableLowest", { date: dateText(point.date) })
                  : dateText(point.date)}
              </th>
              <td>{formatMoney(point.balance)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
