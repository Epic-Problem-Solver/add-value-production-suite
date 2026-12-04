import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { fountainLexer, parseFountain, type FountainParse } from '../../src/import/fountain'
import { apply, createProject } from '../../src/model'

const fixturePath = join(dirname(fileURLToPath(import.meta.url)), '../fixtures/fountain')

function ids() {
  let n = 0
  return () => {
    n += 1
    return `scene-${n}`
  }
}

function summary(parsed: FountainParse) {
  return {
    sceneCount: parsed.script.importReport.sceneCount,
    pageCount: parsed.script.importReport.pageCount,
    titlePage: parsed.script.titlePage,
    characters: parsed.characters,
    issues: parsed.script.importReport.issues,
    scenes: parsed.scenes.map((scene, index) => ({
      number: scene.number,
      intExt: scene.intExt,
      set: scene.set,
      timeOfDay: scene.timeOfDay,
      heading: scene.heading,
      lineStart: scene.lineStart,
      lineEnd: scene.lineEnd,
      synopsis: scene.synopsis,
      characters: parsed.sceneCharacters[index],
      dual: parsed.dual[index],
    })),
  }
}

describe('Fountain import', () => {
  const source = readFileSync(join(fixturePath, 'side-road.fountain'), 'utf8')
  const expected: unknown = JSON.parse(readFileSync(join(fixturePath, 'side-road.expected.json'), 'utf8'))

  it('matches the fixture scene count and character lists', () => {
    const parsed = parseFountain(source, ids())
    expect(summary(parsed)).toEqual(expected)
    expect(parsed.script.source).toBe('fountain')
    expect(parsed.script.locked).toBe(false)
    expect(parsed.script.fountain).toBe(source)
    expect(parsed.scenes.map((scene) => scene.id)).toEqual(['scene-1', 'scene-2', 'scene-3', 'scene-4', 'scene-5', 'scene-6'])
    expect(parsed.scenes.every((scene) => scene.pageStart === 0 && scene.eighths === 0)).toBe(true)
    for (const name of parsed.sceneCharacters.flat()) expect(parsed.characters).toContain(name)
    for (const pairs of parsed.dual) {
      for (const [left, right] of pairs) {
        expect(parsed.characters).toContain(left)
        expect(parsed.characters).toContain(right)
      }
    }
  })

  it('keeps the parsed script on the project', () => {
    const parsed = parseFountain(source, ids())
    const project = apply(createProject({ title: 'Side Road', id: 'side-road', timeZone: 'UTC', scheduleId: 'side-road-schedule' }), {
      type: 'set-script',
      script: parsed.script,
      scenes: parsed.scenes,
    })
    expect(project.script?.importReport.sceneCount).toBe(6)
    expect(project.scenes.map((scene) => scene.heading)).toEqual(parsed.scenes.map((scene) => scene.heading))
  })

  it('honours an explicit scene number and continues after it', () => {
    const parsed = parseFountain(['INT. A - DAY', '', 'Hi.', '', 'EXT. B - DAY #12#', '', 'Hi.', '', 'INT. C - DAY', '', 'Hi.'].join('\n'), ids())
    expect(parsed.scenes.map((scene) => scene.number)).toEqual(['1', '12', '13'])
    expect(parsed.scenes.map((scene) => scene.set)).toEqual(['A', 'B', 'C'])
  })

  it('ignores a heading hidden by a block comment', () => {
    const parsed = parseFountain(['/*', 'INT. SECRET LAB - DAY', '', 'MAYA', 'Nope.', '*/', '', 'INT. KITCHEN - DAY', '', 'MAYA', 'Yes.'].join('\n'), ids())
    expect(parsed.scenes).toHaveLength(1)
    expect(parsed.scenes[0]?.set).toBe('KITCHEN')
    expect(parsed.characters).toEqual(['MAYA'])
  })

  it('keeps a forced mixed-case cue', () => {
    const parsed = parseFountain(['INT. ROOF - NIGHT', '', '@McCLANE', 'Yippee.'].join('\n'), ids())
    expect(parsed.characters).toEqual(['McCLANE'])
    expect(parsed.sceneCharacters).toEqual([['McCLANE']])
  })

  it('reads a title page when the file has no scene headings', () => {
    const parsed = parseFountain(['Title: Only', '', 'Hello.'].join('\n'), ids())
    expect(parsed.scenes).toEqual([])
    expect(parsed.characters).toEqual([])
    expect(parsed.script.titlePage).toEqual({ title: 'Only' })
    expect(parsed.script.importReport).toEqual({ sceneCount: 0, pageCount: 0, issues: [] })
  })

  it('renders emphasis with the ported lexer', () => {
    expect(fountainLexer('**Go**', 'action')).toBe('<span class="bold">Go</span>')
    expect(fountainLexer('*Go*', 'character')).toBe('<span class="italic">Go</span>')
    expect(fountainLexer('[[aside]]', 'action')).toBe('<span class="note">aside</span>')
  })
})
