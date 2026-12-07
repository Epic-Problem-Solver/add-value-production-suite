import type { Weather } from '../model/types'

const POINTS = 'https://api.weather.gov/points/'
const HOST = 'api.weather.gov'

export type ForecastResult = Weather | 'outside' | null

export interface WeatherDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>
  now: () => number
  timeoutMs?: number
}

interface Period {
  startTime?: unknown
  isDaytime?: unknown
  temperature?: unknown
  temperatureUnit?: unknown
  shortForecast?: unknown
  detailedForecast?: unknown
}

/** National Weather Service points, then the forecast URL from that response. No custom headers. */
export function createWeather(deps: WeatherDeps) {
  const timeoutMs = deps.timeoutMs ?? 10_000

  async function read(url: string): Promise<{ status: number; body: unknown } | null> {
    try {
      const response = await deps.fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
      const body: unknown = await response.json().catch(() => null)
      return { status: response.status, body }
    } catch {
      return null
    }
  }

  return {
    async forecast(lat: number, lon: number, day?: string): Promise<ForecastResult> {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
      const points = await read(`${POINTS}${lat},${lon}`)
      if (!points) return null
      if (points.status === 404) return 'outside'
      if (points.status !== 200) return null
      const forecast = forecastUrl(points.body)
      if (!forecast) return null
      const report = await read(forecast)
      if (!report || report.status !== 200) return null
      return fromPeriods(periodsOf(report.body), day, new Date(deps.now()).toISOString())
    },
  }
}

export const weather = createWeather({
  fetch: (url, init) => globalThis.fetch(url, init),
  now: () => Date.now(),
})

function forecastUrl(body: unknown): string | null {
  const properties = record(record(body)?.properties)
  const value = properties?.forecast
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.hostname !== HOST) return null
    return url.toString()
  } catch {
    return null
  }
}

function periodsOf(body: unknown): Period[] {
  const properties = record(record(body)?.properties)
  const periods = properties?.periods
  if (!Array.isArray(periods)) return []
  return periods.filter((item): item is Period => typeof item === 'object' && item !== null)
}

function fromPeriods(periods: Period[], day: string | undefined, fetchedAt: string): Weather | null {
  const chosen = day ? periods.filter((period) => localDate(period.startTime) === day) : periods
  if (day && chosen.length === 0) return null
  const daytime = chosen.find((period) => period.isDaytime === true)
  const nighttime = chosen.find((period) => period.isDaytime === false)
  const summarySource = daytime ?? nighttime
  const summary = text(summarySource?.shortForecast) || text(summarySource?.detailedForecast)
  const high = temperature(daytime)
  const low = temperature(nighttime)
  if (summary === '' && high === '' && low === '') return null
  return { summary, high, low, fetchedAt, source: 'nws' }
}

function localDate(value: unknown): string | null {
  if (typeof value !== 'string' || value.charAt(10) !== 'T') return null
  const date = value.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null
}

function temperature(period: Period | undefined): string {
  if (!period || typeof period.temperature !== 'number' || !Number.isFinite(period.temperature)) return ''
  const unit = text(period.temperatureUnit)
  return unit ? `${period.temperature} ${unit}` : String(period.temperature)
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null) return null
  return value as Record<string, unknown>
}
