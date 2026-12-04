import { describe, expect, it } from 'vitest'
import { allCapsReviews, importScriptBytes } from '../../src/import/script'
import { copy } from '../../src/ui/copy'

const cues = `INT. BARN - DAY

GET. OUT.
She runs.

MAYA (V.O.)
Hello.

BO (O.S.)
Here.

NIA (CONT'D)
Again.

INT.

EXT. ROAD - DAY

A car passes.
`

describe('script import', () => {
  it('lists odd cues, continued cues, and all-caps action for review', async () => {
    const parsed = await importScriptBytes('cues.fountain', new TextEncoder().encode(cues), ids())
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.script.source).toBe('fountain')
    expect(parsed.reviews.map((review) => review.text)).toEqual(['GET. OUT.'])
    expect(parsed.script.importReport.issues.map((issue) => [issue.kind, issue.text])).toEqual([
      ['odd-cue', 'MAYA (V.O.)'],
      ['odd-cue', 'BO (O.S.)'],
      ['cont-d', "NIA (CONT'D)"],
      ['unreadable-heading', 'INT.'],
    ])
    expect(parsed.scenes.map((scene) => scene.heading)).toEqual(['INT. BARN - DAY', 'EXT. ROAD - DAY'])
  })

  it('refuses an unreadable Final Draft file and creates nothing', async () => {
    const parsed = await importScriptBytes('bad.fdx', new TextEncoder().encode('<FinalDraft><Content>'), ids())
    expect(parsed).toEqual({ ok: false, message: copy.fdxUnreadable })
  })
})

function ids() {
  let n = 0
  return () => {
    n += 1
    return `import-${n}`
  }
}

describe('all-caps action', () => {
  it('does not list a normal cue or a scene heading', () => {
    expect(allCapsReviews('INT. KITCHEN - NIGHT\n\nMAYA (V.O.)\nHello.\n')).toEqual([])
  })
})
