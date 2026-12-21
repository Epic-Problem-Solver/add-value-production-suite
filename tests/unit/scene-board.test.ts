import { describe, expect, it } from 'vitest'
import { apply, createProject, validate } from '../../src/model'
import { reviseScript } from '../../src/model/tag'
import { reorderScenesInFountain, updateSceneSynopsisInFountain } from '../../src/script/outline'
import {
  BOARD_TEMPLATES,
  PARKING_LOT_SECTION_ID,
  addBoardSection,
  applyBoardTemplate,
  extractBoardModel,
  extractSceneSourceText,
  insertSceneInSection,
  moveSceneOnBoard,
  normalizeSceneHeading,
  removeBoardSection,
  renameBoardSection,
} from '../../src/script/scene-board'

const baseFountain = [
  'Title: Northern Lights',
  '',
  '# Act I — Setup',
  '',
  'INT. OBSERVATORY - NIGHT',
  '= Mara spots the anomaly on the sky chart.',
  '',
  'MARA',
  'Look at the northern horizon.',
  '',
  '# Act II — Confrontation',
  '',
  'EXT. FROZEN LAKE - NIGHT',
  '= Mara and Jonas cross the ice.',
  '',
  'JONAS',
  'Stay close.',
  '',
  'INT. CABIN - DAWN',
  '= They decode the radio signal.',
  '',
  'MARA',
  'It is repeating every four minutes.',
  '',
  '# Parking Lot',
  '',
  'EXT. HARBOR - DAY',
  '= Cut flashback sequence.',
  '',
  'A gull circles overhead.',
  '',
].join('\n')

function projectWithScript(fountain: string) {
  let project = createProject({ id: 'p-sb', title: 'Northern Lights' })
  const starter = reviseScript(
    {
      ...project,
      script: {
        source: 'fountain',
        fountain: '',
        titlePage: {},
        locked: false,
        importReport: { sceneCount: 0, pageCount: 0, issues: [] },
      },
    },
    fountain,
  )
  project = apply(project, {
    type: 'set-script',
    script: starter.script,
    scenes: starter.scenes,
  })
  return project
}

describe('Scene Board Fountain engine & pacing', () => {
  it('parses Act/Sequence sections, Parking Lot, characters, locations, and live pacing', () => {
    const project = projectWithScript(baseFountain)
    const board = extractBoardModel(project, baseFountain)

    expect(board.hasSections).toBe(true)
    expect(board.columns.map((c) => c.title)).toEqual([
      'Act I — Setup',
      'Act II — Confrontation',
    ])
    expect(board.columns[0]?.sceneCount).toBe(1)
    expect(board.columns[1]?.sceneCount).toBe(2)
    expect(board.parkingColumn.sceneCount).toBe(1)
    expect(board.parkingColumn.cards[0]?.outline.heading).toBe('EXT. HARBOR - DAY')

    // Parking Lot scenes are excluded from the 100% active pacing summary.
    expect(board.pacing.totalActiveScenes).toBe(3)
    expect(board.pacing.parkingScenes).toBe(1)
    const totalPercent = board.pacing.segments.reduce((sum, s) => sum + s.percent, 0)
    expect(totalPercent).toBeGreaterThanOrEqual(99)
    expect(totalPercent).toBeLessThanOrEqual(101)

    expect(board.allCharacters).toEqual(['MARA', 'JONAS'])
    expect(board.allLocations).toEqual(['CABIN', 'FROZEN LAKE', 'HARBOR', 'OBSERVATORY'])
  })

  it('moves scenes across columns and into Parking Lot without dragging # section headers', () => {
    const project = projectWithScript(baseFountain)
    const before = extractBoardModel(project, baseFountain)
    const act1Id = before.columns[0]!.id
    const act2Id = before.columns[1]!.id

    // Move Scene 3 (INT. CABIN - DAWN, index 2) from Act II into Act I at position 0.
    const movedToAct1 = moveSceneOnBoard(baseFountain, 2, act1Id, 0)
    const afterAct1 = extractBoardModel(projectWithScript(movedToAct1), movedToAct1)
    expect(afterAct1.columns[0]?.cards.map((c) => c.outline.heading)).toEqual([
      'INT. CABIN - DAWN',
      'INT. OBSERVATORY - NIGHT',
    ])
    expect(afterAct1.columns[1]?.cards.map((c) => c.outline.heading)).toEqual([
      'EXT. FROZEN LAKE - NIGHT',
    ])
    expect(afterAct1.parkingColumn.cards.map((c) => c.outline.heading)).toEqual([
      'EXT. HARBOR - DAY',
    ])

    // Move Scene 1 into Parking Lot.
    const movedToPark = moveSceneOnBoard(movedToAct1, 0, PARKING_LOT_SECTION_ID)
    const afterPark = extractBoardModel(projectWithScript(movedToPark), movedToPark)
    expect(afterPark.columns[0]?.sceneCount).toBe(1)
    expect(afterPark.columns[1]?.id).toBe(act2Id)
    expect(afterPark.parkingColumn.sceneCount).toBe(2)
  })

  it('preserves # section headers during flat reorderScenesInFountain and synopsis edits', () => {
    const reordered = reorderScenesInFountain(baseFountain, 1, 0)
    expect(reordered).toContain('# Act I — Setup')
    expect(reordered).toContain('# Act II — Confrontation')
    const board = extractBoardModel(projectWithScript(reordered), reordered)
    expect(board.columns[0]?.cards[0]?.outline.heading).toBe('EXT. FROZEN LAKE - NIGHT')
    expect(board.columns[1]?.cards[0]?.outline.heading).toBe('INT. OBSERVATORY - NIGHT')

    const updatedSyn = updateSceneSynopsisInFountain(baseFountain, 0, 'Revised opening beat.')
    expect(updatedSyn).toContain('= Revised opening beat.')
    expect(updatedSyn).toContain('# Act II — Confrontation')
  })

  it('inserts new scenes directly into target columns and normalizes headings', () => {
    expect(normalizeSceneHeading('Rooftop Garden')).toBe('INT. ROOFTOP GARDEN - DAY')
    expect(normalizeSceneHeading('ext. alley - night')).toBe('EXT. ALLEY - NIGHT')

    const project = projectWithScript(baseFountain)
    const board = extractBoardModel(project, baseFountain)
    const act1Id = board.columns[0]!.id

    const withNewScene = insertSceneInSection(baseFountain, act1Id, {
      heading: 'EXT. RADIO TOWER - DUSK',
      synopsis: 'Static breaks into a clear voice.',
    })
    const nextBoard = extractBoardModel(projectWithScript(withNewScene), withNewScene)
    expect(nextBoard.columns[0]?.cards.map((c) => c.outline.heading)).toEqual([
      'INT. OBSERVATORY - NIGHT',
      'EXT. RADIO TOWER - DUSK',
    ])
    expect(nextBoard.columns[0]?.cards[1]?.outline.synopsis).toBe(
      'Static breaks into a clear voice.',
    )
  })

  it('applies structural templates non-destructively and supports add/rename/remove sections', () => {
    const plain = 'Title: Draft\n\nINT. ROOM - DAY\n\nOpening beat.\n'
    const with3Act = applyBoardTemplate(plain, '3-act')
    const b1 = extractBoardModel(projectWithScript(with3Act), with3Act)
    expect(b1.columns.map((c) => c.title)).toEqual([
      'Act I — Setup',
      'Act II — Confrontation',
      'Act III — Resolution',
    ])
    expect(b1.detectedTemplateId).toBe('3-act')
    expect(b1.columns[0]?.cards[0]?.outline.heading).toBe('INT. ROOM - DAY')

    // All built-in templates exist
    expect(BOARD_TEMPLATES.map((t) => t.id)).toEqual([
      '3-act',
      '5-act-tv',
      '8-sequence',
      'save-the-cat',
      'custom',
    ])

    const added = addBoardSection(with3Act, 'Epilogue', 2)
    const b2 = extractBoardModel(projectWithScript(added), added)
    expect(b2.columns[3]?.title).toBe('Epilogue')
    expect(b2.columns[3]?.depth).toBe(2)

    const renamed = renameBoardSection(added, b2.columns[3]!.id, 'Tag Scene')
    const b3 = extractBoardModel(projectWithScript(renamed), renamed)
    expect(b3.columns[3]?.title).toBe('Tag Scene')

    const removed = removeBoardSection(renamed, b3.columns[3]!.id)
    const b4 = extractBoardModel(projectWithScript(removed), removed)
    expect(b4.columns.length).toBe(3)
  })

  it('extracts single-scene Fountain source excluding subsequent section headers', () => {
    const src = extractSceneSourceText(baseFountain, 0)
    expect(src).toContain('INT. OBSERVATORY - NIGHT')
    expect(src).toContain('Look at the northern horizon.')
    expect(src).not.toContain('# Act II')
    expect(src).not.toContain('EXT. FROZEN LAKE')
  })
})

describe('StoryTag model commands, schema validation, and reviseScript preservation', () => {
  it('supports upsert/remove story tags and preserves scene.storyTagIds across script revisions', () => {
    let project = projectWithScript(baseFountain)
    const sceneId = project.scenes[0]!.id

    project = apply(project, {
      type: 'upsert-story-tag',
      tag: { id: 'tag-a', name: 'A-Story Mystery', color: 'cobalt' },
    })
    project = apply(project, {
      type: 'upsert-story-tag',
      tag: { id: 'tag-b', name: 'Mara Arc', color: 'amber' },
    })
    project = apply(project, {
      type: 'update-scene',
      sceneId,
      patch: { storyTagIds: ['tag-a', 'tag-b'] },
    })

    // Validated against formatVersion: 1 strict schema
    expect(() => validate(project)).not.toThrow()
    expect(project.formatVersion).toBe(1)
    expect(project.scenes[0]?.storyTagIds).toEqual(['tag-a', 'tag-b'])

    // Editing synopsis via reviseScript keeps storyTagIds intact
    const nextFountain = updateSceneSynopsisInFountain(baseFountain, 0, 'Updated clue beat.')
    const revised = reviseScript(project, nextFountain)
    project = apply(project, {
      type: 'set-script',
      script: revised.script,
      scenes: revised.scenes,
    })
    expect(project.scenes[0]?.storyTagIds).toEqual(['tag-a', 'tag-b'])

    // Updating and removing a story tag cleans up scene references
    project = apply(project, {
      type: 'upsert-story-tag',
      tag: { id: 'tag-a', name: 'Signal Mystery', color: 'violet' },
    })
    expect(project.storyTags?.find((t) => t.id === 'tag-a')?.color).toBe('violet')

    project = apply(project, { type: 'remove-story-tag', tagId: 'tag-a' })
    expect(project.storyTags?.length).toBe(1)
    expect(project.scenes[0]?.storyTagIds).toEqual(['tag-b'])
    expect(() => validate(project)).not.toThrow()
  })
})
