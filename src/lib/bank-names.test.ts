import { describe, expect, it } from "vitest";

import { bankNamesSayMore } from "./bank-names";

describe("bankNamesSayMore", () => {
  it("is false with no bank names", () => {
    expect(bankNamesSayMore("Cafe Lua", undefined)).toBe(false);
    expect(bankNamesSayMore(undefined, undefined)).toBe(false);
    expect(bankNamesSayMore(undefined, {})).toBe(false);
  });

  it("is false when the only bank name is the Party", () => {
    expect(bankNamesSayMore("Vattenfall", { payee: "Vattenfall" })).toBe(false);
  });

  it("is true when a payee differs from the Party", () => {
    expect(bankNamesSayMore("Cafe Lua", { payee: "SUMUP *CAFE LUA", merchant: "Cafe Lua" })).toBe(
      true,
    );
    expect(bankNamesSayMore("ACME LDA", { payer: "ACME LDA", payee: "Me" })).toBe(true);
  });

  it("is false when the names differ only in case or spacing", () => {
    expect(bankNamesSayMore("Cafe Lua", { payee: "  CAFE LUA ", merchant: "cafe lua" })).toBe(
      false,
    );
  });

  it("is true with no Party and any bank name", () => {
    expect(bankNamesSayMore(undefined, { payer: "ACME LDA" })).toBe(true);
  });
});
