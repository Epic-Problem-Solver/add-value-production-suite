import { unzipSync, strFromU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { exportFullBundleZip } from '../../src/export/full-bundle'
import { pipelineAssetsCsv, pipelineShotsCsv } from '../../src/export/pipeline-csv'
import { buildProjectMerge } from '../../src/files/sync'
import {
  apply,
  buildPipelineAssetsFromElements,
  buildPipelineShotsFromPrevis,
  buildPipelineShotsFromStoryboard,
  computeAssetReuse,
  computePipelineMetrics,
  createProject,
  formatFeetFrames,
  isModuleVisible,
  validate,
  type Storyboard,
} from '../../src/model'
import { searchProject } from '../../src/search/project-search'
import {
  cameraMoveFromPreset,
  cameraRectToCssTransform,
  detectCameraMovePreset,
  interpolateCameraRect,
} from '../../src/visual/animatic'
import { exportOtio } from '../../src/visual/previs-nle-export'
import { buildOtioTimingSyncCommands, parseOtioToSequence } from '../../src/visual/previs-otio-import'
import {
  formatSmpteTimecode,
  importStoryboardToSequence,
  rationalTimebase,
  secToFrames,
} from '../../src/visual/previs-timeline'

describe('Animation presets & breakdown categories', () => {
  it('seeds Animation (2D / 3D) preset with animation categories, pipeline, and tailored tools', () => {
    const project = createProject({
      title: 'Sky Lantern',
      id: 'p-anim',
      scheduleId: 'sch1',
      preset: 'animation',
    })
    expect(project.workspace?.preset).toBe('animation')
    expect(isModuleVisible(project, 'pipeline')).toBe(true)
    expect(isModuleVisible(project, 'storyboards')).toBe(true)
    expect(isModuleVisible(project, 'previs')).toBe(true)
    expect(isModuleVisible(project, 'location-scout')).toBe(false)
    expect(isModuleVisible(project, 'call-sheets')).toBe(false)
    expect(project.categories.some((c) => c.id === 'builtin-cast' && c.name === 'Voice cast')).toBe(true)
    expect(project.categories.some((c) => c.id === 'builtin-characters')).toBe(true)
    expect(project.pipeline?.discipline).toBe('3d')
    expect(project.pipeline?.shotStages.length).toBeGreaterThan(3)
    expect(validate(project).id).toBe('p-anim')
  })

  it('seeds Stop-Motion preset with puppet categories, stage floor plans, set log, and stop-motion pipeline', () => {
    const project = createProject({
      title: 'Clockwork Fox',
      id: 'p-stop',
      scheduleId: 'sch1',
      preset: 'stop-motion',
    })
    expect(project.workspace?.preset).toBe('stop-motion')
    expect(isModuleVisible(project, 'pipeline')).toBe(true)
    expect(isModuleVisible(project, 'floor-plans')).toBe(true)
    expect(isModuleVisible(project, 'set-log')).toBe(true)
    expect(isModuleVisible(project, 'location-scout')).toBe(false)
    expect(project.categories.some((c) => c.name === 'Puppets & armatures')).toBe(true)
    expect(project.pipeline?.discipline).toBe('stop-motion')
    expect(project.pipeline?.assetStages.some((s) => s.name === 'Armature')).toBe(true)
  })
})

describe('Animation pipeline engine, asset reuse, quota burndown, CSV & sync', () => {
  it('syncs storyboard frames & breakdown elements, computes reuse & weighted burndown, and exports CSV/ZIP', async () => {
    let project = createProject({
      title: 'Sky Lantern',
      id: 'p-pipe',
      scheduleId: 'sch1',
      preset: 'animation',
    })

    project = apply(project, {
      type: 'add-element',
      element: {
        id: 'el-hero',
        name: 'Kai (Hero Rig)',
        categoryIds: ['builtin-characters'],
        notes: 'Full cloth sim',
        source: 'manual',
        status: 'accepted',
      },
    })
    project = apply(project, {
      type: 'add-element',
      element: {
        id: 'el-lantern',
        name: 'Brass Lantern',
        categoryIds: ['builtin-props'],
        notes: '',
        source: 'manual',
        status: 'accepted',
      },
    })

    const board: Storyboard = {
      id: 'sb1',
      name: 'Seq 01',
      fps: 24,
      frames: [
        { id: 'f1', number: '10', title: 'Lantern wakes', notes: 'Slow push', durationSec: 2, image: 'img1' },
        { id: 'f2', number: '20', title: 'Kai leaps', notes: 'Hero jump', durationSec: 4 },
      ],
    }
    project = apply(project, { type: 'add-storyboard', storyboard: board })

    const syncedShots = buildPipelineShotsFromStoryboard(board, project.pipeline!, project.scenes, (() => {
      let i = 0
      return () => `ps-${++i}`
    })())
    expect(syncedShots).toHaveLength(2)
    expect(syncedShots[0]?.frames).toBe(48)
    expect(syncedShots[1]?.frames).toBe(96)
    // Frame 1 had artwork so board stage is auto-approved
    expect(syncedShots[0]?.tasks[0]?.status).toBe('approved')

    for (const shot of syncedShots) {
      project = apply(project, {
        type: 'add-pipeline-shot',
        shot: { ...shot, assetElementIds: ['el-hero'] },
      })
    }

    const syncedAssets = buildPipelineAssetsFromElements(project, project.pipeline!)
    expect(syncedAssets.map((a) => [a.elementId, a.assetType])).toEqual([
      ['el-hero', 'character'],
      ['el-lantern', 'prop'],
    ])
    for (const asset of syncedAssets) {
      project = apply(project, { type: 'upsert-pipeline-asset', asset })
    }

    // Approve all stages on shot 1 and assign artist on shot 2
    const allApproved = project.pipeline!.shotStages.map((stage) => ({
      stageId: stage.id,
      status: 'approved' as const,
      assigneeContactId: 'artist-1',
    }))
    project = apply(project, {
      type: 'update-pipeline-shot',
      shotId: 'ps-1',
      patch: { tasks: allApproved },
    })
    project = apply(project, {
      type: 'set-pipeline-config',
      patch: { artistCount: 2, weeklyQuotaSecPerArtist: 4, startDate: '2026-07-01' },
    })

    const reuse = computeAssetReuse(project, project.pipeline!)
    expect(reuse.get('el-hero')?.shotCount).toBe(2)
    expect(reuse.get('el-hero')?.totalFrames).toBe(144)
    expect(reuse.get('el-lantern')).toBeUndefined()

    const metrics = computePipelineMetrics(project.pipeline!)
    expect(metrics.totalShots).toBe(2)
    expect(metrics.completedShots).toBe(1)
    expect(metrics.totalFrames).toBe(144)
    expect(metrics.completedFrames).toBe(48)
    expect(metrics.remainingFrames).toBe(96)
    expect(formatFeetFrames(144)).toBe('009+00')
    expect(formatFeetFrames(50)).toBe('003+02')
    expect(metrics.weeklyTeamCapacitySec).toBe(8)
    expect(metrics.projectedEndDate).toBeDefined()
    expect(metrics.artistWorkloads[0]?.contactId).toBe('artist-1')

    // CSV & Full Bundle & Search & Sync
    const shotsCsv = pipelineShotsCsv(project, project.pipeline!)
    expect(shotsCsv).toContain('SQ01_SH010')
    expect(shotsCsv).toContain('003+00')
    const assetsCsv = pipelineAssetsCsv(project, project.pipeline!)
    expect(assetsCsv).toContain('Kai (Hero Rig)')

    const zipBytes = await exportFullBundleZip(project)
    const files = unzipSync(zipBytes)
    expect(Object.keys(files)).toContain('pipeline/shots.csv')
    expect(Object.keys(files)).toContain('pipeline/assets.csv')
    expect(strFromU8(files['pipeline/shots.csv']!)).toContain('Lantern wakes')

    const hits = searchProject(project, 'SQ01_SH010')
    expect(hits.some((h) => h.moduleId === 'pipeline')).toBe(true)

    const emptyLocal = createProject({ title: 'Sky Lantern', id: 'p-pipe', scheduleId: 'sch1', preset: 'animation' })
    const merge = buildProjectMerge(emptyLocal, project)
    expect(merge.commands.some((cmd) => cmd.type === 'add-pipeline-shot')).toBe(true)

    // Removing an element cleans up pipeline asset & shot asset refs
    const afterRemove = apply(project, { type: 'remove-element', elementId: 'el-hero' })
    expect(afterRemove.pipeline?.assets.some((a) => a.elementId === 'el-hero')).toBe(false)
    expect(afterRemove.pipeline?.shots[0]?.assetElementIds).toEqual([])
  })
})

describe('Frame-native 12fps, 2D camera moves & OpenTimelineIO (.otio) round-trip', () => {
  it('supports 12fps rational timebases and interpolates 2D camera pan/zoom keyframes', () => {
    expect(rationalTimebase(12)).toMatchObject({
      fps: 12,
      timebase: 12,
      ntsc: false,
      frameDurationNum: 1,
      frameDurationDen: 12,
    })
    expect(secToFrames(2.5, 12)).toBe(30)
    expect(formatSmpteTimecode(1.5, 12, 0)).toBe('00:00:01:06')

    const truckIn = cameraMoveFromPreset('truck-in')!
    expect(detectCameraMovePreset(truckIn)).toBe('truck-in')
    const start = interpolateCameraRect(truckIn, 0)
    const mid = interpolateCameraRect(truckIn, 0.5)
    const end = interpolateCameraRect(truckIn, 1)
    expect(start.w).toBeCloseTo(1, 3)
    expect(mid.w).toBeCloseTo(0.88, 3)
    expect(end.w).toBeCloseTo(0.76, 3)
    expect(cameraRectToCssTransform(end)).toContain('scale(')
  })

  it('round-trips OpenTimelineIO (.otio) export -> import -> timing sync back into Pre-vis and Pipeline shots', () => {
    let project = createProject({
      title: 'Otio Test',
      id: 'p-otio',
      scheduleId: 'sch1',
      preset: 'animation',
    })
    project = {
      ...project,
      media: {
        hashImg: { mime: 'image/png', bytes: 100, name: 'panel-01.png' },
      },
    }
    const board: Storyboard = {
      id: 'sb-otio',
      name: 'Board A',
      fps: 12,
      frames: [
        { id: 'f1', number: '10', title: 'Beat 1', notes: 'Hold', image: 'hashImg', durationSec: 2 },
        { id: 'f2', number: '20', title: 'Beat 2', notes: 'Jump', durationSec: 3 },
      ],
    }
    project = apply(project, { type: 'add-storyboard', storyboard: board })
    const seq = importStoryboardToSequence(board, project, (() => {
      let n = 0
      return () => `seq-id-${++n}`
    })())
    expect(seq.fps).toBe(12)
    project = apply(project, { type: 'add-previs-sequence', sequence: seq })

    const pipeShots = buildPipelineShotsFromPrevis(seq, project.pipeline!, project.scenes, (() => {
      let n = 0
      return () => `ps-${++n}`
    })())
    project = apply(project, { type: 'set-pipeline-config', patch: { fps: 12 } })
    for (const shot of pipeShots) {
      project = apply(project, { type: 'add-pipeline-shot', shot })
    }

    // Export OTIO, then simulate an editor extending Beat 1 from 2s (24f) to 4s (48f) in Resolve/Blender
    const exported = exportOtio(project, seq)
    const parsedOtio = JSON.parse(exported) as {
      tracks: { children: Array<{ children: Array<{ source_range?: { duration?: { value: number } } }> }> }
    }
    parsedOtio.tracks.children[0]!.children[0]!.source_range!.duration!.value = 48
    const retimedRaw = JSON.stringify(parsedOtio)

    // 1. Standalone import into new sequence
    const imported = parseOtioToSequence(retimedRaw, project, (() => {
      let n = 0
      return () => `imp-${++n}`
    })())
    expect(imported.sequence.fps).toBe(12)
    expect(imported.sequence.clips).toHaveLength(2)
    expect(imported.sequence.clips[0]?.durationSec).toBeCloseTo(4, 3)
    expect(imported.sequence.clips[0]?.mediaHash).toBe('hashImg')
    expect(imported.matchedMediaCount).toBe(1)

    // 2. Sync timing back into existing sequence + linked Pipeline shots
    const sync = buildOtioTimingSyncCommands(retimedRaw, project, seq)
    expect(sync.updatedClips).toBe(2) // Beat 1 lengthened + Beat 2 shifted from 2s to 4s
    expect(sync.updatedPipelineShots).toBe(1)
    const syncedProject = apply(project, { type: 'batch', commands: sync.commands })
    expect(syncedProject.previsSequences?.[0]?.clips[0]?.durationSec).toBeCloseTo(4, 3)
    expect(syncedProject.previsSequences?.[0]?.clips[1]?.startSec).toBeCloseTo(4, 3)
    expect(syncedProject.pipeline?.shots[0]?.frames).toBe(48)
  })
})
