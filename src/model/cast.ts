import { parseFountain } from '../import/fountain'
import type { Id, Project } from './types'

/**
 * Speaking names, in first-appearance order, become cast elements.
 * A name already in Cast keeps that element. Other cast elements are numbered after the speakers.
 */
export function assignCastIds(project: Project, ids: () => Id): void {
  if (!project.script) return
  const cast =
    project.categories.find((category) => category.id === 'builtin-cast') ??
    project.categories.find((category) => category.name.trim().toLowerCase() === 'cast')
  if (!cast) return

  const names = parseFountain(project.script.fountain, () => 'cast-parse').characters
  const used = new Set<string>()
  let nextNumber = 1
  for (const name of names) {
    const key = name.trim().toLowerCase()
    const existing = project.elements.find(
      (element) =>
        !used.has(element.id) &&
        element.categoryIds.includes(cast.id) &&
        element.name.trim().toLowerCase() === key,
    )
    if (existing) {
      existing.castId = nextNumber
      used.add(existing.id)
    } else {
      const id = ids()
      project.elements = [
        ...project.elements,
        {
          id,
          name: name.trim(),
          categoryIds: [cast.id],
          castId: nextNumber,
          notes: '',
          source: 'script',
          status: 'accepted',
        },
      ]
      used.add(id)
    }
    nextNumber += 1
  }

  const rest = project.elements
    .filter((element) => element.categoryIds.includes(cast.id) && !used.has(element.id))
    .sort(
      (a, b) =>
        (a.castId ?? Number.MAX_SAFE_INTEGER) - (b.castId ?? Number.MAX_SAFE_INTEGER) ||
        a.name.localeCompare(b.name),
    )
  for (const element of rest) {
    element.castId = nextNumber
    nextNumber += 1
  }
}
