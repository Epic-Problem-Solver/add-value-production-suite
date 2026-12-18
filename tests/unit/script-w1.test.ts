import { describe, expect, it } from 'vitest'
import { createProject, revisionColors } from '../../src/model'
import {
  formatRevisionHeader,
  nextRevisionStep,
  revisionColorLabel,
} from '../../src/script/revisions'
import { buildFormattedLines } from '../../src/script/formatted-lines'
import {
  computeScriptStats,
  extractInlineNotes,
  extractSceneOutline,
  formatEighths,
  insertInlineNote,
  reorderScenesInFountain,
  updateSceneSynopsisInFountain,
} from '../../src/script/outline'
import { buildPreviewBlocks } from '../../src/script/preview'
import {
  applyAutocomplete,
  buildAutocompleteContext,
  classifyCursorLine,
  convertLineElement,
  getAutocompleteSuggestions,
  handleSmartEnter,
  handleSmartTab,
  isStandaloneCharacterCue,
  toSentenceCase,
  wrapSelectionEmphasis,
} from '../../src/script/smart-typing'

describe('Stage W1.1: Smart screenplay typing, emphasis, and autocomplete', () => {
  it('classifies every Fountain element kind accurately at the cursor', () => {
    const script = [
      'Title: Night Drive',
      '',
      'INT. DINER - NIGHT',
      '',
      'Rain drums on the window.',
      '',
      'CLARA',
      '(softly)',
      'Time to go.',
      '',
      '[[Check lighting cue]]',
      '',
      'CUT TO:',
    ].join('\n')

    expect(classifyCursorLine(script, 3).kind).toBe('title-page')
    expect(classifyCursorLine(script, script.indexOf('INT. DINER')).kind).toBe('scene-heading')
    expect(classifyCursorLine(script, script.indexOf('Rain drums')).kind).toBe('action')
    expect(classifyCursorLine(script, script.indexOf('CLARA')).kind).toBe('character')
    expect(classifyCursorLine(script, script.indexOf('(softly)')).kind).toBe('parenthetical')
    expect(classifyCursorLine(script, script.indexOf('Time to go.')).kind).toBe('dialogue')
    expect(classifyCursorLine(script, script.indexOf('[[Check')).kind).toBe('note')
    expect(classifyCursorLine(script, script.indexOf('CUT TO:')).kind).toBe('transition')
  })

  it('cycles elements on Tab and handles smart Enter flow', () => {
    const actionLine = 'INT. BARN - DAY\n\nmae enters'
    const tabbed = handleSmartTab(actionLine, actionLine.length, actionLine.length, false)
    expect(tabbed.text.endsWith('MAE ENTERS')).toBe(true)

    const afterHeading = 'INT. BARN - DAY'
    const enterHeading = handleSmartEnter(afterHeading, afterHeading.length, afterHeading.length)
    expect(enterHeading?.text).toBe('INT. BARN - DAY\n\n')

    const afterChar = 'INT. BARN - DAY\n\nCLARA'
    const enterChar = handleSmartEnter(afterChar, afterChar.length, afterChar.length)
    expect(enterChar?.text).toBe('INT. BARN - DAY\n\nCLARA\n')

    const inDialogue = 'INT. BARN - DAY\n\nCLARA\nquietly'
    const paren = handleSmartTab(inDialogue, inDialogue.length, inDialogue.length, false)
    expect(paren.text).toBe('INT. BARN - DAY\n\nCLARA\n(quietly)')

    const afterParen = handleSmartEnter(paren.text, paren.text.length - 1, paren.text.length - 1)
    expect(afterParen?.text).toBe('INT. BARN - DAY\n\nCLARA\n(quietly)\n')

    const converted = convertLineElement('INT. BARN - DAY\n\ncut to', 'INT. BARN - DAY\n\ncut to'.length, 'transition')
    expect(converted.text).toBe('INT. BARN - DAY\n\n> CUT TO')

    // Converting an ALL-CAPS line to Action restores recalled casing or clean sentence case.
    const capsLine = 'INT. BARN - DAY\n\nMAE RUNS DOWN THE HALLWAY. I GRAB THE KEYS.'
    const recalledAction = convertLineElement(
      capsLine,
      capsLine.length,
      'action',
      'Mae runs down the hallway. I grab the keys.',
    )
    expect(recalledAction.text).toBe('INT. BARN - DAY\n\nMae runs down the hallway. I grab the keys.')
    const fallbackAction = convertLineElement(capsLine, capsLine.length, 'action')
    expect(fallbackAction.text).toBe('INT. BARN - DAY\n\nMae runs down the hallway. I grab the keys.')
    expect(toSentenceCase('HE LOOKS AT ME. I NOD.')).toBe('He looks at me. I nod.')
  })

  it('toggles bold, italic, and underline Fountain emphasis', () => {
    const base = 'Rain hits the glass.'
    const start = base.indexOf('hits')
    const end = start + 4

    const bolded = wrapSelectionEmphasis(base, start, end, 'bold')
    expect(bolded.text).toBe('Rain **hits** the glass.')
    const unbolded = wrapSelectionEmphasis(bolded.text, start, start + 8, 'bold')
    expect(unbolded.text).toBe(base)

    const italic = wrapSelectionEmphasis(base, start, end, 'italic')
    expect(italic.text).toBe('Rain *hits* the glass.')

    const underlined = wrapSelectionEmphasis(base, start, end, 'underline')
    expect(underlined.text).toBe('Rain _hits_ the glass.')
  })

  it('suggests autocomplete for heading prefixes, known sets, times of day, characters, and extensions', () => {
    const project = createProject({ id: 'p-ac', title: 'Test' })
    const base = [
      'INT. DINER - NIGHT',
      '',
      'CLARA',
      'Coffee, please.',
      '',
      '',
    ].join('\n')

    const prefixDraft = `${base}IN`
    const prefixAc = getAutocompleteSuggestions(prefixDraft, prefixDraft.length, project)
    expect(prefixAc?.items.some((item) => item.insertText === 'INT. ')).toBe(true)

    const setDraft = `${base}INT. DI`
    const setAc = getAutocompleteSuggestions(setDraft, setDraft.length, project)
    expect(setAc?.category).toBe('set')
    expect(setAc?.items[0]?.label).toBe('DINER')
    const appliedSet = applyAutocomplete(setDraft, setAc!.items[0]!)
    expect(appliedSet.text.endsWith('INT. DINER - ')).toBe(true)

    const todDraft = `${base}INT. DINER - CO`
    const todAc = getAutocompleteSuggestions(todDraft, todDraft.length, project)
    expect(todAc?.category).toBe('time-of-day')
    expect(todAc?.items.some((item) => item.label === 'CONTINUOUS')).toBe(true)

    const charDraft = `${base}CL`
    const charAc = getAutocompleteSuggestions(charDraft, charDraft.length, project)
    expect(charAc?.category).toBe('character')
    expect(charAc?.items[0]?.label).toBe('CLARA')

    const extDraft = `${base}CLARA (V`
    const extAc = getAutocompleteSuggestions(extDraft, extDraft.length, project)
    expect(extAc?.category).toBe('extension')
    expect(extAc?.items[0]?.label).toBe('(V.O.)')
  })
})

describe('Stage W1.2–W1.4: Scene outline, Beat cards sync, Inline notes, Page markers, and Stats', () => {
  const sample = [
    'Title: Road Movie',
    'Author: Micah',
    '',
    'INT. DINER - NIGHT',
    '= Clara gets the mysterious key.',
    '',
    'CLARA',
    'Where did you find this? [[Check prop continuity]]',
    '',
    'EXT. HIGHWAY - DAWN',
    '',
    'A blue pickup speeds east.',
    '',
    'INT. BARN - DAY',
    '',
    'Dust hangs in the rafters. [[Add haze note]]',
    '',
  ].join('\n')

  it('extracts scene outline, reorders scenes cleanly, and syncs beat card synopses', () => {
    const outline = extractSceneOutline(sample, 'letter')
    expect(outline).toHaveLength(3)
    expect(outline[0]?.heading).toBe('INT. DINER - NIGHT')
    expect(outline[0]?.synopsis).toBe('Clara gets the mysterious key.')
    expect(outline[0]?.noteCount).toBe(1)
    expect(formatEighths(11)).toBe('1 3/8')

    const reordered = reorderScenesInFountain(sample, 2, 0)
    expect(reordered.startsWith('Title: Road Movie\nAuthor: Micah\n\nINT. BARN - DAY')).toBe(true)
    const afterOutline = extractSceneOutline(reordered, 'letter')
    expect(afterOutline.map((s) => s.heading)).toEqual([
      'INT. BARN - DAY',
      'INT. DINER - NIGHT',
      'EXT. HIGHWAY - DAWN',
    ])

    const updated = updateSceneSynopsisInFountain(sample, 1, 'Clara races the sunrise.')
    const updatedOutline = extractSceneOutline(updated, 'letter')
    expect(updatedOutline[1]?.synopsis).toBe('Clara races the sunrise.')
    expect(updated).toContain('EXT. HIGHWAY - DAWN\n= Clara races the sunrise.')
  })

  it('extracts and inserts inline [[notes]] and computes live script stats', () => {
    const notes = extractInlineNotes(sample)
    expect(notes).toHaveLength(2)
    expect(notes[0]?.text).toBe('Check prop continuity')
    expect(notes[0]?.sceneHeading).toBe('INT. DINER - NIGHT')
    expect(notes[1]?.text).toBe('Add haze note')
    expect(notes[1]?.sceneHeading).toBe('INT. BARN - DAY')

    const inserted = insertInlineNote('Rain falls.', 11, 11, 'Check audio')
    expect(inserted.text).toBe('Rain falls.[[Check audio]]')

    const stats = computeScriptStats(sample, 'letter')
    expect(stats.scenes).toBe(3)
    expect(stats.pages).toBeGreaterThanOrEqual(1)
    expect(stats.characters).toBe(1)
    expect(stats.words).toBeGreaterThan(10)
  })

  it('injects page break markers in multi-page preview blocks', () => {
    const longScript = Array.from(
      { length: 28 },
      (_, idx) => `INT. ROOM ${idx + 1} - DAY\n\nA character walks across the room and checks every shelf.\n`,
    ).join('\n')
    const blocks = buildPreviewBlocks(longScript, { paper: 'letter', includePageMarkers: true })
    expect(blocks.some((block) => block.kind === 'page_marker' && block.page === 2)).toBe(true)
  })

  it('cycles infinitely through all 13 revision colors with numbered passes', () => {
    expect(revisionColors).toHaveLength(13)
    let step = nextRevisionStep(undefined, undefined)
    expect(step).toEqual({ color: 'white', round: 1 })

    for (let i = 1; i < 13; i += 1) {
      step = nextRevisionStep(step.color, step.round)
    }
    expect(step).toEqual({ color: 'lavender', round: 1 })
    expect(revisionColorLabel(step.color, step.round)).toBe('Lavender')

    // Advancing past Lavender wraps to White 2, then Blue 2, and so on infinitely.
    step = nextRevisionStep(step.color, step.round)
    expect(step).toEqual({ color: 'white', round: 2 })
    expect(revisionColorLabel(step.color, step.round)).toBe('White 2')
    expect(formatRevisionHeader(step.color, '2026-12-12', step.round)).toBe('WHITE 2 REV. 2026-12-12')

    step = nextRevisionStep('lavender', 4)
    expect(step).toEqual({ color: 'white', round: 5 })
    expect(formatRevisionHeader('blue', undefined, 3)).toBe('BLUE 3 REV.')
  })

  it('classifies formatted page lines cleanly while skipping title page headers', () => {
    const formatted = buildFormattedLines(
      'Title: Test\nAuthor: Micah\n\nINT. BARN - DAY\n\nCLARA\n(softly)\nReady.\n\nCUT TO:',
      'letter',
    )
    expect(formatted.map((line) => line.kind)).toEqual([
      'scene-heading',
      'blank',
      'character',
      'parenthetical',
      'dialogue',
      'blank',
      'transition',
    ])
  })

  it('prevents jarring character jumps on single capital letters and partial heading prefixes', () => {
    expect(isStandaloneCharacterCue('A')).toBe(false)
    expect(isStandaloneCharacterCue('I')).toBe(false)
    expect(isStandaloneCharacterCue('T')).toBe(false)
    expect(isStandaloneCharacterCue('IN')).toBe(false)
    expect(isStandaloneCharacterCue('INT')).toBe(false)
    expect(isStandaloneCharacterCue('INT.')).toBe(false)
    expect(isStandaloneCharacterCue('EXT')).toBe(false)
    expect(isStandaloneCharacterCue('EXT.')).toBe(false)
    expect(isStandaloneCharacterCue('CLARA')).toBe(true)
    expect(isStandaloneCharacterCue('AL')).toBe(true)
    expect(isStandaloneCharacterCue('@McDonald')).toBe(true)

    const partialSentence = 'INT. BARN - DAY\n\nA'
    expect(classifyCursorLine(partialSentence, partialSentence.length).kind).toBe('action')
    expect(buildFormattedLines(partialSentence, 'letter').at(-1)?.kind).toBe('action')

    const partialHeading = 'INT. BARN - DAY\n\nINT.'
    expect(classifyCursorLine(partialHeading, partialHeading.length).kind).toBe('action')
    expect(buildFormattedLines(partialHeading, 'letter').at(-1)?.kind).toBe('action')
  })

  it('maintains sub-millisecond typing hot paths on a 200-scene feature screenplay', () => {
    const parts: string[] = ['Title: Feature Perf', 'Author: Test', '']
    for (let i = 1; i <= 200; i += 1) {
      parts.push(`INT. ROOM ${i} - DAY`)
      parts.push('')
      parts.push(`Clara checks the desk and opens drawer ${i} slowly.`)
      parts.push('')
      parts.push('CLARA')
      parts.push(`Line ${i} of dialogue spoken with steady pacing.`)
      parts.push('')
    }
    const feature = parts.join('\n')
    const project = createProject({ id: 'p-perf', title: 'Feature Perf' })
    const acCtx = buildAutocompleteContext(feature, project)

    // Warm up JIT before timing so parallel CI runners measure steady-state hot paths (< 1 ms/call).
    classifyCursorLine(feature, Math.floor(feature.length / 2))
    const classifyStart = performance.now()
    for (let i = 0; i < 100; i += 1) {
      const pos = Math.floor((feature.length * i) / 100)
      classifyCursorLine(feature, pos)
    }
    expect(performance.now() - classifyStart).toBeLessThan(100)

    const typingDraft = `${feature}\nCL`
    getAutocompleteSuggestions(typingDraft, typingDraft.length, project, acCtx)
    const acStart = performance.now()
    for (let i = 0; i < 100; i += 1) {
      const res = getAutocompleteSuggestions(typingDraft, typingDraft.length, project, acCtx)
      expect(res?.items[0]?.label).toBe('CLARA')
    }
    expect(performance.now() - acStart).toBeLessThan(100)

    buildFormattedLines(feature, 'letter')
    const buildStart = performance.now()
    const lines = buildFormattedLines(feature, 'letter')
    expect(lines.length).toBeGreaterThan(1000)
    expect(performance.now() - buildStart).toBeLessThan(120)
  })
})
