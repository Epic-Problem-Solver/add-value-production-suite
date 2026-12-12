import { describe, expect, it } from 'vitest'
import { diffScriptLines } from '../../src/script/diff'
import {
  createStarterScript,
  findTextMatches,
  insertHelperSnippet,
  renameCharacterInFountain,
  replaceAllMatches,
} from '../../src/script/helpers'
import { buildPreviewBlocks, parseEmphasis } from '../../src/script/preview'
import { readTitlePage, writeTitlePage } from '../../src/script/title-page'

describe('Stage 8 script helpers', () => {
  it('creates a valid starter script with one scene', () => {
    const starter = createStarterScript('Night Road', 'letter')
    expect(starter.script.source).toBe('fountain')
    expect(starter.script.titlePage.title).toBe('Night Road')
    expect(starter.scenes).toHaveLength(1)
    expect(starter.scenes[0]?.heading).toBe('INT. LOCATION - DAY')
  })

  it('inserts all formatting helper snippets with clean blank lines', () => {
    const base = 'INT. BARN - DAY\n\nMae waits.'
    const heading = insertHelperSnippet(base, base.length, base.length, 'scene-heading')
    expect(heading.text).toContain('\n\nINT.  - DAY\n')

    const dual = insertHelperSnippet(base, base.length, base.length, 'dual-dialogue')
    expect(dual.text).toContain('CHARACTER TWO ^')

    const intercut = insertHelperSnippet(base, base.length, base.length, 'intercut')
    expect(intercut.text).toContain('INTERCUT - ')

    const montage = insertHelperSnippet(base, base.length, base.length, 'montage')
    expect(montage.text).toContain('BEGIN MONTAGE')
    expect(montage.text).toContain('END MONTAGE')

    const transition = insertHelperSnippet(base, base.length, base.length, 'transition')
    expect(transition.text).toContain('> CUT TO:')
  })

  it('renames character cues while preserving extensions and optionally updates action/dialogue', () => {
    const fountain = [
      'INT. BARN - DAY',
      '',
      'Mae checks the door.',
      '',
      'MAE (V.O.)',
      'Watch out.',
      '',
      'MAE (CONT\'D) ^',
      'Now!',
      '',
    ].join('\n')

    const cuesOnly = renameCharacterInFountain(fountain, 'Mae', 'Clara', false)
    expect(cuesOnly.count).toBe(2)
    expect(cuesOnly.fountain).toContain('CLARA (V.O.)')
    expect(cuesOnly.fountain).toContain("CLARA (CONT'D) ^")
    expect(cuesOnly.fountain).toContain('Mae checks the door.')

    const withBody = renameCharacterInFountain(fountain, 'Mae', 'Clara', true)
    expect(withBody.count).toBe(3)
    expect(withBody.fountain).toContain('Clara checks the door.')
  })

  it('finds and replaces matches with optional case sensitivity', () => {
    const sample = 'Barn door. BARN roof. barn floor.'
    expect(findTextMatches(sample, 'barn', false)).toHaveLength(3)
    expect(findTextMatches(sample, 'barn', true)).toHaveLength(1)
    const replaced = replaceAllMatches(sample, 'barn', 'shed', false)
    expect(replaced.count).toBe(3)
    expect(replaced.text).toBe('shed door. shed roof. shed floor.')
  })
})

describe('Stage 8 title page designer', () => {
  it('round-trips structured title page fields and preserves extra keys and body verbatim', () => {
    const original = [
      'Title: Harvest Moon',
      'Credit: Written by',
      'Author: Micah Beckley',
      'Copyright: 2026 Add Value Studios',
      'Contact:',
      '    Add Value Studios',
      '    Indianapolis, IN',
      '',
      'INT. BARN - DAY',
      '',
      'Rain hits the roof.',
      '',
    ].join('\n')

    const parsed = readTitlePage(original)
    expect(parsed.fields.title).toBe('Harvest Moon')
    expect(parsed.fields.credit).toBe('Written by')
    expect(parsed.fields.author).toBe('Micah Beckley')
    expect(parsed.fields.contact).toBe('Add Value Studios\nIndianapolis, IN')
    expect(parsed.extra).toEqual([{ key: 'Copyright', value: '2026 Add Value Studios' }])
    expect(parsed.body).toBe('INT. BARN - DAY\n\nRain hits the roof.\n')

    const updated = writeTitlePage(original, {
      ...parsed.fields,
      title: 'Harvest Moon Revised',
      draftDate: 'Dec 8, 2026',
    })
    expect(updated).toContain('Title: Harvest Moon Revised')
    expect(updated).toContain('Draft date: Dec 8, 2026')
    expect(updated).toContain('Copyright: 2026 Add Value Studios')
    expect(updated.endsWith('\n\nINT. BARN - DAY\n\nRain hits the roof.\n')).toBe(true)
  })
})

describe('Stage 8 live preview and diff', () => {
  it('parses dual dialogue, transitions, centered lines, sections, synopses, and emphasis', () => {
    const fountain = [
      'Title: Preview Test',
      '',
      '# Act One',
      '= Opening beat',
      '',
      'INT. STUDIO - NIGHT #12A#',
      '',
      'A **bright** lamp glows over *wet* _concrete_.',
      '',
      'MAE',
      '(quietly)',
      'Ready?',
      '',
      'ELI ^',
      'Always.',
      '',
      '> THE END <',
      '',
      '===',
      '',
      'FADE OUT.',
    ].join('\n')

    const blocks = buildPreviewBlocks(fountain)
    expect(blocks.some((block) => block.kind === 'section' && block.text === 'Act One')).toBe(true)
    expect(blocks.some((block) => block.kind === 'synopsis' && block.text === 'Opening beat')).toBe(true)
    expect(blocks.some((block) => block.kind === 'scene_heading' && block.number === '12A')).toBe(true)
    expect(blocks.some((block) => block.kind === 'dual_dialogue')).toBe(true)
    expect(blocks.some((block) => block.kind === 'centered' && block.text === 'THE END')).toBe(true)
    expect(blocks.some((block) => block.kind === 'page_break')).toBe(true)
    expect(blocks.some((block) => block.kind === 'transition' && block.text === 'FADE OUT.')).toBe(true)

    const runs = parseEmphasis('A **bright** *wet* _floor_.')
    expect(runs.some((run) => run.bold && run.text === 'bright')).toBe(true)
    expect(runs.some((run) => run.italic && run.text === 'wet')).toBe(true)
    expect(runs.some((run) => run.underline && run.text === 'floor')).toBe(true)
  })

  it('computes accurate line diffs for revision snapshots', () => {
    const draft1 = 'INT. BARN - DAY\n\nMae enters.\n\nShe sits.'
    const draft2 = 'INT. BARN - DAY\n\nMae rushes in.\n\nShe sits.\n\nA bell rings.'
    const diff = diffScriptLines(draft1, draft2)
    expect(diff.removed).toBe(1)
    expect(diff.added).toBe(3)
    expect(diff.lines.some((line) => line.kind === 'remove' && line.text === 'Mae enters.')).toBe(true)
    expect(diff.lines.some((line) => line.kind === 'add' && line.text === 'Mae rushes in.')).toBe(true)
    expect(diff.lines.some((line) => line.kind === 'add' && line.text === 'A bell rings.')).toBe(true)

    const identical = diffScriptLines(draft1, draft1)
    expect(identical.added).toBe(0)
    expect(identical.removed).toBe(0)
  })
})
