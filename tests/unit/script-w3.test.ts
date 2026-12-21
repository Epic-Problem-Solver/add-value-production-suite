import { describe, expect, it } from 'vitest'
import { apply, createProject, newId } from '../../src/model'
import { reviseScript } from '../../src/model/tag'
import { layoutLines, paginateLayoutLines } from '../../src/paginate/liner'
import { profileForPaper } from '../../src/paginate/profiles'
import { scriptSpec } from '../../src/pdf/script'
import { charOffsetForLine, diffScriptByScene, mergeScenesFromDrafts } from '../../src/script/diff'
import { buildFormattedLines } from '../../src/script/formatted-lines'
import { classifyCursorLine, convertLineElement, handleSmartEnter } from '../../src/script/smart-typing'

describe('Stage W3 — Smart Pagination, Story Tags & Scene Merge', () => {
  it('inserts (MORE) / CHARACTER (CONT\'D) and CONTINUED: across page breaks when enabled', () => {
    const longDialogue = Array.from(
      { length: 20 },
      (_, i) => `This is a long monologue sentence number ${i + 1} that keeps running across lines.`,
    ).join(' ')
    const fountain = [
      'INT. LAB - DAY',
      '',
      'MAYA',
      longDialogue,
      '',
      'Maya catches her breath.',
    ].join('\n')

    const profile = profileForPaper('letter')
    const raw = layoutLines(fountain, profile)
    const defaultPages = paginateLayoutLines(raw, 12)
    expect(defaultPages.flat().some((line) => line.text === '(MORE)')).toBe(false)

    const smartPages = paginateLayoutLines(raw, 12, {
      moresAndContinueds: true,
      sceneContinueds: true,
    })
    expect(smartPages.length).toBeGreaterThan(1)
    expect(smartPages[0]!.some((line) => line.text === '(MORE)' && line.synthetic)).toBe(true)
    expect(smartPages[0]!.some((line) => line.text === '(CONTINUED)' && line.synthetic)).toBe(true)
    expect(smartPages[1]!.some((line) => line.text === 'CONTINUED:' && line.synthetic)).toBe(true)
    expect(smartPages[1]!.some((line) => line.text === "MAYA (CONT'D)" && line.synthetic)).toBe(true)

    const spec = scriptSpec({
      fountain,
      paper: 'letter',
      title: 'Monologue',
      fontBytes: new Uint8Array([0]),
      moresAndContinueds: true,
      sceneContinueds: true,
    })
    expect(spec.pages.length).toBeGreaterThan(0)
  })

  it('prevents orphaned scene headings and character cues at the bottom of a page', () => {
    const fountain = [
      'INT. ROOM ONE - DAY',
      '',
      'Line one of action.',
      'Line two of action.',
      'Line three of action.',
      'Line four of action.',
      '',
      'INT. ROOM TWO - NIGHT',
      '',
      'ALEX',
      'We made it.',
    ].join('\n')

    const profile = profileForPaper('letter')
    const raw = layoutLines(fountain, profile)
    const pages = paginateLayoutLines(raw, 7, { moresAndContinueds: true })
    const lastOfPage1 = pages[0]![pages[0]!.length - 1]
    expect(lastOfPage1?.kind).not.toBe('scene_heading')
    expect(lastOfPage1?.kind).not.toBe('character')
  })

  it('annotates formatted lines with live pagination decorations', () => {
    const blocks = Array.from({ length: 65 }, (_, i) => `Line ${i + 1} of dialogue speaking continuously.`)
    const fountain = ['INT. STAGE - NIGHT', '', 'MAYA', ...blocks].join('\n')
    const formatted = buildFormattedLines(fountain, 'letter', {
      moresAndContinueds: true,
      sceneContinueds: true,
    })
    const breakLine = formatted.find((line) => line.pageBreakBefore !== undefined)
    expect(breakLine?.pageBreakBefore?.pageNumber).toBe(2)
    expect(breakLine?.pageBreakBefore?.moreBefore).toBe(true)
    expect(breakLine?.pageBreakBefore?.characterContinuedAfter).toBe("MAYA (CONT'D)")
    expect(breakLine?.pageBreakBefore?.sceneContinuedBefore).toBe(true)
    expect(breakLine?.pageBreakBefore?.sceneContinuedAfter).toBe(true)
  })

  it('upserts, attaches, preserves across script edits, and cascades removal of story tags', () => {
    let project = createProject({ title: 'Story Tag Test' })
    const starter = 'INT. CAFE - DAY\n\nMaya sips coffee.\n\nEXT. STREET - NIGHT\n\nRain falls.\n'
    const first = reviseScript(
      {
        ...project,
        script: {
          source: 'fountain',
          fountain: starter,
          titlePage: {},
          locked: false,
          importReport: { sceneCount: 0, pageCount: 0, issues: [] },
        },
      },
      starter,
    )
    project = apply(project, { type: 'set-script', script: first.script, scenes: first.scenes })
    const tagId = newId()
    project = apply(project, {
      type: 'upsert-story-tag',
      tag: { id: tagId, name: 'A-Plot', color: 'cobalt' },
    })
    const sceneId = project.scenes[0]!.id
    project = apply(project, {
      type: 'update-scene',
      sceneId,
      patch: { storyTagIds: [tagId] },
    })
    expect(project.scenes[0]!.storyTagIds).toEqual([tagId])

    // Editing the script preserves storyTagIds on matched scenes
    const edited = reviseScript(project, `${starter}\nMaya smiles.\n`)
    project = apply(project, { type: 'set-script', script: edited.script, scenes: edited.scenes })
    expect(project.scenes[0]!.storyTagIds).toEqual([tagId])

    // Removing the story tag cleans up scene references
    project = apply(project, { type: 'remove-story-tag', tagId })
    expect(project.storyTags).toEqual([])
    expect(project.scenes[0]!.storyTagIds).toBeUndefined()
  })

  it('diffs scripts by scene and cherry-picks scenes into a merged draft', () => {
    const snap = [
      'Title: Merge Test',
      '',
      'INT. OFFICE - DAY',
      '',
      'Old opening action.',
      '',
      'EXT. ROOF - NIGHT',
      '',
      'Original rooftop ending.',
    ].join('\n')

    const current = [
      'Title: Merge Test',
      '',
      'INT. OFFICE - DAY',
      '',
      'New sharper opening.',
      '',
      'EXT. ROOF - NIGHT',
      '',
      'Draft rooftop ending.',
    ].join('\n')

    const comparison = diffScriptByScene(snap, current)
    expect(comparison.items).toHaveLength(2)
    expect(comparison.items[0]!.status).toBe('modified')
    expect(comparison.items[1]!.status).toBe('modified')

    const merged = mergeScenesFromDrafts(comparison, { 0: 'current', 1: 'snapshot' })
    expect(merged).toContain('New sharper opening.')
    expect(merged).toContain('Original rooftop ending.')
    expect(merged).not.toContain('Old opening action.')
    expect(merged).not.toContain('Draft rooftop ending.')
    expect(charOffsetForLine(merged, 1)).toBe(0)
    expect(charOffsetForLine(merged, 3)).toBe(merged.indexOf('INT. OFFICE - DAY'))
  })

  it('keeps Character cues valid when converting after non-blank lines or pressing Enter with trailing spaces', () => {
    // Converting a line immediately below Action to Character inserts the blank line Fountain requires.
    const afterAction = 'INT. CAFE - DAY\n\nMaya enters.\n'
    const convertedBlank = convertLineElement(afterAction, afterAction.length, 'character')
    expect(convertedBlank.text).toBe('INT. CAFE - DAY\n\nMaya enters.\n\n')
    expect(convertedBlank.cursor).toBe(convertedBlank.text.length)

    const withName = `${convertedBlank.text}MAYA `
    const afterEnter = handleSmartEnter(withName, withName.length, withName.length)
    expect(afterEnter).not.toBeNull()
    expect(classifyCursorLine(afterEnter!.text, afterEnter!.text.indexOf('MAYA')).kind).toBe('character')
    expect(classifyCursorLine(afterEnter!.text, afterEnter!.cursor).inDialogue).toBe(true)
  })
})
