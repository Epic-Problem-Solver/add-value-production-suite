import type { Element, Project, Scene } from '../model'
import { formatEighths } from '../schedule/paper'
import { renderPdf } from './engine'
import { linesSpec } from './lines'

export type BreakdownKind = 'sheets' | 'summary' | 'elements' | 'characters'

export interface BreakdownFilter {
  categoryId?: string
  sceneId?: string
}

const reportTitle: Record<BreakdownKind, string> = {
  sheets: 'Breakdown sheets',
  summary: 'Breakdown summary',
  elements: 'Element list',
  characters: 'Character list',
}

export const reportFileLabel: Record<BreakdownKind, string> = {
  sheets: 'breakdown sheets',
  summary: 'breakdown summary',
  elements: 'element list',
  characters: 'character list',
}

/** Omitted scenes stay out unless the scene filter chooses one. */
export function breakdownLines(project: Project, kind: BreakdownKind, filter: BreakdownFilter = {}): string[] {
  const chosen = active(filter)
  const body =
    kind === 'sheets'
      ? sheetLines(project, chosen)
      : kind === 'summary'
        ? summaryLines(project, chosen)
        : kind === 'elements'
          ? elementLines(project, chosen)
          : characterLines(project, chosen)
  return [reportTitle[kind], project.title, '', ...body]
}

export async function breakdownPdf(
  project: Project,
  kind: BreakdownKind,
  filter: BreakdownFilter,
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  return renderPdf(
    linesSpec({
      title: project.title,
      author: project.company,
      paper: project.settings.paper,
      fontBytes,
      lines: breakdownLines(project, kind, filter),
    }),
    'pdfmake',
  )
}

function active(filter: BreakdownFilter): BreakdownFilter {
  return {
    categoryId: filter.categoryId?.trim() || undefined,
    sceneId: filter.sceneId?.trim() || undefined,
  }
}

function sheetLines(project: Project, filter: BreakdownFilter): string[] {
  const lines: string[] = []
  for (const scene of sheetScenes(project, filter)) {
    if (lines.length > 0) lines.push('')
    lines.push(`${scene.number}  ${scene.heading}`)
    if (scene.omitted) lines.push('OMITTED')
    lines.push(`${formatEighths(scene.eighths)}  ${scene.intExt}  ${scene.timeOfDay}`)
    if (scene.set.trim()) lines.push(`Set: ${scene.set}`)
    const place = locationName(project, scene)
    if (place) lines.push(`Shoot location: ${place}`)
    if (scene.storyDay?.trim()) lines.push(`Story day: ${scene.storyDay.trim()}`)
    if (scene.synopsis.trim()) lines.push(`Synopsis: ${scene.synopsis.trim()}`)
    if (scene.notes.trim()) lines.push(`Scene notes: ${scene.notes.trim()}`)
    const elements = elementsOn(project, scene, filter.categoryId)
    for (const category of project.categories) {
      const members = elements.filter((element) => element.categoryIds.includes(category.id))
      if (members.length === 0) continue
      lines.push(`${category.letter}  ${category.name}`)
      for (const element of members) {
        const cast = element.castId === undefined ? '' : `${element.castId}  `
        lines.push(`  ${cast}${element.name}`)
      }
    }
  }
  return lines
}

function summaryLines(project: Project, filter: BreakdownFilter): string[] {
  const scenes = sheetScenes(project, filter)
  const elements = listedElements(project, filter)
  const lines = [`Scenes  ${scenes.length}`, `Elements  ${elements.length}`]
  for (const category of project.categories) {
    if (filter.categoryId && category.id !== filter.categoryId) continue
    const count = elements.filter((element) => element.categoryIds.includes(category.id)).length
    if (count === 0) continue
    lines.push(`${category.name}  ${count}`)
  }
  return lines
}

function elementLines(project: Project, filter: BreakdownFilter): string[] {
  const scenes = numberedScenes(project, filter)
  const lines = [row(['Name', 'Categories', 'Cast ID', 'Scenes'], [24, 20, 10])]
  for (const element of listedElements(project, filter)) {
    lines.push(
      row(
        [
          element.name,
          categoryNames(project, element.categoryIds),
          element.castId === undefined ? '' : String(element.castId),
          sceneNumbers(element.id, scenes),
        ],
        [24, 20, 10],
      ),
    )
  }
  return lines
}

function characterLines(project: Project, filter: BreakdownFilter): string[] {
  const scenes = numberedScenes(project, filter)
  const lines = [row(['Cast ID', 'Name', 'Scenes'], [10, 24])]
  const people = listedElements(project, filter).filter(isCast).sort(byCast)
  for (const element of people) {
    lines.push(row([String(element.castId), element.name, sceneNumbers(element.id, scenes)], [10, 24]))
  }
  return lines
}

function sheetScenes(project: Project, filter: BreakdownFilter): Scene[] {
  const scenes = project.scenes.filter((scene) => (filter.sceneId ? scene.id === filter.sceneId : !scene.omitted))
  if (!filter.categoryId) return scenes
  const categoryId = filter.categoryId
  return scenes.filter((scene) => elementsOn(project, scene, categoryId).length > 0)
}

function listedElements(project: Project, filter: BreakdownFilter): Element[] {
  const scene = filter.sceneId ? project.scenes.find((item) => item.id === filter.sceneId) : undefined
  return project.elements.filter((element) => {
    if (filter.categoryId && !element.categoryIds.includes(filter.categoryId)) return false
    if (!filter.sceneId) return true
    return scene ? idsOn(scene).has(element.id) : false
  })
}

function numberedScenes(project: Project, filter: BreakdownFilter): Scene[] {
  if (filter.sceneId) return project.scenes.filter((scene) => scene.id === filter.sceneId)
  return project.scenes.filter((scene) => !scene.omitted)
}

function elementsOn(project: Project, scene: Scene, categoryId?: string): Element[] {
  const ids = idsOn(scene)
  return project.elements.filter(
    (element) => ids.has(element.id) && (!categoryId || element.categoryIds.includes(categoryId)),
  )
}

function idsOn(scene: Scene): Set<string> {
  const ids = new Set(scene.elementIds)
  for (const highlight of scene.highlights) {
    if (!highlight.lost) ids.add(highlight.elementId)
  }
  return ids
}

function locationName(project: Project, scene: Scene): string | undefined {
  if (!scene.locationId) return undefined
  const name = project.locations.find((location) => location.id === scene.locationId)?.name.trim()
  return name ? name : undefined
}

function categoryNames(project: Project, categoryIds: readonly string[]): string {
  return categoryIds
    .map((categoryId) => project.categories.find((category) => category.id === categoryId)?.name)
    .filter((name): name is string => name !== undefined)
    .join('; ')
}

function sceneNumbers(elementId: string, scenes: readonly Scene[]): string {
  return scenes
    .filter((scene) => idsOn(scene).has(elementId))
    .map((scene) => scene.number)
    .join('; ')
}

function isCast(element: Element): element is Element & { castId: number } {
  return element.castId !== undefined
}

function byCast(left: Element & { castId: number }, right: Element & { castId: number }): number {
  if (left.castId !== right.castId) return left.castId - right.castId
  return left.name.localeCompare(right.name)
}

function row(parts: readonly string[], widths: readonly number[]): string {
  let out = ''
  parts.forEach((part, index) => {
    const width = widths[index]
    if (index === parts.length - 1 || width === undefined) out += part
    else out += part.length >= width ? `${part} ` : part.padEnd(width, ' ')
  })
  return out.trimEnd()
}
