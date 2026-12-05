import type { Project, Scene, Strip } from './types'

/**
 * One scene strip for each scene that is still shooting.
 * A strip already on the board keeps its id and day. Manual strips, day breaks,
 * and banners stay in place. New scene strips are added at the end.
 */
export function syncedStrips(strips: readonly Strip[], scenes: readonly Scene[], ids: () => string): Strip[] {
  const live = scenes.filter((scene) => !scene.omitted)
  const byScene = new Map<string, Strip>()
  for (const strip of strips) {
    if (strip.kind === 'scene' && !byScene.has(strip.sceneId)) byScene.set(strip.sceneId, strip)
  }
  const wanted: Strip[] = live.map((scene) => {
    const existing = byScene.get(scene.id)
    if (existing) return existing
    return { kind: 'scene', id: ids(), sceneId: scene.id, dayId: null }
  })
  const next: Strip[] = []
  let index = 0
  for (const strip of strips) {
    if (strip.kind !== 'scene') {
      next.push(strip)
      continue
    }
    const replacement = wanted[index]
    if (!replacement) continue
    next.push(replacement)
    index += 1
  }
  while (index < wanted.length) {
    const extra = wanted[index]
    index += 1
    if (extra) next.push(extra)
  }
  return next
}

export function syncSceneStrips(project: Project, ids: () => string): void {
  for (const schedule of project.schedules) {
    schedule.strips = syncedStrips(schedule.strips, project.scenes, ids)
  }
}
