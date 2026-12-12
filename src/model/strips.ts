import type { Project, Scene, Strip } from './types'

/**
 * One scene strip for each scene that is still shooting.
 * A strip already on the board keeps its id and day. Manual strips, day breaks,
 * and banners stay in place. New scene strips are added at the end.
 */
export function syncedStrips(strips: readonly Strip[], scenes: readonly Scene[], ids: () => string): Strip[] {
  const live = scenes.filter((scene) => !scene.omitted)
  const liveIds = new Set(live.map((scene) => scene.id))
  const kept = new Set<string>()
  const next: Strip[] = []
  for (const strip of strips) {
    if (strip.kind !== 'scene') {
      next.push(strip)
      continue
    }
    if (!liveIds.has(strip.sceneId) || kept.has(strip.sceneId)) continue
    kept.add(strip.sceneId)
    next.push(strip)
  }
  for (const scene of live) {
    if (kept.has(scene.id)) continue
    next.push({ kind: 'scene', id: ids(), sceneId: scene.id, dayId: null })
  }
  return next
}

export function syncSceneStrips(project: Project, ids: () => string): void {
  for (const schedule of project.schedules) {
    schedule.strips = syncedStrips(schedule.strips, project.scenes, ids)
  }
}
