import type { PaletteSwatch } from '../model'

const SAMPLE_SIZE = 64
const MIN_ALPHA = 128
const BUCKET_SHIFT = 4 // 16 levels per channel (4096 buckets)
const MIN_DISTANCE_SQ = 36 * 36

interface Bucket {
  sumR: number
  sumG: number
  sumB: number
  count: number
}

/** Format an RGB swatch for CSS backgroundColor without using hex literals. */
export function swatchCssColor(swatch: PaletteSwatch): string {
  const r = clampChannel(swatch.r)
  const g = clampChannel(swatch.g)
  const b = clampChannel(swatch.b)
  return `rgb(${r}, ${g}, ${b})`
}

/** Human-readable RGB label for UI badges and PDFs. */
export function formatSwatchLabel(swatch: PaletteSwatch): string {
  const r = clampChannel(swatch.r)
  const g = clampChannel(swatch.g)
  const b = clampChannel(swatch.b)
  return `RGB ${r}, ${g}, ${b}`
}

/**
 * Extract up to `count` dominant colour swatches from RGBA pixel data using
 * bucket quantization and minimum-distance deduplication.
 */
export function extractPaletteFromPixels(
  data: Uint8ClampedArray | Uint8Array,
  count = 5,
): PaletteSwatch[] {
  if (count <= 0 || data.length < 4) return []
  const buckets = new Map<number, Bucket>()
  const stride = Math.max(1, Math.floor(data.length / (4 * 4096))) * 4

  for (let offset = 0; offset + 3 < data.length; offset += stride) {
    const a = data[offset + 3]!
    if (a < MIN_ALPHA) continue
    const r = data[offset]!
    const g = data[offset + 1]!
    const b = data[offset + 2]!
    const key = ((r >> BUCKET_SHIFT) << 8) | ((g >> BUCKET_SHIFT) << 4) | (b >> BUCKET_SHIFT)
    const bucket = buckets.get(key)
    if (bucket) {
      bucket.sumR += r
      bucket.sumG += g
      bucket.sumB += b
      bucket.count += 1
    } else {
      buckets.set(key, { sumR: r, sumG: g, sumB: b, count: 1 })
    }
  }

  if (buckets.size === 0) return []

  const ranked = [...buckets.values()]
    .sort((left, right) => right.count - left.count)
    .map((bucket) => ({
      r: clampChannel(Math.round(bucket.sumR / bucket.count)),
      g: clampChannel(Math.round(bucket.sumG / bucket.count)),
      b: clampChannel(Math.round(bucket.sumB / bucket.count)),
    }))

  const picked: PaletteSwatch[] = []
  for (const candidate of ranked) {
    if (picked.length >= count) break
    if (picked.every((existing) => colorDistanceSq(existing, candidate) >= MIN_DISTANCE_SQ)) {
      picked.push(candidate)
    }
  }

  // If the image is nearly monochrome, keep at least the top swatch(es) without duplicating identical RGBs.
  if (picked.length === 0 && ranked[0]) {
    picked.push(ranked[0])
  }
  return picked
}

/** Merge swatches across multiple mood board items into a concise board-level palette. */
export function aggregatePalette(swatches: readonly PaletteSwatch[], limit = 8): PaletteSwatch[] {
  const result: PaletteSwatch[] = []
  for (const swatch of swatches) {
    if (result.length >= limit) break
    if (result.every((existing) => colorDistanceSq(existing, swatch) >= MIN_DISTANCE_SQ)) {
      result.push(swatch)
    }
  }
  return result
}

/** Decode an uploaded image File into a small offscreen canvas and extract dominant RGB swatches. */
export async function extractPaletteFromImageFile(file: File, count = 5): Promise<PaletteSwatch[]> {
  if (typeof document === 'undefined') return []
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImage(url)
    const canvas = document.createElement('canvas')
    const width = Math.max(1, Math.min(SAMPLE_SIZE, img.naturalWidth || SAMPLE_SIZE))
    const height = Math.max(1, Math.min(SAMPLE_SIZE, img.naturalHeight || SAMPLE_SIZE))
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return []
    ctx.drawImage(img, 0, 0, width, height)
    const pixels = ctx.getImageData(0, 0, width, height).data
    return extractPaletteFromPixels(pixels, count)
  } catch {
    return []
  } finally {
    URL.revokeObjectURL(url)
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not decode image.'))
    img.src = src
  })
}

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)))
}

function colorDistanceSq(a: PaletteSwatch, b: PaletteSwatch): number {
  const dr = a.r - b.r
  const dg = a.g - b.g
  const db = a.b - b.b
  return dr * dr + dg * dg + db * db
}
