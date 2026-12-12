import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { mergeScriptRevision, previewScriptRevisionMerge } from '../../src/import/merge-script'
import { importScriptBytes } from '../../src/import/script'
import { apply, commit, createHistory, createProject, undo, validate, type Project } from '../../src/model'
import { letterProfile } from '../../src/paginate/profiles'
import { scriptPdf, scriptSpec } from '../../src/pdf/script'
import { shootDays } from '../../src/schedule/days'
import { buildPreviewBlocks } from '../../src/script/preview'
import {
  compareRevisionDraft,
  formatRevisionHeader,
  hasChangedLineInRange,
  resolveProjectRevision,
} from '../../src/script/revisions'

const fontBytes = new Uint8Array(readFileSync('src/pdf/script-latin-400.ttf'))

function seqIds(prefix = 'id') {
  let n = 0
  return () => {
    n += 1
    return `${prefix}-${n}`
  }
}

async function importFountain(name: string, text: string) {
  const imported = await importScriptBytes(name, new TextEncoder().encode(text), seqIds('imp'))
  if (!imported.ok) throw new Error(imported.message)
  return imported
}

async function projectWithScript(fountain: string): Promise<Project> {
  const imported = await importFountain('draft.fountain', fountain)
  const base = createProject({ title: 'Harvest Moon', id: 'p-w2', timeZone: 'UTC', scheduleId: 'sch-1' })
  return apply(
    base,
    { type: 'set-script', script: imported.script, scenes: imported.scenes },
    seqIds('init'),
  )
}

describe('Stage W2.1 — revision comparison, preview line tracking, and script PDF change bars', () => {
  it('detects modified, added, and purely deleted lines and maps them to pagination pages', () => {
    const page1Actions = Array.from({ length: 50 }, (_, idx) => `Action line ${idx + 1}.`).join('\n')
    const baseDraft = [
      'Title: Barn Story',
      '',
      'INT. BARN - DAY',
      '',
      page1Actions,
      '',
      'EXT. ROAD - NIGHT',
      '',
      'A truck slows down.',
      '',
      'MAE',
      'We stay here.',
      '',
    ].join('\n')

    const revisedDraft = baseDraft.replace('We stay here.', 'We leave at sunrise.')
    const comparison = compareRevisionDraft(baseDraft, revisedDraft, letterProfile)

    expect(comparison.totalPages).toBe(2)
    expect(comparison.changedPages).toEqual([2])
    expect(comparison.changedPageSet.has(1)).toBe(false)
    expect(comparison.changedPageSet.has(2)).toBe(true)
    expect(comparison.addedLines).toBe(1)
    expect(comparison.removedLines).toBe(1)

    // Pure deletion still anchors a changed line and flags the affected page.
    const deletedLineDraft = baseDraft.replace('A truck slows down.\n\n', '')
    const deleteComparison = compareRevisionDraft(baseDraft, deletedLineDraft, letterProfile)
    expect(deleteComparison.changedLines.size).toBeGreaterThan(0)
    expect(deleteComparison.changedPages).toEqual([2])
  })

  it('tracks accurate source line ranges on preview blocks across title page headers', () => {
    const baseDraft = [
      'Title: Preview Line Test',
      'Author: Micah',
      '',
      'INT. KITCHEN - DAY',
      '',
      'Kettle boils.',
      '',
      'MAE',
      '(softly)',
      'Time to go.',
    ].join('\n')
    const revisedDraft = baseDraft.replace('Time to go.', 'Stay a moment.')
    const comparison = compareRevisionDraft(baseDraft, revisedDraft, letterProfile)
    const blocks = buildPreviewBlocks(revisedDraft)

    const heading = blocks.find((block) => block.kind === 'scene_heading')
    const action = blocks.find((block) => block.kind === 'action')
    const dialogue = blocks.find((block) => block.kind === 'dialogue')

    expect(heading && hasChangedLineInRange(comparison.changedLines, heading.lineStart, heading.lineEnd)).toBe(false)
    expect(action && hasChangedLineInRange(comparison.changedLines, action.lineStart, action.lineEnd)).toBe(false)
    expect(dialogue && dialogue.kind === 'dialogue').toBe(true)
    if (dialogue && dialogue.kind === 'dialogue') {
      expect(hasChangedLineInRange(comparison.changedLines, dialogue.block.characterLine)).toBe(false)
      expect(hasChangedLineInRange(comparison.changedLines, dialogue.block.items[0]?.line)).toBe(false)
      expect(hasChangedLineInRange(comparison.changedLines, dialogue.block.items[1]?.line)).toBe(true)
    }
  })

  it('formats revision headers and resolves active project revision state', async () => {
    expect(formatRevisionHeader('blue', '2026-12-11')).toBe('BLUE REV. 2026-12-11')
    expect(formatRevisionHeader('goldenrod')).toBe('GOLDENROD REV.')
    expect(formatRevisionHeader(undefined, '2026-12-11')).toBe('REV. 2026-12-11')
    expect(formatRevisionHeader()).toBeUndefined()

    const draft1 = 'INT. BARN - DAY\n\nMae enters.\n'
    const draft2 = 'INT. BARN - DAY\n\nMae rushes in.\n'
    let project = await projectWithScript(draft1)
    project = apply(project, {
      type: 'add-snapshot',
      snapshot: {
        id: 'snap-white',
        fountain: draft1,
        sceneIds: project.scenes.map((scene) => scene.id),
        label: 'White Draft',
        revisionColor: 'white',
      },
    })
    project = apply(project, {
      type: 'set-script-revision',
      revisionColor: 'blue',
      revisionDate: '2026-12-11',
      revisionBaseSnapshotId: 'snap-white',
    })

    const resolved = resolveProjectRevision(project, draft2)
    expect(resolved.color).toBe('blue')
    expect(resolved.header).toBe('BLUE REV. 2026-12-11')
    expect(resolved.baselineSnapshot?.id).toBe('snap-white')
    expect(resolved.comparison?.changedPages).toEqual([1])
  })

  it('renders right-margin * change bars, revision header, and revised-pages-only PDF keeping real page numbers', async () => {
    const page1 = Array.from({ length: 53 }, (_, idx) => `Page one line ${idx + 1}.`).join('\n')
    const page2 = Array.from({ length: 53 }, (_, idx) => `Page two line ${idx + 1}.`).join('\n')
    const baseDraft = [
      'INT. BARN - DAY',
      '',
      page1,
      '',
      'EXT. FIELD - DAY',
      '',
      page2,
      '',
      'EXT. ROAD - NIGHT',
      '',
      'Final line on page three.',
      '',
    ].join('\n')
    const revisedDraft = baseDraft.replace('Page two line 10.', 'Page two line 10 REVISED.')
    const comparison = compareRevisionDraft(baseDraft, revisedDraft, letterProfile)
    expect(comparison.totalPages).toBe(3)
    expect(comparison.changedPages).toEqual([2])

    // Default spec (no revision options) has zero '*' runs and zero header runs.
    const plain = scriptSpec({
      fountain: revisedDraft,
      paper: 'letter',
      title: 'Barn',
      sceneNumbers: ['1', '2', '3'],
      fontBytes,
    })
    expect(plain.pages).toHaveLength(3)
    expect(plain.pages.some((page) => page.runs.some((run) => run.text === '*'))).toBe(false)

    // Full PDF with change bars + revision header.
    const marked = scriptSpec({
      fountain: revisedDraft,
      paper: 'letter',
      title: 'Barn',
      sceneNumbers: ['1', '2', '3'],
      fontBytes,
      changedLines: comparison.changedLines,
      revisionHeader: 'BLUE REV. 2026-12-11',
    })
    expect(marked.pages).toHaveLength(3)
    expect(marked.pages[0]?.runs.some((run) => run.text === 'BLUE REV. 2026-12-11')).toBe(true)
    expect(marked.pages[0]?.runs.some((run) => run.text === '*')).toBe(false)
    expect(marked.pages[1]?.runs.some((run) => run.text === '*' && run.x > 540)).toBe(true)
    expect(marked.pages[2]?.runs.some((run) => run.text === '*')).toBe(false)

    // Revised-pages-only PDF exports ONLY page 2 and preserves real page number "2".
    const revisedOnly = scriptSpec({
      fountain: revisedDraft,
      paper: 'letter',
      title: 'Barn',
      sceneNumbers: ['1', '2', '3'],
      fontBytes,
      changedLines: comparison.changedLines,
      revisedPagesOnly: true,
      revisionHeader: 'BLUE REV. 2026-12-11',
    })
    expect(revisedOnly.pages).toHaveLength(1)
    expect(revisedOnly.pages[0]?.runs.some((run) => run.text === '2')).toBe(true)
    expect(revisedOnly.pages[0]?.runs.some((run) => run.text === '*')).toBe(true)
    expect(revisedOnly.pages[0]?.runs.some((run) => run.text === 'BLUE REV. 2026-12-11')).toBe(true)

    const bytes = await scriptPdf({
      fountain: revisedDraft,
      paper: 'letter',
      title: 'Barn',
      sceneNumbers: ['1', '2', '3'],
      fontBytes,
      changedLines: comparison.changedLines,
      revisedPagesOnly: true,
      revisionHeader: 'BLUE REV. 2026-12-11',
    })
    expect(bytes[0]).toBe(0x25)
    expect(bytes[1]).toBe(0x50)
    expect(bytes[2]).toBe(0x44)
    expect(bytes[3]).toBe(0x46)
  })
})

describe('Stage W2.2 — non-destructive script revision merge', () => {
  it('preserves scene IDs, notes, schedule days, re-anchors highlights, omits removed scenes, and undoes atomically', async () => {
    const v1 = [
      'INT. BARN - DAY #1#',
      '',
      'Mae picks up a brass lantern and checks the red tractor.',
      '',
      'EXT. ROAD - NIGHT #2#',
      '',
      'Rain hammers the windshield.',
      '',
    ].join('\n')

    let project = await projectWithScript(v1)
    const scene1 = project.scenes[0]!
    const scene2 = project.scenes[1]!

    // Add location, notes, story day, breakdown elements, tags, shot list link, and schedule Scene 1 onto Day 1.
    project = apply(project, {
      type: 'batch',
      commands: [
        {
          type: 'add-location',
          location: { id: 'loc-barn', name: 'Old Barn', address: '1 Farm Rd', parking: '', scoutingNotes: '' },
        },
        {
          type: 'update-scene',
          sceneId: scene1.id,
          patch: {
            notes: 'Golden hour backlight',
            locationId: 'loc-barn',
            storyDay: 'Day 1',
            estPrepMin: 30,
            estShootMin: 90,
          },
        },
        {
          type: 'add-element',
          element: {
            id: 'el-lantern',
            name: 'Brass lantern',
            categoryIds: ['builtin-props'],
            notes: '',
            source: 'manual',
            status: 'accepted',
          },
        },
        {
          type: 'add-element',
          element: {
            id: 'el-tractor',
            name: 'Red tractor',
            categoryIds: ['builtin-vehicles'],
            notes: '',
            source: 'manual',
            status: 'accepted',
          },
        },
        { type: 'tag', sceneId: scene1.id, elementId: 'el-lantern', quote: 'brass lantern', occurrence: 1 },
        { type: 'tag', sceneId: scene1.id, elementId: 'el-tractor', quote: 'red tractor', occurrence: 1 },
        {
          type: 'add-shot-list',
          shotList: {
            id: 'sl-1',
            name: 'Main Unit',
            shots: [
              {
                id: 'sh-1',
                number: '1A',
                sceneId: scene2.id,
                description: 'Wide road',
                size: 'Wide',
                angle: 'Eye level',
                movement: 'Static',
                lens: '35mm',
                equipment: '',
                notes: '',
              },
            ],
          },
        },
        {
          type: 'set-strips',
          scheduleId: 'sch-1',
          strips: [
            { kind: 'day', id: 'day-1', label: 'Day 1' },
            { kind: 'scene', id: 'strip-1', sceneId: scene1.id, dayId: 'day-1' },
            { kind: 'scene', id: 'strip-2', sceneId: scene2.id, dayId: null },
          ],
        },
      ],
    })

    // Newer draft: Scene 1 keeps 'brass lantern', replaces 'red tractor' with 'blue truck',
    // omits Scene 2 (#2#), and adds Scene 3 (#3#).
    const v2 = [
      'INT. BARN - DUSK #1#',
      '= Mae prepares for the storm.',
      '',
      'Mae picks up a brass lantern and checks the blue truck.',
      '',
      'INT. KITCHEN - NIGHT #3#',
      '',
      'A kettle whistles loudly.',
      '',
    ].join('\n')

    const incoming = await importFountain('v2.fountain', v2)
    const preview = previewScriptRevisionMerge(project, incoming)
    expect(preview).toEqual({
      matchedScenes: 1,
      addedScenes: 1,
      omittedScenes: 1,
      preservedTags: 1,
      lostTags: 1,
      addedCategories: 0,
      addedElements: 0,
    })

    const mergedPlan = mergeScriptRevision(project, incoming, {
      ids: seqIds('merge'),
      now: '2026-12-11T12:00:00.000Z',
    })
    const history = commit(createHistory(project), mergedPlan.command, seqIds('apply'))
    const next = history.present

    // Valid schema, formatVersion stays 1.
    expect(validate(next).formatVersion).toBe(1)

    // Pre-merge baseline snapshot saved and linked for instant change bars!
    expect(next.snapshots).toHaveLength(1)
    expect(next.snapshots[0]?.label).toBe('Before merge — 2026-12-11')
    expect(next.script?.revisionBaseSnapshotId).toBe(next.snapshots[0]?.id)
    const rev = resolveProjectRevision(next)
    expect(rev.comparison?.changedPages).toEqual([1])

    // Matched Scene 1 kept its exact ID, notes, location, storyDay, timings, and updated heading/synopsis.
    const nextScene1 = next.scenes.find((scene) => scene.id === scene1.id)
    expect(nextScene1).toBeDefined()
    expect(nextScene1?.heading).toBe('INT. BARN - DUSK')
    expect(nextScene1?.synopsis).toBe('Mae prepares for the storm.')
    expect(nextScene1?.notes).toBe('Golden hour backlight')
    expect(nextScene1?.locationId).toBe('loc-barn')
    expect(nextScene1?.storyDay).toBe('Day 1')
    expect(nextScene1?.estPrepMin).toBe(30)
    expect(nextScene1?.estShootMin).toBe(90)

    // Highlights re-anchored: 'brass lantern' preserved, 'red tractor' marked lost.
    const lanternTag = nextScene1?.highlights.find((tag) => tag.elementId === 'el-lantern')
    const tractorTag = nextScene1?.highlights.find((tag) => tag.elementId === 'el-tractor')
    expect(lanternTag?.lost).toBeUndefined()
    expect(tractorTag?.lost).toBe(true)

    // Removed Scene 2 kept its ID with omitted: true (protecting shot list reference!).
    const nextScene2 = next.scenes.find((scene) => scene.id === scene2.id)
    expect(nextScene2?.omitted).toBe(true)
    expect(next.shotLists[0]?.shots[0]?.sceneId).toBe(scene2.id)

    // New Scene 3 inserted and added to stripboard boneyard, while Scene 1 stays on Day 1!
    const nextScene3 = next.scenes.find((scene) => scene.heading === 'INT. KITCHEN - NIGHT')
    expect(nextScene3).toBeDefined()
    const days = shootDays(next)
    expect(days).toHaveLength(1)
    expect(days[0]?.items).toEqual([{ kind: 'scene', sceneId: scene1.id }])
    const scene3Strip = next.schedules[0]?.strips.find(
      (strip) => strip.kind === 'scene' && strip.sceneId === nextScene3?.id,
    )
    expect(scene3Strip).toMatchObject({ kind: 'scene', dayId: null })

    // Single undo restores the entire project to exact pre-merge state!
    const undone = undo(history)
    expect(undone.present).toEqual(project)
  })

  it('matches unnumbered scenes by heading similarity when a new opening scene shifts scene numbers', async () => {
    const v1 = [
      'INT. BARN - DAY',
      '',
      'Mae inspects the door.',
      '',
      'EXT. ROAD - NIGHT',
      '',
      'Headlights appear.',
      '',
    ].join('\n')
    let project = await projectWithScript(v1)
    const barnId = project.scenes[0]!.id
    const roadId = project.scenes[1]!.id
    project = apply(project, {
      type: 'update-scene',
      sceneId: barnId,
      patch: { notes: 'Keep barn lighting note' },
    })

    // New scene inserted at the top without explicit scene numbers -> BARN becomes #2, ROAD becomes #3!
    const v2 = [
      'EXT. FIELD - DAWN',
      '',
      'Fog blankets the grass.',
      '',
      'INT. BARN - DAY',
      '',
      'Mae inspects the door carefully.',
      '',
      'EXT. ROAD - NIGHT',
      '',
      'Headlights appear in the distance.',
      '',
    ].join('\n')
    const incoming = await importFountain('shifted.fountain', v2)
    const mergedPlan = mergeScriptRevision(project, incoming, { ids: seqIds('shift') })
    const next = apply(project, mergedPlan.command, seqIds('apply-shift'))

    expect(mergedPlan.summary.matchedScenes).toBe(2)
    expect(mergedPlan.summary.addedScenes).toBe(1)
    expect(mergedPlan.summary.omittedScenes).toBe(0)

    const barn = next.scenes.find((scene) => scene.id === barnId)
    const road = next.scenes.find((scene) => scene.id === roadId)
    expect(barn?.heading).toBe('INT. BARN - DAY')
    expect(barn?.notes).toBe('Keep barn lighting note')
    expect(road?.heading).toBe('EXT. ROAD - NIGHT')
  })

  it('merges FDX TagData categories and elements without duplicating existing ones', async () => {
    const v1 = 'INT. BARN - DAY\n\nMae picks up the lantern.\n'
    let project = await projectWithScript(v1)
    project = apply(project, {
      type: 'add-element',
      element: {
        id: 'el-existing',
        name: 'Brass Lantern',
        categoryIds: ['builtin-props'],
        notes: 'Existing note',
        source: 'manual',
        status: 'accepted',
      },
    })

    const fdx = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="1">
  <Content>
    <Paragraph Type="Scene Heading"><Text>INT. BARN - DAY</Text></Paragraph>
    <Paragraph Type="Action"><Text>Mae picks up the lantern and a compass.</Text></Paragraph>
  </Content>
  <TagData>
    <TagCategories>
      <TagCategory Id="cat1" Name="Props" />
      <TagCategory Id="cat2" Name="Aerial Drone" />
    </TagCategories>
    <TagDefinitions>
      <TagDefinition Id="def1" Name="Brass Lantern" CatId="cat1" />
      <TagDefinition Id="def2" Name="Pocket Compass" CatId="cat1" />
      <TagDefinition Id="def3" Name="Quadcopter" CatId="cat2" />
    </TagDefinitions>
    <Tags>
      <Tag DefId="def1" />
      <Tag DefId="def2" />
      <Tag DefId="def3" />
    </Tags>
  </TagData>
</FinalDraft>`

    const incoming = await importFountain('draft.fdx', fdx)
    const merged = mergeScriptRevision(project, incoming, { ids: seqIds('fdx') })
    const next = apply(project, merged.command, seqIds('fdx-apply'))

    expect(merged.summary.addedCategories).toBe(1)
    expect(merged.summary.addedElements).toBe(2)
    expect(next.categories.filter((cat) => cat.name.toLowerCase() === 'props')).toHaveLength(1)
    expect(next.categories.some((cat) => cat.name === 'Aerial Drone')).toBe(true)
    expect(next.elements.filter((el) => el.name.toLowerCase() === 'brass lantern')).toHaveLength(1)
    expect(next.elements.some((el) => el.name === 'Pocket Compass')).toBe(true)
    expect(next.elements.some((el) => el.name === 'Quadcopter')).toBe(true)
  })
})
