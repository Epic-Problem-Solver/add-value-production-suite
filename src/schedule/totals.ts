import type { Strip } from '../model/types'

export type DayTotal = {
  dayId: string
  eighths: number
  minutes: number
  scenes: number
}

export function estimatedMinutes(
  eighths: number,
  settings: { dayLengthHours: number; eighthsPerDay: number },
): number {
  if (eighths <= 0 || settings.eighthsPerDay <= 0 || settings.dayLengthHours <= 0) return 0
  return Math.round((eighths / settings.eighthsPerDay) * settings.dayLengthHours * 60)
}

export function formatClock(minutes: number): string {
  const safe = Math.max(0, minutes)
  const hours = Math.floor(safe / 60)
  const rest = safe % 60
  return `${hours}:${String(rest).padStart(2, '0')}`
}

/** Boneyard strips are excluded. An empty day is 0 eighths. */
export function dayTotals(
  strips: readonly Strip[],
  scenes: readonly { id: string; eighths: number }[],
  settings: { dayLengthHours: number; eighthsPerDay: number },
): DayTotal[] {
  const sceneEighths = new Map(scenes.map((scene) => [scene.id, scene.eighths]))
  const totals: DayTotal[] = []
  let current: DayTotal | null = null
  for (const strip of strips) {
    if (strip.kind === 'day') {
      current = { dayId: strip.id, eighths: 0, minutes: 0, scenes: 0 }
      totals.push(current)
      continue
    }
    if (!current || strip.kind === 'banner' || strip.dayId !== current.dayId) continue
    current.eighths += strip.kind === 'scene' ? (sceneEighths.get(strip.sceneId) ?? 0) : strip.eighths
    current.scenes += 1
  }
  for (const total of totals) total.minutes = estimatedMinutes(total.eighths, settings)
  return totals
}
