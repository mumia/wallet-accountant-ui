import { describe, expect, it } from "vitest";

import { mappingProblems } from "./csv-mapping-rules";
import { mockCsvMapping } from "./db";

// The seeded mapping reads Date, Description, Amount and Id by header.
const withColumns = (columns: Partial<typeof mockCsvMapping.columns>) =>
  mappingProblems({ ...mockCsvMapping, columns: { ...mockCsvMapping.columns, ...columns } });

describe("the payer and merchant columns", () => {
  it("are optional", () => {
    expect(mappingProblems(mockCsvMapping)).toEqual([]);
    expect(withColumns({ payer: { header: "Payer" }, merchant: { header: "Merchant" } })).toEqual(
      [],
    );
  });

  it("can't share a column with another name, as the backend words it", () => {
    expect(withColumns({ payer: { position: 4 }, merchant: { position: 4 } })).toEqual([
      "the payer and merchant are both read from column 4",
    ]);
    expect(withColumns({ payee: { header: "Name" }, merchant: { header: "name" } })).toEqual([
      'the payee and merchant are both read from column "name"',
    ]);
  });

  it("are checked like any other column", () => {
    expect(
      mappingProblems({
        ...mockCsvMapping,
        has_header_row: false,
        columns: {
          booking_date: { position: 1 },
          description: { position: 2 },
          amount: { position: 3 },
          payer: { header: "Payer" },
        },
      }),
    ).toEqual(["the payer column is given by header, but the file has no header row"]);
    expect(withColumns({ merchant: { header: "Shop", position: 5 } })).toEqual([
      "the merchant column must be given by header or by position, not both",
    ]);
  });
});
