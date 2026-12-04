import { describe, expect, it } from 'vitest'
import { apply, createProject, type Scene } from '../../src/model'
import { autoNumber, insertNumber, insertedScene } from '../../src/numbering/insert'

function projectWith(scenes: Scene[]) {
  const project = createProject({ title: 'Harvest Moon', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
  return apply(project, {
    type: 'set-script',
    script: {
      source: 'fountain',
      fountain: 'INT. BARN - DAY\n\nShe waits.\n',
      titlePage: {},
      locked: false,
      importReport: { sceneCount: scenes.length, pageCount: 0, issues: [] },
    },
    scenes,
  })
}

function scene(id: string, number: string): Scene {
  return { ...insertedScene(id, number), heading: `INT. SCENE ${number} - DAY` }
}

describe('scene numbering', () => {
  it('gives 12A when a locked script inserts after 12', () => {
    expect(insertNumber('12', ['12'], true)).toBe('12A')
    expect(insertNumber('12', ['12', '12A'], true)).toBe('12B')
    const open = projectWith([scene('s12', '12'), scene('s13', '13')])
    const locked = apply(open, { type: 'set-script-locked', locked: true })
    const next = apply(locked, {
      type: 'add-scene',
      scene: insertedScene('s12a', insertNumber('12', ['12', '13'], true)),
      afterSceneId: 's12',
    })
    expect(next.scenes.map((item) => item.number)).toEqual(['12', '12A', '13'])
  })

  it('keeps a manual 12A and still advances the automatic counter', () => {
    expect(autoNumber(['12A'])).toBe('13')
    expect(insertNumber('12A', ['12A'], false)).toBe('13')
    const open = projectWith([scene('s1', '12A')])
    const numbered = apply(open, { type: 'update-scene', sceneId: 's1', patch: { number: '12A' } })
    expect(numbered.scenes[0]?.number).toBe('12A')
  })

  it('omits a scene and restores it', () => {
    const open = projectWith([scene('s12', '12')])
    const omitted = apply(open, { type: 'omit-scene', sceneId: 's12', omitted: true })
    expect(omitted.scenes[0]?.omitted).toBe(true)
    const restored = apply(omitted, { type: 'omit-scene', sceneId: 's12', omitted: false })
    expect(restored.scenes[0]?.omitted).toBe(false)
    expect(restored.scenes[0]?.number).toBe('12')
  })
})
