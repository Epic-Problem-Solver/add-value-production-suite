import type { Element, Project, Scene } from '../model/types'

export function castOnScene(project: Project, scene: Scene): (Element & { castId: number })[] {
  return project.elements.filter(isCastOn(idsOn(scene))).sort(byCast)
}

export function castByIds(project: Project, ids: readonly string[]): (Element & { castId: number })[] {
  return project.elements.filter(isCastOn(new Set(ids))).sort(byCast)
}

function isCastOn(ids: Set<string>): (element: Element) => element is Element & { castId: number } {
  return (element): element is Element & { castId: number } => ids.has(element.id) && element.castId !== undefined
}

function idsOn(scene: Scene): Set<string> {
  const ids = new Set(scene.elementIds)
  for (const highlight of scene.highlights) {
    if (!highlight.lost) ids.add(highlight.elementId)
  }
  return ids
}

function byCast(left: Element & { castId: number }, right: Element & { castId: number }): number {
  if (left.castId !== right.castId) return left.castId - right.castId
  return left.name.localeCompare(right.name)
}
