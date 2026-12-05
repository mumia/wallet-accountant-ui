# 07: The Forecast tab

Status: ready-for-agent
Blocked by: 03
Waits on backend: no. v0.15.0 is tagged.

## What to build

The **Forecast** tab of the Scheduled page, from `getForecast`, in `src/features/forecast/`.

- **Showing** select (search param `forecast_account`): "Household total ({Base currency})" or any Account.
- **Headline** from the shown series: "Lowest: {amount} on {date}", or "Goes below zero on {date} (lowest {amount} on {date})" with the first day below zero.
- **Chart**, hand-drawn SVG, no chart library:
  - a step line over the 12 months; month ticks; y-axis in the series' currency;
  - a zero line when the range crosses or nears zero, with the area below it tinted in the warning colour;
  - a marker on `lowest` labelled with date and amount;
  - a crosshair by pointer, or with the chart focused ←/→ a day and PageUp/PageDown a month, showing "{date} · {amount}" and announced in a polite live region;
  - an accessible name and a visually hidden table (first of each month, and the lowest point);
  - the scale, step-path and first-below-zero maths as pure, unit-tested functions.
- **No balance yet**: "No balance yet. Import a Statement to see its Forecast." instead of a chart.
- **Table**: the total, then each Account in the API's order: Account | Today | Lowest (amount, date) | In 12 months | Notes (pending rows "3 pending rows (−212.40) aren't in this Forecast", "Not in the total: USD", "No balance yet"). Clicking a row shows it in the chart.
- **Footnote**: "The Forecast counts every Occurrence that isn't Matched, Skipped or suggested a Match, at its expected amount. Due and Overdue ones count today."

## Acceptance criteria

- [x] The total's headline and lowest point match the mock's Forecast for the pinned clock
- [x] An Account whose series dips below zero says "Goes below zero on …"
- [x] The no-balance Account shows the message, not a chart; the USD Account's row says "Not in the total: USD"
- [x] Skipping an Overdue Occurrence changes today's balance in the Forecast
- [x] The crosshair moves by keyboard and its value is announced
- [x] Unit tests cover the scales, the step path and the first day below zero
- [x] axe passes on the tab with notes and a no-balance Account
- [x] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 20–22; "The Forecast tab (ticket 07)".

## Comments

- 2026-12-05: built on `build/scheduled-transactions-07-forecast-tab`, stacked on ticket 05's branch (PR #102 still open; both change the Scheduled page's tabs). Decided while building:
  - **The Forecast is its own feature** (`src/features/forecast/`), as the spec says. A feature can't import another, so the route builds `ForecastTab` and hands it to `ScheduledPage` as its `forecast` slot.
  - **The crosshair is a `slider`** over the days (aria-valuetext "{date} · {amount}"), focusable, with ←/→, PageUp/PageDown and Home/End. jsx-a11y refuses keyboard handlers on a `role="img"`. The readout above the chart is also the polite live region the spec asks for.
  - **"Today" in the table is the series' first day**, which includes the Due and Overdue Occurrences, so skipping the Overdue Salary changes it. "In 12 months" is the last day.
  - **Numbers for the chart only**: `plotValueForDisplay` and `formatAxisAmount` in the money module, the only place an amount becomes a JS number (ADR-0002). "Below zero" and the headline still read the exact decimal.
  - **The y-axis stretches to zero** when the balances come within 15% of it, so the zero line shows when the range nears zero. The zero line is neutral, and only the area below zero takes the warning (destructive) tint, so a healthy balance doesn't look alarming.
  - Home has no Account in another currency and none that goes below zero, so a component test (`forecast-tab.test.tsx`, with its own Forecast) covers "Goes below zero on …" and "Not in the total: USD". e2e covers the rest on the pinned clock.
