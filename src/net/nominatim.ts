import { APP_VERSION } from '../version'

const SEARCH = 'https://nominatim.openstreetmap.org/search'
const PACE_MS = 1000
const VIEW_SPAN = 0.25
const USER_AGENT = `Add Value Production Suite/${APP_VERSION}`

export interface NominatimPoint {
  lat: number
  lon: number
}

export interface NominatimHospital {
  name: string
  address: string
  phone: string
}

export interface NominatimDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>
  now: () => number
  wait: (ms: number) => Promise<void>
  timeoutMs?: number
}

interface RawPlace {
  lat?: unknown
  lon?: unknown
  name?: unknown
  display_name?: unknown
  extratags?: Record<string, unknown>
}

// Address and hospital lookups share one queue: at most one request a second.
// The first request is not delayed. A bounded amenity search uses q=[hospital].
export function createNominatim(deps: NominatimDeps) {
  const timeoutMs = deps.timeoutMs ?? 10_000
  let last = Number.NEGATIVE_INFINITY
  let chain: Promise<void> = Promise.resolve()

  function paced<T>(task: () => Promise<T>): Promise<T> {
    const run = chain.then(async () => {
      const start = deps.now()
      const delay = Math.max(0, last + PACE_MS - start)
      if (delay > 0) await deps.wait(delay)
      last = deps.now()
      return task()
    })
    chain = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  async function getPlaces(params: Record<string, string>): Promise<RawPlace[] | null> {
    const url = new URL(SEARCH)
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
    try {
      const response = await deps.fetch(url.toString(), {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!response.ok) return null
      const body: unknown = await response.json()
      if (!Array.isArray(body)) return null
      return body.filter((item): item is RawPlace => typeof item === 'object' && item !== null)
    } catch {
      return null
    }
  }

  return {
    lookupAddress(query: string): Promise<NominatimPoint | null> {
      const q = query.trim()
      if (q.length === 0) return Promise.resolve(null)
      return paced(async () => {
        const places = await getPlaces({ format: 'jsonv2', limit: '1', q })
        const place = places?.[0]
        if (!place) return null
        const lat = finite(place.lat)
        const lon = finite(place.lon)
        if (lat === null || lon === null) return null
        return { lat, lon }
      })
    },

    lookupHospital(lat: number, lon: number): Promise<NominatimHospital | null> {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return Promise.resolve(null)
      return paced(async () => {
        const places = await getPlaces({
          format: 'jsonv2',
          limit: '10',
          extratags: '1',
          addressdetails: '1',
          bounded: '1',
          viewbox: viewbox(lat, lon),
          q: '[hospital]',
        })
        const place = closestNamed(places ?? [], lat, lon)
        if (!place) return null
        const name = typeof place.name === 'string' ? place.name.trim() : ''
        if (name.length === 0) return null
        return {
          name,
          address: typeof place.display_name === 'string' ? place.display_name : '',
          phone: phoneOf(place),
        }
      })
    },
  }
}

export const nominatim = createNominatim({
  fetch: (url, init) => globalThis.fetch(url, init),
  now: () => Date.now(),
  wait: (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms)
    }),
})

function finite(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'string' || value.trim().length === 0) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function viewbox(lat: number, lon: number): string {
  const south = Math.max(-90, lat - VIEW_SPAN)
  const north = Math.min(90, lat + VIEW_SPAN)
  const west = lon - VIEW_SPAN
  const east = lon + VIEW_SPAN
  return `${west},${north},${east},${south}`
}

function closestNamed(places: RawPlace[], lat: number, lon: number): RawPlace | null {
  let best: { place: RawPlace; distance: number } | null = null
  for (const place of places) {
    const name = typeof place.name === 'string' ? place.name.trim() : ''
    const placeLat = finite(place.lat)
    const placeLon = finite(place.lon)
    if (name.length === 0 || placeLat === null || placeLon === null) continue
    const distance = (placeLat - lat) ** 2 + (placeLon - lon) ** 2
    if (!best || distance < best.distance) best = { place, distance }
  }
  return best?.place ?? null
}

function phoneOf(place: RawPlace): string {
  const tags = place.extratags
  if (!tags) return ''
  const phone = tags.phone
  if (typeof phone === 'string' && phone.trim().length > 0) return phone
  const contact = tags['contact:phone']
  return typeof contact === 'string' ? contact : ''
}
