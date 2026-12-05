import type { IntExt } from '../model/types'

export type StripPaper = 'int-day' | 'ext-day' | 'int-night' | 'ext-night'

/** INT/EXT uses the INT paper. The spec lists four papers, and the label still says INT/EXT. */
export function stripPaper(intExt: IntExt, timeOfDay: string): StripPaper {
  const night = isNight(timeOfDay)
  if (intExt === 'EXT' && night) return 'ext-night'
  if (intExt === 'EXT') return 'ext-day'
  if (night) return 'int-night'
  return 'int-day'
}

export function stripLabel(intExt: IntExt, timeOfDay: string): string {
  const time = timeOfDay.trim().toUpperCase()
  return `${intExt} ${time || 'DAY'}`
}

export function formatEighths(eighths: number): string {
  if (eighths <= 0) return '0'
  const pages = Math.floor(eighths / 8)
  const rest = eighths % 8
  if (pages === 0) return `${rest}/8`
  if (rest === 0) return String(pages)
  return `${pages} ${rest}/8`
}

export function isNight(timeOfDay: string): boolean {
  return timeOfDay.toUpperCase().split(/[^A-Z]+/).includes('NIGHT')
}
