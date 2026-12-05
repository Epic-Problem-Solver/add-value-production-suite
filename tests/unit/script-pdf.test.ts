import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { paginate } from '../../src/paginate/paginate'
import { letterProfile } from '../../src/paginate/profiles'
import { scriptSpec } from '../../src/pdf/script'

const fontBytes = new Uint8Array(readFileSync('src/pdf/script-latin-400.ttf'))

const onePage = `INT. BARN - DAY

She waits.

MAE
Found it.

CUT TO:

EXT. ROAD - NIGHT

A car passes.
`

describe('script PDF layout', () => {
  it('uses one page per pagination page and the screenplay indents', () => {
    const spec = scriptSpec({
      fountain: onePage,
      paper: 'letter',
      title: 'Barn',
      author: 'North Farm',
      sceneNumbers: ['1', '2'],
      fontBytes,
    })
    const map = paginate(onePage, letterProfile)
    expect(spec.pages).toHaveLength(map.pageCount)
    expect(spec.pages).toHaveLength(1)
    expect(spec.author).toBe('North Farm')
    const runs = spec.pages[0]?.runs ?? []
    const heading = runs.find((run) => run.text === 'INT. BARN - DAY')
    const cue = runs.find((run) => run.text === 'MAE')
    const dialogue = runs.find((run) => run.text === 'Found it.')
    const transition = runs.find((run) => run.text === 'CUT TO:')
    const number = runs.find((run) => run.text === '1')
    expect(heading?.x).toBe(108)
    expect(cue?.x).toBe(252)
    expect(dialogue?.x).toBe(180)
    expect(number?.x).toBe(36)
    expect(runs.find((run) => run.text === '2')?.x).toBe(36)
    expect(transition && transition.x).toBeGreaterThan(400)
  })

  it('numbers the second page and keeps the page count', () => {
    const actions = Array.from({ length: 53 }, (_item, index) => `Line ${index + 1}.`)
    const source = `INT. BARN - DAY\n\n${actions.join('\n')}\n\nEXT. ROAD - DAY\n\nA car passes.\n`
    const spec = scriptSpec({ fountain: source, paper: 'letter', title: 'Barn', fontBytes, sceneNumbers: ['12', '13'] })
    expect(spec.pages).toHaveLength(paginate(source, letterProfile).pageCount)
    expect(spec.pages).toHaveLength(2)
    expect(spec.author).toBeUndefined()
    expect(spec.pages[1]?.runs.some((run) => run.text === '2')).toBe(true)
    expect(spec.pages[0]?.runs.some((run) => run.text === '12')).toBe(true)
    expect(spec.pages[1]?.runs.some((run) => run.text === '13')).toBe(true)
  })
})
