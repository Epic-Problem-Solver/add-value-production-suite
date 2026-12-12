import {
  doodCodes,
  type DoodCode,
  type DoodConfig,
  type DoodOverride,
  type Element,
  type NonShootDayKind,
  type Project,
} from '../model/types'
import { buildCalendarTimeline, type CalendarSlot } from './calendar'
import { castByIds, castOnScene } from './cast'
import { shootDays, type ShootDay } from './days'

export { doodCodes, type DoodCode }

export type DoodTone = 'work' | 'hold' | 'idle' | 'travel' | 'rehearsal' | 'drop-pickup'

export interface DoodCodeMeta {
  code: DoodCode
  label: string
  description: string
  tone: DoodTone
  paid: boolean
  working: boolean
}

export const DOOD_LEGEND: readonly DoodCodeMeta[] = [
  {
    code: 'SW',
    label: 'Start Work',
    description: 'First working day',
    tone: 'work',
    paid: true,
    working: true,
  },
  {
    code: 'W',
    label: 'Work',
    description: 'Standard working day',
    tone: 'work',
    paid: true,
    working: true,
  },
  {
    code: 'WF',
    label: 'Work Finish',
    description: 'Last working day',
    tone: 'work',
    paid: true,
    working: true,
  },
  {
    code: 'SWF',
    label: 'Start-Work-Finish',
    description: 'Single-day role',
    tone: 'work',
    paid: true,
    working: true,
  },
  {
    code: 'H',
    label: 'Hold',
    description: 'Paid, not working',
    tone: 'hold',
    paid: true,
    working: false,
  },
  {
    code: 'I',
    label: 'Idle',
    description: 'Not paid, not working',
    tone: 'idle',
    paid: false,
    working: false,
  },
  {
    code: 'T',
    label: 'Travel',
    description: 'Travel day',
    tone: 'travel',
    paid: true,
    working: false,
  },
  {
    code: 'R',
    label: 'Rehearsal',
    description: 'Rehearsal day',
    tone: 'rehearsal',
    paid: true,
    working: false,
  },
  {
    code: 'WD',
    label: 'Work Drop',
    description: 'Last work day before gap',
    tone: 'drop-pickup',
    paid: true,
    working: true,
  },
  {
    code: 'PW',
    label: 'Pickup Work',
    description: 'Returning work day after gap',
    tone: 'drop-pickup',
    paid: true,
    working: true,
  },
] as const

export const DOOD_CODE_BY_KEY: Record<DoodCode, DoodCodeMeta> = Object.fromEntries(
  DOOD_LEGEND.map((item) => [item.code, item]),
) as Record<DoodCode, DoodCodeMeta>

export interface DoodDay {
  dayId: string
  number: number
  label: string
  date?: string
  kind?: 'shoot' | NonShootDayKind
}

export interface DoodRow {
  castId: number
  name: string
  codes: (DoodCode | '')[]
}

export interface DoodChart {
  days: DoodDay[]
  rows: DoodRow[]
}

export interface DoodTotals {
  workDays: number
  holdDays: number
  travelDays: number
}

export interface DoodDetailedTotals extends DoodTotals {
  idleDays: number
  rehearsalDays: number
  paidDays: number
  dropPickups: number
}

export interface DoodRowSummary {
  startLabel: string
  finishLabel: string
  workDays: number
  holdDays: number
  idleDays: number
  travelDays: number
  rehearsalDays: number
  paidDays: number
  dropPickups: number
  conflictCount: number
}

export interface DoodDaySummary {
  dayId: string
  workingCount: number
  holdCount: number
  idleCount: number
  travelCount: number
  rehearsalCount: number
  activeCount: number
}

export interface DoodTrackerDay extends DoodDay {
  sceneCount: number
}

export interface DoodTrackerRow {
  elementId: string
  castId: number | null
  name: string
  codes: (DoodCode | '')[]
  autoCodes: (DoodCode | '')[]
  overridden: boolean[]
  conflicts: boolean[]
  scenesByDay: string[][]
  summary: DoodRowSummary
  scheduled: boolean
  blackoutDates: string[]
}

export interface DoodTrackerData {
  days: DoodTrackerDay[]
  rows: DoodTrackerRow[]
  daySummaries: DoodDaySummary[]
  totals: DoodDetailedTotals
  overrideCount: number
  conflictCount: number
}

export function isWorkCode(code: DoodCode | ''): boolean {
  return code === 'SW' || code === 'W' || code === 'WF' || code === 'SWF' || code === 'WD' || code === 'PW'
}

export function isPaidCode(code: DoodCode | ''): boolean {
  return isWorkCode(code) || code === 'H' || code === 'T' || code === 'R'
}

/**
 * One cell per cast member per shoot day (or calendar slot when non-shoot days are set).
 * Supports SW, W, WF, SWF, H (Hold), I (Idle), T (Travel), R (Rehearsal), WD (Work Drop), PW (Pickup Work),
 * optional automatic drop/pickup gap thresholds, and manual per-actor cell overrides.
 */
export function doodChart(project: Project, scheduleId?: string): DoodChart {
  const tracker = buildInternalTracker(project, scheduleId, false)
  const days: DoodDay[] = tracker.days.map((day) => ({
    dayId: day.dayId,
    number: day.number,
    label: day.label,
    ...(day.date !== undefined ? { date: day.date } : {}),
    ...(day.kind !== undefined ? { kind: day.kind } : {}),
  }))
  const rows: DoodRow[] = tracker.rows
    .filter((row): row is DoodTrackerRow & { castId: number } => row.castId !== null)
    .map((row) => ({
      castId: row.castId,
      name: row.name,
      codes: row.codes,
    }))
  return { days, rows }
}

/**
 * Full interactive Day Out of Days tracker model with per-actor summaries, per-day totals,
 * auto vs manual override tracking, scene references per cell, and cast blackout conflict flags.
 */
export function doodTracker(
  project: Project,
  scheduleId?: string,
  options: { includeUnscheduled?: boolean } = {},
): DoodTrackerData {
  return buildInternalTracker(project, scheduleId, Boolean(options.includeUnscheduled))
}

export function doodTotals(chart: DoodChart): DoodTotals {
  const detailed = doodDetailedTotals(chart)
  return {
    workDays: detailed.workDays,
    holdDays: detailed.holdDays,
    travelDays: detailed.travelDays,
  }
}

export function doodDetailedTotals(chart: { rows: readonly { codes: readonly (DoodCode | '')[] }[] }): DoodDetailedTotals {
  let workDays = 0
  let holdDays = 0
  let idleDays = 0
  let travelDays = 0
  let rehearsalDays = 0
  let dropPickups = 0
  for (const row of chart.rows) {
    for (const code of row.codes) {
      if (isWorkCode(code)) {
        workDays += 1
        if (code === 'WD') dropPickups += 1
      } else if (code === 'H') {
        holdDays += 1
      } else if (code === 'I') {
        idleDays += 1
      } else if (code === 'T') {
        travelDays += 1
      } else if (code === 'R') {
        rehearsalDays += 1
      }
    }
  }
  const paidDays = workDays + holdDays + travelDays + rehearsalDays
  return { workDays, holdDays, idleDays, travelDays, rehearsalDays, paidDays, dropPickups }
}

export interface DoodGapBounds {
  prevWork: number
  nextWork: number
  gapIndices: number[]
}

/** Find the non-working gap between two work days surrounding `dayIndex`. */
export function findGapBounds(codes: readonly (DoodCode | '')[], dayIndex: number): DoodGapBounds | null {
  if (dayIndex < 0 || dayIndex >= codes.length) return null
  if (isWorkCode(codes[dayIndex] ?? '')) return null

  let prevWork = -1
  for (let i = dayIndex - 1; i >= 0; i -= 1) {
    if (isWorkCode(codes[i] ?? '')) {
      prevWork = i
      break
    }
  }
  let nextWork = -1
  for (let i = dayIndex + 1; i < codes.length; i += 1) {
    if (isWorkCode(codes[i] ?? '')) {
      nextWork = i
      break
    }
  }
  if (prevWork < 0 || nextWork < 0) return null

  const gapIndices: number[] = []
  for (let i = prevWork + 1; i < nextWork; i += 1) {
    gapIndices.push(i)
  }
  if (gapIndices.length === 0) return null
  return { prevWork, nextWork, gapIndices }
}

/** Upsert a single manual override in a schedule's DOOD config. */
export function setDoodOverride(
  config: DoodConfig | undefined,
  elementId: string,
  dayId: string,
  code: DoodCode | '',
): DoodConfig {
  const existing = (config?.overrides ?? []).filter(
    (entry) => !(entry.elementId === elementId && entry.dayId === dayId),
  )
  return {
    ...(config?.autoDropThreshold !== undefined ? { autoDropThreshold: config.autoDropThreshold } : {}),
    overrides: [...existing, { elementId, dayId, code }],
  }
}

/** Remove a single manual override so the cell returns to auto-computed status. */
export function clearDoodOverride(
  config: DoodConfig | undefined,
  elementId: string,
  dayId: string,
): DoodConfig | null {
  const remaining = (config?.overrides ?? []).filter(
    (entry) => !(entry.elementId === elementId && entry.dayId === dayId),
  )
  const threshold = config?.autoDropThreshold
  if (threshold === undefined && remaining.length === 0) return null
  return {
    ...(threshold !== undefined ? { autoDropThreshold: threshold } : {}),
    ...(remaining.length > 0 ? { overrides: remaining } : {}),
  }
}

/** Convert a hold gap between two work days into Work Drop (WD) -> Idle (I) -> Pickup Work (PW). */
export function applyDropPickupToGap(
  config: DoodConfig | undefined,
  elementId: string,
  days: readonly DoodDay[],
  codes: readonly (DoodCode | '')[],
  gapDayIndex: number,
): DoodConfig | null {
  const bounds = findGapBounds(codes, gapDayIndex)
  if (!bounds) return config ?? null
  let next: DoodConfig = {
    ...(config?.autoDropThreshold !== undefined ? { autoDropThreshold: config.autoDropThreshold } : {}),
    ...(config?.overrides ? { overrides: config.overrides.map((entry) => ({ ...entry })) } : {}),
  }
  const prevDay = days[bounds.prevWork]
  const nextDay = days[bounds.nextWork]
  if (prevDay) next = setDoodOverride(next, elementId, prevDay.dayId, 'WD')
  if (nextDay) next = setDoodOverride(next, elementId, nextDay.dayId, 'PW')
  for (const idx of bounds.gapIndices) {
    const gapDay = days[idx]
    if (!gapDay) continue
    const current = codes[idx]
    if (current === 'T' || current === 'R') continue
    next = setDoodOverride(next, elementId, gapDay.dayId, 'I')
  }
  return next
}

/** Restore a dropped gap back to paid Hold (H) and remove WD/PW overrides on its boundaries. */
export function restoreHoldForGap(
  config: DoodConfig | undefined,
  elementId: string,
  days: readonly DoodDay[],
  codes: readonly (DoodCode | '')[],
  gapDayIndex: number,
): DoodConfig | null {
  const bounds = findGapBounds(codes, gapDayIndex)
  if (!bounds) return config ?? null
  let next: DoodConfig | null = config
    ? {
        ...(config.autoDropThreshold !== undefined ? { autoDropThreshold: config.autoDropThreshold } : {}),
        ...(config.overrides ? { overrides: config.overrides.map((entry) => ({ ...entry })) } : {}),
      }
    : null
  const prevDay = days[bounds.prevWork]
  const nextDay = days[bounds.nextWork]
  if (prevDay) next = clearDoodOverride(next ?? undefined, elementId, prevDay.dayId)
  if (nextDay) next = clearDoodOverride(next ?? undefined, elementId, nextDay.dayId)
  for (const idx of bounds.gapIndices) {
    const gapDay = days[idx]
    if (!gapDay) continue
    const current = codes[idx]
    if (current === 'T' || current === 'R') continue
    next = setDoodOverride(next ?? undefined, elementId, gapDay.dayId, 'H')
  }
  return next
}

function buildInternalTracker(
  project: Project,
  scheduleId: string | undefined,
  includeUnscheduled: boolean,
): DoodTrackerData {
  const targetId = scheduleId ?? project.activeScheduleId
  const schedule = project.schedules.find((item) => item.id === targetId)
  const days = shootDays(project, targetId)
  const nonShootDays = schedule?.nonShootDays ?? []
  const hasCalendar = nonShootDays.length > 0 && days.some((day) => Boolean(day.date))
  const slots = hasCalendar ? buildCalendarTimeline(days, nonShootDays) : null
  const autoDropThreshold = schedule?.dood?.autoDropThreshold
  const overrides = schedule?.dood?.overrides ?? []

  const overrideMap = new Map<string, DoodOverride>()
  const elementsWithNonEmptyOverride = new Set<string>()
  for (const entry of overrides) {
    overrideMap.set(`${entry.elementId}\0${entry.dayId}`, entry)
    if (entry.code !== '') elementsWithNonEmptyOverride.add(entry.elementId)
  }

  const workedByShoot = new Map<
    string,
    { element: Element; shootIndexes: Set<number>; scenesByShoot: Map<number, string[]> }
  >()
  days.forEach((day, index) => {
    const peopleScenes = peopleAndScenesOn(project, day)
    for (const [personId, entry] of peopleScenes) {
      const existing = workedByShoot.get(personId)
      if (existing) {
        existing.shootIndexes.add(index)
        existing.scenesByShoot.set(index, entry.scenes)
      } else {
        const scenesByShoot = new Map<number, string[]>()
        scenesByShoot.set(index, entry.scenes)
        workedByShoot.set(personId, {
          element: entry.element,
          shootIndexes: new Set([index]),
          scenesByShoot,
        })
      }
    }
  })

  // Build timeline columns
  let doodDays: DoodTrackerDay[]
  const slotIndexByShoot = new Map<number, number>()

  if (!slots) {
    doodDays = days.map((day, index) => {
      slotIndexByShoot.set(index, index)
      return {
        dayId: day.dayId,
        number: day.number,
        label: day.label,
        ...(day.date ? { date: day.date } : {}),
        sceneCount: day.scenes,
      }
    })
  } else {
    let shootNum = 0
    doodDays = slots.map((slot, slotIndex) => {
      if (slot.shootIndex !== undefined) slotIndexByShoot.set(slot.shootIndex, slotIndex)
      if (slot.kind === 'shoot') {
        shootNum += 1
        const shootDay = slot.shootIndex !== undefined ? days[slot.shootIndex] : undefined
        return {
          dayId: slot.dayId ?? slot.id,
          number: shootNum,
          label: slot.label,
          ...(slot.date ? { date: slot.date } : {}),
          kind: 'shoot',
          sceneCount: shootDay?.scenes ?? 0,
        }
      }
      return {
        dayId: slot.id,
        number: 0,
        label: slot.label,
        ...(slot.date ? { date: slot.date } : {}),
        kind: slot.kind,
        sceneCount: 0,
      }
    })
  }

  const validDayIds = new Set(doodDays.map((day) => day.dayId))

  // Collect candidate cast elements
  const candidateElements = new Map<string, Element>()
  for (const [id, entry] of workedByShoot) {
    candidateElements.set(id, entry.element)
  }
  for (const element of project.elements) {
    const isCast = element.castId !== undefined || element.categoryIds.includes('builtin-cast')
    if (!isCast) continue
    if (includeUnscheduled) {
      candidateElements.set(element.id, element)
      continue
    }
    if (elementsWithNonEmptyOverride.has(element.id)) {
      const hasValidDay = overrides.some(
        (entry) => entry.elementId === element.id && entry.code !== '' && validDayIds.has(entry.dayId),
      )
      if (hasValidDay) candidateElements.set(element.id, element)
    }
  }

  const rows: DoodTrackerRow[] = [...candidateElements.values()]
    .map((element) => {
      const workedEntry = workedByShoot.get(element.id)
      const workedSlots = new Set<number>()
      const scenesByDay: string[][] = Array.from({ length: doodDays.length }, () => [])

      if (workedEntry) {
        for (const shootIndex of workedEntry.shootIndexes) {
          const mapped = slotIndexByShoot.get(shootIndex)
          if (mapped !== undefined) {
            workedSlots.add(mapped)
            scenesByDay[mapped] = workedEntry.scenesByShoot.get(shootIndex) ?? []
          }
        }
      }

      const autoCodes = slots
        ? codesForCalendar(slots, workedSlots, autoDropThreshold)
        : codesForShootOnly(doodDays.length, workedSlots, autoDropThreshold)

      const overridden: boolean[] = Array.from({ length: doodDays.length }, () => false)
      const codes: (DoodCode | '')[] = autoCodes.map((autoCode, dayIndex) => {
        const day = doodDays[dayIndex]
        if (!day) return autoCode
        const manual = overrideMap.get(`${element.id}\0${day.dayId}`)
        if (!manual) return autoCode
        overridden[dayIndex] = true
        return manual.code
      })

      const blackoutSet = new Set(element.blackoutDates ?? [])
      const conflicts: boolean[] = doodDays.map((day, dayIndex) => {
        if (!day.date || !blackoutSet.has(day.date)) return false
        const code = codes[dayIndex] ?? ''
        // Blackout conflict if actor is required to work, rehearse, or travel on a blackout date
        return isWorkCode(code) || code === 'R' || code === 'T'
      })

      const summary = summarizeRow(codes, doodDays, conflicts)

      return {
        elementId: element.id,
        castId: element.castId ?? null,
        name: element.name,
        codes,
        autoCodes,
        overridden,
        conflicts,
        scenesByDay,
        summary,
        scheduled: workedSlots.size > 0,
        blackoutDates: [...(element.blackoutDates ?? [])],
      }
    })
    .sort(byCastElement)

  const daySummaries: DoodDaySummary[] = doodDays.map((day, dayIndex) => {
    let workingCount = 0
    let holdCount = 0
    let idleCount = 0
    let travelCount = 0
    let rehearsalCount = 0
    for (const row of rows) {
      const code = row.codes[dayIndex] ?? ''
      if (isWorkCode(code)) workingCount += 1
      else if (code === 'H') holdCount += 1
      else if (code === 'I') idleCount += 1
      else if (code === 'T') travelCount += 1
      else if (code === 'R') rehearsalCount += 1
    }
    return {
      dayId: day.dayId,
      workingCount,
      holdCount,
      idleCount,
      travelCount,
      rehearsalCount,
      activeCount: workingCount + holdCount + travelCount + rehearsalCount,
    }
  })

  const totals = doodDetailedTotals({ rows })
  const overrideCount = rows.reduce((sum, row) => sum + row.overridden.filter(Boolean).length, 0)
  const conflictCount = rows.reduce((sum, row) => sum + row.summary.conflictCount, 0)

  return {
    days: doodDays,
    rows,
    daySummaries,
    totals,
    overrideCount,
    conflictCount,
  }
}

function summarizeRow(
  codes: readonly (DoodCode | '')[],
  days: readonly DoodDay[],
  conflicts: readonly boolean[],
): DoodRowSummary {
  let workDays = 0
  let holdDays = 0
  let idleDays = 0
  let travelDays = 0
  let rehearsalDays = 0
  let dropPickups = 0
  let firstActive = -1
  let lastActive = -1

  codes.forEach((code, index) => {
    if (isWorkCode(code)) {
      workDays += 1
      if (code === 'WD') dropPickups += 1
      if (firstActive < 0) firstActive = index
      lastActive = index
    } else if (code === 'H') {
      holdDays += 1
    } else if (code === 'I') {
      idleDays += 1
    } else if (code === 'T') {
      travelDays += 1
      if (firstActive < 0) firstActive = index
      lastActive = index
    } else if (code === 'R') {
      rehearsalDays += 1
      if (firstActive < 0) firstActive = index
      lastActive = index
    }
  })

  return {
    startLabel: firstActive >= 0 ? (days[firstActive]?.label ?? '—') : '—',
    finishLabel: lastActive >= 0 ? (days[lastActive]?.label ?? '—') : '—',
    workDays,
    holdDays,
    idleDays,
    travelDays,
    rehearsalDays,
    paidDays: workDays + holdDays + travelDays + rehearsalDays,
    dropPickups,
    conflictCount: conflicts.filter(Boolean).length,
  }
}

function peopleAndScenesOn(
  project: Project,
  day: ShootDay,
): Map<string, { element: Element & { castId: number }; scenes: string[] }> {
  const result = new Map<string, { element: Element & { castId: number }; scenes: string[] }>()
  for (const item of day.items) {
    if (item.kind === 'banner') continue
    if (item.kind === 'manual') {
      const label = item.title.trim() || 'Manual strip'
      for (const person of castByIds(project, item.castIds)) {
        const existing = result.get(person.id)
        if (existing) {
          if (!existing.scenes.includes(label)) existing.scenes.push(label)
        } else {
          result.set(person.id, { element: person, scenes: [label] })
        }
      }
      continue
    }
    const scene = project.scenes.find((candidate) => candidate.id === item.sceneId)
    if (!scene) continue
    const label = scene.number ? `Sc. ${scene.number}` : scene.heading.trim() || 'Scene'
    for (const person of castOnScene(project, scene)) {
      const existing = result.get(person.id)
      if (existing) {
        if (!existing.scenes.includes(label)) existing.scenes.push(label)
      } else {
        result.set(person.id, { element: person, scenes: [label] })
      }
    }
  }
  return result
}

function computeDropSets(
  workedIndexes: readonly number[],
  autoDropThreshold: number | undefined,
): { droppedGap: Set<number>; dropBefore: Set<number>; pickupAfter: Set<number> } {
  const droppedGap = new Set<number>()
  const dropBefore = new Set<number>()
  const pickupAfter = new Set<number>()
  if (autoDropThreshold === undefined || autoDropThreshold < 1) {
    return { droppedGap, dropBefore, pickupAfter }
  }
  for (let i = 0; i + 1 < workedIndexes.length; i += 1) {
    const prev = workedIndexes[i]!
    const next = workedIndexes[i + 1]!
    const gapLength = next - prev - 1
    if (gapLength >= autoDropThreshold) {
      dropBefore.add(prev)
      pickupAfter.add(next)
      for (let g = prev + 1; g < next; g += 1) droppedGap.add(g)
    }
  }
  return { droppedGap, dropBefore, pickupAfter }
}

function codesForShootOnly(
  count: number,
  worked: Set<number>,
  autoDropThreshold: number | undefined,
): (DoodCode | '')[] {
  const indexes = [...worked].sort((left, right) => left - right)
  const first = indexes[0]
  const last = indexes[indexes.length - 1]
  if (first === undefined || last === undefined) return Array.from({ length: count }, () => '')

  const { droppedGap, dropBefore, pickupAfter } = computeDropSets(indexes, autoDropThreshold)

  return Array.from({ length: count }, (_, index) => {
    if (first === last) return index === first ? 'SWF' : ''
    if (worked.has(index)) {
      if (dropBefore.has(index)) return 'WD'
      if (pickupAfter.has(index)) return 'PW'
      if (index === first) return 'SW'
      if (index === last) return 'WF'
      return 'W'
    }
    if (index > first && index < last) {
      return droppedGap.has(index) ? 'I' : 'H'
    }
    return ''
  })
}

function codesForCalendar(
  slots: readonly CalendarSlot[],
  worked: Set<number>,
  autoDropThreshold: number | undefined,
): (DoodCode | '')[] {
  const indexes = [...worked].sort((left, right) => left - right)
  const first = indexes[0]
  const last = indexes[indexes.length - 1]
  if (first === undefined || last === undefined) return Array.from({ length: slots.length }, () => '')

  const { droppedGap, dropBefore, pickupAfter } = computeDropSets(indexes, autoDropThreshold)

  const codes: (DoodCode | '')[] = Array.from({ length: slots.length }, (_, index) => {
    const slot = slots[index]!
    if (first === last) return index === first ? 'SWF' : ''
    if (worked.has(index)) {
      if (dropBefore.has(index)) return 'WD'
      if (pickupAfter.has(index)) return 'PW'
      if (index === first) return 'SW'
      if (index === last) return 'WF'
      return 'W'
    }
    if (index > first && index < last) {
      if (slot.kind === 'travel') return 'T'
      if (slot.kind === 'rehearsal') return 'R'
      return droppedGap.has(index) ? 'I' : 'H'
    }
    return ''
  })

  // Contiguous travel or rehearsal days immediately before first work day or after last work day.
  for (let i = first - 1; i >= 0; i -= 1) {
    const kind = slots[i]?.kind
    if (kind === 'travel') codes[i] = 'T'
    else if (kind === 'rehearsal') codes[i] = 'R'
    else break
  }
  for (let i = last + 1; i < slots.length; i += 1) {
    const kind = slots[i]?.kind
    if (kind === 'travel') codes[i] = 'T'
    else if (kind === 'rehearsal') codes[i] = 'R'
    else break
  }

  return codes
}

function byCastElement(
  left: { castId: number | null; name: string },
  right: { castId: number | null; name: string },
): number {
  if (left.castId !== null && right.castId !== null && left.castId !== right.castId) {
    return left.castId - right.castId
  }
  if (left.castId !== null && right.castId === null) return -1
  if (left.castId === null && right.castId !== null) return 1
  return left.name.localeCompare(right.name)
}
