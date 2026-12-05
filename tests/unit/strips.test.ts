import { describe, expect, it } from 'vitest'
import { apply, createProject, type Scene, type Script } from '../../src/model'
import { formatEighths, stripLabel, stripPaper } from '../../src/schedule/paper'

function project() {
  return createProject({ title: 'Harvest Moon', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
}

function ids() {
  let n = 0
  return () => {
    n += 1
    return `gen-${n}`
  }
}

function scene(id: string, overrides: Partial<Scene> = {}): Scene {
  return {
    id,
    number: id,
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

function script(): Script {
  return {
    source: 'fountain',
    fountain: 'INT. HOUSE - DAY\n\nHello.\n',
    titlePage: {},
    locked: false,
    importReport: { sceneCount: 2, pageCount: 1, issues: [] },
  }
}

describe('scene strips', () => {
  it('adds one strip per scene and skips an omitted scene', () => {
    const next = apply(
      project(),
      {
        type: 'set-script',
        script: script(),
        scenes: [scene('s1'), scene('s2', { omitted: true, intExt: 'EXT', timeOfDay: 'NIGHT' })],
      },
      ids(),
    )
    expect(next.schedules[0]?.strips).toEqual([{ kind: 'scene', id: 'gen-1', sceneId: 's1', dayId: null }])
  })

  it('keeps a manual strip and a scene strip that already has a day', () => {
    const withScene = apply(project(), { type: 'add-scene', scene: scene('s1') })
    const withManual = apply(withScene, {
      type: 'set-strips',
      scheduleId: 'sch1',
      strips: [
        { kind: 'manual', id: 'm1', title: 'Pickup', eighths: 4, dayId: null, castIds: [] },
        { kind: 'day', id: 'day1', label: 'Day 1' },
        { kind: 'scene', id: 'strip1', sceneId: 's1', dayId: 'day1' },
      ],
    })
    const imported = apply(
      withManual,
      {
        type: 'set-script',
        script: script(),
        scenes: [scene('s1'), scene('s2', { intExt: 'EXT', timeOfDay: 'NIGHT', heading: 'EXT. ROAD - NIGHT' })],
      },
      ids(),
    )
    expect(imported.schedules[0]?.strips).toEqual([
      { kind: 'manual', id: 'm1', title: 'Pickup', eighths: 4, dayId: null, castIds: [] },
      { kind: 'day', id: 'day1', label: 'Day 1' },
      { kind: 'scene', id: 'strip1', sceneId: 's1', dayId: 'day1' },
      { kind: 'scene', id: 'gen-1', sceneId: 's2', dayId: null },
    ])
  })

  it('puts a restored scene back in the boneyard', () => {
    const shooting = apply(project(), { type: 'add-scene', scene: scene('s1') }, ids())
    const omitted = apply(shooting, { type: 'omit-scene', sceneId: 's1', omitted: true })
    expect(omitted.schedules[0]?.strips).toEqual([])
    const restored = apply(omitted, { type: 'omit-scene', sceneId: 's1', omitted: false }, ids())
    expect(restored.schedules[0]?.strips).toEqual([{ kind: 'scene', id: 'gen-1', sceneId: 's1', dayId: null }])
  })
})

describe('strip paper', () => {
  it('labels the four papers and keeps INT/EXT on the interior paper', () => {
    expect(stripPaper('INT', 'DAY')).toBe('int-day')
    expect(stripLabel('INT', 'DAY')).toBe('INT DAY')
    expect(stripPaper('EXT', 'DAY')).toBe('ext-day')
    expect(stripLabel('EXT', 'DAY')).toBe('EXT DAY')
    expect(stripPaper('INT', 'NIGHT')).toBe('int-night')
    expect(stripLabel('INT', 'NIGHT')).toBe('INT NIGHT')
    expect(stripPaper('EXT', 'night')).toBe('ext-night')
    expect(stripLabel('EXT', 'night')).toBe('EXT NIGHT')
    expect(stripPaper('INT/EXT', 'DAY')).toBe('int-day')
    expect(stripLabel('INT/EXT', 'DAY')).toBe('INT/EXT DAY')
    expect(stripPaper('EXT', 'DAY FOR NIGHT')).toBe('ext-night')
    expect(stripLabel('EXT', 'DAY FOR NIGHT')).toBe('EXT DAY FOR NIGHT')
    expect(stripPaper('INT', '')).toBe('int-day')
    expect(stripLabel('INT', '')).toBe('INT DAY')
    expect(stripPaper('INT', 'DUSK')).toBe('int-day')
    expect(stripLabel('INT', 'DUSK')).toBe('INT DUSK')
  })

  it('writes eighths as pages', () => {
    expect(formatEighths(0)).toBe('0')
    expect(formatEighths(3)).toBe('3/8')
    expect(formatEighths(8)).toBe('1')
    expect(formatEighths(10)).toBe('1 2/8')
  })
})
