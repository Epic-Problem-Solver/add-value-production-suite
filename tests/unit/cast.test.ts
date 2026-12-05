import { describe, expect, it } from 'vitest'
import { apply, createProject, type Element, type Script } from '../../src/model'

function project() {
  return createProject({ title: 'Harvest Moon', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
}

function script(fountain: string): Script {
  return {
    source: 'fountain',
    fountain,
    titlePage: {},
    locked: false,
    importReport: { sceneCount: 1, pageCount: 1, issues: [] },
  }
}

function element(id: string, name: string, categoryIds: string[]): Element {
  return { id, name, categoryIds, notes: '', source: 'manual', status: 'accepted' }
}

function withScript(fountain: string) {
  return apply(project(), { type: 'set-script', script: script(fountain), scenes: [] })
}

describe('cast ids', () => {
  it('numbers speaking characters by first appearance and ignores a cue extension', () => {
    const fountain = ['INT. BARN - DAY', '', 'JON', 'Go.', '', 'MAYA (V.O.)', 'Wait.', '', "JON (CONT'D)", 'Now.'].join('\n')
    const next = apply(withScript(fountain), { type: 'renumber-cast' })
    expect(next.elements.map((item) => [item.name, item.castId, item.categoryIds])).toEqual([
      ['JON', 1, ['builtin-cast']],
      ['MAYA', 2, ['builtin-cast']],
    ])
  })

  it('keeps an existing cast element and leaves a same-named prop alone', () => {
    let current = withScript('INT. BARN - DAY\n\nMAYA\nHello.\n')
    current = apply(current, {
      type: 'add-element',
      element: element('maya', 'Maya', ['builtin-cast']),
    })
    current = apply(current, {
      type: 'add-element',
      element: element('prop', 'Maya', ['builtin-props']),
    })
    const next = apply(current, { type: 'renumber-cast' })
    expect(next.elements.find((item) => item.id === 'maya')).toMatchObject({ name: 'Maya', castId: 1 })
    expect(next.elements.find((item) => item.id === 'prop')?.castId).toBeUndefined()
    expect(next.elements.filter((item) => item.categoryIds.includes('builtin-cast'))).toHaveLength(1)
  })

  it('puts a cast element who does not speak after the speakers', () => {
    let current = withScript('INT. BARN - DAY\n\nMAYA\nHello.\n')
    current = apply(current, {
      type: 'add-element',
      element: { ...element('extra', 'Extra', ['builtin-cast']), castId: 1 },
    })
    const numbered = apply(current, { type: 'renumber-cast' })
    expect(numbered.elements.map((item) => [item.name, item.castId])).toEqual([
      ['Extra', 2],
      ['MAYA', 1],
    ])
    const maya = numbered.elements.find((item) => item.name === 'MAYA')
    const swapped = apply(numbered, {
      type: 'update-element',
      elementId: maya?.id ?? 'missing',
      patch: { castId: 9 },
    })
    const again = apply(swapped, { type: 'renumber-cast' })
    expect(again.elements.find((item) => item.name === 'MAYA')?.castId).toBe(1)
    expect(again.elements.find((item) => item.name === 'Extra')?.castId).toBe(2)
    expect(again.elements.filter((item) => item.name === 'MAYA')).toHaveLength(1)
  })

  it('does nothing when the project has no script', () => {
    const next = apply(project(), { type: 'renumber-cast' })
    expect(next.elements).toEqual([])
  })
})
