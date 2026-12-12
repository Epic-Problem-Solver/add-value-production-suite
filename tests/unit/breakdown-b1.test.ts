import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { openArchiveBytes } from '../../src/files/open'
import { parseFountain } from '../../src/import/fountain'
import {
  apply,
  commit,
  createHistory,
  createProject,
  undo,
  type Project,
} from '../../src/model'
import {
  castElementsForContinuity,
  compareStoryDays,
  effectivePrepStatus,
  findContinuityEntry,
  storyDaysForContinuity,
} from '../../src/model/continuity'
import { findOccurrence, sceneBody } from '../../src/model/tag'
import { buildTagAllCommand, findUntaggedOccurrences } from '../../src/model/tag-all'
import {
  buildContinuitySheetLines,
  buildPullListLines,
  continuitySheetPdf,
  departmentPullListPdf,
} from '../../src/pdf/prep-checklist'

const here = dirname(fileURLToPath(import.meta.url))
const fontBytes = new Uint8Array(readFileSync(join(here, '../../src/pdf/script-latin-400.ttf')))
const format1Fixture = new Uint8Array(readFileSync(join(here, '../fixtures/format-1.avps')))

function scriptedProject(fountain: string): Project {
  const base = createProject({ title: 'Harvest Moon', id: 'p-b1', timeZone: 'UTC', scheduleId: 'sch-1' })
  let idCounter = 0
  const parsed = parseFountain(fountain, () => `sc-${++idCounter}`)
  return apply(base, {
    type: 'set-script',
    script: parsed.script,
    scenes: parsed.scenes,
  })
}

describe('Stage B1.1 — Tag-All occurrences', () => {
  const fountain = [
    'INT. BARN - DAY',
    '',
    'MAYA grabs the red umbrella and checks the umbrella stand.',
    'She opens the Red Umbrella outside.',
    '',
    'EXT. ROAD - DAY',
    '',
    'Rain hammers the red umbrella. A passerby carries umbrellas.',
    '',
    'INT. SHED - NIGHT',
    '',
    'The red umbrella leans against the door.',
  ].join('\n')

  it('finds untagged matches across non-omitted scenes with exact quotes and occurrences', () => {
    let project = scriptedProject(fountain)
    project = apply(project, {
      type: 'add-element',
      element: {
        id: 'el-umb',
        name: 'red umbrella',
        categoryIds: ['builtin-props'],
        notes: '',
        source: 'manual',
        status: 'accepted',
      },
    })
    // Tag the first match in Scene 1 and omit Scene 3.
    const sc1 = project.scenes[0]!
    const sc3 = project.scenes[2]!
    project = apply(project, {
      type: 'tag',
      sceneId: sc1.id,
      elementId: 'el-umb',
      quote: 'red umbrella',
      occurrence: 1,
    })
    project = apply(project, { type: 'omit-scene', sceneId: sc3.id, omitted: true })

    const matches = findUntaggedOccurrences(project, 'el-umb')
    // Scene 1: 'Red Umbrella' (case-insensitive match); Scene 2: 'red umbrella'; Scene 3 omitted.
    expect(matches).toHaveLength(2)
    expect(matches[0]).toMatchObject({
      sceneId: sc1.id,
      quote: 'Red Umbrella',
      occurrence: 1,
    })
    expect(matches[1]).toMatchObject({
      sceneId: project.scenes[1]!.id,
      quote: 'red umbrella',
      occurrence: 1,
    })

    // Verify each returned match resolves cleanly via findOccurrence.
    for (const match of matches) {
      const scene = project.scenes.find((item) => item.id === match.sceneId)!
      const body = sceneBody(project.script!.fountain, scene)
      expect(findOccurrence(body, match.quote, match.occurrence)).toBe(match.start)
    }

    // Apply in a single batch command and verify single-step Ctrl+Z undo.
    const cmd = buildTagAllCommand('el-umb', matches)
    expect(cmd).not.toBeNull()
    expect(cmd?.type).toBe('batch')

    const history = commit(createHistory(project), cmd!)
    expect(history.present.scenes[0]?.highlights).toHaveLength(2)
    expect(history.present.scenes[1]?.highlights).toHaveLength(1)
    expect(history.present.scenes[1]?.elementIds).toContain('el-umb')
    expect(findUntaggedOccurrences(history.present, 'el-umb')).toEqual([])

    const undone = undo(history)
    expect(undone.present).toEqual(project)
  })

  it('respects wholeWord toggle and custom phrase', () => {
    let project = scriptedProject(fountain)
    project = apply(project, {
      type: 'add-element',
      element: {
        id: 'el-umb',
        name: 'umbrella',
        categoryIds: ['builtin-props'],
        notes: '',
        source: 'manual',
        status: 'accepted',
      },
    })

    const wholeWordMatches = findUntaggedOccurrences(project, 'el-umb', {
      phrase: 'umbrella',
      wholeWord: true,
    })
    const substringMatches = findUntaggedOccurrences(project, 'el-umb', {
      phrase: 'umbrella',
      wholeWord: false,
    })

    // Substring mode also matches 'umbrellas' in Scene 2.
    expect(substringMatches.length).toBe(wholeWordMatches.length + 1)
    expect(
      wholeWordMatches.every((match) => !match.lineText.includes('umbrellas') || match.quote === 'umbrella'),
    ).toBe(true)
  })
})

describe('Stage B1.2 & B1.3 — Continuity helpers and PDF exports', () => {
  function populatedProject(): Project {
    let project = scriptedProject(
      [
        'INT. BARN - DAY',
        '',
        'MAYA',
        'Ready?',
        '',
        'EXT. ROAD - NIGHT',
        '',
        'JON',
        'Let us go.',
        '',
        'INT. HOUSE - DAY',
        '',
        'MAYA',
        'Home.',
      ].join('\n'),
    )
    project = apply(project, { type: 'renumber-cast' })
    project = apply(project, {
      type: 'update-scene',
      sceneId: project.scenes[0]!.id,
      patch: { storyDay: '1', elementIds: [project.elements[0]!.id] },
    })
    project = apply(project, {
      type: 'update-scene',
      sceneId: project.scenes[1]!.id,
      patch: { storyDay: '10', elementIds: [project.elements[1]!.id] },
    })
    project = apply(project, {
      type: 'update-scene',
      sceneId: project.scenes[2]!.id,
      patch: { storyDay: '2', elementIds: [project.elements[0]!.id] },
    })
    project = apply(project, {
      type: 'add-element',
      element: {
        id: 'prop-1',
        name: 'Brass lantern',
        categoryIds: ['builtin-props'],
        notes: 'Needs warm LED bulb',
        prepStatus: 'ready',
        vendor: 'Valley Prop House',
        source: 'manual',
        status: 'accepted',
      },
    })
    project = apply(project, {
      type: 'add-element',
      element: {
        id: 'ward-1',
        name: 'Barn coat',
        categoryIds: ['builtin-wardrobe'],
        notes: 'Two doubles needed',
        prepStatus: 'rented',
        vendor: 'Western Costume',
        source: 'manual',
        status: 'accepted',
      },
    })
    project = apply(project, {
      type: 'update-scene',
      sceneId: project.scenes[0]!.id,
      patch: { elementIds: [project.elements[0]!.id, 'prop-1', 'ward-1'] },
    })
    project = apply(project, {
      type: 'add-continuity',
      entry: {
        id: 'cont-1',
        elementId: project.elements[0]!.id,
        storyDay: '1',
        lookLabel: 'Look 1 — Barn Coat',
        wardrobe: 'Canvas jacket, denim jeans',
        hairMakeup: 'Natural, loose braid',
        notes: 'Light hay dust on shoulder',
        photos: ['photo-hash-1'],
      },
    })
    return project
  }

  it('sorts story days naturally and builds Cast x Story Day continuity data', () => {
    expect(compareStoryDays('2', '10')).toBeLessThan(0)
    expect(compareStoryDays('Day 2', 'Day 10')).toBeLessThan(0)

    const project = populatedProject()
    const cast = castElementsForContinuity(project)
    expect(cast.map((item) => item.name)).toEqual(['MAYA', 'JON'])

    const days = storyDaysForContinuity(project, ['Flashback'])
    expect(days.map((col) => col.storyDay)).toEqual(['1', '2', '10', 'Flashback'])
    expect(days[0]?.headerText).toBe('Day 1 (Sc 1)')
    expect(days[1]?.headerText).toBe('Day 2 (Sc 3)')
    expect(days[2]?.headerText).toBe('Day 10 (Sc 2)')
    expect(days[3]?.headerText).toBe('Flashback')

    const entry = findContinuityEntry(project, cast[0]!.id, '1')
    expect(entry?.lookLabel).toBe('Look 1 — Barn Coat')
    expect(effectivePrepStatus(cast[0]!)).toBe('needed')
  })

  it('generates printable Department Pull List and Continuity Sheet PDFs', async () => {
    const project = populatedProject()
    const pullLines = buildPullListLines(project)
    expect(pullLines.join('\n')).toContain('[x]')
    expect(pullLines.join('\n')).toContain('Brass lantern')
    expect(pullLines.join('\n')).toContain('Valley Prop House')
    expect(pullLines.join('\n')).toContain('Barn coat')
    expect(pullLines.join('\n')).toContain('Western Costume')

    const filteredLines = buildPullListLines(project, {
      categoryId: 'builtin-props',
      status: 'ready',
    })
    expect(filteredLines.join('\n')).toContain('Brass lantern')
    expect(filteredLines.join('\n')).not.toContain('Barn coat')

    const pullPdfBytes = await departmentPullListPdf(project, fontBytes)
    expect(new TextDecoder().decode(pullPdfBytes.subarray(0, 5))).toBe('%PDF-')
    expect(pullPdfBytes.byteLength).toBeGreaterThan(500)

    const continuityLines = buildContinuitySheetLines(project)
    expect(continuityLines.join('\n')).toContain('MAYA')
    expect(continuityLines.join('\n')).toContain('Look 1 — Barn Coat')
    expect(continuityLines.join('\n')).toContain('Canvas jacket, denim jeans')
    expect(continuityLines.join('\n')).toContain('Reference photos: 1')

    const continuityPdfBytes = await continuitySheetPdf(project, fontBytes)
    expect(new TextDecoder().decode(continuityPdfBytes.subarray(0, 5))).toBe('%PDF-')
    expect(continuityPdfBytes.byteLength).toBeGreaterThan(500)
  })

  it('keeps format-1.avps fixture backwards-compatible', () => {
    const opened = openArchiveBytes(format1Fixture)
    expect(opened.kind).toBe('opened')
    if (opened.kind !== 'opened') return
    expect(opened.migrated).toBe(false)
    expect(opened.project.formatVersion).toBe(1)
    expect(opened.project.continuity).toBeUndefined()
  })
})
