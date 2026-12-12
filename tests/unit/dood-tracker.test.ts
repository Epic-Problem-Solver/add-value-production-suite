import { describe, expect, it } from 'vitest'
import { calculateBudget } from '../../src/budget/calc'
import { doodCsv } from '../../src/export/schedule-csv'
import { apply, createProject, validate, type Element, type Project, type Scene, type Strip } from '../../src/model'
import { scheduleReportLines } from '../../src/pdf/schedule-report'
import {
  DOOD_LEGEND,
  applyDropPickupToGap,
  clearDoodOverride,
  doodChart,
  doodDetailedTotals,
  doodTotals,
  doodTracker,
  findGapBounds,
  restoreHoldForGap,
  setDoodOverride,
} from '../../src/schedule/dood'

function makeScene(id: string, number: string, elementIds: string[]): Scene {
  return {
    id,
    number,
    omitted: false,
    intExt: 'INT',
    set: 'STAGE',
    timeOfDay: 'DAY',
    heading: `INT. STAGE ${number} - DAY`,
    lineStart: 1,
    lineEnd: 4,
    pageStart: 1,
    eighths: 8,
    synopsis: '',
    notes: '',
    elementIds,
    highlights: [],
  }
}

function makeCast(id: string, name: string, castId: number, blackoutDates?: string[]): Element {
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

function sampleProduction(): Project {
  const base = createProject({ title: 'Winter Signal', id: 'p-dood', timeZone: 'UTC', scheduleId: 'sch1' })
  const strips: Strip[] = [
    { kind: 'day', id: 'd1', label: 'Day 1' },
    { kind: 'scene', id: 'st1', sceneId: 's1', dayId: 'd1' },
    { kind: 'day', id: 'd2', label: 'Day 2' },
    { kind: 'scene', id: 'st2', sceneId: 's2', dayId: 'd2' },
    { kind: 'day', id: 'd3', label: 'Day 3' },
    { kind: 'scene', id: 'st3', sceneId: 's3', dayId: 'd3' },
    { kind: 'day', id: 'd4', label: 'Day 4' },
    { kind: 'scene', id: 'st4', sceneId: 's4', dayId: 'd4' },
    { kind: 'day', id: 'd5', label: 'Day 5' },
    { kind: 'scene', id: 'st5', sceneId: 's5', dayId: 'd5' },
    { kind: 'day', id: 'd6', label: 'Day 6' },
    { kind: 'scene', id: 'st6', sceneId: 's6', dayId: 'd6' },
    { kind: 'day', id: 'd7', label: 'Day 7' },
    { kind: 'scene', id: 'st7', sceneId: 's7', dayId: 'd7' },
  ]
  return {
    ...base,
    elements: [
      makeCast('el-ada', 'ADA', 1, ['2026-08-03']),
      makeCast('el-ben', 'BEN', 2),
      makeCast('el-cora', 'CORA', 3),
      makeCast('el-dan', 'DAN', 4), // Unscheduled cast member
    ],
    scenes: [
      makeScene('s1', '1', ['el-ada']),
      makeScene('s2', '2', ['el-ada', 'el-ben']),
      makeScene('s3', '3', ['el-ben']),
      makeScene('s4', '4', ['el-ben']),
      makeScene('s5', '5', ['el-ben', 'el-cora']),
      makeScene('s6', '6', ['el-ada']),
      makeScene('s7', '7', ['el-ada']),
    ],
    schedules: [
      {
        id: 'sch1',
        name: 'Main Schedule',
        startDate: '2026-08-03',
        strips,
      },
    ],
  }
}

describe('Day Out of Days actor tracker engine', () => {
  it('defines all 10 industry shorthand codes in the legend', () => {
    expect(DOOD_LEGEND.map((item) => item.code)).toEqual([
      'SW',
      'W',
      'WF',
      'SWF',
      'H',
      'I',
      'T',
      'R',
      'WD',
      'PW',
    ])
  })

  it('auto-computes SW, W, WF, SWF, H by default and converts long gaps to WD / I / PW when threshold is set', () => {
    const project = sampleProduction()
    // Default (hold all gaps):
    // ADA works Day 1, 2, [gap 3,4,5], 6, 7 -> SW, W, H, H, H, W, WF
    // BEN works Day 2, 3, 4, 5 -> '', SW, W, W, WF, '', ''
    // CORA works Day 5 only -> '', '', '', '', SWF, '', ''
    const baseChart = doodChart(project)
    expect(baseChart.rows).toEqual([
      { castId: 1, name: 'ADA', codes: ['SW', 'W', 'H', 'H', 'H', 'W', 'WF'] },
      { castId: 2, name: 'BEN', codes: ['', 'SW', 'W', 'W', 'WF', '', ''] },
      { castId: 3, name: 'CORA', codes: ['', '', '', '', 'SWF', '', ''] },
    ])

    // Enable auto drop/pickup for gaps >= 3 days
    const withAutoDrop = apply(project, {
      type: 'update-schedule',
      scheduleId: 'sch1',
      patch: { dood: { autoDropThreshold: 3 } },
    })
    expect(() => validate(withAutoDrop)).not.toThrow()

    const droppedChart = doodChart(withAutoDrop)
    expect(droppedChart.rows).toEqual([
      { castId: 1, name: 'ADA', codes: ['SW', 'WD', 'I', 'I', 'I', 'PW', 'WF'] },
      { castId: 2, name: 'BEN', codes: ['', 'SW', 'W', 'W', 'WF', '', ''] },
      { castId: 3, name: 'CORA', codes: ['', '', '', '', 'SWF', '', ''] },
    ])

    // WD and PW count as work days; I counts as idle (unpaid), NOT hold!
    const detailed = doodDetailedTotals(droppedChart)
    expect(detailed).toEqual({
      workDays: 9,
      holdDays: 0,
      idleDays: 3,
      travelDays: 0,
      rehearsalDays: 0,
      paidDays: 9,
      dropPickups: 1,
    })
    expect(doodTotals(droppedChart)).toEqual({ workDays: 9, holdDays: 0, travelDays: 0 })

    // Budget calculator counts WD/PW as work days and excludes I (idle) from hold days
    const withBudget = apply(withAutoDrop, {
      type: 'batch',
      commands: [
        {
          type: 'add-budget-line',
          line: {
            id: 'b-ada-w',
            category: 'cast',
            description: 'Ada work',
            rate: 500,
            quantity: 0,
            unit: 'day',
            linkedKind: 'cast-work-days',
            linkedId: 'el-ada',
            notes: '',
          },
        },
        {
          type: 'add-budget-line',
          line: {
            id: 'b-ada-h',
            category: 'cast',
            description: 'Ada hold',
            rate: 250,
            quantity: 0,
            unit: 'day',
            linkedKind: 'cast-hold-days',
            linkedId: 'el-ada',
            notes: '',
          },
        },
      ],
    })
    const budget = calculateBudget(withBudget)
    expect(budget.impact.castWorkDays).toBe(4) // SW, WD, PW, WF
    expect(budget.impact.castHoldDays).toBe(0) // Dropped to Idle!

    // CSV and PDF report lines emit WD, I, PW cleanly
    expect(doodCsv(withAutoDrop)).toContain('1,ADA,SW,WD,I,I,I,PW,WF')
    expect(scheduleReportLines(withAutoDrop, 'dood').join('\n')).toContain('WD')
    expect(scheduleReportLines(withAutoDrop, 'dood').join('\n')).toContain('PW')
  })

  it('supports Rehearsal (R) and Travel (T) calendar days before, during, and after shoot spans', () => {
    const project = apply(sampleProduction(), {
      type: 'update-schedule',
      scheduleId: 'sch1',
      patch: {
        startDate: '2026-08-03',
        nonShootDays: [
          { date: '2026-08-01', kind: 'travel', label: 'Fly In' },
          { date: '2026-08-02', kind: 'rehearsal', label: 'Table Read' },
          { date: '2026-08-05', kind: 'rehearsal', label: 'Stunt Rehearsal' },
          { date: '2026-08-11', kind: 'travel', label: 'Fly Out' },
        ],
      },
    })

    const tracker = doodTracker(project)
    // Timeline: 08-01 Travel, 08-02 Rehearsal, 08-03 Day 1 (ADA), 08-04 Day 2 (ADA,BEN),
    // 08-05 Stunt Rehearsal, 08-06 Day 3 (BEN), 08-07 Day 4 (BEN), 08-08 Day 5 (BEN,CORA),
    // 08-09 Day 6 (ADA), 08-10 Day 7 (ADA), 08-11 Fly Out
    expect(tracker.days.map((d) => d.kind)).toEqual([
      'travel',
      'rehearsal',
      'shoot',
      'shoot',
      'rehearsal',
      'shoot',
      'shoot',
      'shoot',
      'shoot',
      'shoot',
      'travel',
    ])

    const ada = tracker.rows.find((row) => row.elementId === 'el-ada')!
    expect(ada.codes).toEqual(['T', 'R', 'SW', 'W', 'R', 'H', 'H', 'H', 'W', 'WF', 'T'])
    expect(ada.summary.workDays).toBe(4)
    expect(ada.summary.holdDays).toBe(3)
    expect(ada.summary.travelDays).toBe(2)
    expect(ada.summary.rehearsalDays).toBe(2)
    expect(ada.summary.paidDays).toBe(11)
    // Blackout date 2026-08-03 is Day 1 where ADA works -> conflict flagged!
    expect(ada.conflicts[2]).toBe(true)
    expect(ada.summary.conflictCount).toBe(1)
  })

  it('supports manual cell overrides, drop/restore gap helpers, unscheduled cast, and clean undo/duplication/element removal', () => {
    const project = sampleProduction()
    const before = doodTracker(project, undefined, { includeUnscheduled: true })
    expect(before.rows.map((r) => r.name)).toEqual(['ADA', 'BEN', 'CORA', 'DAN'])
    expect(before.rows.find((r) => r.name === 'DAN')?.scheduled).toBe(false)

    // Use gap helper on ADA's Day 4 hold gap (index 3)
    const adaBefore = before.rows[0]!
    expect(findGapBounds(adaBefore.codes, 3)).toEqual({
      prevWork: 1,
      nextWork: 5,
      gapIndices: [2, 3, 4],
    })
    let dood = applyDropPickupToGap(undefined, 'el-ada', before.days, adaBefore.codes, 3)
    // Also give unscheduled DAN a Rehearsal on Day 1 and Travel on Day 2
    dood = setDoodOverride(dood ?? undefined, 'el-dan', 'd1', 'R')
    dood = setDoodOverride(dood, 'el-dan', 'd2', 'T')

    const updated = apply(project, {
      type: 'update-schedule',
      scheduleId: 'sch1',
      patch: { dood },
    })

    const after = doodTracker(updated)
    // DAN now appears in default chart because they have non-empty R/T overrides!
    expect(after.rows.find((r) => r.name === 'ADA')?.codes).toEqual(['SW', 'WD', 'I', 'I', 'I', 'PW', 'WF'])
    expect(after.rows.find((r) => r.name === 'DAN')?.codes).toEqual(['R', 'T', '', '', '', '', ''])
    expect(after.overrideCount).toBe(7)

    // Restore ADA's gap back to Hold
    const restoredDood = restoreHoldForGap(
      updated.schedules[0]?.dood,
      'el-ada',
      after.days,
      after.rows[0]!.codes,
      3,
    )
    const restored = apply(updated, {
      type: 'update-schedule',
      scheduleId: 'sch1',
      patch: { dood: restoredDood },
    })
    expect(doodChart(restored).rows.find((r) => r.name === 'ADA')?.codes).toEqual([
      'SW',
      'W',
      'H',
      'H',
      'H',
      'W',
      'WF',
    ])

    // Duplicate schedule remaps day strip IDs inside dood.overrides
    const duped = apply(updated, { type: 'duplicate-schedule', scheduleId: 'sch1', name: 'Schedule B' })
    const secondId = duped.schedules[1]!.id
    expect(doodChart(duped, secondId).rows.find((r) => r.name === 'ADA')?.codes).toEqual([
      'SW',
      'WD',
      'I',
      'I',
      'I',
      'PW',
      'WF',
    ])

    // Clearing single override returns to Auto; removing element cleans its overrides
    const cleared = clearDoodOverride(updated.schedules[0]?.dood, 'el-dan', 'd1')
    expect(cleared?.overrides?.some((o) => o.elementId === 'el-dan' && o.dayId === 'd1')).toBe(false)

    const removedDan = apply(updated, { type: 'remove-element', elementId: 'el-dan' })
    expect(
      removedDan.schedules[0]?.dood?.overrides?.some((o) => o.elementId === 'el-dan'),
    ).toBe(false)
  })
})
