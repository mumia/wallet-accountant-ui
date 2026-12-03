import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeAll, describe, expect, it } from "vitest";

import { initI18n } from "../app/i18n";
import type { Month } from "../lib/month";
import { MonthInput } from "./month-input";

function Harness({ start, januariesOnly = false }: { start: Month; januariesOnly?: boolean }) {
  const [value, setValue] = useState(start);
  return (
    <>
      <MonthInput
        label="From"
        value={value}
        onValueChange={setValue}
        januariesOnly={januariesOnly}
        locale="en-US"
      />
      <output>{value}</output>
    </>
  );
}

describe("MonthInput", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it("picks any month and year", async () => {
    const user = userEvent.setup();
    render(<Harness start="2026-12" />);
    const field = screen.getByRole("group", { name: "From" });
    expect(field).toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Month" }), "March");
    expect(screen.getByRole("status")).toHaveTextContent("2026-03");
    const year = screen.getByRole("textbox", { name: "Year" });
    await user.clear(year);
    await user.type(year, "2031");
    expect(screen.getByRole("status")).toHaveTextContent("2031-03");
  });

  it("puts a half-typed year back when it loses focus", async () => {
    const user = userEvent.setup();
    render(<Harness start="2026-12" />);
    const year = screen.getByRole("textbox", { name: "Year" });
    await user.clear(year);
    await user.type(year, "20");
    await user.tab();
    expect(year).toHaveValue("2026");
    expect(screen.getByRole("status")).toHaveTextContent("2026-12");
  });

  it("fixes the month at January when only Januaries are offered", async () => {
    const user = userEvent.setup();
    render(<Harness start="2027-01" januariesOnly />);
    const month = screen.getByRole("combobox", { name: "Month" });
    expect(month).toBeDisabled();
    expect(month).toHaveValue("01");
    const year = screen.getByRole("textbox", { name: "Year" });
    await user.clear(year);
    await user.type(year, "2029");
    expect(screen.getByRole("status")).toHaveTextContent("2029-01");
  });
});
