import { describe, expect, it } from 'vitest'
import { createNominatim } from '../../src/net/nominatim'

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

function client(fetch: (url: string, init: RequestInit) => Promise<Response>, timeoutMs?: number) {
  const waits: number[] = []
  let time = 0
  const nominatim = createNominatim({
    fetch,
    now: () => time,
    wait: async (ms) => {
      waits.push(ms)
      time += ms
    },
    timeoutMs,
  })
  return { nominatim, waits }
}

describe('nominatim', () => {
  it('reads the first address hit and does not wait before it', async () => {
    const seen: { url: string; init: RequestInit }[] = []
    const { nominatim, waits } = client(async (url, init) => {
      seen.push({ url, init })
      return json([{ lat: '39.7', lon: '-86.1', display_name: 'County barn' }])
    })
    await expect(nominatim.lookupAddress('  County barn  ')).resolves.toEqual({ lat: 39.7, lon: -86.1 })
    expect(waits).toEqual([])
    const first = at(seen, 0)
    const url = new URL(first.url)
    expect(url.host).toBe('nominatim.openstreetmap.org')
    expect(url.pathname).toBe('/search')
    expect(url.searchParams.get('format')).toBe('jsonv2')
    expect(url.searchParams.get('limit')).toBe('1')
    expect(url.searchParams.get('q')).toBe('County barn')
    const headers = new Headers(first.init.headers)
    expect(headers.get('User-Agent')).toBe('Add Value Production Suite/0.1.0')
    expect(first.init.signal).toBeInstanceOf(AbortSignal)
  })

  it('waits one second before the next lookup on the shared queue', async () => {
    const urls: string[] = []
    const { nominatim, waits } = client(async (url) => {
      urls.push(url)
      if (url.includes('%5Bhospital%5D')) return json([])
      return json([{ lat: '1', lon: '2' }])
    })
    await nominatim.lookupAddress('one')
    expect(waits).toEqual([])
    await nominatim.lookupHospital(0, 0)
    expect(waits).toEqual([1000])
    expect(urls).toHaveLength(2)
    const hospitalUrl = new URL(at(urls, 1))
    expect(hospitalUrl.search).toContain('%5Bhospital%5D')
    expect(hospitalUrl.searchParams.get('bounded')).toBe('1')
  })

  it('returns null when the address search misses, fails, or is not a list', async () => {
    const bodies: Array<() => Response> = [
      () => json([]),
      () => new Response('no', { status: 500 }),
      () => new Response('{', { status: 200 }),
      () => json({ error: 'no' }),
      () => json([{ lat: 'nope', lon: '1' }]),
    ]
    let index = 0
    const { nominatim } = client(async () => {
      const next = at(bodies, index)
      index += 1
      return next()
    })
    for (let n = 0; n < bodies.length; n += 1) {
      await expect(nominatim.lookupAddress(`query ${n}`)).resolves.toBeNull()
    }
  })

  it('does not fetch a blank query or non-finite coordinates', async () => {
    let calls = 0
    const { nominatim } = client(async () => {
      calls += 1
      return json([])
    })
    await expect(nominatim.lookupAddress('   ')).resolves.toBeNull()
    await expect(nominatim.lookupHospital(Number.NaN, 0)).resolves.toBeNull()
    await expect(nominatim.lookupHospital(0, Number.POSITIVE_INFINITY)).resolves.toBeNull()
    expect(calls).toBe(0)
  })

  it('picks the closest named hospital and keeps its phone', async () => {
    const urls: string[] = []
    const { nominatim } = client(async (url) => {
      urls.push(url)
      return json([
        { lat: '1', lon: '0', name: 'Far Hospital', display_name: 'Far', extratags: { phone: '111' } },
        {
          lat: '0.1',
          lon: '0.1',
          name: ' County General ',
          display_name: 'County General, Town',
          extratags: { phone: '317-555-0100' },
        },
        { lat: '0.01', lon: '0', name: '', display_name: 'Nameless closer' },
        { lat: '0', lon: '0', display_name: 'No name field' },
      ])
    })
    await expect(nominatim.lookupHospital(0, 0)).resolves.toEqual({
      name: 'County General',
      address: 'County General, Town',
      phone: '317-555-0100',
    })
    const parsed = new URL(at(urls, 0))
    expect(parsed.searchParams.get('q')).toBe('[hospital]')
    expect(parsed.searchParams.get('bounded')).toBe('1')
    expect(parsed.searchParams.get('limit')).toBe('10')
    expect(parsed.searchParams.get('extratags')).toBe('1')
    expect(parsed.search).toContain('%5Bhospital%5D')
    expect(parsed.searchParams.get('viewbox')).toBe('-0.25,0.25,0.25,-0.25')
  })

  it('clamps the hospital viewbox to the latitude limits', async () => {
    const urls: string[] = []
    const { nominatim } = client(async (url) => {
      urls.push(url)
      return json([])
    })
    await expect(nominatim.lookupHospital(89, 10)).resolves.toBeNull()
    expect(new URL(at(urls, 0)).searchParams.get('viewbox')).toBe('9.75,89.25,10.25,88.75')
  })

  it('reads contact:phone when phone is absent and skips a nameless result', async () => {
    let call = 0
    const { nominatim } = client(async () => {
      call += 1
      if (call === 1) {
        return json([
          {
            lat: '0',
            lon: '0',
            name: 'Clinic',
            display_name: '',
            extratags: { 'contact:phone': '555' },
          },
        ])
      }
      return json([{ lat: '0', lon: '0', name: '   ', display_name: 'Nowhere' }])
    })
    await expect(nominatim.lookupHospital(0, 0)).resolves.toEqual({
      name: 'Clinic',
      address: '',
      phone: '555',
    })
    await expect(nominatim.lookupHospital(1, 1)).resolves.toBeNull()
  })

  it('returns null when the request times out', async () => {
    let signal: AbortSignal | undefined
    const { nominatim } = client((_url, init) => {
      signal = init.signal ?? undefined
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted', 'TimeoutError'))
        })
      })
    }, 20)
    await expect(nominatim.lookupAddress('london')).resolves.toBeNull()
    expect(signal?.aborted).toBe(true)
  })
})
