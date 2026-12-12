import type { NonShootDay, NonShootDayKind, Schedule } from '../model/types'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MS_PER_DAY = 86_400_000

export function isIsoDate(value: string | undefined): value is string {
  if (!value || !ISO_DATE_RE.test(value)) return false
  const parsed = toUtcMs(value)
  if (parsed === null) return false
  return fromUtcMs(parsed) === value
}

export function addCalendarDays(isoDate: string, delta: number): string {
  const ms = toUtcMs(isoDate)
  if (ms === null) return isoDate
  return fromUtcMs(ms + delta * MS_PER_DAY)
}

export function diffCalendarDays(startIso: string, endIso: string): number | null {
  const start = toUtcMs(startIso)
  const end = toUtcMs(endIso)
  if (start === null || end === null) return null
  return Math.round((end - start) / MS_PER_DAY)
}

function toUtcMs(isoDate: string): number | null {
  const parts = isoDate.split('-')
  if (parts.length !== 3) return null
  const year = Number(parts[0])
  const month = Number(parts[1])
  const day = Number(parts[2])
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null
  const ms = Date.UTC(year, month - 1, day)
  if (!Number.isFinite(ms)) return null
  return ms
}

function fromUtcMs(ms: number): string {
  const date = new Date(ms)
  const year = String(date.getUTCFullYear()).padStart(4, '0')
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Resolve calendar dates for each shoot day break on a schedule.
 * When `schedule.startDate` is absent, only explicit `strip.date` values are returned
 * so schedules without a start date keep existing behavior unchanged.
 */
export function resolveScheduleDates(
  schedule: Pick<Schedule, 'strips' | 'startDate' | 'nonShootDays'>,
): Map<string, string> {
  const dates = new Map<string, string>()
  const nonShoot = new Set((schedule.nonShootDays ?? []).map((item) => item.date))
  const autoDate = isIsoDate(schedule.startDate?.trim())
  let cursor: string | null = autoDate ? schedule.startDate!.trim() : null

  for (const strip of schedule.strips) {
    if (strip.kind !== 'day') continue
    const explicit = strip.date?.trim()
    if (explicit) {
      dates.set(strip.id, explicit)
      if (autoDate && isIsoDate(explicit)) {
        cursor = addCalendarDays(explicit, 1)
      }
      continue
    }
    if (!cursor) continue
    let guard = 0
    while (nonShoot.has(cursor) && guard < 1000) {
      cursor = addCalendarDays(cursor, 1)
      guard += 1
    }
    dates.set(strip.id, cursor)
    cursor = addCalendarDays(cursor, 1)
  }

  return dates
}

export interface CalendarSlot {
  id: string
  kind: 'shoot' | NonShootDayKind
  label: string
  date?: string
  dayId?: string
  shootIndex?: number
}

const nonShootShortLabel: Record<NonShootDayKind, string> = {
  off: 'Off',
  holiday: 'Holiday',
  prep: 'Prep',
  travel: 'Travel',
  rehearsal: 'Rehearsal',
}

/**
 * Build an ordered calendar timeline interleaving shoot days with any configured non-shoot days.
 * Only used when the schedule defines non-shoot days alongside dated shoot days.
 */
export function buildCalendarTimeline(
  shootList: readonly { dayId: string; number: number; label: string; date?: string }[],
  nonShootDays: readonly NonShootDay[],
): CalendarSlot[] {
  if (nonShootDays.length === 0) {
    return shootList.map((day, index) => ({
      id: day.dayId,
      kind: 'shoot',
      label: day.label,
      ...(day.date ? { date: day.date } : {}),
      dayId: day.dayId,
      shootIndex: index,
    }))
  }

  const datedShoots = shootList.filter((day) => isIsoDate(day.date))
  if (datedShoots.length === 0) {
    return shootList.map((day, index) => ({
      id: day.dayId,
      kind: 'shoot',
      label: day.label,
      ...(day.date ? { date: day.date } : {}),
      dayId: day.dayId,
      shootIndex: index,
    }))
  }

  const firstShootDate = datedShoots[0]!.date!
  const lastShootDate = datedShoots[datedShoots.length - 1]!.date!

  const shootByDate = new Map<string, { dayId: string; label: string; shootIndex: number }[]>()
  const undatedShoots: CalendarSlot[] = []
  shootList.forEach((day, index) => {
    if (isIsoDate(day.date)) {
      const bucket = shootByDate.get(day.date)
      const entry = { dayId: day.dayId, label: day.label, shootIndex: index }
      if (bucket) bucket.push(entry)
      else shootByDate.set(day.date, [entry])
    } else {
      undatedShoots.push({
        id: day.dayId,
        kind: 'shoot',
        label: day.label,
        dayId: day.dayId,
        shootIndex: index,
      })
    }
  })

  const nonShootByDate = new Map<string, NonShootDay>()
  for (const item of nonShootDays) {
    if (isIsoDate(item.date)) nonShootByDate.set(item.date, item)
  }

  // Include non-shoot days within the shoot span, plus any travel or rehearsal days right before or after.
  let rangeStart = firstShootDate
  let rangeEnd = lastShootDate
  for (const item of nonShootDays) {
    if (!isIsoDate(item.date)) continue
    if (item.kind === 'travel' || item.kind === 'rehearsal') {
      if (item.date < rangeStart) rangeStart = item.date
      if (item.date > rangeEnd) rangeEnd = item.date
    }
  }

  const slots: CalendarSlot[] = []
  const seenDates = new Set<string>()
  const allDates = new Set<string>()
  for (const date of shootByDate.keys()) allDates.add(date)
  for (const item of nonShootDays) {
    if (!isIsoDate(item.date)) continue
    if (item.date >= rangeStart && item.date <= rangeEnd) {
      allDates.add(item.date)
    }
  }

  const orderedDates = [...allDates].sort()
  for (const date of orderedDates) {
    if (seenDates.has(date)) continue
    seenDates.add(date)
    const shoots = shootByDate.get(date)
    if (shoots && shoots.length > 0) {
      for (const shoot of shoots) {
        slots.push({
          id: shoot.dayId,
          kind: 'shoot',
          label: shoot.label,
          date,
          dayId: shoot.dayId,
          shootIndex: shoot.shootIndex,
        })
      }
      continue
    }
    const off = nonShootByDate.get(date)
    if (off) {
      slots.push({
        id: `non-shoot:${off.date}`,
        kind: off.kind,
        label: off.label?.trim() || `${nonShootShortLabel[off.kind]} (${off.date})`,
        date: off.date,
      })
    }
  }

  slots.push(...undatedShoots)
  return slots
}
