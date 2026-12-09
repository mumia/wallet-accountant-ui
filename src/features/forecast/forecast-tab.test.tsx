import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeAll, describe, expect, it } from "vitest";

import { createApi } from "../../api/client";
import { ApiContext } from "../../api/context";
import type { components, Decimal } from "../../api/schema.gen";
import { initI18n } from "../../app/i18n";
import { RealmIdProvider } from "../../lib/realm-id";
import type { Forecast, ForecastPoint } from "./forecast-model";
import { forecastQuery } from "./forecast-query";
import { ForecastTab } from "./forecast-tab";

type Account = components["schemas"]["Account"];

const realm = "realm-1";
const household = "household-1";
const ids = { main: "main", card: "card", dollars: "dollars" };

/** Daily points from 15 Dec 2026, one per amount, in `currency`. */
function series(amounts: readonly string[], currency = "EUR"): ForecastPoint[] {
  const start = Date.UTC(2026, 11, 15);
  return amounts.map((amount, day) => ({
    date: new Date(start + day * 86_400_000).toISOString().slice(0, 10),
    balance: { amount: amount as Decimal, currency },
  }));
}

const money = (amount: string, currency = "EUR") => ({ amount: amount as Decimal, currency });
const none = { count: 0, money_in: money("0.00"), money_out: money("0.00") };

/** Main dips below zero on 17 Dec and is lowest on 18 Dec; a year of days. */
const mainAmounts = [
  "120.00",
  "40.00",
  "-5.00",
  "-310.00",
  ...new Array<string>(362).fill("900.00"),
];
const main = series(mainAmounts);
const dollars = series(new Array<string>(366).fill("50.00"), "USD");

const forecast: Forecast = {
  from: "2026-12-15",
  until: "2027-12-15",
  currency: "EUR",
  total: { series: main, lowest: main[3] ?? { date: "", balance: money("0") } },
  accounts: [
    {
      account_id: ids.main,
      currency: "EUR",
      balance: money("120.00"),
      series: main,
      ...(main[3] === undefined ? {} : { lowest: main[3] }),
      pending: { count: 3, money_in: money("500.00"), money_out: money("1310.80") },
    },
    { account_id: ids.card, currency: "EUR", series: [], pending: none },
    {
      account_id: ids.dollars,
      currency: "USD",
      balance: money("50.00", "USD"),
      series: dollars,
      ...(dollars[0] === undefined ? {} : { lowest: dollars[0] }),
      pending: {
        count: 1,
        money_in: money("0.00", "USD"),
        money_out: money("19.99", "USD"),
      },
    },
  ],
  not_converted: [ids.dollars],
};

const account = (account_id: string, name: string, currency = "EUR"): Account => ({
  account_id,
  name,
  kind: "BANK_ACCOUNT",
  currency,
  start_date: "2026-01-01",
  awaiting_first_statement_import: false,
  open_month: "2026-12",
  pending: 0,
  suspected_duplicates: 0,
});

function Tab() {
  const [accountId, setAccountId] = useState<string>();
  return (
    <RealmIdProvider value={realm}>
      <ForecastTab householdId={household} accountId={accountId} onAccount={setAccountId} />
    </RealmIdProvider>
  );
}

function renderTab() {
  const api = createApi({ baseUrl: "/api" });
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  queryClient.setQueryData(forecastQuery(api.api, realm, household).queryKey, forecast);
  queryClient.setQueryData(
    api.api.queryOptions("get", "/realms/{realm_id}/households/{household_id}/accounts", {
      params: { path: { realm_id: realm, household_id: household } },
    }).queryKey,
    {
      items: [
        account(ids.main, "Main"),
        account(ids.card, "Credit card"),
        account(ids.dollars, "Dollars", "USD"),
      ],
    },
  );
  const router = createRouter({
    routeTree: createRootRoute({ component: Tab }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <ApiContext value={api}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ApiContext>,
  );
}

/** The table row whose Account button is `name`. */
function rowOf(name: string): HTMLElement {
  const row = screen.getByRole("button", { name }).closest("tr");
  if (row === null) {
    throw new Error(`No row for ${name}`);
  }
  return row;
}

describe("the Forecast tab", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it("says when the total first goes below zero, and its lowest point", async () => {
    renderTab();

    expect(
      await screen.findByRole("heading", {
        name: "Goes below zero on Dec 17, 2026 (lowest -€310.00 on Dec 18, 2026)",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Showing" })).toHaveDisplayValue(
      "Household total (EUR)",
    );
    expect(
      screen.getByRole("slider", {
        name: "Forecast of Household total (EUR), Dec 15, 2026 to Dec 15, 2027",
      }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("zero-line")).toBeInTheDocument();
    expect(screen.getByTestId("below-zero")).toBeInTheDocument();
    expect(screen.getByTestId("lowest-marker")).toHaveTextContent("Dec 18, 2026 · -€310.00");
  });

  it("lists the total and each Account with their notes", async () => {
    renderTab();
    await screen.findByRole("table", { name: "Forecast by Account" });

    const total = rowOf("Household total");
    expect(total).toHaveTextContent("€120.00");
    expect(total).toHaveTextContent("-€310.00Dec 18, 2026");
    expect(total).toHaveTextContent("€900.00");
    expect(rowOf("Main")).toHaveTextContent(
      "3 pending rows (+€500.00, -€1,310.80) aren't in this Forecast",
    );
    expect(rowOf("Credit card")).toHaveTextContent("No balance yet");
    expect(rowOf("Credit card")).toHaveTextContent("—");
    expect(rowOf("Dollars")).toHaveTextContent("1 pending row (-$19.99) isn't in this Forecast");
    expect(rowOf("Dollars")).toHaveTextContent("Not in the total: USD");
    expect(
      screen.getByText(
        "The Forecast counts every Occurrence that isn't Matched, Skipped or suggested a Match, at its expected amount. Due and Overdue ones count today.",
      ),
    ).toBeInTheDocument();
  });

  it("shows the message instead of a chart for an Account with no balance yet", async () => {
    const user = userEvent.setup();
    renderTab();

    await user.click(await screen.findByRole("button", { name: "Credit card" }));

    expect(
      screen.getByText("No balance yet. Import a Statement to see its Forecast."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
  });

  it("shows a row in the chart when it is clicked, and its lowest point", async () => {
    const user = userEvent.setup();
    renderTab();

    await user.click(await screen.findByRole("button", { name: "Dollars" }));

    expect(screen.getByRole("button", { name: "Dollars" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("combobox", { name: "Showing" })).toHaveDisplayValue("Dollars");
    expect(
      screen.getByRole("heading", { name: "Lowest: $50.00 on Dec 15, 2026" }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("zero-line")).not.toBeInTheDocument();
  });

  it("moves the crosshair by keyboard and announces its value", async () => {
    const user = userEvent.setup();
    renderTab();
    const chart = await screen.findByRole("slider");

    await user.tab();
    await user.tab();
    expect(chart).toHaveFocus();
    await user.keyboard("{ArrowRight}{ArrowRight}");
    const status = screen.getByText("Dec 17, 2026 · -€5.00");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(chart).toHaveAttribute("aria-valuetext", "Dec 17, 2026 · -€5.00");

    await user.keyboard("{PageDown}");
    expect(status).toHaveTextContent("Jan 17, 2027 · €900.00");
    await user.keyboard("{PageUp}{ArrowLeft}");
    expect(status).toHaveTextContent("Dec 16, 2026 · €40.00");
  });

  it("reads the first of each month and the lowest point in a hidden table", async () => {
    renderTab();

    const table = await screen.findByRole("table", {
      name: "Forecast of Household total (EUR): the first of each month and the lowest point",
    });
    const rows = within(table).getAllByRole("row");
    // The header, the first day, the lowest point, then twelve firsts of a month.
    expect(rows).toHaveLength(15);
    expect(rows[2]).toHaveTextContent("Dec 18, 2026 (lowest)-€310.00");
  });
});
