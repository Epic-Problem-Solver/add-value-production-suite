import { describe, expect, it } from 'vitest'
import { estimate, estimateSentence, shootSummary } from '../../src/estimate/estimate'
import { parseFountain } from '../../src/import/fountain'
import { apply, createProject } from '../../src/model'

function loaded(fountain: string) {
  let n = 0
  const parsed = parseFountain(fountain, () => `s${(n += 1)}`)
  const created = apply(createProject({ title: 'Harvest Moon', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' }), {
    type: 'set-script',
    script: parsed.script,
    scenes: parsed.scenes,
  })
  return apply(created, { type: 'renumber-cast' })
}

const fountain = [
  'INT. CAR - DAY',
  '',
  'A dog waits.',
  '',
  'She lifts the red umbrella.',
  '',
  'They fight in the rain.',
  '',
  'JON',
  'I lost the knife.',
].join('\n')

describe('rules estimator', () => {
  it('suggests props, vehicles, animals, stunts, and effects, and skips dialogue', () => {
    const suggestions = estimate(loaded(fountain))
    expect(suggestions.map((item) => [item.categoryId, item.name])).toEqual([
      ['builtin-vehicles', 'Car'],
      ['builtin-animals', 'Dog'],
      ['builtin-props', 'Umbrella'],
      ['builtin-stunts', 'Fight'],
      ['builtin-effects', 'Rain'],
    ])
    expect(suggestions.some((item) => item.name === 'Knife')).toBe(false)
  })

  it('does not suggest an element the scene already has', () => {
    const sceneId = loaded(fountain).scenes[0]?.id ?? 'missing'
    const tagged = apply(loaded(fountain), {
      type: 'add-element',
      element: {
        id: 'umbrella',
        name: 'Umbrella',
        categoryIds: ['builtin-props'],
        notes: '',
        source: 'manual',
        status: 'accepted',
      },
    })
    const withTag = apply(tagged, {
      type: 'tag',
      sceneId,
      elementId: 'umbrella',
      quote: 'umbrella',
      occurrence: 1,
    })
    expect(estimate(withTag).some((item) => item.name === 'Umbrella')).toBe(false)
    expect(estimate(withTag).every((item) => item.name !== 'Umbrella')).toBe(true)
  })

  it('describes pages, scenes, speaking roles, locations, and the pace', () => {
    let current = loaded('INT. BARN - DAY\n\nJON\nHello.\n')
    const sceneId = current.scenes[0]?.id ?? 'missing'
    current = apply(current, { type: 'update-scene', sceneId, patch: { eighths: 16 } })
    const summary = shootSummary(current)
    expect(summary).toMatchObject({
      pages: 2,
      scenes: 1,
      speakingRoles: 1,
      locations: 1,
      paceLow: 6,
      paceHigh: 8,
      dayLow: 1,
      dayHigh: 1,
    })
    expect(estimateSentence(summary)).toBe(
      'Estimate: 2 pages, 1 scene, 1 speaking role, 1 location, about 1 shoot day at 6 to 8 pages a day.',
    )
    const slower = apply(current, { type: 'set-settings', settings: { eighthsPerDay: 24 } })
    expect(estimateSentence(shootSummary(slower))).toContain('at 1 to 3 pages a day.')
    expect(estimateSentence(shootSummary(slower)).startsWith('Estimate:')).toBe(true)
  })
})
