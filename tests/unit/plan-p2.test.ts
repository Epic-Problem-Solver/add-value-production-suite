import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { calculateBudget, formatMoney } from '../../src/budget/calc'
import { budgetToCsv } from '../../src/export/budget-csv'
import { parseCsv } from '../../src/files/csv'
import { openArchiveBytes } from '../../src/files/open'
import { apply, createProject, type Element, type Project, type Scene, type Strip } from '../../src/model'
import { budgetPdf, buildBudgetPdfLines } from '../../src/pdf/budget'
import { buildCalendarEntries, calendarToIcs, entriesOnDate, escapeIcsText } from '../../src/schedule/ics'

const here = dirname(fileURLToPath(import.meta.url))
const fontBytes = new Uint8Array(readFileSync(join(here, '../../src/pdf/script-latin-400.ttf')))
const formatOneFixture = new Uint8Array(readFileSync(join(here, '../fixtures/format-1.avps')))

function makeScene(id: string, overrides: Partial<Scene>): Scene {
  return {
    id,
    number: id,
    omitted: false,
    intExt: 'INT',
    set: 'BARN',
    timeOfDay: 'DAY',
    heading: 'INT. BARN - DAY',
    lineStart: 1,
    lineEnd: 5,
    pageStart: 1,
    eighths: 8,
    synopsis: '',
    notes: '',
    elementIds: [],
    highlights: [],
    ...overrides,
  }
}

function makeElement(id: string, name: string, castId?: number): Element {
  return {
    id,
    name,
    categoryIds: castId !== undefined ? ['builtin-cast'] : ['builtin-props'],
    ...(castId !== undefined ? { castId } : {}),
    notes: '',
    source: 'manual',
    status: 'accepted',
  }
}

function scheduledProject(): Project {
  let project = createProject({ title: 'Harvest Moon', id: 'p-p2', timeZone: 'UTC', scheduleId: 'sch1' })
  project = apply(project, {
    type: 'add-location',
    location: { id: 'loc-barn', name: 'Red Barn', address: '12 Farm Rd', parking: '', scoutingNotes: '' },
  })
  project = apply(project, {
    type: 'add-location',
    location: { id: 'loc-diner', name: 'Route 9 Diner', address: '99 Hwy', parking: '', scoutingNotes: '' },
  })
  project = apply(project, { type: 'add-element', element: makeElement('el-maya', 'MAYA', 1) })
  project = apply(project, { type: 'add-element', element: makeElement('el-jon', 'JON', 2) })
  project = apply(project, {
    type: 'add-scene',
    scene: makeScene('s1', { number: '1', locationId: 'loc-barn', elementIds: ['el-maya'] }),
  })
  project = apply(project, {
    type: 'add-scene',
    scene: makeScene('s2', { number: '2', locationId: 'loc-diner', elementIds: ['el-jon'] }),
  })
  project = apply(project, {
    type: 'add-scene',
    scene: makeScene('s3', { number: '3', locationId: 'loc-barn', elementIds: ['el-maya'] }),
  })
  project = apply(project, {
    type: 'update-schedule',
    scheduleId: 'sch1',
    patch: {
      startDate: '2026-12-01',
      nonShootDays: [{ date: '2026-12-03', kind: 'off', label: 'Rest Day' }],
    },
  })
  const strips: Strip[] = [
    { kind: 'day', id: 'day1', label: 'Day 1' },
    { kind: 'scene', id: 'st1', sceneId: 's1', dayId: 'day1' },
    { kind: 'day', id: 'day2', label: 'Day 2' },
    { kind: 'scene', id: 'st2', sceneId: 's2', dayId: 'day2' },
    { kind: 'day', id: 'day3', label: 'Day 3' },
    { kind: 'scene', id: 'st3', sceneId: 's3', dayId: 'day3' },
  ]
  project = apply(project, { type: 'set-strips', scheduleId: 'sch1', strips })
  return project
}

describe('Stage P2 — Calendar & ICS', () => {
  it('merges shoot days, non-shoot days, custom milestones, and dated prep tasks chronologically', () => {
    let project = scheduledProject()
    project = apply(project, {
      type: 'add-calendar-event',
      event: {
        id: 'ev-scout',
        date: '2026-11-29',
        endDate: '2026-11-30',
        kind: 'scout',
        title: 'Tech Scout, Barn; Main',
        notes: 'Line 1\nLine 2',
        locationId: 'loc-barn',
      },
    })
    project = apply(project, {
      type: 'add-prep-task',
      task: {
        id: 't1',
        title: 'Confirm generator',
        department: 'Grip & Electric',
        dueDate: '2026-11-30',
        done: false,
        notes: '400A tow plant',
      },
    })
    project = apply(project, {
      type: 'add-prep-task',
      task: {
        id: 't2',
        title: 'Undated task',
        department: 'Production',
        done: true,
        notes: '',
      },
    })

    const entries = buildCalendarEntries(project)
    // Expected dated entries:
    // 2026-11-29 event (ends 2026-11-30)
    // 2026-11-30 task
    // 2026-12-01 Day 1
    // 2026-12-02 Day 2
    // 2026-12-03 Rest Day (non-shoot)
    // 2026-12-04 Day 3 (auto-skipped 2026-12-03!)
    expect(entries.map((item) => [item.date, item.source, item.title])).toEqual([
      ['2026-11-29', 'event', 'Tech Scout, Barn; Main'],
      ['2026-11-30', 'task', 'Confirm generator'],
      ['2026-12-01', 'shoot', 'Day 1'],
      ['2026-12-02', 'shoot', 'Day 2'],
      ['2026-12-03', 'non-shoot', 'Rest Day'],
      ['2026-12-04', 'shoot', 'Day 3'],
    ])
    expect(entries[0]?.locationName).toBe('Red Barn')
    expect(entries[2]?.locationName).toBe('Red Barn')

    // Multi-day span includes Nov 30 as well as task due Nov 30
    const nov30 = entriesOnDate(entries, '2026-11-30')
    expect(nov30.map((item) => item.id)).toEqual(['event:ev-scout', 'task:t1'])

    // RFC 5545 .ics formatting, CRLF endings, exclusive DTEND, and text escaping
    const ics = calendarToIcs(project)
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
    expect(ics).not.toMatch(/(?<!\r)\n/)
    expect(ics).toContain('DTSTART;VALUE=DATE:20261129\r\n')
    expect(ics).toContain('DTEND;VALUE=DATE:20261201\r\n') // inclusive Nov 30 => exclusive Dec 1
    expect(ics).toContain('SUMMARY:Tech Scout\\, Barn\\; Main\r\n')
    expect(ics).toContain('DESCRIPTION:Line 1\\nLine 2\r\n')
    expect(ics).toContain('LOCATION:Red Barn\r\n')
    expect(ics).toContain('SUMMARY:[Task] Confirm generator\r\n')
    expect(ics).toContain('DTSTART;VALUE=DATE:20261204\r\n')
    expect(escapeIcsText('a\\b,c;d\ne')).toBe('a\\\\b\\,c\\;d\\ne')
  })
})

describe('Stage P2 — Budget & Hold-Day Cost Calculator', () => {
  it('resolves live shoot days, cast work/hold days, location days, and reacts to stripboard edits', () => {
    let project = scheduledProject()
    project = apply(project, {
      type: 'batch',
      commands: [
        {
          type: 'add-budget-line',
          line: {
            id: 'b-dir',
            category: 'above-the-line',
            description: 'Director fee',
            rate: 3000,
            quantity: 1,
            unit: 'flat',
            linkedKind: 'manual',
            actual: 1500,
            notes: '50% deposit paid',
          },
        },
        {
          type: 'add-budget-line',
          line: {
            id: 'b-cam',
            category: 'gear',
            description: 'Camera package',
            rate: 800,
            quantity: 0,
            unit: 'day',
            linkedKind: 'shoot-days',
            notes: '',
          },
        },
        {
          type: 'add-budget-line',
          line: {
            id: 'b-maya-work',
            category: 'cast',
            description: 'Maya work days',
            rate: 600,
            quantity: 0,
            unit: 'day',
            linkedKind: 'cast-work-days',
            linkedId: 'el-maya',
            notes: '',
          },
        },
        {
          type: 'add-budget-line',
          line: {
            id: 'b-maya-hold',
            category: 'cast',
            description: 'Maya hold days',
            rate: 300,
            quantity: 0,
            unit: 'day',
            linkedKind: 'cast-hold-days',
            linkedId: 'el-maya',
            notes: '',
          },
        },
        {
          type: 'add-budget-line',
          line: {
            id: 'b-barn',
            category: 'locations',
            description: 'Red Barn rental',
            rate: 1000,
            quantity: 0,
            unit: 'day',
            linkedKind: 'location-days',
            linkedId: 'loc-barn',
            actual: 1000,
            notes: '',
          },
        },
      ],
    })

    // Initially:
    // Shoot days: 3 (Day 1 Dec 1, Day 2 Dec 2, Rest Dec 3, Day 3 Dec 4)
    // Maya works Day 1 & Day 3 -> 2 work days, and is HELD on Day 2 & Rest Day Dec 3 -> 2 hold days!
    // Red Barn has scenes on Day 1 (s1) and Day 3 (s3) -> 2 location days.
    const before = calculateBudget(project)
    expect(before.currency).toBe('USD')
    expect(before.impact.shootDaysCount).toBe(3)
    expect(before.impact.shootDaysCost).toBe(2400) // 3 * 800
    expect(before.impact.castWorkDays).toBe(2)
    expect(before.impact.castWorkCost).toBe(1200) // 2 * 600
    expect(before.impact.castHoldDays).toBe(2)
    expect(before.impact.castHoldCost).toBe(600) // 2 * 300
    expect(before.impact.locationDays).toBe(2)
    expect(before.impact.locationDaysCost).toBe(2000) // 2 * 1000
    expect(before.estimatedTotal).toBe(3000 + 2400 + 1200 + 600 + 2000)
    expect(before.actualTotal).toBe(2500)
    expect(before.varianceTotal).toBe(9200 - 2500)

    // Move Scene 3 (MAYA at Red Barn) from Day 3 into Day 1!
    // Now MAYA only works Day 1 -> 1 work day, 0 hold days!
    // Red Barn only shoots on Day 1 -> 1 location day!
    const moved = apply(project, {
      type: 'set-strips',
      scheduleId: 'sch1',
      strips: [
        { kind: 'day', id: 'day1', label: 'Day 1' },
        { kind: 'scene', id: 'st1', sceneId: 's1', dayId: 'day1' },
        { kind: 'scene', id: 'st3', sceneId: 's3', dayId: 'day1' },
        { kind: 'day', id: 'day2', label: 'Day 2' },
        { kind: 'scene', id: 'st2', sceneId: 's2', dayId: 'day2' },
        { kind: 'day', id: 'day3', label: 'Day 3' },
      ],
    })

    const after = calculateBudget(moved)
    expect(after.impact.castWorkDays).toBe(1)
    expect(after.impact.castWorkCost).toBe(600)
    expect(after.impact.castHoldDays).toBe(0)
    expect(after.impact.castHoldCost).toBe(0)
    expect(after.impact.locationDays).toBe(1)
    expect(after.impact.locationDaysCost).toBe(1000)
    expect(after.estimatedTotal).toBe(3000 + 2400 + 600 + 0 + 1000)
  })

  it('exports valid CSV and black-on-white PDF and opens format-1.avps cleanly', async () => {
    let project = scheduledProject()
    project = apply(project, { type: 'set-budget-currency', currency: 'GBP' })
    project = apply(project, {
      type: 'add-budget-line',
      line: {
        id: 'b1',
        category: 'cast',
        description: 'Maya hold days',
        rate: 250,
        quantity: 0,
        unit: 'day',
        linkedKind: 'cast-hold-days',
        linkedId: 'el-maya',
        actual: 100,
        notes: 'Hold contract',
      },
    })

    expect(formatMoney(500, 'GBP')).toContain('500.00')

    const csv = budgetToCsv(project)
    const rows = parseCsv(csv)
    expect(rows[0]).toEqual([
      'Category',
      'Description',
      'Schedule Link',
      'Rate',
      'Quantity',
      'Unit',
      'Estimated',
      'Actual',
      'Variance',
      'Currency',
      'Notes',
    ])
    expect(rows[1]?.[1]).toBe('Maya hold days')
    expect(rows[1]?.[4]).toBe('2')
    expect(rows[1]?.[6]).toBe('500.00')
    expect(rows[1]?.[9]).toBe('GBP')
    expect(rows[2]?.[0]).toBe('TOTAL')

    const pdfLines = buildBudgetPdfLines(project)
    expect(pdfLines.join('\n')).toContain('SUMMARY (GBP)')
    expect(pdfLines.join('\n')).toContain('Cast Hold Days (2d)')
    expect(pdfLines.join('\n')).toContain('Maya hold days')

    const pdfBytes = await budgetPdf(project, fontBytes)
    expect(pdfBytes.byteLength).toBeGreaterThan(1000)
    expect(String.fromCharCode(...pdfBytes.subarray(0, 5))).toBe('%PDF-')

    // Verify backwards-compatibility with format-1.avps fixture
    const opened = openArchiveBytes(formatOneFixture)
    expect(opened.kind).toBe('opened')
    if (opened.kind === 'opened') {
      expect(opened.migrated).toBe(false)
      expect(opened.project.formatVersion).toBe(1)
      expect(calculateBudget(opened.project).estimatedTotal).toBe(0)
      expect(buildCalendarEntries(opened.project)).toEqual([])
    }
  })
})
