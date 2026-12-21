import { describe, it, expect } from "vitest";
import { parseChartQuote } from "@/lib/yahooChart";

const chart = (price: number, closes: (number | null)[], extra = {}) => ({
  chart: {
    result: [
      {
        meta: { symbol: "SCHD", currency: "USD", regularMarketPrice: price, shortName: "Schwab Dividend ETF", ...extra },
        indicators: { quote: [{ close: closes }] },
      },
    ],
    error: null,
  },
});

describe("parseChartQuote", () => {
  it("computes change against the previous close", () => {
    const q = parseChartQuote(chart(13, [10, 11, 12, 13]), "SCHD");
    expect(q).toEqual({
      symbol: "SCHD",
      name: "Schwab Dividend ETF",
      price: 13,
      change: 1,
      changePercent: (1 / 12) * 100,
      currency: "USD",
    });
  });

  it("skips null closes when finding the previous close", () => {
    const q = parseChartQuote(chart(13, [10, null, 12, 13, null]), "SCHD");
    expect(q?.change).toBe(1);
  });

  it("reports zero change when only one close exists", () => {
    const q = parseChartQuote(chart(13, [13]), "SCHD");
    expect(q?.change).toBe(0);
    expect(q?.changePercent).toBe(0);
  });

  it("returns null when Yahoo reports an error or no result", () => {
    expect(parseChartQuote({ chart: { result: null, error: { code: "Not Found" } } }, "XXXX")).toBeNull();
    expect(parseChartQuote({}, "XXXX")).toBeNull();
  });

  it("returns null when the price is missing", () => {
    expect(parseChartQuote(chart(NaN, [1, 2]), "SCHD")).toBeNull();
  });
});
