import type { BannerType, Project, Scene, Strip } from '../model/types'
import { resolveScheduleDates } from './calendar'
import { dayTotals } from './totals'

export type DayItem =
  | { kind: 'scene'; sceneId: string }
  | { kind: 'manual'; title: string; eighths: number; castIds: readonly string[] }
  | { kind: 'banner'; banner: BannerType; text: string }

export interface ShootDay {
  dayId: string
  number: number
  label: string
  date?: string
  eighths: number
  minutes: number
  scenes: number
  items: DayItem[]
}

/** Days in board order. Strips before the first day break are left out. A banner belongs to the day it follows. */
export function shootDays(project: Project, scheduleId?: string): ShootDay[] {
  const targetId = scheduleId ?? project.activeScheduleId
  const schedule = project.schedules.find((item) => item.id === targetId)
  if (!schedule) return []
  const totals = dayTotals(schedule.strips, project.scenes, project.settings)
  const byId = new Map(totals.map((total) => [total.dayId, total]))
  const resolvedDates = resolveScheduleDates(schedule)
  const scenes = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const days: ShootDay[] = []
  let current: ShootDay | null = null
  for (const strip of schedule.strips) {
    if (strip.kind === 'day') {
      const total = byId.get(strip.id)
      const number = days.length + 1
      const date = resolvedDates.get(strip.id) ?? strip.date?.trim()
      const day: ShootDay = {
        dayId: strip.id,
        number,
        label: strip.label.trim() || `Day ${number}`,
        eighths: total?.eighths ?? 0,
        minutes: total?.minutes ?? 0,
        scenes: total?.scenes ?? 0,
        items: [],
      }
      if (date) day.date = date
      days.push(day)
      current = day
      continue
    }
    if (!current) continue
    pushItem(current, strip, scenes)
  }
  return days
}

function pushItem(day: ShootDay, strip: Strip, scenes: Map<string, Scene>): void {
  if (strip.kind === 'banner') {
    day.items.push({ kind: 'banner', banner: strip.type, text: strip.text })
    return
  }
  if (strip.kind === 'day' || strip.dayId !== day.dayId) return
  if (strip.kind === 'manual') {
    day.items.push({
      kind: 'manual',
      title: strip.title,
      eighths: strip.eighths,
      castIds: strip.castIds,
    })
    return
  }
  if (!scenes.has(strip.sceneId)) return
  day.items.push({ kind: 'scene', sceneId: strip.sceneId })
}
