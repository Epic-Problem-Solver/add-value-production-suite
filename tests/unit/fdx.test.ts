import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseFdx } from '../../src/import/fdx'
import { parseFountain } from '../../src/import/fountain'
import { apply, createProject } from '../../src/model'
import { copy } from '../../src/ui/copy'

const fixturePath = join(dirname(fileURLToPath(import.meta.url)), '../fixtures/fdx')

function ids() {
  let n = 0
  return () => {
    n += 1
    return `fdx-${n}`
  }
}

describe('FDX import', () => {
  it('imports every tag from the Final Draft fixture', () => {
    const source = readFileSync(join(fixturePath, 'tagged.fdx'), 'utf8')
    const parsed = parseFdx(source, ids())
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.script.source).toBe('fdx')
    expect(parsed.elements.map((element) => element.name)).toEqual(['Maya', 'Lamp', 'Barn door'])
    expect(parsed.elements.every((element) => element.source === 'fdx-tag' && element.status === 'accepted')).toBe(true)
    expect(parsed.categories.map((category) => category.name)).toEqual(['Cast', 'Props'])
    const cast = parsed.categories[0]
    const props = parsed.categories[1]
    expect(parsed.elements[0]?.categoryIds).toEqual([cast?.id])
    expect(parsed.elements[1]?.categoryIds).toEqual([props?.id])
    expect(parsed.elements[2]?.categoryIds).toEqual([props?.id])
    expect(parsed.scenes.map((scene) => scene.heading)).toEqual(['INT. BARN - DAY'])
    expect(parsed.script.fountain).toContain('MAYA lifts the lamp.')
    const project = [parsed.script, parsed.scenes, parsed.categories, parsed.elements] as const
    let next = apply(createProject({ title: 'Barn', id: 'barn', timeZone: 'UTC', scheduleId: 'barn-schedule' }), {
      type: 'set-script',
      script: project[0],
      scenes: project[1],
    })
    for (const category of project[2]) next = apply(next, { type: 'add-category', category })
    for (const element of project[3]) next = apply(next, { type: 'add-element', element })
    expect(next.elements.map((element) => element.name)).toEqual(['Maya', 'Lamp', 'Barn door'])
  })

  it('imports a WriterDuet FDX file', () => {
    const source = readFileSync(join(fixturePath, 'writerduet.fdx'), 'utf8')
    const parsed = parseFdx(source, ids())
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.scenes).toHaveLength(1)
    expect(parsed.scenes[0]).toMatchObject({ intExt: 'INT', set: 'KITCHEN', timeOfDay: 'NIGHT' })
    expect(parsed.script.titlePage).toEqual({ title: 'Writer Night', author: 'Ada' })
    expect(parsed.script.fountain).toContain("It's late.")
    const spoken = parseFountain(parsed.script.fountain, ids())
    expect(spoken.characters).toEqual(['ADA', 'BEN'])
    expect(spoken.dual).toEqual([[['ADA', 'BEN']]])
  })

  it('creates nothing from invalid XML', () => {
    for (const source of ['', 'not xml', '<FinalDraft><Content>', '<FinalDraft></Wrong>', '<note>hi</note>']) {
      const parsed = parseFdx(source, ids())
      expect(parsed).toEqual({ ok: false, message: copy.fdxUnreadable })
    }
  })
})
