export interface TickerData {
  symbol: string
  name: string
  price: number
  change: number
  changePercent: number
  currency: string
}

interface ChartResponse {
  chart?: {
    error?: unknown
    result?: Array<{
      meta?: {
        symbol?: string
        currency?: string
        regularMarketPrice?: number
        shortName?: string
        longName?: string
      }
      indicators?: { quote?: Array<{ close?: Array<number | null> }> }
    }> | null
  }
}

/**
 * Turn one Yahoo v8 chart response into a quote. The v7 quote endpoint now
 * rejects unauthenticated requests, so the day change is derived from the
 * daily closes: latest price against the close before it.
 */
export function parseChartQuote(json: ChartResponse, symbol: string): TickerData | null {
  const result = json?.chart?.result?.[0]
  const meta = result?.meta
  const price = meta?.regularMarketPrice
  if (!meta || typeof price !== "number" || !Number.isFinite(price)) return null

  const closes = (result?.indicators?.quote?.[0]?.close ?? []).filter(
    (c): c is number => typeof c === "number" && Number.isFinite(c),
  )
  const previous = closes.length >= 2 ? closes[closes.length - 2] : price
  const change = price - previous

  return {
    symbol: meta.symbol ?? symbol,
    name: meta.shortName ?? meta.longName ?? symbol,
    price,
    change,
    changePercent: previous !== 0 ? (change / previous) * 100 : 0,
    currency: meta.currency ?? "USD",
  }
}
