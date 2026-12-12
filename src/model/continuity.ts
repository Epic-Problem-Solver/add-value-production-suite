import type { ContinuityEntry, Element, Id, PrepStatus, Project, Scene } from './types'

export interface StoryDayColumn {
  storyDay: string
  label: string
  headerText: string
  scenes: Scene[]
  presentCastIds: Set<Id>
}

export function effectivePrepStatus(element: Pick<Element, 'prepStatus'>): PrepStatus {
  return element.prepStatus ?? 'needed'
}

export function sceneElementIds(scene: Scene): Set<Id> {
  const ids = new Set<Id>(scene.elementIds)
  for (const highlight of scene.highlights) {
    if (!highlight.lost) ids.add(highlight.elementId)
  }
  return ids
}

export function elementSceneNumbers(project: Project, elementId: Id): string[] {
  const numbers: string[] = []
  for (const scene of project.scenes) {
    if (scene.omitted) continue
    if (sceneElementIds(scene).has(elementId)) numbers.push(scene.number)
  }
  return numbers
}

export function castElementsForContinuity(project: Project): Element[] {
  const castCategoryIds = new Set(
    project.categories
      .filter(
        (category) =>
          category.id === 'builtin-cast' || category.name.trim().toLowerCase() === 'cast',
      )
      .map((category) => category.id),
  )
  return project.elements
    .filter(
      (element) =>
        element.castId !== undefined ||
        element.categoryIds.some((categoryId) => castCategoryIds.has(categoryId)),
    )
    .sort(
      (a, b) =>
        (a.castId ?? Number.MAX_SAFE_INTEGER) - (b.castId ?? Number.MAX_SAFE_INTEGER) ||
        a.name.localeCompare(b.name),
    )
}

export function formatStoryDayLabel(storyDay: string): string {
  const trimmed = storyDay.trim()
  if (/^\d+$/.test(trimmed)) return `Day ${trimmed}`
  return trimmed
}

function numericRank(value: string): number | null {
  const match = /\d+/.exec(value)
  return match ? Number(match[0]) : null
}

export function compareStoryDays(left: string, right: string): number {
  const leftNum = numericRank(left)
  const rightNum = numericRank(right)
  if (leftNum !== null && rightNum !== null && leftNum !== rightNum) {
    return leftNum - rightNum
  }
  if (leftNum !== null && rightNum === null) return -1
  if (leftNum === null && rightNum !== null) return 1
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' })
}

export function storyDaysForContinuity(
  project: Project,
  extraDays: readonly string[] = [],
): StoryDayColumn[] {
  const canonical = new Map<string, string>()
  const scenesByKey = new Map<string, Scene[]>()

  const register = (raw: string | undefined): string | null => {
    const trimmed = raw?.trim() ?? ''
    if (!trimmed) return null
    const key = trimmed.toLowerCase()
    if (!canonical.has(key)) canonical.set(key, trimmed)
    return key
  }

  for (const scene of project.scenes) {
    if (scene.omitted) continue
    const key = register(scene.storyDay)
    if (!key) continue
    const list = scenesByKey.get(key)
    if (list) list.push(scene)
    else scenesByKey.set(key, [scene])
  }

  for (const entry of project.continuity ?? []) {
    register(entry.storyDay)
  }

  for (const extra of extraDays) {
    register(extra)
  }

  const keys = [...canonical.keys()].sort((a, b) =>
    compareStoryDays(canonical.get(a) ?? a, canonical.get(b) ?? b),
  )

  return keys.map((key) => {
    const storyDay = canonical.get(key) ?? key
    const label = formatStoryDayLabel(storyDay)
    const scenes = scenesByKey.get(key) ?? []
    const presentCastIds = new Set<Id>()
    for (const scene of scenes) {
      for (const id of sceneElementIds(scene)) presentCastIds.add(id)
    }
    const headerText =
      scenes.length > 0 ? `${label} (Sc ${scenes.map((scene) => scene.number).join(', ')})` : label
    return {
      storyDay,
      label,
      headerText,
      scenes,
      presentCastIds,
    }
  })
}

export function findContinuityEntry(
  project: Project,
  elementId: Id,
  storyDay: string,
): ContinuityEntry | undefined {
  const key = storyDay.trim().toLowerCase()
  return (project.continuity ?? []).find(
    (entry) => entry.elementId === elementId && entry.storyDay.trim().toLowerCase() === key,
  )
}
