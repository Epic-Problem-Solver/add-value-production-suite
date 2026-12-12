import type { Element, Location, Project, Scene, Strip } from '../model/types'
import { diffCalendarDays, isIsoDate, resolveScheduleDates } from './calendar'
import { isNight } from './paper'

export type ConflictKind =
  | 'cast-blackout'
  | 'location-blackout'
  | 'turnaround'
  | 'company-move'
  | 'cast-double-booked'

export type ConflictSeverity = 'error' | 'warning'

export interface ScheduleConflict {
  id: string
  kind: ConflictKind
  severity: ConflictSeverity
  dayId: string
  stripId?: string
  summary: string
  detail: string
}

export interface ScheduleAnalysis {
  conflicts: ScheduleConflict[]
  byDayId: Map<string, ScheduleConflict[]>
  byStripId: Map<string, ScheduleConflict[]>
  dateByDayId: Map<string, string>
  locationMoves: number
}

interface DayBucket {
  dayId: string
  label: string
  date?: string
  strips: Strip[]
  hasNight: boolean
  hasDay: boolean
  firstDayStripId?: string
  locationIds: string[]
  distinctLocationIds: string[]
}

/**
 * Pure conflict & constraint detector for a schedule:
 * - Cast blackout dates (actor unavailable on shoot date)
 * - Location blackout dates (location unavailable on shoot date)
 * - Turnaround warning (NIGHT scene day immediately followed by DAY scene day)
 * - Multiple company moves (2+ distinct shoot locations within the same shoot day)
 * - Cross-unit cast double-booking (same actor scheduled on the same date in two distinct units)
 */
export function analyzeScheduleConflicts(project: Project, scheduleId?: string): ScheduleAnalysis {
  const targetId = scheduleId ?? project.activeScheduleId
  const schedule = project.schedules.find((item) => item.id === targetId)
  const byDayId = new Map<string, ScheduleConflict[]>()
  const byStripId = new Map<string, ScheduleConflict[]>()
  const conflicts: ScheduleConflict[] = []

  if (!schedule) {
    return { conflicts, byDayId, byStripId, dateByDayId: new Map(), locationMoves: 0 }
  }

  const dateByDayId = resolveScheduleDates(schedule)
  const sceneById = new Map<string, Scene>(project.scenes.map((scene) => [scene.id, scene]))
  const elementById = new Map<string, Element>(project.elements.map((element) => [element.id, element]))
  const locationById = new Map<string, Location>(project.locations.map((location) => [location.id, location]))

  const addConflict = (conflict: ScheduleConflict) => {
    conflicts.push(conflict)
    const dayBucket = byDayId.get(conflict.dayId)
    if (dayBucket) dayBucket.push(conflict)
    else byDayId.set(conflict.dayId, [conflict])
    if (conflict.stripId) {
      const stripBucket = byStripId.get(conflict.stripId)
      if (stripBucket) stripBucket.push(conflict)
      else byStripId.set(conflict.stripId, [conflict])
    }
  }

  // Group scheduled strips by shoot day in board order.
  const days: DayBucket[] = []
  let current: DayBucket | null = null

  for (const strip of schedule.strips) {
    if (strip.kind === 'day') {
      const date = dateByDayId.get(strip.id)
      current = {
        dayId: strip.id,
        label: strip.label.trim() || `Day ${days.length + 1}`,
        ...(date ? { date } : {}),
        strips: [],
        hasNight: false,
        hasDay: false,
        locationIds: [],
        distinctLocationIds: [],
      }
      days.push(current)
      continue
    }
    if (!current || strip.kind === 'banner') continue
    if (strip.dayId !== current.dayId) continue
    current.strips.push(strip)
    if (strip.kind === 'scene') {
      const scene = sceneById.get(strip.sceneId)
      if (scene) {
        if (isNight(scene.timeOfDay)) {
          current.hasNight = true
        } else {
          current.hasDay = true
          if (!current.firstDayStripId) current.firstDayStripId = strip.id
        }
        if (scene.locationId) {
          current.locationIds.push(scene.locationId)
          if (!current.distinctLocationIds.includes(scene.locationId)) {
            current.distinctLocationIds.push(scene.locationId)
          }
        }
      }
    }
  }

  // Cross-unit cast map: date -> elementId -> unit names from OTHER distinct units
  const otherUnitsByDateCast = buildOtherUnitCastIndex(project, schedule.id, schedule.unit, sceneById)

  let totalLocationMoves = 0

  for (let dayIndex = 0; dayIndex < days.length; dayIndex += 1) {
    const day = days[dayIndex]!

    // 1 & 2. Cast blackout, Location blackout, and Cross-unit double booking
    if (day.date) {
      for (const strip of day.strips) {
        if (strip.kind === 'scene') {
          const scene = sceneById.get(strip.sceneId)
          if (!scene) continue
          const elemIds = sceneElementIds(scene)
          for (const elemId of elemIds) {
            const elem = elementById.get(elemId)
            if (!elem) continue
            if (elem.blackoutDates?.includes(day.date)) {
              addConflict({
                id: `cast-blackout:${day.dayId}:${strip.id}:${elem.id}`,
                kind: 'cast-blackout',
                severity: 'error',
                dayId: day.dayId,
                stripId: strip.id,
                summary: `Unavailable: ${elem.name}`,
                detail: `${elem.name} has a blackout date on ${day.date} (${day.label}).`,
              })
            }
            const otherUnits = otherUnitsByDateCast.get(`${day.date}\0${elem.id}`)
            if (otherUnits && otherUnits.length > 0 && elem.categoryIds.includes('builtin-cast')) {
              addConflict({
                id: `cast-double:${day.dayId}:${strip.id}:${elem.id}`,
                kind: 'cast-double-booked',
                severity: 'error',
                dayId: day.dayId,
                stripId: strip.id,
                summary: `Double-booked: ${elem.name}`,
                detail: `${elem.name} is also scheduled on ${day.date} in ${otherUnits.join(', ')}.`,
              })
            }
          }
          if (scene.locationId) {
            const loc = locationById.get(scene.locationId)
            if (loc?.blackoutDates?.includes(day.date)) {
              addConflict({
                id: `loc-blackout:${day.dayId}:${strip.id}:${loc.id}`,
                kind: 'location-blackout',
                severity: 'error',
                dayId: day.dayId,
                stripId: strip.id,
                summary: `Location blackout: ${loc.name}`,
                detail: `${loc.name} is unavailable on ${day.date} (${day.label}).`,
              })
            }
          }
        } else if (strip.kind === 'manual') {
          for (const elemId of strip.castIds) {
            const elem = elementById.get(elemId)
            if (!elem) continue
            if (elem.blackoutDates?.includes(day.date)) {
              addConflict({
                id: `cast-blackout:${day.dayId}:${strip.id}:${elem.id}`,
                kind: 'cast-blackout',
                severity: 'error',
                dayId: day.dayId,
                stripId: strip.id,
                summary: `Unavailable: ${elem.name}`,
                detail: `${elem.name} has a blackout date on ${day.date} (${day.label}).`,
              })
            }
          }
        }
      }
    }

    // 3. Turnaround warning: NIGHT on previous shoot day immediately followed by DAY on this shoot day
    if (dayIndex > 0) {
      const prev = days[dayIndex - 1]!
      if (prev.hasNight && day.hasDay) {
        const consecutiveCalendar =
          isIsoDate(prev.date) && isIsoDate(day.date)
            ? diffCalendarDays(prev.date, day.date) === 1
            : !prev.date && !day.date
        if (consecutiveCalendar) {
          addConflict({
            id: `turnaround:${day.dayId}`,
            kind: 'turnaround',
            severity: 'warning',
            dayId: day.dayId,
            ...(day.firstDayStripId ? { stripId: day.firstDayStripId } : {}),
            summary: 'Turnaround <12h',
            detail: `${prev.label} shoots NIGHT scenes immediately before ${day.label} DAY scenes.`,
          })
        }
      }
    }

    // 4. Multiple company moves (2+ distinct shoot locations within the same shoot day)
    let movesInDay = 0
    let lastLoc: string | null = null
    for (const locId of day.locationIds) {
      if (lastLoc !== null && lastLoc !== locId) {
        movesInDay += 1
      }
      lastLoc = locId
    }
    totalLocationMoves += movesInDay

    if (day.distinctLocationIds.length >= 2) {
      const names = day.distinctLocationIds
        .map((id) => locationById.get(id)?.name ?? id)
        .join(' -> ')
      addConflict({
        id: `company-move:${day.dayId}`,
        kind: 'company-move',
        severity: 'warning',
        dayId: day.dayId,
        summary: `Company move (${day.distinctLocationIds.length} locations)`,
        detail: `${day.label} spans ${day.distinctLocationIds.length} shoot locations: ${names}.`,
      })
    }
  }

  return {
    conflicts,
    byDayId,
    byStripId,
    dateByDayId,
    locationMoves: totalLocationMoves,
  }
}

function sceneElementIds(scene: Scene): Set<string> {
  const ids = new Set(scene.elementIds)
  for (const highlight of scene.highlights) {
    if (!highlight.lost) ids.add(highlight.elementId)
  }
  return ids
}

function buildOtherUnitCastIndex(
  project: Project,
  currentScheduleId: string,
  currentUnit: string | undefined,
  sceneById: Map<string, Scene>,
): Map<string, string[]> {
  const index = new Map<string, string[]>()
  const ownUnit = currentUnit?.trim().toLowerCase()
  if (!ownUnit) return index

  for (const other of project.schedules) {
    if (other.id === currentScheduleId) continue
    const otherUnit = other.unit?.trim()
    if (!otherUnit || otherUnit.toLowerCase() === ownUnit) continue
    const dates = resolveScheduleDates(other)
    for (const strip of other.strips) {
      if (strip.kind !== 'scene' && strip.kind !== 'manual') continue
      if (!strip.dayId) continue
      const date = dates.get(strip.dayId)
      if (!date) continue
      const ids =
        strip.kind === 'manual'
          ? strip.castIds
          : (() => {
              const sc = sceneById.get(strip.sceneId)
              return sc ? [...sceneElementIds(sc)] : []
            })()
      for (const elemId of ids) {
        const key = `${date}\0${elemId}`
        const bucket = index.get(key)
        if (!bucket) index.set(key, [otherUnit])
        else if (!bucket.includes(otherUnit)) bucket.push(otherUnit)
      }
    }
  }
  return index
}
