import { describe, expect, it } from 'vitest'
import { createProject, type Element, type Project, type Scene } from '../../src/model'
import { breakdownLines } from '../../src/pdf/breakdown'
import { linesSpec } from '../../src/pdf/lines'

function project(): Project {
  const base = createProject({ title: 'Barn', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
  return {
    ...base,
    company: 'North Farm',
    scenes: [
      scene('s1', { number: '1', heading: 'INT. BARN - DAY', set: 'BARN', eighths: 8, synopsis: 'She waits.', elementIds: ['mae', 'umbrella'] }),
      scene('s2', { number: '2', heading: 'EXT. ROAD - NIGHT', intExt: 'EXT', set: 'ROAD', timeOfDay: 'NIGHT', eighths: 4, elementIds: ['mae'] }),
      scene('s3', { number: '3', heading: 'INT. CUT - DAY', omitted: true, elementIds: ['mae'] }),
    ],
    elements: [
      element('mae', 'MAE', ['builtin-cast'], 1),
      element('umbrella', 'Red umbrella', ['builtin-props']),
      element('jo', 'JO', ['builtin-cast'], 2),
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

function element(id: string, name: string, categoryIds: string[], castId?: number): Element {
  return { id, name, categoryIds, castId, notes: '', source: 'manual', status: 'accepted' }
}

describe('breakdown reports', () => {
  it('lists shooting scenes and keeps an omitted scene out', () => {
    const lines = breakdownLines(project(), 'sheets')
    expect(lines).toContain('1  INT. BARN - DAY')
    expect(lines).toContain('Synopsis: She waits.')
    expect(lines).toContain('  1  MAE')
    expect(lines).toContain('  Red umbrella')
    expect(lines).toContain('2  EXT. ROAD - NIGHT')
    expect(lines).not.toContain('INT. CUT - DAY')
  })

  it('filters sheets and the summary by category or scene', () => {
    const props = breakdownLines(project(), 'sheets', { categoryId: 'builtin-props' }).join('\n')
    expect(props).toContain('Red umbrella')
    expect(props).not.toContain('MAE')
    expect(props).not.toContain('EXT. ROAD - NIGHT')
    const road = breakdownLines(project(), 'summary', { sceneId: 's2' })
    expect(road).toContain('Scenes  1')
    expect(road).toContain('Elements  1')
    expect(road).toContain('Cast  1')
    expect(road).not.toContain('Props')
  })

  it('lists elements and only numbered characters', () => {
    const elements = breakdownLines(project(), 'elements')
    expect(elements.some((line) => line.startsWith('Red umbrella') && line.includes('Props') && line.includes('1'))).toBe(true)
    expect(elements.some((line) => line.startsWith('JO') && line.includes('Cast'))).toBe(true)
    const people = breakdownLines(project(), 'characters', { sceneId: 's1' })
    expect(people.some((line) => line.includes('MAE') && line.includes('1'))).toBe(true)
    expect(people.join('\n')).not.toContain('JO')
    expect(people.join('\n')).not.toContain('Red umbrella')
  })

  it('includes a chosen omitted scene and ignores a lost highlight', () => {
    const base = project()
    const first = base.scenes[0]
    if (!first) throw new Error('missing scene')
    base.scenes[0] = {
      ...first,
      elementIds: ['mae'],
      highlights: [{ elementId: 'umbrella', quote: 'umbrella', occurrence: 1, lost: true }],
    }
    const lines = breakdownLines(base, 'sheets', { sceneId: 's3' }).join('\n')
    expect(lines).toContain('OMITTED')
    expect(lines).toContain('INT. CUT - DAY')
    const barn = breakdownLines(base, 'sheets', { sceneId: 's1' })
    expect(barn.join('\n')).not.toContain('Red umbrella')
  })

  it('fits 57 report lines on one letter page', () => {
    const lines = Array.from({ length: 57 }, () => 'Line')
    expect(linesSpec({ title: 'Barn', paper: 'letter', fontBytes: new Uint8Array(), lines }).pages).toHaveLength(1)
    expect(linesSpec({ title: 'Barn', paper: 'letter', fontBytes: new Uint8Array(), lines: [...lines, 'More'] }).pages).toHaveLength(2)
  })
})
