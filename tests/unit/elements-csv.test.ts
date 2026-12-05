import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { elementsCsv, elementsCsvName } from '../../src/export/elements-csv'
import { parseFountain } from '../../src/import/fountain'
import { apply, createProject } from '../../src/model'

const golden = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../fixtures/csv/elements.csv'),
  'utf8',
)

function project() {
  const fountain = ['INT. BARN - DAY', '', 'JON', 'Go.', '', 'EXT. ROAD - DAY', '', 'Rain.'].join('\n')
  let n = 0
  const parsed = parseFountain(fountain, () => `s${(n += 1)}`)
  let current = apply(createProject({ title: 'Harvest Moon', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' }), {
    type: 'set-script',
    script: parsed.script,
    scenes: parsed.scenes,
  })
  current = apply(current, { type: 'renumber-cast' })
  const barn = current.scenes[0]
  const road = current.scenes[1]
  if (!barn || !road) throw new Error('missing scenes')
  current = apply(current, {
    type: 'add-element',
    element: {
      id: 'umb',
      name: 'red umbrella',
      categoryIds: ['builtin-props'],
      notes: 'Hero, "wet"',
      source: 'script',
      status: 'accepted',
    },
  })
  current = apply(current, { type: 'tag', sceneId: barn.id, elementId: 'umb', quote: 'umbrella', occurrence: 1 })
  current = apply(current, { type: 'tag', sceneId: road.id, elementId: 'umb', quote: 'umbrella', occurrence: 1 })
  current = apply(current, {
    type: 'add-element',
    element: {
      id: 'rain',
      name: 'Rain',
      categoryIds: ['builtin-effects'],
      notes: '',
      source: 'estimator',
      status: 'suggested',
    },
  })
  return apply(current, { type: 'tag', sceneId: road.id, elementId: 'rain', quote: 'Rain', occurrence: 1 })
}

describe('elements CSV', () => {
  it('matches the golden file', () => {
    expect(elementsCsv(project())).toBe(golden.replaceAll('\r\n', '\n'))
  })

  it('names the file from the project title', () => {
    expect(elementsCsvName('Harvest Moon')).toBe('Harvest Moon elements.csv')
    expect(elementsCsvName('A:B ')).toBe('AB elements.csv')
    expect(elementsCsvName('   ')).toBe('project elements.csv')
  })
})
