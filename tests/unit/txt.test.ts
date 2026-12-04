import { describe, expect, it } from 'vitest'
import { parseTxt } from '../../src/import/txt'

function ids() {
  let n = 0
  return () => {
    n += 1
    return `txt-${n}`
  }
}

describe('TXT import', () => {
  it('reads a heading that already looks like Fountain', () => {
    const parsed = parseTxt('Title: Night\nAuthor: Ada\nINT. KITCHEN - NIGHT\nThe kettle clicks off.\n\nMAYA\nFound it.\n', ids())
    expect(parsed.script.source).toBe('txt')
    expect(parsed.script.titlePage).toEqual({ title: 'Night', author: 'Ada' })
    expect(parsed.scenes).toHaveLength(1)
    expect(parsed.scenes[0]).toMatchObject({ intExt: 'INT', set: 'KITCHEN', timeOfDay: 'NIGHT', pageStart: 0, eighths: 0 })
    expect(parsed.characters).toEqual(['MAYA'])
  })

  it('detects a spelled-out heading and a leading scene number', () => {
    const parsed = parseTxt('INTERIOR BARN - DAY\nMAYA lifts the lamp.\n\n12. EXT. ROAD - NIGHT\nA car passes.\n', ids())
    expect(parsed.scenes.map((scene) => scene.heading)).toEqual(['INT. BARN - DAY', 'EXT. ROAD - NIGHT'])
    expect(parsed.scenes.map((scene) => scene.number)).toEqual(['1', '12'])
    expect(parsed.scenes[1]).toMatchObject({ intExt: 'EXT', set: 'ROAD', timeOfDay: 'NIGHT' })
    expect(parsed.script.fountain).toContain('INT. BARN - DAY')
    expect(parsed.script.fountain).toContain('#12#')
  })

  it('maps establishing and INT/EXT lines, and leaves prose alone', () => {
    const parsed = parseTxt(
      'ESTABLISHING LAKE - DAWN\nMist sits on the water.\n\nINT/EXT. DOOR - DUSK\nMAYA steps through.\n\nInterior design is the job.\n',
      ids(),
    )
    expect(parsed.scenes.map((scene) => [scene.intExt, scene.set, scene.timeOfDay])).toEqual([
      ['EXT', 'LAKE', 'DAWN'],
      ['INT/EXT', 'DOOR', 'DUSK'],
    ])
    expect(parsed.script.fountain).toContain('Interior design is the job.')
  })
})
