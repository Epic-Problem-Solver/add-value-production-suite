import { describe, expect, it } from 'vitest'
import { wrapText } from '../../src/paginate/liner'
import { eighthsForLines, paginate } from '../../src/paginate/paginate'
import { a4Profile, letterProfile } from '../../src/paginate/profiles'

const threeScenes = `INT. KITCHEN - NIGHT

The kettle clicks off.

EXT. ROAD - DAY

A car passes.

INT. BARN - DAY

One.
Two.
Three.
Four.
Five.
Six.
Seven.
Eight.
Nine.
Ten.
Eleven.
Twelve.
`

describe('pagination', () => {
  it('matches a hand-counted eighths table within one eighth', () => {
    // Letter, 55 lines a page, every source line under 61 characters.
    // Scene 1: heading, blank, action, blank = 4 lines. ceil(4/55*8) = 1. Page 1.
    // Scene 2: heading, blank, action, blank = 4 lines. ceil(4/55*8) = 1. Page 1.
    // Scene 3: heading, blank, 12 actions = 14 lines. ceil(14/55*8) = 3. Page 1.
    // Total 22 lines. One page.
    const map = paginate(threeScenes, letterProfile)
    const expected = [
      { lines: 4, eighths: 1, pageStart: 1 },
      { lines: 4, eighths: 1, pageStart: 1 },
      { lines: 14, eighths: 3, pageStart: 1 },
    ]
    expect(map.pageCount).toBe(1)
    expect(map.linesPerPage).toBe(55)
    expect(map.scenes).toHaveLength(expected.length)
    for (let index = 0; index < expected.length; index += 1) {
      const scene = map.scenes[index]
      const hand = expected[index]
      if (!scene || !hand) throw new Error('missing scene')
      expect(scene.lines).toBe(hand.lines)
      expect(scene.pageStart).toBe(hand.pageStart)
      expect(Math.abs(scene.eighths - hand.eighths)).toBeLessThanOrEqual(1)
    }
  })

  it('uses 57 lines on A4, so 14 lines is 2 eighths', () => {
    // 14/57*8 = 1.96, rounded up to 2. Letter rounds the same 14 lines up to 3.
    const map = paginate(threeScenes, a4Profile)
    expect(map.linesPerPage).toBe(57)
    expect(map.scenes[2]?.lines).toBe(14)
    expect(map.scenes[2]?.eighths).toBe(2)
    expect(eighthsForLines(14, 55)).toBe(3)
  })

  it('wraps a long action on the last space and starts the next scene on page 2', () => {
    const wide = `${'a'.repeat(30)} ${'b'.repeat(40)}`
    expect(wide.length).toBe(71)
    expect(wrapText(wide, 61)).toEqual(['a'.repeat(30), 'b'.repeat(40)])
    const actions = Array.from({ length: 53 }, (_item, index) => `Line ${index + 1}.`)
    const source = `INT. BARN - DAY\n\n${actions.join('\n')}\n\nEXT. ROAD - DAY\n\nA car passes.\n`
    // Scene 1: heading, blank, 53 actions, blank = 56 lines. Page 1, then the blank is line 56.
    // Scene 2 starts at layout line 57, which is page 2. Three lines. One eighth.
    // Total 59 lines. Two pages.
    const map = paginate(source, letterProfile)
    expect(map.scenes[0]).toMatchObject({ lines: 56, pageStart: 1, eighths: eighthsForLines(56, 55) })
    expect(map.scenes[1]).toMatchObject({ lines: 3, pageStart: 2, eighths: 1 })
    expect(map.pageCount).toBe(2)
  })
})
