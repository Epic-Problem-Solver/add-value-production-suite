import { describe, expect, it } from 'vitest'
import { createWeather } from '../../src/net/weather'

function at<T>(items: readonly T[], index: number): T {
  const item = items[index]
  if (item === undefined) throw new Error(`missing item ${index}`)
  return item
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const periods = [
  {
    startTime: '2026-06-01T06:00:00-05:00',
    isDaytime: true,
    temperature: 75,
    temperatureUnit: 'F',
    shortForecast: 'Sunny',
  },
  {
    startTime: '2026-06-01T18:00:00-05:00',
    isDaytime: false,
    temperature: 55,
    temperatureUnit: 'F',
    shortForecast: 'Clear',
  },
  {
    startTime: '2026-06-02T06:00:00-05:00',
    isDaytime: true,
    temperature: 80,
    temperatureUnit: 'F',
    shortForecast: 'Hot',
  },
]

function pointsBody(forecast = 'https://api.weather.gov/gridpoints/TOP/31,80/forecast') {
  return { properties: { forecast } }
}

describe('weather', () => {
  it('asks weather.gov for the point and then the forecast, with no custom headers', async () => {
    const seen: { url: string; init: RequestInit }[] = []
    const client = createWeather({
      fetch: async (url, init) => {
        seen.push({ url, init })
        if (url.includes('/points/')) return json(pointsBody())
        return json({ properties: { periods } })
      },
      now: () => Date.parse('2026-06-01T15:00:00.000Z'),
    })
    await expect(client.forecast(39.7, -86.1)).resolves.toEqual({
      summary: 'Sunny',
      high: '75 F',
      low: '55 F',
      fetchedAt: '2026-06-01T15:00:00.000Z',
      source: 'nws',
    })
    expect(seen.map((item) => item.url)).toEqual([
      'https://api.weather.gov/points/39.7,-86.1',
      'https://api.weather.gov/gridpoints/TOP/31,80/forecast',
    ])
    const first = at(seen, 0)
    expect(first.init.headers).toBeUndefined()
    expect(first.init.signal).toBeInstanceOf(AbortSignal)
    expect(at(seen, 1).init.headers).toBeUndefined()
  })

  it('uses the shoot date when the day has one', async () => {
    const client = createWeather({
      fetch: async (url) => (url.includes('/points/') ? json(pointsBody()) : json({ properties: { periods } })),
      now: () => Date.parse('2026-06-01T15:00:00.000Z'),
    })
    await expect(client.forecast(39.7, -86.1, '2026-06-02')).resolves.toMatchObject({
      summary: 'Hot',
      high: '80 F',
      low: '',
    })
  })

  it('treats a missing point as outside the US and does not fetch a forecast', async () => {
    const seen: string[] = []
    const client = createWeather({
      fetch: async (url) => {
        seen.push(url)
        return json({ title: 'Data Unavailable For Requested Point' }, 404)
      },
      now: () => 0,
    })
    await expect(client.forecast(51.5, -0.1)).resolves.toBe('outside')
    expect(seen).toEqual(['https://api.weather.gov/points/51.5,-0.1'])
  })

  it('returns null when the forecast fails or the link leaves weather.gov', async () => {
    const bodies: Array<(url: string) => Response | Promise<Response>> = [
      () => json({}, 500),
      (url) => (url.includes('/points/') ? json(pointsBody('https://example.com/forecast')) : json({})),
      (url) => (url.includes('/points/') ? json(pointsBody()) : json({}, 500)),
      () => {
        throw new Error('offline')
      },
    ]
    let index = 0
    const seen: string[] = []
    const client = createWeather({
      fetch: async (url) => {
        seen.push(url)
        return at(bodies, index)(url)
      },
      now: () => 0,
    })
    await expect(client.forecast(1, 2)).resolves.toBeNull()
    index += 1
    await expect(client.forecast(1, 2)).resolves.toBeNull()
    index += 1
    await expect(client.forecast(1, 2)).resolves.toBeNull()
    index += 1
    await expect(client.forecast(1, 2)).resolves.toBeNull()
    expect(seen.filter((url) => url.includes('example.com'))).toEqual([])
    expect(seen.filter((url) => url.includes('/gridpoints/'))).toEqual([
      'https://api.weather.gov/gridpoints/TOP/31,80/forecast',
    ])
  })
})
