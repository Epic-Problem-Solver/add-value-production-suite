import type {
  DailyProductionReport,
  GearItem,
  Project,
  Scene,
  Shot,
  TakeLog,
} from '../model/types'
import { shootDays, type ShootDay } from '../schedule/days'

export interface PlannedDayShot {
  shot: Shot
  shotListId: string
  shotListName: string
  sceneId: string
  sceneNumber: string
  sceneHeading: string
}

export interface DaySceneProgress {
  scene: Scene
  completed: boolean
  plannedShots: PlannedDayShot[]
}

export interface DprProgress {
  scheduleId: string
  day: ShootDay
  report: DailyProductionReport | undefined
  scenes: DaySceneProgress[]
  plannedShots: PlannedDayShot[]
  completedSceneIds: Set<string>
  completedShotIds: Set<string>
  scenesShot: number
  scenesTotal: number
  eighthsShot: number
  eighthsTotal: number
  shotsCompleted: number
  shotsTotal: number
}

export interface GearSummary {
  totalItems: number
  totalUnits: number
  packedItems: number
  returnedItems: number
}

/** Format an integer count of script eighths as readable pages (e.g. `5/8`, `1`, `1 3/8`, `0/8`). */
export function formatEighths(eighths: number): string {
  const safe = Math.max(0, Math.round(eighths))
  if (safe === 0) return '0/8'
  const whole = Math.floor(safe / 8)
  const rem = safe % 8
  if (whole === 0) return `${rem}/8`
  if (rem === 0) return String(whole)
  return `${whole} ${rem}/8`
}

/** Locate the saved Daily Production Report for a shoot day and schedule, if any. */
export function findDpr(
  project: Project,
  dayId: string,
  scheduleId?: string,
): DailyProductionReport | undefined {
  const targetScheduleId = scheduleId ?? project.activeScheduleId
  return (project.productionReports ?? []).find(
    (item) => item.dayId === dayId && item.scheduleId === targetScheduleId,
  )
}

/** Collect every non-omitted scheduled scene on a shoot day in stripboard order. */
export function scheduledScenesForDay(
  project: Project,
  dayId: string,
  scheduleId?: string,
): Scene[] {
  const day = shootDays(project, scheduleId).find((item) => item.dayId === dayId)
  if (!day) return []
  const byId = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const out: Scene[] = []
  const seen = new Set<string>()
  for (const item of day.items) {
    if (item.kind !== 'scene' || seen.has(item.sceneId)) continue
    const scene = byId.get(item.sceneId)
    if (!scene || scene.omitted) continue
    seen.add(scene.id)
    out.push(scene)
  }
  return out
}

/**
 * Automatically collect shots from `project.shotLists` whose `sceneId` is scheduled on `dayId`,
 * ordered by the shoot day's scene sequence, then shot list order, then shot order.
 */
export function plannedShotsForDay(
  project: Project,
  dayId: string,
  scheduleId?: string,
): PlannedDayShot[] {
  const scenes = scheduledScenesForDay(project, dayId, scheduleId)
  if (scenes.length === 0) return []
  const bySceneId = new Map<string, PlannedDayShot[]>()
  for (const scene of scenes) bySceneId.set(scene.id, [])
  const sceneLookup = new Map(scenes.map((scene) => [scene.id, scene]))

  for (const list of project.shotLists) {
    for (const shot of list.shots) {
      if (!shot.sceneId) continue
      const bucket = bySceneId.get(shot.sceneId)
      const scene = sceneLookup.get(shot.sceneId)
      if (!bucket || !scene) continue
      bucket.push({
        shot,
        shotListId: list.id,
        shotListName: list.name,
        sceneId: scene.id,
        sceneNumber: scene.number,
        sceneHeading: scene.heading,
      })
    }
  }

  const ordered: PlannedDayShot[] = []
  for (const scene of scenes) {
    const bucket = bySceneId.get(scene.id)
    if (bucket) ordered.push(...bucket)
  }
  return ordered
}

/** Calculate live on-set DPR progress totals for a shoot day. */
export function calculateDprProgress(
  project: Project,
  dayId: string,
  scheduleId?: string,
): DprProgress | null {
  const targetScheduleId = scheduleId ?? project.activeScheduleId
  const day = shootDays(project, targetScheduleId).find((item) => item.dayId === dayId)
  if (!day) return null

  const report = findDpr(project, dayId, targetScheduleId)
  const completedSceneIds = new Set(report?.completedSceneIds ?? [])
  const completedShotIds = new Set(report?.completedShotIds ?? [])

  const scenes = scheduledScenesForDay(project, dayId, targetScheduleId)
  const plannedShots = plannedShotsForDay(project, dayId, targetScheduleId)
  const shotsByScene = new Map<string, PlannedDayShot[]>()
  for (const item of plannedShots) {
    const existing = shotsByScene.get(item.sceneId)
    if (existing) existing.push(item)
    else shotsByScene.set(item.sceneId, [item])
  }

  let scenesShot = 0
  let eighthsTotal = 0
  let eighthsShot = 0

  const sceneRows: DaySceneProgress[] = scenes.map((scene) => {
    const completed = completedSceneIds.has(scene.id)
    eighthsTotal += scene.eighths
    if (completed) {
      scenesShot += 1
      eighthsShot += scene.eighths
    }
    return {
      scene,
      completed,
      plannedShots: shotsByScene.get(scene.id) ?? [],
    }
  })

  let shotsCompleted = 0
  for (const planned of plannedShots) {
    if (completedShotIds.has(planned.shot.id)) shotsCompleted += 1
  }

  return {
    scheduleId: targetScheduleId,
    day,
    report,
    scenes: sceneRows,
    plannedShots,
    completedSceneIds,
    completedShotIds,
    scenesShot,
    scenesTotal: sceneRows.length,
    eighthsShot,
    eighthsTotal,
    shotsCompleted,
    shotsTotal: plannedShots.length,
  }
}

/** Suggest the next take number for a given scene and shot number. */
export function nextTakeNumber(
  takeLogs: readonly TakeLog[],
  sceneNumber: string,
  shotNumber: string,
): string {
  const targetScene = sceneNumber.trim().toLowerCase()
  const targetShot = shotNumber.trim().toLowerCase()
  let highest = 0
  for (const take of takeLogs) {
    if (take.sceneNumber.trim().toLowerCase() !== targetScene) continue
    if (take.shotNumber.trim().toLowerCase() !== targetShot) continue
    const match = /\d+/.exec(take.takeNumber.trim())
    if (!match) continue
    const value = Number.parseInt(match[0], 10)
    if (Number.isFinite(value) && value > highest) highest = value
  }
  return String(highest + 1)
}

/** Compute live packed and returned counts for a list of gear items. */
export function summarizeGear(items: readonly GearItem[]): GearSummary {
  let totalUnits = 0
  let packedItems = 0
  let returnedItems = 0
  for (const item of items) {
    totalUnits += item.quantity
    if (item.packed) packedItems += 1
    if (item.returned) returnedItems += 1
  }
  return {
    totalItems: items.length,
    totalUnits,
    packedItems,
    returnedItems,
  }
}
