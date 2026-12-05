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

- [ ] The total's headline and lowest point match the mock's Forecast for the pinned clock
- [ ] An Account whose series dips below zero says "Goes below zero on …"
- [ ] The no-balance Account shows the message, not a chart; the USD Account's row says "Not in the total: USD"
- [ ] Skipping an Overdue Occurrence changes today's balance in the Forecast
- [ ] The crosshair moves by keyboard and its value is announced
- [ ] Unit tests cover the scales, the step path and the first day below zero
- [ ] axe passes on the tab with notes and a no-balance Account
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): stories 20–22; "The Forecast tab (ticket 07)".

## Comments
