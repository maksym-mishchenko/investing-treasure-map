import { NextRequest } from "next/server"
import { parseChartQuote, type TickerData } from "@/lib/yahooChart"

// In-memory cache: 15 minute TTL
let cache: { data: Record<string, TickerData>; expires: number } | null = null
const CACHE_TTL = 15 * 60 * 1000

export async function GET(request: NextRequest) {
  const symbolsParam = request.nextUrl.searchParams.get("symbols")
  if (!symbolsParam) {
    return Response.json({ error: "symbols parameter required" }, { status: 400 })
  }

  const requestedSymbols = symbolsParam.split(",").slice(0, 10) // max 10

  // Return from cache if valid
  if (cache && Date.now() < cache.expires) {
    const result: Record<string, TickerData> = {}
    for (const s of requestedSymbols) {
      if (cache.data[s]) result[s] = cache.data[s]
    }
    return Response.json({ tickers: result, cached: true })
  }

  // Yahoo Finance v8 chart API (free, no key). The v7 batch quote endpoint now
  // returns 401, so each symbol is fetched on its own.
  const allSymbols = ["SPY", "VTI", "VNQ", "AAPL", "MSFT", "KO", "JNJ", "PG", "O", "SCHD"]
  const data: Record<string, TickerData> = {}

  await Promise.all(
    allSymbols.map(async (symbol) => {
      try {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`
        const response = await fetch(url, {
          headers: { "User-Agent": "Mozilla/5.0" },
          next: { revalidate: 900 }, // 15 min ISR cache
        })
        if (!response.ok) return
        const quote = parseChartQuote(await response.json(), symbol)
        if (quote) data[symbol] = quote
      } catch {
        // One symbol failing must not hide the others
      }
    }),
  )

  // If Yahoo didn't work (they sometimes block), return unavailable message
  if (Object.keys(data).length === 0) {
    return Response.json({ tickers: {}, cached: false, error: "Market data temporarily unavailable" })
  }

  cache = { data, expires: Date.now() + CACHE_TTL }

  const result: Record<string, TickerData> = {}
  for (const s of requestedSymbols) {
    if (data[s]) result[s] = data[s]
  }

  return Response.json({ tickers: result, cached: false })
}
