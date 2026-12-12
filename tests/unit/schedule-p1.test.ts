import { describe, expect, it } from 'vitest'
import { apply, createProject, validate, type Element, type Project, type Scene, type Strip } from '../../src/model'
import { addCalendarDays, diffCalendarDays, resolveScheduleDates } from '../../src/schedule/calendar'
import { analyzeScheduleConflicts } from '../../src/schedule/conflicts'
import { shootDays } from '../../src/schedule/days'
import { doodChart, doodTotals } from '../../src/schedule/dood'
import { emptyStripFilter, hasActiveFilter, stripMatchesFilter } from '../../src/schedule/filter'
import { formatAvgPages, scheduleMetrics } from '../../src/schedule/metrics'
import { boardDropId, boneyardDropId, moveStrip, transferStripBetweenSchedules } from '../../src/schedule/move'
import { sortScheduleStrips } from '../../src/schedule/sort'

function scene(id: string, overrides: Partial<Scene> = {}): Scene {
  return {
    id,
    number: id.replace(/\D+/g, '') || '1',
    omitted: false,
    intExt: 'INT',
    set: 'HOUSE',
    timeOfDay: 'DAY',
    heading: 'INT. HOUSE - DAY',
    lineStart: 1,
    lineEnd: 4,
    pageStart: 1,
    eighths: 8,
    synopsis: '',
    notes: '',
    elementIds: [],
    highlights: [],
    ...overrides,
  }
}

function castMember(id: string, name: string, castId: number, blackoutDates?: string[]): Element {
  return {
    id,
    name,
    categoryIds: ['builtin-cast'],
    castId,
    notes: '',
    source: 'manual',
    status: 'accepted',
    ...(blackoutDates ? { blackoutDates } : {}),
  }
}

function makeProject(): Project {
  const base = createProject({ title: 'Cinapse Test', id: 'p-p1', timeZone: 'UTC', scheduleId: 'sch1' })
  return {
    ...base,
    locations: [
      { id: 'loc1', name: 'Barn', address: '', parking: '', scoutingNotes: '', blackoutDates: ['2026-07-02'] },
      { id: 'loc2', name: 'Harbor', address: '', parking: '', scoutingNotes: '' },
    ],
    elements: [
      castMember('mae', 'MAE', 1, ['2026-07-01']),
      castMember('jon', 'JON', 2),
      { id: 'prop1', name: 'Lantern', categoryIds: ['builtin-props'], notes: '', source: 'manual', status: 'accepted' },
    ],
    scenes: [
      scene('s1', {
        number: '1',
        intExt: 'EXT',
        set: 'BARN',
        timeOfDay: 'NIGHT',
        heading: 'EXT. BARN - NIGHT',
        eighths: 8,
        locationId: 'loc1',
        storyDay: '1',
        elementIds: ['mae', 'prop1'],
      }),
      scene('s2', {
        number: '2',
        intExt: 'INT',
        set: 'BARN',
        timeOfDay: 'DAY',
        heading: 'INT. BARN - DAY',
        eighths: 4,
        locationId: 'loc1',
        storyDay: '2',
        elementIds: ['jon'],
      }),
      scene('s3', {
        number: '3',
        intExt: 'EXT',
        set: 'HARBOR',
        timeOfDay: 'DAY',
        heading: 'EXT. HARBOR - DAY',
        eighths: 12,
        locationId: 'loc2',
        storyDay: '2',
        elementIds: ['mae', 'jon'],
      }),
      scene('s4', {
        number: '4',
        intExt: 'INT',
        set: 'HARBOR',
        timeOfDay: 'NIGHT',
        heading: 'INT. HARBOR - NIGHT',
        eighths: 4,
        locationId: 'loc2',
        storyDay: '10',
        elementIds: ['jon'],
      }),
    ],
    schedules: [
      {
        id: 'sch1',
        name: 'Main Schedule',
        unit: 'Main Unit',
        startDate: '2026-07-01',
        strips: [
          { kind: 'day', id: 'd1', label: 'Day 1' },
          { kind: 'scene', id: 'st1', sceneId: 's1', dayId: 'd1' },
          { kind: 'day', id: 'd2', label: 'Day 2' },
          { kind: 'scene', id: 'st2', sceneId: 's2', dayId: 'd2' },
          { kind: 'scene', id: 'st3', sceneId: 's3', dayId: 'd2' },
          { kind: 'scene', id: 'st4', sceneId: 's4', dayId: null },
        ],
      },
    ],
  }
}

describe('P1 calendar & non-shoot days', () => {
  it('computes calendar dates skipping off, holiday, prep, and travel days', () => {
    expect(addCalendarDays('2026-07-01', 3)).toBe('2026-07-04')
    expect(diffCalendarDays('2026-07-01', '2026-07-04')).toBe(3)

    const project = makeProject()
    const updated = apply(project, {
      type: 'update-schedule',
      scheduleId: 'sch1',
      patch: {
        startDate: '2026-07-01',
        nonShootDays: [
          { date: '2026-07-02', kind: 'off', label: 'Rest Day' },
          { date: '2026-07-03', kind: 'holiday', label: 'Holiday' },
        ],
      },
    })
    const dates = resolveScheduleDates(updated.schedules[0]!)
    expect(dates.get('d1')).toBe('2026-07-01')
    expect(dates.get('d2')).toBe('2026-07-04')
    expect(shootDays(updated).map((d) => d.date)).toEqual(['2026-07-01', '2026-07-04'])
  })

  it('produces DOOD codes including H (hold) and T (travel) when non-shoot days are configured', () => {
    const project = makeProject()
    const withCal = apply(project, {
      type: 'update-schedule',
      scheduleId: 'sch1',
      patch: {
        startDate: '2026-07-02',
        nonShootDays: [
          { date: '2026-07-01', kind: 'travel', label: 'Travel In' },
          { date: '2026-07-03', kind: 'off', label: 'Off' },
          { date: '2026-07-05', kind: 'travel', label: 'Travel Out' },
        ],
      },
    })
    // Day 1 = 2026-07-02 (MAE), Off = 2026-07-03, Day 2 = 2026-07-04 (MAE, JON), Travel Out = 2026-07-05
    const chart = doodChart(withCal)
    expect(chart.days.map((d) => d.kind)).toEqual(['travel', 'shoot', 'off', 'shoot', 'travel'])
    expect(chart.rows).toEqual([
      { castId: 1, name: 'MAE', codes: ['T', 'SW', 'H', 'WF', 'T'] },
      { castId: 2, name: 'JON', codes: ['', '', '', 'SWF', 'T'] },
    ])
    expect(doodTotals(chart)).toEqual({ workDays: 3, holdDays: 1, travelDays: 3 })
  })
})

describe('P1 conflict & constraint engine', () => {
  it('detects cast blackout, location blackout, turnaround warning, and multiple company moves', () => {
    const project = makeProject()
    const result = analyzeScheduleConflicts(project)
    const kinds = result.conflicts.map((c) => c.kind)
    expect(kinds).toContain('cast-blackout')
    expect(kinds).toContain('location-blackout')
    expect(kinds).toContain('turnaround')
    expect(kinds).toContain('company-move')
    expect(result.locationMoves).toBe(1)
    expect(result.byStripId.get('st1')?.some((c) => c.kind === 'cast-blackout')).toBe(true)
    expect(result.byStripId.get('st2')?.some((c) => c.kind === 'location-blackout')).toBe(true)
    expect(result.byDayId.get('d2')?.some((c) => c.kind === 'turnaround')).toBe(true)
    expect(result.byDayId.get('d2')?.some((c) => c.kind === 'company-move')).toBe(true)
  })

  it('clears turnaround and location blackout when an off day separates shoot days', () => {
    const project = apply(makeProject(), {
      type: 'update-schedule',
      scheduleId: 'sch1',
      patch: {
        nonShootDays: [{ date: '2026-07-02', kind: 'off' }],
      },
    })
    // Now Day 1 = 2026-07-01, Day 2 = 2026-07-03 -> no longer consecutive and not on loc1 blackout 07-02
    const result = analyzeScheduleConflicts(project)
    const kinds = result.conflicts.map((c) => c.kind)
    expect(kinds).toContain('cast-blackout')
    expect(kinds).not.toContain('location-blackout')
    expect(kinds).not.toContain('turnaround')
    expect(kinds).toContain('company-move')
  })

  it('detects cross-unit cast double-booking without flagging duplicated versions of the same unit', () => {
    const base = makeProject()
    const withCopy = apply(base, { type: 'duplicate-schedule', scheduleId: 'sch1', name: 'Alt Version' })
    expect(analyzeScheduleConflicts(withCopy).conflicts.some((c) => c.kind === 'cast-double-booked')).toBe(false)

    const withSecondUnit = apply(base, {
      type: 'add-schedule',
      schedule: {
        id: 'sch2',
        name: '2nd Unit',
        unit: '2nd Unit',
        startDate: '2026-07-01',
        strips: [
          { kind: 'day', id: 'u2d1', label: 'Day 1' },
          { kind: 'scene', id: 'u2st1', sceneId: 's3', dayId: 'u2d1' }, // MAE on 2026-07-01!
        ],
      },
    })
    const conflicts = analyzeScheduleConflicts(withSecondUnit, 'sch1').conflicts
    expect(conflicts.some((c) => c.kind === 'cast-double-booked' && c.detail.includes('2nd Unit'))).toBe(true)
  })
})

describe('P1 multi-level sort, filter, transfer, and metrics', () => {
  it('supports multi-level sorting including location and numeric story day', () => {
    const project = makeProject()
    const strips: Strip[] = [
      { kind: 'day', id: 'd1', label: 'Day 1' },
      { kind: 'scene', id: 'st4', sceneId: 's4', dayId: 'd1' }, // Harbor, INT, NIGHT, storyDay 10
      { kind: 'scene', id: 'st3', sceneId: 's3', dayId: 'd1' }, // Harbor, EXT, DAY, storyDay 2
      { kind: 'banner', id: 'b1', text: 'Lunch', type: 'meal' },
      { kind: 'scene', id: 'st1', sceneId: 's1', dayId: 'd1' }, // Barn, EXT, NIGHT, storyDay 1
      { kind: 'scene', id: 'st2', sceneId: 's2', dayId: 'd1' }, // Barn, INT, DAY, storyDay 2
    ]

    const byLocIntExt = sortScheduleStrips(
      strips,
      project.scenes,
      project.elements,
      ['location', 'int-ext', 'day-night'],
      project.locations,
    )
    expect(byLocIntExt.map((s) => s.id)).toEqual(['d1', 'st1', 'st2', 'b1', 'st3', 'st4'])

    const byStoryDayThenSet = sortScheduleStrips(
      strips,
      project.scenes,
      project.elements,
      ['story-day', 'set'],
      project.locations,
    )
    // Story days: 1 (st1), 2 (st2 Barn, st3 Harbor), 10 (st4 Harbor)
    expect(byStoryDayThenSet.map((s) => s.id)).toEqual(['d1', 'st1', 'st2', 'b1', 'st3', 'st4'])
  })

  it('filters strips by cast, location, element, INT/EXT, day/night, and story day', () => {
    const project = makeProject()
    const s1 = project.scenes[0]!
    const s2 = project.scenes[1]!
    const st1: Strip = { kind: 'scene', id: 'st1', sceneId: 's1', dayId: 'd1' }
    const st2: Strip = { kind: 'scene', id: 'st2', sceneId: 's2', dayId: 'd2' }

    expect(hasActiveFilter(emptyStripFilter)).toBe(false)
    expect(stripMatchesFilter(st1, s1, { ...emptyStripFilter, castId: 'mae' })).toBe(true)
    expect(stripMatchesFilter(st2, s2, { ...emptyStripFilter, castId: 'mae' })).toBe(false)
    expect(stripMatchesFilter(st1, s1, { ...emptyStripFilter, elementId: 'prop1' })).toBe(true)
    expect(stripMatchesFilter(st1, s1, { ...emptyStripFilter, dayNight: 'night', intExt: 'EXT' })).toBe(true)
    expect(stripMatchesFilter(st2, s2, { ...emptyStripFilter, locationId: 'loc1', storyDay: '2' })).toBe(true)
    expect(stripMatchesFilter(st1, s1, { ...emptyStripFilter, locationId: 'loc2' })).toBe(false)
  })

  it('transfers strips cleanly between schedules and between boneyard and board', () => {
    const project = makeProject()
    const sch1 = project.schedules[0]!

    // Move boneyard strip st4 onto board drop zone
    const toBoard = moveStrip(sch1.strips, 'st4', boardDropId)
    expect(toBoard.changed).toBe(true)
    expect(toBoard.strips.find((s) => s.id === 'st4')).toMatchObject({ dayId: 'd2' })

    // Move back to boneyard drop zone
    const toBone = moveStrip(toBoard.strips, 'st4', boneyardDropId)
    expect(toBone.changed).toBe(true)
    expect(toBone.strips.find((s) => s.id === 'st4')).toMatchObject({ dayId: null })

    // Cross-schedule transfer (Main Unit -> 2nd Unit)
    let idNum = 0
    const nextId = () => `xfer-${++idNum}`
    const unit2Strips: Strip[] = [{ kind: 'day', id: 'u2d1', label: 'Day 1' }]
    const xfer = transferStripBetweenSchedules(sch1.strips, unit2Strips, 'st1', 'u2d1', nextId)
    expect(xfer.changed).toBe(true)
    expect(xfer.sourceStrips.some((s) => s.id === 'st1')).toBe(false)
    expect(xfer.targetStrips.some((s) => s.kind === 'scene' && s.sceneId === 's1' && s.dayId === 'u2d1')).toBe(true)

    // Re-transferring an existing scene doesn't duplicate scene strips on target
    const dupSource: Strip[] = [{ kind: 'scene', id: 'dup-st', sceneId: 's1', dayId: null }]
    const xferAgain = transferStripBetweenSchedules(dupSource, xfer.targetStrips, 'dup-st', boneyardDropId, nextId)
    const matchingOnTarget = xferAgain.targetStrips.filter((s) => s.kind === 'scene' && s.sceneId === 's1')
    expect(matchingOnTarget).toHaveLength(1)
    expect(matchingOnTarget[0]).toMatchObject({ dayId: null })
  })

  it('computes live What-If metrics and preserves formatVersion 1 schema validation', () => {
    const project = makeProject()
    expect(validate(project).formatVersion).toBe(1)
    const metrics = scheduleMetrics(project)
    expect(metrics.shootDays).toBe(2)
    expect(metrics.totalEighths).toBe(24) // 8 + 4 + 12
    expect(metrics.avgEighthsPerDay).toBe(12)
    expect(formatAvgPages(metrics.avgEighthsPerDay)).toBe('1.5')
    expect(metrics.locationMoves).toBe(1)
    expect(metrics.activeConflicts).toBeGreaterThanOrEqual(4)
    expect(metrics.scheduledScenes).toBe(3)
    expect(metrics.boneyardScenes).toBe(1)
  })
})
