import { describe, expect, it } from 'vitest'
import { createProject, type Element, type Project, type Scene } from '../../src/model'
import { layoutLines } from '../../src/paginate/liner'
import { letterProfile } from '../../src/paginate/profiles'
import { chosenScenes, coverLine, sideCharacters, sideSets, sidesPlan, type SidesPick } from '../../src/pdf/sides'
import { copy, fill } from '../../src/ui/copy'

const sharedSource = ['INT. BARN - DAY', '', 'She waits.', '', 'EXT. ROAD - NIGHT', '', 'A car passes.'].join('\n')
const splitSource = ['INT. BARN - DAY', ...Array.from({ length: 54 }, () => 'Wait.'), 'EXT. ROAD - NIGHT', 'A car passes.'].join('\n')

function scene(id: string, overrides: Partial<Scene> = {}): Scene {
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

function project(scenes: Scene[], fountain: string | null, extras?: Partial<Project>): Project {
  const base = createProject({ title: 'Barn', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
  const schedule = base.schedules[0]
  if (!schedule) throw new Error('missing schedule')
  return {
    ...base,
    company: 'North Farm',
    script:
      fountain === null
        ? null
        : {
            source: 'fountain',
            fountain,
            titlePage: {},
            locked: false,
            importReport: { sceneCount: scenes.length, pageCount: 1, issues: [] },
          },
    scenes,
    elements: [element('mae', 'MAE', 1), element('jo', 'JO', 2), element('umbrella', 'Red umbrella')],
    schedules: [
      {
        ...schedule,
        strips: [
          { kind: 'day', id: 'day1', label: 'Day 1' },
          { kind: 'scene', id: 'strip1', sceneId: 's1', dayId: 'day1' },
          { kind: 'scene', id: 'strip5', sceneId: 's5', dayId: 'day1' },
          { kind: 'scene', id: 'strip2', sceneId: 's2', dayId: 'day1' },
          { kind: 'scene', id: 'strip4', sceneId: 's4', dayId: null },
        ],
      },
    ],
    ...extras,
  }
}

const barn = scene('s1', { number: '1', heading: 'INT. BARN - DAY', set: 'BARN', elementIds: ['mae'] })
const road = scene('s2', { number: '2', heading: 'EXT. ROAD - NIGHT', intExt: 'EXT', set: 'ROAD', timeOfDay: 'NIGHT', elementIds: ['mae'] })
const yard = scene('s3', { number: '3', heading: 'INT. YARD - DAY', set: 'YARD', elementIds: ['jo'] })
const gate = scene('s4', { number: '4', heading: 'INT. GATE - DAY', set: 'GATE' })
const cut = scene('s5', { number: '5', heading: 'INT. CUT - DAY', set: 'CUT', omitted: true, elementIds: ['mae'] })
const lost = scene('s6', {
  number: '6',
  heading: 'INT. LOST - DAY',
  set: 'LOST',
  highlights: [{ elementId: 'mae', quote: 'waits', occurrence: 1, lost: true }],
})
const again = scene('s7', { number: '7', heading: 'INT. BARN AGAIN - DAY', set: 'barn' })

const cast = project([barn, road, yard, gate, cut, lost, again], null)

function texts(plan: { runs: { text: string }[] } | undefined): string[] {
  return plan?.runs.map((run) => run.text) ?? []
}

describe('sides selection', () => {
  it('keeps the screen sentence and the missing-page sentence exact', () => {
    expect(copy.sidesEmpty).toBe('Pick a shoot day, scenes or a character.')
    expect(copy.buildingSides).toBe('Building sides…')
    expect(copy.buildingSides.endsWith('\u2026')).toBe(true)
    expect(fill(copy.missingPdfPage, { page: '14' })).toBe(
      'Page 14 of the original PDF is missing. Re-import the script.',
    )
  })

  it('chooses a day, a set, a character, or explicit scenes', () => {
    expect(chosenScenes(cast, { kind: 'day', dayId: 'day1' }).map((item) => item.number)).toEqual(['1', '2'])
    expect(chosenScenes(cast, { kind: 'set', set: 'barn' }).map((item) => item.number)).toEqual(['1', '7'])
    expect(chosenScenes(cast, { kind: 'character', elementId: 'mae' }).map((item) => item.number)).toEqual(['1', '2'])
    expect(chosenScenes(cast, { kind: 'character', elementId: 'jo' }).map((item) => item.id)).toEqual(['s3'])
    expect(chosenScenes(cast, { kind: 'scenes', sceneIds: ['s2', 's5', 's1'] }).map((item) => item.number)).toEqual([
      '1',
      '2',
      '5',
    ])
    expect(chosenScenes(cast, { kind: 'day', dayId: 'missing' })).toEqual([])
    expect(sideSets(cast)).toEqual(['BARN', 'ROAD', 'YARD', 'GATE', 'LOST'])
    expect(sideCharacters(cast).map((item) => item.name)).toEqual(['MAE', 'JO'])
  })

  it('names the day, the character, or the set, then the scene numbers', () => {
    expect(coverLine(cast, { kind: 'day', dayId: 'day1' }, [barn, road])).toBe('Day 1  1, 2')
    expect(coverLine(cast, { kind: 'character', elementId: 'mae' }, [barn])).toBe('MAE  1')
    expect(coverLine(cast, { kind: 'set', set: 'BARN' }, [barn])).toBe('BARN  1')
    expect(coverLine(cast, { kind: 'scenes', sceneIds: ['s1', 's2'] }, [barn, road])).toBe('1, 2')
    expect(coverLine(cast, { kind: 'day', dayId: 'missing' }, [barn])).toBe('1')
  })
})

describe('sides pages', () => {
  const pick: SidesPick = { kind: 'scenes', sceneIds: ['s1'] }

  it('drops a page that has no chosen scene and keeps the script page number', () => {
    const lines = layoutLines(splitSource, letterProfile)
    expect(lines).toHaveLength(57)
    expect(lines[54]?.sceneIndex).toBe(0)
    expect(lines[55]?.text).toContain('ROAD')
    const sample = project([barn, road], splitSource)
    const one = sidesPlan(sample, pick)
    expect(one.map((page) => page.scriptPage)).toEqual([0, 1])
    expect(one[1]?.strikes).toEqual([])
    expect(texts(one[1]).join('\n')).toContain('INT. BARN - DAY')
    expect(texts(one[1]).join('\n')).not.toContain('ROAD')
    const both = sidesPlan(sample, { kind: 'scenes', sceneIds: ['s1', 's2'] })
    expect(both.map((page) => page.scriptPage)).toEqual([0, 1, 2])
    expect(both[0]?.runs[0]?.text).toBe('1, 2')
    expect(texts(both[2])).toContain('2')
    expect(texts(both[2]).join('\n')).toContain('EXT. ROAD - NIGHT')
  })

  it('leaves the other scene off a shared page and records one strike', () => {
    const sample = project([barn, road], sharedSource)
    const plan = sidesPlan(sample, pick)
    expect(plan.map((page) => page.scriptPage)).toEqual([0, 1])
    expect(plan[0]?.runs[0]?.text).toBe('1')
    expect(plan[1]?.strikes).toHaveLength(1)
    const body = texts(plan[1]).join('\n')
    expect(body).toContain('INT. BARN - DAY')
    expect(body).toContain('She waits.')
    expect(body).not.toContain('ROAD')
    expect(body).not.toContain('car')
    expect(body).not.toContain('NOT SHOOTING')
    expect(sidesPlan(sample, { kind: 'day', dayId: 'day1' })[0]?.runs[0]?.text).toBe('Day 1  1, 2')
    expect(sidesPlan(sample, { kind: 'character', elementId: 'mae' })[0]?.runs[0]?.text).toBe('MAE  1, 2')
    expect(sidesPlan(sample, { kind: 'set', set: 'BARN' })[1]?.strikes).toHaveLength(1)
  })

  it('plans nothing for an empty fountain or a PDF import', () => {
    const sample = project([barn, road], sharedSource)
    const script = sample.script
    if (!script) throw new Error('missing script')
    expect(sidesPlan({ ...sample, script: { ...script, fountain: '   ' } }, pick)).toEqual([])
    expect(sidesPlan({ ...sample, script: { ...script, source: 'pdf', fountain: '' } }, pick)).toEqual([])
    expect(sidesPlan({ ...sample, script: null }, pick)).toEqual([])
  })
})
