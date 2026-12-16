import { parseFountain } from '../import/fountain'
import { isEpisodicProject } from './episodes'
import type { CastTier, Element, Id, Project } from './types'

function tierRangeStart(tier: CastTier | undefined): number {
  if (tier === 'series-regular') return 1
  if (tier === 'recurring') return 101
  if (tier === 'guest-star' || tier === 'co-star' || tier === 'day-player') return 201
  return 1
}

function episodicScripts(project: Project): string[] {
  const scripts: string[] = []
  const seen = new Set<string>()
  for (const episode of project.episodes ?? []) {
    const fountain = episode.script?.fountain
    if (fountain && !seen.has(fountain)) {
      seen.add(fountain)
      scripts.push(fountain)
    }
  }
  if (project.script?.fountain && !seen.has(project.script.fountain)) {
    scripts.push(project.script.fountain)
  }
  return scripts
}

function collectSpeakingNames(fountains: readonly string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const fountain of fountains) {
    const names = parseFountain(fountain, () => 'cast-parse').characters
    for (const raw of names) {
      const name = raw.trim()
      const key = name.toLowerCase()
      if (!name || seen.has(key)) continue
      seen.add(key)
      out.push(name)
    }
  }
  return out
}

function assignEpisodicCastIds(project: Project, castCategoryId: Id, ids: () => Id): void {
  const names = collectSpeakingNames(episodicScripts(project))
  const byName = new Map<string, Element>()
  for (const element of project.elements) {
    if (!element.categoryIds.includes(castCategoryId)) continue
    const key = element.name.trim().toLowerCase()
    if (!byName.has(key)) byName.set(key, element)
  }

  for (const name of names) {
    const key = name.toLowerCase()
    if (byName.has(key)) continue
    const created: Element = {
      id: ids(),
      name,
      categoryIds: [castCategoryId],
      notes: '',
      source: 'script',
      status: 'accepted',
    }
    project.elements = [...project.elements, created]
    byName.set(key, created)
  }

  const allCast = project.elements.filter((element) => element.categoryIds.includes(castCategoryId))
  const hasTiers = allCast.some((element) => element.castTier !== undefined)

  if (!hasTiers) {
    // Preserve existing cast IDs across episodes so importing Ep 102 never scrambles Ep 101 numbers.
    const usedNumbers = new Set<number>()
    for (const element of allCast) {
      if (element.castId !== undefined) usedNumbers.add(element.castId)
    }
    let next = 1
    const takeNext = () => {
      while (usedNumbers.has(next)) next += 1
      usedNumbers.add(next)
      const assigned = next
      next += 1
      return assigned
    }
    for (const element of allCast) {
      if (element.castId === undefined) element.castId = takeNext()
    }
    return
  }

  // Tiered TV numbering: Series Regulars 1+, Recurring 101+, Guest/Co-Star/Day Player 201+
  const buckets: { start: number; items: Element[] }[] = [
    { start: 1, items: [] },
    { start: 101, items: [] },
    { start: 201, items: [] },
  ]
  for (const element of allCast) {
    const start = tierRangeStart(element.castTier)
    const bucket = buckets.find((entry) => entry.start === start) ?? buckets[2]!
    bucket.items.push(element)
  }

  const usedNumbers = new Set<number>()
  for (const bucket of buckets) {
    bucket.items.sort(
      (a, b) =>
        (a.castId ?? Number.MAX_SAFE_INTEGER) - (b.castId ?? Number.MAX_SAFE_INTEGER) ||
        a.name.localeCompare(b.name),
    )
    let cursor = bucket.start
    for (const element of bucket.items) {
      while (usedNumbers.has(cursor)) cursor += 1
      element.castId = cursor
      usedNumbers.add(cursor)
      cursor += 1
    }
  }
}

/**
 * Speaking names, in first-appearance order, become cast elements.
 * A name already in Cast keeps that element. Other cast elements are numbered after the speakers.
 * On episodic TV projects, numbering stays stable across episodes and respects TV cast tiers.
 */
export function assignCastIds(project: Project, ids: () => Id): void {
  const cast =
    project.categories.find((category) => category.id === 'builtin-cast') ??
    project.categories.find((category) => category.name.trim().toLowerCase() === 'cast')
  if (!cast) return

  if (isEpisodicProject(project)) {
    assignEpisodicCastIds(project, cast.id, ids)
    return
  }

  if (!project.script) return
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
