import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createProject, type Element, type Project, type Scene, type Strip } from '../../src/model'
import { scheduleReportLines } from '../../src/pdf/schedule-report'
import { doodCsv, oneLinerCsv, shootingScheduleCsv } from '../../src/export/schedule-csv'
import { doodChart } from '../../src/schedule/dood'
import { shootDays } from '../../src/schedule/days'
import { oneLinerRows, shootingRows } from '../../src/schedule/reports'

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), '../fixtures/csv')

function readGolden(name: string): string {
  return readFileSync(join(fixtureDir, name), 'utf8').replaceAll('\r\n', '\n')
}

function barn(): Project {
  const base = createProject({ title: 'Barn', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
  const schedule = base.schedules[0]
  if (!schedule) throw new Error('missing schedule')
  return {
    ...base,
    company: 'North Farm',
    scenes: [
      scene('s1', {
        number: '1',
        heading: 'INT. BARN - DAY',
        set: 'BARN',
        eighths: 8,
        synopsis: 'She waits.',
        elementIds: ['mae', 'umbrella'],
      }),
      scene('s2', {
        number: '2',
        heading: 'EXT. ROAD - NIGHT',
        intExt: 'EXT',
        set: 'ROAD',
        timeOfDay: 'NIGHT',
        eighths: 4,
        elementIds: ['mae'],
      }),
      scene('s3', {
        number: '3',
        heading: 'INT. YARD - DAY',
        set: 'YARD',
        eighths: 4,
        elementIds: ['mae', 'jo'],
      }),
      scene('s4', { number: '4', heading: 'INT. GATE - DAY', set: 'GATE', eighths: 2 }),
      scene('s5', { number: '5', heading: 'INT. CUT - DAY', omitted: true, elementIds: ['mae'] }),
    ],
    elements: [
      element('mae', 'MAE', 1),
      element('umbrella', 'Red umbrella'),
      element('jo', 'JO', 2),
    ],
    schedules: [
      {
        ...schedule,
        strips: [
          { kind: 'day', id: 'day1', label: 'Day 1', date: '2026-06-01' },
          { kind: 'scene', id: 'strip1', sceneId: 's1', dayId: 'day1' },
          { kind: 'banner', id: 'ban1', text: 'Lunch', type: 'meal' },
          { kind: 'scene', id: 'strip2', sceneId: 's2', dayId: 'day1' },
          { kind: 'day', id: 'day2', label: 'Day 2' },
          { kind: 'day', id: 'day3', label: 'Day 3' },
          { kind: 'scene', id: 'strip3', sceneId: 's3', dayId: 'day3' },
          { kind: 'scene', id: 'strip4', sceneId: 's4', dayId: null },
        ],
      },
    ],
  }
}

function scene(id: string, overrides: Partial<Scene>): Scene {
  return {
    id,
    number: id,
    omitted: false,
    intExt: 'INT',
    set: '',
    timeOfDay: 'DAY',
    heading: '',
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

function element(id: string, name: string, castId?: number): Element {
  return {
    id,
    name,
    categoryIds: castId === undefined ? ['builtin-props'] : ['builtin-cast'],
    castId,
    notes: '',
    source: 'manual',
    status: 'accepted',
  }
}

describe('schedule reports', () => {
  it('lists every scene still shooting and leaves a boneyard scene without a day', () => {
    const rows = oneLinerRows(barn())
    expect(rows.map((row) => row.scene)).toEqual(['1', '2', '3', '4'])
    expect(rows.map((row) => row.day)).toEqual(['Day 1', 'Day 1', 'Day 3', ''])
    expect(rows[0]?.cast).toBe('1')
    expect(rows[0]?.synopsis).toBe('She waits.')
    expect(oneLinerCsv(barn())).toBe(readGolden('one-liner.csv'))
    expect(oneLinerCsv(barn())).not.toContain('Red umbrella')
    expect(oneLinerCsv(barn())).not.toContain('INT. CUT')
  })

  it('builds shoot days, skips the boneyard, and holds a cast member who skips a day', () => {
    const days = shootDays(barn())
    expect(days.map((day) => [day.label, day.eighths, day.minutes, day.scenes])).toEqual([
      ['Day 1', 12, 135, 2],
      ['Day 2', 0, 0, 0],
      ['Day 3', 4, 45, 1],
    ])
    expect(days[0]?.date).toBe('2026-06-01')
    expect(days[0]?.items.map((item) => item.kind)).toEqual(['scene', 'banner', 'scene'])
    expect(doodChart(barn()).rows).toEqual([
      { castId: 1, name: 'MAE', codes: ['SW', 'H', 'WF'] },
      { castId: 2, name: 'JO', codes: ['', '', 'SWF'] },
    ])
    expect(shootingScheduleCsv(barn())).toBe(readGolden('shooting-schedule.csv'))
    expect(doodCsv(barn())).toBe(readGolden('dood.csv'))
    const shooting = scheduleReportLines(barn(), 'shooting-schedule').join('\n')
    expect(shooting).toContain('Day 1  2026-06-01')
    expect(shooting).toContain('No scenes on this day')
    expect(shooting).toContain('Meal  Lunch')
    expect(shooting).not.toContain('GATE')
  })

  it('counts one cell when the same cast works twice, and ignores a lost tag', () => {
    const base = createProject({ title: 'Yard', id: 'p2', timeZone: 'UTC', scheduleId: 'sch1' })
    const schedule = base.schedules[0]
    if (!schedule) throw new Error('missing schedule')
    const strips: Strip[] = [
      { kind: 'banner', id: 'early', text: 'Early', type: 'note' },
      { kind: 'day', id: 'day1', label: '   ', date: '  ' },
      { kind: 'scene', id: 'a', sceneId: 's1', dayId: 'day1' },
      { kind: 'manual', id: 'm', title: 'Pickup', eighths: 8, dayId: 'day1', castIds: ['mae'] },
      { kind: 'day', id: 'day2', label: 'Day 2' },
      { kind: 'scene', id: 'b', sceneId: 's2', dayId: 'day2' },
      { kind: 'day', id: 'day3', label: 'Day 3' },
      { kind: 'scene', id: 'c', sceneId: 's3', dayId: 'day3' },
      { kind: 'scene', id: 'parked', sceneId: 's4', dayId: null },
    ]
    const sample: Project = {
      ...base,
      scenes: [
        scene('s1', {
          number: '1',
          eighths: 8,
          elementIds: ['kim'],
          highlights: [
            { elementId: 'mae', quote: 'MAE', occurrence: 1 },
            { elementId: 'jo', quote: 'JO', occurrence: 1, lost: true },
          ],
        }),
        scene('s2', { number: '2', eighths: 8, elementIds: ['mae', 'sam', 'kim'] }),
        scene('s3', { number: '3', eighths: 8, elementIds: ['mae'] }),
        scene('s4', { number: '4', elementIds: ['jo'] }),
      ],
      elements: [
        element('mae', 'MAE', 1),
        element('jo', 'JO', 2),
        element('sam', 'SAM', 3),
        element('kim', 'KIM', 4),
      ],
      schedules: [{ ...schedule, strips }],
    }
    const days = shootDays(sample)
    expect(days[0]?.label).toBe('Day 1')
    expect(days[0]?.date).toBeUndefined()
    expect(days[0]?.items.some((item) => item.kind === 'banner')).toBe(false)
    expect(days[0]?.eighths).toBe(16)
    expect(doodChart(sample).rows).toEqual([
      { castId: 1, name: 'MAE', codes: ['SW', 'W', 'WF'] },
      { castId: 3, name: 'SAM', codes: ['', 'SWF', ''] },
      { castId: 4, name: 'KIM', codes: ['SW', 'WF', ''] },
    ])
    expect(shootingRows(sample).some((row) => row.heading === 'Pickup')).toBe(true)
    expect(oneLinerRows(sample).find((row) => row.scene === '4')?.day).toBe('')
  })

  it('names a shoot location on the shooting schedule', () => {
    const sample = barn()
    const first = sample.scenes[0]
    if (!first) throw new Error('missing scene')
    first.locationId = 'loc1'
    first.storyDay = '2'
    first.notes = 'Watch the door'
    sample.locations = [{ id: 'loc1', name: 'North barn', address: '', parking: '', scoutingNotes: '' }]
    expect(shootingRows(sample)[0]).toMatchObject({
      location: 'North barn',
      storyDay: '2',
      notes: 'Watch the door',
    })
    const lines = scheduleReportLines(sample, 'shooting-schedule').join('\n')
    expect(lines).toContain('Shoot location: North barn')
    expect(lines).toContain('Story day: 2')
    expect(lines).toContain('Scene notes: Watch the door')
  })

  it('reads the active schedule only', () => {
    const sample = barn()
    sample.activeScheduleId = 'other'
    sample.schedules.push({ id: 'other', name: 'Schedule 2', strips: [] })
    expect(shootDays(sample)).toEqual([])
    expect(doodChart(sample).rows).toEqual([])
    expect(oneLinerRows(sample).every((row) => row.day === '')).toBe(true)
  })
})
