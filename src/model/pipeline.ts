import { newId } from './ids'
import type {
  AnimationPipeline,
  AssetPipelineEntry,
  Category,
  Element,
  Id,
  PipelineAssetType,
  PipelineDiscipline,
  PipelineShot,
  PipelineStageDef,
  PipelineStatus,
  PipelineTask,
  PrevisFramerate,
  PrevisSequence,
  Project,
  Scene,
  ShotComplexity,
  ShotList,
  Storyboard,
} from './types'

export const PIPELINE_STATUS_LABELS: Record<PipelineStatus, string> = {
  todo: 'To do',
  wip: 'In progress',
  review: 'Review',
  retake: 'Retake',
  approved: 'Approved',
  na: 'N/A',
}

export const PIPELINE_STATUS_SHORT: Record<PipelineStatus, string> = {
  todo: 'TODO',
  wip: 'WIP',
  review: 'REV',
  retake: 'RTK',
  approved: 'OK',
  na: '—',
}

export const PIPELINE_DISCIPLINE_LABELS: Record<PipelineDiscipline, string> = {
  '3d': '3D CG',
  '2d': '2D Animation',
  'stop-motion': 'Stop-Motion',
}

export const PIPELINE_ASSET_TYPE_LABELS: Record<PipelineAssetType, string> = {
  character: 'Character / Rig',
  prop: 'Prop',
  environment: 'Environment / Set',
  fx: 'FX / Sim',
  other: 'Other',
}

export const SHOT_COMPLEXITY_LABELS: Record<ShotComplexity, string> = {
  simple: 'Simple',
  medium: 'Medium',
  complex: 'Complex',
  hero: 'Hero',
}

export const SHOT_COMPLEXITY_WEIGHTS: Record<ShotComplexity, number> = {
  simple: 0.75,
  medium: 1,
  complex: 1.5,
  hero: 2.25,
}

const STATUS_CYCLE: readonly PipelineStatus[] = ['todo', 'wip', 'review', 'retake', 'approved', 'na']

export function nextPipelineStatus(current: PipelineStatus): PipelineStatus {
  const idx = STATUS_CYCLE.indexOf(current)
  return STATUS_CYCLE[(idx + 1) % STATUS_CYCLE.length] ?? 'todo'
}

export function defaultAssetStages(discipline: PipelineDiscipline): PipelineStageDef[] {
  switch (discipline) {
    case '2d':
      return [
        { id: 'asset-design', name: 'Design', shortLabel: 'DES' },
        { id: 'asset-turnaround', name: 'Turnaround', shortLabel: 'TRN' },
        { id: 'asset-color', name: 'Color script', shortLabel: 'CLR' },
        { id: 'asset-rig', name: 'Rig / Puppet', shortLabel: 'RIG' },
      ]
    case 'stop-motion':
      return [
        { id: 'asset-design', name: 'Design', shortLabel: 'DES' },
        { id: 'asset-armature', name: 'Armature', shortLabel: 'ARM' },
        { id: 'asset-fabrication', name: 'Fabrication', shortLabel: 'FAB' },
        { id: 'asset-costume', name: 'Costume', shortLabel: 'COS' },
        { id: 'asset-paint', name: 'Paint / Finish', shortLabel: 'PNT' },
      ]
    case '3d':
    default:
      return [
        { id: 'asset-concept', name: 'Concept', shortLabel: 'CON' },
        { id: 'asset-model', name: 'Modeling', shortLabel: 'MOD' },
        { id: 'asset-texture', name: 'Texturing', shortLabel: 'TEX' },
        { id: 'asset-rig', name: 'Rigging', shortLabel: 'RIG' },
        { id: 'asset-lookdev', name: 'Lookdev', shortLabel: 'LDV' },
      ]
  }
}

export function defaultShotStages(discipline: PipelineDiscipline): PipelineStageDef[] {
  switch (discipline) {
    case '2d':
      return [
        { id: 'shot-board', name: 'Storyboard', shortLabel: 'BRD' },
        { id: 'shot-layout', name: 'Layout', shortLabel: 'LAY' },
        { id: 'shot-rough', name: 'Rough Anim', shortLabel: 'RGH' },
        { id: 'shot-cleanup', name: 'Clean-up', shortLabel: 'CLN' },
        { id: 'shot-color', name: 'Ink & Paint', shortLabel: 'INK' },
        { id: 'shot-comp', name: 'Compositing', shortLabel: 'CMP' },
      ]
    case 'stop-motion':
      return [
        { id: 'shot-board', name: 'Storyboard', shortLabel: 'BRD' },
        { id: 'shot-rigging', name: 'Set & Rig', shortLabel: 'SET' },
        { id: 'shot-lighting', name: 'Lighting', shortLabel: 'LGT' },
        { id: 'shot-animate', name: 'Capture / Anim', shortLabel: 'ANM' },
        { id: 'shot-cleanup', name: 'Rig Removal', shortLabel: 'CLN' },
        { id: 'shot-comp', name: 'Compositing', shortLabel: 'CMP' },
      ]
    case '3d':
    default:
      return [
        { id: 'shot-board', name: 'Storyboard', shortLabel: 'BRD' },
        { id: 'shot-layout', name: 'Layout', shortLabel: 'LAY' },
        { id: 'shot-blocking', name: 'Blocking', shortLabel: 'BLK' },
        { id: 'shot-anim', name: 'Animation', shortLabel: 'ANM' },
        { id: 'shot-fx', name: 'FX / Sim', shortLabel: 'FX' },
        { id: 'shot-lighting', name: 'Lighting', shortLabel: 'LGT' },
        { id: 'shot-comp', name: 'Compositing', shortLabel: 'CMP' },
      ]
  }
}

export function createDefaultPipeline(
  discipline: PipelineDiscipline = '3d',
  options: { fps?: PrevisFramerate; weeklyQuotaSecPerArtist?: number; artistCount?: number } = {},
): AnimationPipeline {
  const defaultQuota = discipline === 'stop-motion' ? 5 : discipline === '2d' ? 6 : 4
  return {
    discipline,
    fps: options.fps ?? 24,
    weeklyQuotaSecPerArtist: options.weeklyQuotaSecPerArtist ?? defaultQuota,
    artistCount: options.artistCount ?? 2,
    assetStages: defaultAssetStages(discipline),
    shotStages: defaultShotStages(discipline),
    assets: [],
    shots: [],
  }
}

/** Standard 35mm animation footage format: 16 frames = 1 foot (e.g. 48 frames -> "003+00"). */
export function formatFeetFrames(frames: number): string {
  const clamped = Math.max(0, Math.round(frames))
  const feet = Math.floor(clamped / 16)
  const rem = clamped % 16
  return `${String(feet).padStart(3, '0')}+${String(rem).padStart(2, '0')}`
}

export function framesToSeconds(frames: number, fps: number): number {
  const safeFps = fps > 0 ? fps : 24
  return Math.max(0, frames) / safeFps
}

export function secondsToFrames(seconds: number, fps: number): number {
  const safeFps = fps > 0 ? fps : 24
  return Math.max(1, Math.round(Math.max(0, seconds) * safeFps))
}

export function formatDurationFrames(frames: number, fps: number): string {
  const clamped = Math.max(0, Math.round(frames))
  const sec = framesToSeconds(clamped, fps)
  const mins = Math.floor(sec / 60)
  const remSec = sec - mins * 60
  if (mins > 0) {
    return `${mins}m ${remSec.toFixed(1)}s (${clamped}f)`
  }
  return `${sec.toFixed(1)}s (${clamped}f)`
}

export function taskForStage(tasks: readonly PipelineTask[], stageId: Id): PipelineTask {
  return tasks.find((task) => task.stageId === stageId) ?? { stageId, status: 'todo' }
}

export function withUpdatedTask(
  tasks: readonly PipelineTask[],
  stageId: Id,
  patch: Partial<Omit<PipelineTask, 'stageId'>>,
): PipelineTask[] {
  const existing = tasks.find((task) => task.stageId === stageId)
  if (!existing) {
    const created: PipelineTask = {
      stageId,
      status: patch.status ?? 'todo',
      ...(patch.assigneeContactId ? { assigneeContactId: patch.assigneeContactId } : {}),
      ...(patch.notes ? { notes: patch.notes } : {}),
      ...(patch.updatedAt ? { updatedAt: patch.updatedAt } : {}),
    }
    return [...tasks, created]
  }
  return tasks.map((task) => {
    if (task.stageId !== stageId) return task
    const next: PipelineTask = {
      ...task,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
    }
    if ('assigneeContactId' in patch) {
      if (patch.assigneeContactId) next.assigneeContactId = patch.assigneeContactId
      else delete next.assigneeContactId
    }
    if ('notes' in patch) {
      if (patch.notes) next.notes = patch.notes
      else delete next.notes
    }
    if ('updatedAt' in patch) {
      if (patch.updatedAt) next.updatedAt = patch.updatedAt
      else delete next.updatedAt
    }
    return next
  })
}

export function isShotApproved(shot: PipelineShot, stages: readonly PipelineStageDef[]): boolean {
  const activeStages = stages.filter((stage) => taskForStage(shot.tasks, stage.id).status !== 'na')
  if (activeStages.length === 0) return false
  return activeStages.every((stage) => taskForStage(shot.tasks, stage.id).status === 'approved')
}

export function isAssetApproved(asset: AssetPipelineEntry, stages: readonly PipelineStageDef[]): boolean {
  const activeStages = stages.filter((stage) => taskForStage(asset.tasks, stage.id).status !== 'na')
  if (activeStages.length === 0) return false
  return activeStages.every((stage) => taskForStage(asset.tasks, stage.id).status === 'approved')
}

export function inferAssetTypeFromCategories(
  element: Pick<Element, 'categoryIds'>,
  categories: readonly Category[],
): PipelineAssetType {
  const catById = new Map(categories.map((cat) => [cat.id, cat]))
  for (const catId of element.categoryIds) {
    const cat = catById.get(catId)
    if (!cat) continue
    const id = cat.id.toLowerCase()
    const name = cat.name.toLowerCase()
    if (id.includes('character') || id.includes('cast') || /character|rig|puppet|armature|cast|animal/.test(name)) {
      return 'character'
    }
    if (id.includes('fx') || id.includes('effect') || /fx|sim|effect/.test(name)) {
      return 'fx'
    }
    if (id.includes('environment') || id.includes('background') || id.includes('dressing') || /env|set|matte|bg|background/.test(name)) {
      return 'environment'
    }
    if (id.includes('prop') || id.includes('vehicle') || id.includes('wardrobe') || /prop|vehicle|wardrobe|costume/.test(name)) {
      return 'prop'
    }
  }
  return 'other'
}

export interface AssetReuseInfo {
  elementId: Id
  shotCount: number
  totalFrames: number
  totalSec: number
  shotCodes: string[]
}

export function computeAssetReuse(
  project: Pick<Project, 'scenes'>,
  pipeline: AnimationPipeline,
): Map<Id, AssetReuseInfo> {
  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const map = new Map<Id, AssetReuseInfo>()

  for (const shot of pipeline.shots) {
    const linked = new Set<Id>(shot.assetElementIds)
    if (shot.sceneId) {
      const scene = sceneById.get(shot.sceneId)
      if (scene) {
        for (const elId of scene.elementIds) linked.add(elId)
      }
    }
    for (const elementId of linked) {
      const existing = map.get(elementId) ?? {
        elementId,
        shotCount: 0,
        totalFrames: 0,
        totalSec: 0,
        shotCodes: [],
      }
      existing.shotCount += 1
      existing.totalFrames += shot.frames
      existing.totalSec = framesToSeconds(existing.totalFrames, pipeline.fps)
      existing.shotCodes.push(shot.code)
      map.set(elementId, existing)
    }
  }
  return map
}

export interface StageProgressSummary {
  stage: PipelineStageDef
  approved: number
  review: number
  retake: number
  wip: number
  todo: number
  na: number
  activeTotal: number
  pct: number
}

export interface ArtistWorkloadSummary {
  contactId: Id
  shotCount: number
  activeTaskCount: number
  approvedTaskCount: number
  totalFrames: number
  remainingFrames: number
}

export interface PipelineMetrics {
  totalShots: number
  completedShots: number
  totalAssets: number
  completedAssets: number
  totalFrames: number
  completedFrames: number
  remainingFrames: number
  totalSec: number
  completedSec: number
  remainingSec: number
  weightedTotalSec: number
  weightedRemainingSec: number
  completionPct: number
  shotStageProgress: StageProgressSummary[]
  assetStageProgress: StageProgressSummary[]
  artistWorkloads: ArtistWorkloadSummary[]
  weeklyTeamCapacitySec: number
  weeksRemaining: number
  weightedWeeksRemaining: number
  projectedEndDate?: string
}

function summarizeStages(
  stages: readonly PipelineStageDef[],
  taskLists: readonly (readonly PipelineTask[])[],
): StageProgressSummary[] {
  return stages.map((stage) => {
    let approved = 0
    let review = 0
    let retake = 0
    let wip = 0
    let todo = 0
    let na = 0
    for (const tasks of taskLists) {
      const status = taskForStage(tasks, stage.id).status
      if (status === 'approved') approved += 1
      else if (status === 'review') review += 1
      else if (status === 'retake') retake += 1
      else if (status === 'wip') wip += 1
      else if (status === 'na') na += 1
      else todo += 1
    }
    const activeTotal = approved + review + retake + wip + todo
    const pct = activeTotal > 0 ? Math.round((approved / activeTotal) * 100) : 0
    return { stage, approved, review, retake, wip, todo, na, activeTotal, pct }
  })
}

export function addDaysIso(isoDate: string, days: number): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim())
  if (!match) return undefined
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  if (Number.isNaN(date.getTime())) return undefined
  date.setUTCDate(date.getUTCDate() + Math.ceil(days))
  const yyyy = date.getUTCFullYear()
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(date.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export function computePipelineMetrics(pipeline: AnimationPipeline): PipelineMetrics {
  const fps = pipeline.fps > 0 ? pipeline.fps : 24
  let totalFrames = 0
  let completedFrames = 0
  let weightedTotalSec = 0
  let weightedRemainingSec = 0
  let completedShots = 0
  let totalActiveTasks = 0
  let totalApprovedTasks = 0

  const workloadMap = new Map<
    Id,
    { shotIds: Set<Id>; activeTaskCount: number; approvedTaskCount: number; totalFrames: number; remainingFrames: number }
  >()

  for (const shot of pipeline.shots) {
    totalFrames += shot.frames
    const shotSec = framesToSeconds(shot.frames, fps)
    const weight = SHOT_COMPLEXITY_WEIGHTS[shot.complexity] ?? 1
    weightedTotalSec += shotSec * weight

    const activeStages = pipeline.shotStages.filter((stage) => taskForStage(shot.tasks, stage.id).status !== 'na')
    const approvedCount = activeStages.filter((stage) => taskForStage(shot.tasks, stage.id).status === 'approved').length
    const shotRatio = activeStages.length > 0 ? approvedCount / activeStages.length : 0

    totalActiveTasks += activeStages.length
    totalApprovedTasks += approvedCount

    if (activeStages.length > 0 && approvedCount === activeStages.length) {
      completedShots += 1
      completedFrames += shot.frames
    } else {
      weightedRemainingSec += shotSec * weight * (1 - shotRatio)
    }

    for (const stage of activeStages) {
      const task = taskForStage(shot.tasks, stage.id)
      if (!task.assigneeContactId) continue
      const entry = workloadMap.get(task.assigneeContactId) ?? {
        shotIds: new Set<Id>(),
        activeTaskCount: 0,
        approvedTaskCount: 0,
        totalFrames: 0,
        remainingFrames: 0,
      }
      if (!entry.shotIds.has(shot.id)) {
        entry.shotIds.add(shot.id)
        entry.totalFrames += shot.frames
        if (task.status !== 'approved') entry.remainingFrames += shot.frames
      }
      entry.activeTaskCount += 1
      if (task.status === 'approved') entry.approvedTaskCount += 1
      workloadMap.set(task.assigneeContactId, entry)
    }
  }

  const remainingFrames = Math.max(0, totalFrames - completedFrames)
  const totalSec = framesToSeconds(totalFrames, fps)
  const completedSec = framesToSeconds(completedFrames, fps)
  const remainingSec = framesToSeconds(remainingFrames, fps)
  const completionPct = totalActiveTasks > 0 ? Math.round((totalApprovedTasks / totalActiveTasks) * 100) : 0

  const completedAssets = pipeline.assets.filter((asset) => isAssetApproved(asset, pipeline.assetStages)).length
  const weeklyTeamCapacitySec = Math.max(0, pipeline.artistCount * pipeline.weeklyQuotaSecPerArtist)
  const weeksRemaining = weeklyTeamCapacitySec > 0 ? remainingSec / weeklyTeamCapacitySec : 0
  const weightedWeeksRemaining = weeklyTeamCapacitySec > 0 ? weightedRemainingSec / weeklyTeamCapacitySec : 0
  const projectedEndDate =
    pipeline.startDate && weightedWeeksRemaining > 0
      ? addDaysIso(pipeline.startDate, weightedWeeksRemaining * 7)
      : undefined

  const artistWorkloads: ArtistWorkloadSummary[] = [...workloadMap.entries()]
    .map(([contactId, data]) => ({
      contactId,
      shotCount: data.shotIds.size,
      activeTaskCount: data.activeTaskCount,
      approvedTaskCount: data.approvedTaskCount,
      totalFrames: data.totalFrames,
      remainingFrames: data.remainingFrames,
    }))
    .sort((a, b) => b.remainingFrames - a.remainingFrames || b.shotCount - a.shotCount)

  return {
    totalShots: pipeline.shots.length,
    completedShots,
    totalAssets: pipeline.assets.length,
    completedAssets,
    totalFrames,
    completedFrames,
    remainingFrames,
    totalSec,
    completedSec,
    remainingSec,
    weightedTotalSec,
    weightedRemainingSec,
    completionPct,
    shotStageProgress: summarizeStages(
      pipeline.shotStages,
      pipeline.shots.map((shot) => shot.tasks),
    ),
    assetStageProgress: summarizeStages(
      pipeline.assetStages,
      pipeline.assets.map((asset) => asset.tasks),
    ),
    artistWorkloads,
    weeklyTeamCapacitySec,
    weeksRemaining,
    weightedWeeksRemaining,
    ...(projectedEndDate ? { projectedEndDate } : {}),
  }
}

function sequenceCodeForScene(scene: Scene | undefined, fallback: string): string {
  if (!scene) return fallback
  const digits = scene.number.replace(/[^a-z0-9]+/gi, '').toUpperCase()
  return digits ? `SC${digits.padStart(2, '0')}` : fallback
}

function shotCodeFromParts(seq: string, index: number, rawNum?: string): string {
  const cleaned = (rawNum ?? '').trim().replace(/[^a-z0-9]+/gi, '').toUpperCase()
  if (cleaned) return `${seq}_SH${cleaned.padStart(3, '0')}`
  return `${seq}_SH${String((index + 1) * 10).padStart(3, '0')}`
}

/** Build new PipelineShots from a Storyboard, skipping frames already linked in the pipeline. */
export function buildPipelineShotsFromStoryboard(
  board: Storyboard,
  pipeline: AnimationPipeline,
  scenes: readonly Scene[],
  ids: () => string = newId,
): PipelineShot[] {
  const existingFrameIds = new Set(pipeline.shots.map((shot) => shot.storyboardFrameId).filter(Boolean))
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]))
  const fps = board.fps ?? pipeline.fps ?? 24
  const boardStageId = pipeline.shotStages[0]?.id

  const created: PipelineShot[] = []
  board.frames.forEach((frame, index) => {
    if (existingFrameIds.has(frame.id)) return
    const scene = frame.sceneId ? sceneById.get(frame.sceneId) : undefined
    const seq = sequenceCodeForScene(scene, 'SQ01')
    const frames = secondsToFrames(frame.durationSec ?? 3, fps)
    const tasks: PipelineTask[] =
      boardStageId && frame.image ? [{ stageId: boardStageId, status: 'approved' }] : []
    created.push({
      id: ids(),
      code: shotCodeFromParts(seq, index, frame.number),
      sequence: seq,
      ...(frame.sceneId ? { sceneId: frame.sceneId } : {}),
      storyboardFrameId: frame.id,
      title: frame.title.trim() || `Frame ${frame.number || index + 1}`,
      frames,
      complexity: 'medium',
      assetElementIds: scene ? [...scene.elementIds] : [],
      tasks,
      notes: frame.notes,
    })
  })
  return created
}

/** Build new PipelineShots from a ShotList, skipping shots already linked in the pipeline. */
export function buildPipelineShotsFromShotList(
  shotList: ShotList,
  pipeline: AnimationPipeline,
  scenes: readonly Scene[],
  ids: () => string = newId,
): PipelineShot[] {
  const existingShotIds = new Set(pipeline.shots.map((shot) => shot.shotId).filter(Boolean))
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]))
  const defaultFrames = secondsToFrames(3, pipeline.fps ?? 24)

  const created: PipelineShot[] = []
  shotList.shots.forEach((shot, index) => {
    if (existingShotIds.has(shot.id)) return
    const scene = shot.sceneId ? sceneById.get(shot.sceneId) : undefined
    const seq = sequenceCodeForScene(scene, 'SQ01')
    created.push({
      id: ids(),
      code: shotCodeFromParts(seq, index, shot.number),
      sequence: seq,
      ...(shot.sceneId ? { sceneId: shot.sceneId } : {}),
      shotId: shot.id,
      title: shot.description.trim() || `Shot ${shot.number || index + 1}`,
      frames: defaultFrames,
      complexity: 'medium',
      assetElementIds: scene ? [...scene.elementIds] : [],
      tasks: [],
      notes: shot.notes,
    })
  })
  return created
}

/** Build new PipelineShots from primary video track clips of a PrevisSequence. */
export function buildPipelineShotsFromPrevis(
  sequence: PrevisSequence,
  pipeline: AnimationPipeline,
  scenes: readonly Scene[],
  ids: () => string = newId,
): PipelineShot[] {
  const primaryTrack = sequence.tracks.find((track) => track.kind === 'video')
  if (!primaryTrack) return []
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]))
  const existingCodes = new Set(pipeline.shots.map((shot) => shot.code.toLowerCase()))
  const existingFrameIds = new Set(pipeline.shots.map((shot) => shot.storyboardFrameId).filter(Boolean))

  const clips = sequence.clips
    .filter((clip) => clip.trackId === primaryTrack.id)
    .sort((a, b) => a.startSec - b.startSec)

  const created: PipelineShot[] = []
  clips.forEach((clip, index) => {
    if (clip.storyboardFrameId && existingFrameIds.has(clip.storyboardFrameId)) return
    const scene = clip.sceneId ? sceneById.get(clip.sceneId) : undefined
    const seq = sequenceCodeForScene(scene, 'SQ01')
    const code = shotCodeFromParts(seq, index, clip.shotNumber)
    if (existingCodes.has(code.toLowerCase())) return
    existingCodes.add(code.toLowerCase())
    created.push({
      id: ids(),
      code,
      sequence: seq,
      ...(clip.sceneId ? { sceneId: clip.sceneId } : {}),
      ...(clip.storyboardFrameId ? { storyboardFrameId: clip.storyboardFrameId } : {}),
      title: clip.name.trim() || `Shot ${index + 1}`,
      frames: secondsToFrames(clip.durationSec, sequence.fps),
      complexity: 'medium',
      assetElementIds: scene ? [...scene.elementIds] : [],
      tasks: [],
      notes: clip.notes,
    })
  })
  return created
}

/** Build missing AssetPipelineEntry rows from accepted project breakdown elements. */
export function buildPipelineAssetsFromElements(
  project: Pick<Project, 'elements' | 'categories'>,
  pipeline: AnimationPipeline,
): AssetPipelineEntry[] {
  const tracked = new Set(pipeline.assets.map((entry) => entry.elementId))
  const created: AssetPipelineEntry[] = []
  for (const element of project.elements) {
    if (element.status !== 'accepted') continue
    if (tracked.has(element.id)) continue
    created.push({
      elementId: element.id,
      assetType: inferAssetTypeFromCategories(element, project.categories),
      complexity: 'medium',
      tasks: [],
      notes: element.notes,
    })
  }
  return created
}
