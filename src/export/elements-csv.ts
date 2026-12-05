// Elements report. Columns are this app's own. StudioBinder import is a later step.
// Categories and scene numbers are separated with "; " so a name can still contain a comma.

import { fileSave } from 'browser-fs-access'
import { stripWindowsName } from '../files/name'
import type { Project } from '../model'

const header = ['Name', 'Categories', 'Cast ID', 'Notes', 'Source', 'Status', 'Scenes']

function cell(value: string): string {
  if (/[",\r\n]/.test(value) || value.startsWith(' ') || value.endsWith(' ')) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

function categoryNames(project: Project, categoryIds: readonly string[]): string {
  return categoryIds
    .map((categoryId) => project.categories.find((category) => category.id === categoryId)?.name)
    .filter((name): name is string => name !== undefined)
    .join('; ')
}

function sceneNumbers(project: Project, elementId: string): string {
  return project.scenes
    .filter(
      (scene) =>
        scene.elementIds.includes(elementId) ||
        scene.highlights.some((highlight) => highlight.elementId === elementId),
    )
    .map((scene) => scene.number)
    .join('; ')
}

export function elementsCsv(project: Project): string {
  const lines = [header.join(',')]
  for (const element of project.elements) {
    lines.push(
      [
        element.name,
        categoryNames(project, element.categoryIds),
        element.castId === undefined ? '' : String(element.castId),
        element.notes,
        element.source,
        element.status,
        sceneNumbers(project, element.id),
      ]
        .map(cell)
        .join(','),
    )
  }
  return `${lines.join('\n')}\n`
}

export function elementsCsvName(title: string): string {
  const cleaned = stripWindowsName(title).replace(/[. ]+$/g, '').trim()
  const base = cleaned.length > 0 ? cleaned : 'project'
  return `${base} elements.csv`
}

export async function saveElementsCsv(project: Project): Promise<'saved' | 'aborted'> {
  try {
    await fileSave(new Blob([elementsCsv(project)], { type: 'text/csv' }), {
      description: 'CSV',
      extensions: ['.csv'],
      mimeTypes: ['text/csv'],
      id: 'avps-elements-csv',
      fileName: elementsCsvName(project.title),
    })
    return 'saved'
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError') return 'aborted'
    throw error
  }
}
