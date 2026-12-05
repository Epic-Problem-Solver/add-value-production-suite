import { describe, expect, it } from 'vitest'
import { parseFountain } from '../../src/import/fountain'
import { apply, createProject, type Element } from '../../src/model'
import { findOccurrence, occurrenceOf, reviseSceneText, sceneBody } from '../../src/model/tag'

const fountain = [
  'INT. BARN - DAY',
  '',
  'She lifts the red umbrella.',
  '',
  'EXT. ROAD - DAY',
  '',
  'A car passes the red umbrella.',
].join('\n')

function ids() {
  let n = 0
  return () => {
    n += 1
    return `scene-${n}`
  }
}

function tagged() {
  const parsed = parseFountain(fountain, ids())
  let project = apply(createProject({ title: 'Barn', id: 'barn', timeZone: 'UTC', scheduleId: 'sch' }), {
    type: 'set-script',
    script: parsed.script,
    scenes: parsed.scenes,
  })
  const element: Element = {
    id: 'umbrella',
    name: 'red umbrella',
    categoryIds: ['builtin-props'],
    notes: '',
    source: 'script',
    status: 'accepted',
  }
  project = apply(project, { type: 'add-element', element })
  const scene = project.scenes[0]
  if (!scene) throw new Error('missing scene')
  const body = sceneBody(project.script?.fountain ?? '', scene)
  const start = body.indexOf('red umbrella')
  project = apply(project, {
    type: 'tag',
    sceneId: scene.id,
    elementId: 'umbrella',
    quote: 'red umbrella',
    occurrence: occurrenceOf(body, 'red umbrella', start),
  })
  return project
}

describe('script tags', () => {
  it('counts the occurrence inside the scene', () => {
    const text = 'red umbrella\nred umbrella'
    expect(occurrenceOf(text, 'red umbrella', 0)).toBe(1)
    expect(occurrenceOf(text, 'red umbrella', text.lastIndexOf('red umbrella'))).toBe(2)
    expect(findOccurrence(text, 'red umbrella', 2)).toBe(text.lastIndexOf('red umbrella'))
    expect(findOccurrence(text, 'red umbrella', 3)).toBe(-1)
  })

  it('keeps a tag when the line still contains the words', () => {
    const project = tagged()
    const scene = project.scenes[0]
    const road = project.scenes[1]
    if (!scene || !road || !project.script) throw new Error('missing scene')
    const body = sceneBody(project.script.fountain, scene).replace('the red umbrella.', 'the red umbrella again.')
    const revised = reviseSceneText(project, scene.id, body)
    const kept = revised.scenes.find((item) => item.id === scene.id)
    expect(kept?.highlights).toEqual([{ elementId: 'umbrella', quote: 'red umbrella', occurrence: 1 }])
    expect(revised.scenes.find((item) => item.id === road.id)?.heading).toBe('EXT. ROAD - DAY')
    expect(kept?.notes).toBe(scene.notes)
  })

  it('marks the tag lost when the words are deleted', () => {
    const project = tagged()
    const scene = project.scenes[0]
    if (!scene || !project.script) throw new Error('missing scene')
    const body = sceneBody(project.script.fountain, scene).replace('red umbrella', 'coat')
    const revised = reviseSceneText(project, scene.id, body)
    expect(revised.scenes.find((item) => item.id === scene.id)?.highlights).toEqual([
      { elementId: 'umbrella', quote: 'red umbrella', occurrence: 1, lost: true },
    ])
  })
})
