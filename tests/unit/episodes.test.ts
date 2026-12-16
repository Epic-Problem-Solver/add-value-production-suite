import { describe, expect, it } from 'vitest'
import { callSheetView } from '../../src/callsheet/document'
import { dayFill } from '../../src/callsheet/fill'
import {
  apply,
  createProject,
  episodesOnScenes,
  isEpisodicProject,
  toggleWorkspaceModule,
} from '../../src/model'
import { sidesPlan } from '../../src/pdf/sides'
import { createStarterScript } from '../../src/script/helpers'
import { reviseScript } from '../../src/model/tag'

function makeScriptWithDialogue(title: string, heading: string, speaker: string, line: string) {
  const starter = createStarterScript(title, 'letter')
  const fountain = `Title: ${title}\n\n${heading}\n\n${speaker}\n${line}\n`
  return {
    fountain,
    starter,
  }
}

describe('TV / episodic series functionality', () => {
  it('seeds Episode 101 on tv-series creation and promotes film projects cleanly', () => {
    const tv = createProject({
      title: 'Night Shift',
      id: 'tv-1',
      scheduleId: 'sch-1',
      preset: 'tv-series',
      episodeId: 'ep-101',
    })
    expect(isEpisodicProject(tv)).toBe(true)
    expect(tv.episodes).toHaveLength(1)
    expect(tv.episodes?.[0]?.code).toBe('101')
    expect(tv.activeEpisodeId).toBe('ep-101')

    // Film -> TV promotion wraps existing script and scenes into Episode 101
    let film = createProject({ title: 'Converted Pilot', id: 'film-1', scheduleId: 'sch-1' })
    const starter = createStarterScript('Converted Pilot', 'letter')
    film = apply(film, { type: 'set-script', script: starter.script, scenes: starter.scenes })
    const promoted = apply(film, {
      type: 'set-workspace',
      workspace: toggleWorkspaceModule(film, 'episodes', true),
    })
    expect(isEpisodicProject(promoted)).toBe(true)
    expect(promoted.episodes).toHaveLength(1)
    expect(promoted.episodes?.[0]?.script?.fountain).toBe(starter.script.fountain)
    expect(promoted.scenes[0]?.episodeId).toBe(promoted.episodes?.[0]?.id)
  })

  it('keeps scripts, revisions, and scenes isolated per episode while cross-boarding', () => {
    let project = createProject({
      title: 'Harbor Precinct',
      id: 'tv-2',
      scheduleId: 'sch-1',
      preset: 'tv-series',
      episodeId: 'ep-101',
    })

    // Write Ep 101 script
    const ep101Data = makeScriptWithDialogue('Pilot', 'INT. PRECINCT - DAY', 'MARA', 'Shift starts now.')
    project = apply(project, {
      type: 'set-script',
      script: ep101Data.starter.script,
      scenes: ep101Data.starter.scenes,
    })
    const rev101 = reviseScript(project, ep101Data.fountain)
    project = apply(project, {
      type: 'batch',
      commands: [
        { type: 'set-script', script: rev101.script, scenes: rev101.scenes },
        { type: 'set-script-revision', revisionColor: 'blue', revisionRound: 1 },
        { type: 'renumber-cast' },
      ],
    })

    // Add Ep 102 and switch active episode
    project = apply(project, {
      type: 'batch',
      commands: [
        { type: 'add-block', block: { id: 'blk-1', name: 'Block 1', notes: '' } },
        { type: 'update-episode', episodeId: 'ep-101', patch: { blockId: 'blk-1' } },
        {
          type: 'add-episode',
          episode: {
            id: 'ep-102',
            code: '102',
            title: 'Night Watch',
            seasonNumber: 1,
            episodeNumber: 2,
            blockId: 'blk-1',
            status: 'draft',
            script: null,
            notes: '',
          },
        },
        { type: 'set-active-episode', episodeId: 'ep-102' },
      ],
    })

    expect(project.script).toBeNull()
    expect(project.scenes.filter((s) => s.episodeId === 'ep-101')).toHaveLength(1)

    // Write Ep 102 script with a shared regular (MARA) and new guest (DR. CHEN)
    const ep102Data = makeScriptWithDialogue('Night Watch', 'EXT. DOCKS - NIGHT', 'DR. CHEN', 'Check the pier.')
    project = apply(project, {
      type: 'set-script',
      script: ep102Data.starter.script,
      scenes: ep102Data.starter.scenes,
    })
    const rev102 = reviseScript(
      project,
      'Title: Night Watch\n\nEXT. DOCKS - NIGHT\n\nMARA\nWho is there?\n\nDR. CHEN\nCheck the pier.\n',
    )
    project = apply(project, {
      type: 'batch',
      commands: [
        { type: 'set-script', script: rev102.script, scenes: rev102.scenes },
        { type: 'set-script-revision', revisionColor: 'pink', revisionRound: 2 },
        { type: 'renumber-cast' },
      ],
    })

    // Both episodes keep their own scripts, revisions, and scenes
    expect(project.scenes).toHaveLength(2)
    expect(project.episodes?.[0]?.script?.revisionColor).toBe('blue')
    expect(project.episodes?.[1]?.script?.revisionColor).toBe('pink')

    // Tiered TV cast numbering: Series Regular = 1, Guest Star = 201
    const mara = project.elements.find((el) => el.name === 'MARA')
    const chen = project.elements.find((el) => el.name === 'DR. CHEN')
    expect(mara?.castId).toBe(1)
    expect(chen?.castId).toBe(2)

    project = apply(project, {
      type: 'batch',
      commands: [
        { type: 'update-element', elementId: mara!.id, patch: { castTier: 'series-regular', episodeGuarantee: 10 } },
        { type: 'update-element', elementId: chen!.id, patch: { castTier: 'guest-star', episodeGuarantee: 1 } },
        { type: 'renumber-cast' },
      ],
    })
    expect(project.elements.find((el) => el.name === 'MARA')?.castId).toBe(1)
    expect(project.elements.find((el) => el.name === 'DR. CHEN')?.castId).toBe(201)

    // Cross-board both episodes onto Day 1
    const sc101 = project.scenes.find((s) => s.episodeId === 'ep-101')!
    const sc102 = project.scenes.find((s) => s.episodeId === 'ep-102')!
    project = apply(project, {
      type: 'set-strips',
      scheduleId: 'sch-1',
      strips: [
        { kind: 'day', id: 'day-1', label: 'Day 1', date: '2026-06-01' },
        { kind: 'scene', id: 'st-1', sceneId: sc101.id, dayId: 'day-1' },
        { kind: 'scene', id: 'st-2', sceneId: sc102.id, dayId: 'day-1' },
      ],
    })

    // Cross-boarded Call Sheet includes episode prefixes and "Episodes shooting today"
    const fill = dayFill(project, 'day-1')
    expect(fill?.episodes).toHaveLength(2)
    expect(fill?.scenes.map((line) => line.text)).toEqual([
      '101-1 INT. PRECINCT - DAY',
      '102-1 EXT. DOCKS - NIGHT',
    ])
    expect(episodesOnScenes(project, [sc101, sc102]).map((e) => e.code)).toEqual(['101', '102'])

    project = apply(project, {
      type: 'add-call-sheet',
      callSheet: {
        id: 'cs-1',
        dayId: 'day-1',
        scheduleId: 'sch-1',
        generalCall: '07:00',
        calls: [],
        locationIds: [],
        notes: [],
        links: [],
        forCast: false,
      },
    })
    const view = callSheetView(project, project.callSheets[0]!, [])
    const texts = view?.blocks.flatMap((block) => (block.kind === 'text' ? [block.text] : [])) ?? []
    expect(texts).toContain('Episodes shooting today')
    expect(texts.some((line) => line.includes('Ep 101 Pilot') && line.includes('[Block 1]'))).toBe(true)
    expect(texts.some((line) => line.includes('Ep 102 Night Watch') && line.includes('[Block 1]'))).toBe(true)

    // Multi-episode cross-boarded Sides packet pulls both episodes' scripts with episode/rev stamps
    const plan = sidesPlan(project, { kind: 'day', dayId: 'day-1' })
    expect(plan.length).toBeGreaterThanOrEqual(3) // cover + ep 101 page + ep 102 page
    const allRunText = plan.flatMap((page) => page.runs.map((run) => run.text))
    expect(allRunText.some((t) => t.includes('101-1, 102-1'))).toBe(true)
    expect(allRunText.some((t) => t.includes('EP 101 · BLUE'))).toBe(true)
    expect(allRunText.some((t) => t.includes('EP 102 · PINK'))).toBe(true)
  })
})
