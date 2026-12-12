import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import type { CalendarEventKind, NonShootDayKind, Project } from '../model/types'
import { addCalendarDays, isIsoDate } from './calendar'
import { shootDays } from './days'

export type CalendarEntrySource = 'shoot' | 'non-shoot' | 'event' | 'task'

export interface CalendarEntry {
  id: string
  date: string
  endDate?: string
  source: CalendarEntrySource
  kind: 'shoot' | NonShootDayKind | CalendarEventKind | 'task'
  title: string
  detail?: string
  locationName?: string
  done?: boolean
  sourceId?: string
}

const sourceOrder: Record<CalendarEntrySource, number> = {
  shoot: 0,
  'non-shoot': 1,
  event: 2,
  task: 3,
}

const nonShootTitles: Record<NonShootDayKind, string> = {
  off: 'Weekend / Off',
  holiday: 'Holiday',
  prep: 'Prep / Scout',
  travel: 'Travel',
  rehearsal: 'Rehearsal',
}

/**
 * Aggregate dated shoot days (via resolveScheduleDates/shootDays), non-shoot calendar days,
 * custom calendar milestones, and prep tasks with due dates into one chronological list.
 */
export function buildCalendarEntries(project: Project, scheduleId?: string): CalendarEntry[] {
  const targetId = scheduleId ?? project.activeScheduleId
  const schedule = project.schedules.find((item) => item.id === targetId)
  const locationsById = new Map(project.locations.map((loc) => [loc.id, loc]))
  const scenesById = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const entries: CalendarEntry[] = []

  if (schedule) {
    const days = shootDays(project, schedule.id)
    for (const day of days) {
      if (!isIsoDate(day.date)) continue
      const dayLocations = new Set<string>()
      for (const item of day.items) {
        if (item.kind !== 'scene') continue
        const scene = scenesById.get(item.sceneId)
        if (!scene?.locationId) continue
        const loc = locationsById.get(scene.locationId)
        if (loc) dayLocations.add(loc.name)
      }
      const locationName = dayLocations.size > 0 ? [...dayLocations].join(', ') : undefined
      const pages = formatEighths(day.eighths)
      const sceneWord = day.scenes === 1 ? 'scene' : 'scenes'
      const detail = `${day.scenes} ${sceneWord} (${pages} pp)`
      entries.push({
        id: `shoot:${day.dayId}`,
        date: day.date,
        source: 'shoot',
        kind: 'shoot',
        title: day.label,
        detail,
        ...(locationName ? { locationName } : {}),
        sourceId: day.dayId,
      })
    }

    for (const nonShoot of schedule.nonShootDays ?? []) {
      if (!isIsoDate(nonShoot.date)) continue
      entries.push({
        id: `non-shoot:${nonShoot.date}:${nonShoot.kind}`,
        date: nonShoot.date,
        source: 'non-shoot',
        kind: nonShoot.kind,
        title: nonShoot.label?.trim() || nonShootTitles[nonShoot.kind],
        sourceId: nonShoot.date,
      })
    }
  }

  for (const event of project.calendarEvents ?? []) {
    if (!isIsoDate(event.date)) continue
    const endDate = event.endDate && isIsoDate(event.endDate) && event.endDate >= event.date ? event.endDate : undefined
    const locationName = event.locationId ? locationsById.get(event.locationId)?.name : undefined
    const detail = event.notes.trim() || undefined
    entries.push({
      id: `event:${event.id}`,
      date: event.date,
      ...(endDate && endDate !== event.date ? { endDate } : {}),
      source: 'event',
      kind: event.kind,
      title: event.title,
      ...(detail ? { detail } : {}),
      ...(locationName ? { locationName } : {}),
      sourceId: event.id,
    })
  }

  for (const task of project.prepTasks ?? []) {
    if (!isIsoDate(task.dueDate)) continue
    const detailParts = [task.department.trim(), task.notes.trim()].filter((part) => part.length > 0)
    const detail = detailParts.length > 0 ? detailParts.join(' — ') : undefined
    entries.push({
      id: `task:${task.id}`,
      date: task.dueDate,
      source: 'task',
      kind: 'task',
      title: task.title,
      ...(detail ? { detail } : {}),
      done: task.done,
      sourceId: task.id,
    })
  }

  entries.sort((left, right) => {
    if (left.date !== right.date) return left.date.localeCompare(right.date)
    if (left.source !== right.source) return sourceOrder[left.source] - sourceOrder[right.source]
    return left.title.localeCompare(right.title)
  })

  return entries
}

/** Return all entries active on a given YYYY-MM-DD date, including multi-day events. */
export function entriesOnDate(entries: readonly CalendarEntry[], isoDate: string): CalendarEntry[] {
  return entries.filter((entry) => {
    if (entry.date === isoDate) return true
    if (entry.endDate && entry.date <= isoDate && isoDate <= entry.endDate) return true
    return false
  })
}

/** Generate an RFC 5545 .ics calendar string with all-day VEVENTs and CRLF line endings. */
export function calendarToIcs(project: Project, scheduleId?: string): string {
  const entries = buildCalendarEntries(project, scheduleId)
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Add Value Studios//Production Suite//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(project.title.trim() || 'Production Calendar')}`,
  ]

  const projectSlug = sanitizeUid(project.id)
  for (const entry of entries) {
    const startCompact = compactIcsDate(entry.date)
    // RFC 5545 all-day DTEND is exclusive (next calendar day).
    const exclusiveEnd = addCalendarDays(entry.endDate ?? entry.date, 1)
    const endCompact = compactIcsDate(exclusiveEnd)
    const summaryPrefix = entry.source === 'task' ? (entry.done ? '[Done] ' : '[Task] ') : ''
    lines.push('BEGIN:VEVENT')
    lines.push(`UID:${projectSlug}-${sanitizeUid(entry.id)}@avps.local`)
    lines.push('DTSTAMP:20260101T000000Z')
    lines.push(`DTSTART;VALUE=DATE:${startCompact}`)
    lines.push(`DTEND;VALUE=DATE:${endCompact}`)
    lines.push(`SUMMARY:${escapeIcsText(`${summaryPrefix}${entry.title}`)}`)
    lines.push(`CATEGORIES:${escapeIcsText(entry.kind.toUpperCase())}`)
    if (entry.locationName) {
      lines.push(`LOCATION:${escapeIcsText(entry.locationName)}`)
    }
    if (entry.detail) {
      lines.push(`DESCRIPTION:${escapeIcsText(entry.detail)}`)
    }
    lines.push('END:VEVENT')
  }

  lines.push('END:VCALENDAR')
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`
}

export async function saveCalendarIcs(
  project: Project,
  scheduleId?: string,
): Promise<'saved' | 'aborted'> {
  try {
    const body = calendarToIcs(project, scheduleId)
    await fileSave(new Blob([body], { type: 'text/calendar;charset=utf-8' }), {
      description: 'iCalendar (.ics)',
      extensions: ['.ics'],
      mimeTypes: ['text/calendar'],
      id: 'avps-calendar-ics',
      fileName: reportFileName(project.title, 'calendar', 'ics'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
}

function compactIcsDate(isoDate: string): string {
  return isoDate.replaceAll('-', '')
}

function sanitizeUid(raw: string): string {
  return raw.replace(/[^A-Za-z0-9._-]/g, '-')
}

function foldIcsLine(line: string): string {
  const maxOctets = 75
  const encoder = new TextEncoder()
  if (encoder.encode(line).length <= maxOctets) return line
  const parts: string[] = []
  let current = ''
  let currentBytes = 0
  let limit = maxOctets
  for (const ch of line) {
    const chBytes = encoder.encode(ch).length
    if (currentBytes + chBytes > limit && current.length > 0) {
      parts.push(current)
      current = ` ${ch}`
      currentBytes = 1 + chBytes
      limit = maxOctets
    } else {
      current += ch
      currentBytes += chBytes
    }
  }
  if (current.length > 0) parts.push(current)
  return parts.join('\r\n')
}

function formatEighths(eighths: number): string {
  const whole = Math.floor(eighths / 8)
  const rem = eighths % 8
  if (whole === 0) return `${rem}/8`
  if (rem === 0) return String(whole)
  return `${whole} ${rem}/8`
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
