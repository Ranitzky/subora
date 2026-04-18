import { describe, expect, it } from "vitest";

import { convertAmount, resolveExchangeRate } from "@/lib/currency";
import { exchangeRates } from "@/tests/fixtures";

describe("currency conversion helpers", () => {
  it("uses the latest base-to-quote rate directly", () => {
    expect(resolveExchangeRate("EUR", "USD", exchangeRates)).toBeCloseTo(1.1);
  });

  it("derives inverse rates when converting back to the base currency", () => {
    expect(resolveExchangeRate("USD", "EUR", exchangeRates)).toBeCloseTo(1 / 1.1);
  });

  it("cross-converts between two non-base currencies", () => {
    expect(convertAmount(11, "USD", "GBP", exchangeRates)).toBeCloseTo(8.6, 2);
  });

  it("returns null when no rate is available", () => {
    expect(convertAmount(10, "JPY", "PLN", [])).toBeNull();
  });
});
