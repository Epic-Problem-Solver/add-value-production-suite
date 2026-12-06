import type { Element, Project } from '../model/types'
import { castByIds, castOnScene } from './cast'
import { shootDays, type ShootDay } from './days'

export type DoodCode = 'SW' | 'W' | 'WF' | 'SWF' | 'H'

export interface DoodDay {
  dayId: string
  number: number
  label: string
}

export interface DoodRow {
  castId: number
  name: string
  codes: (DoodCode | '')[]
}

export interface DoodChart {
  days: DoodDay[]
  rows: DoodRow[]
}

/** One cell per cast member per shoot day. A day between their first and last with no work is H. */
export function doodChart(project: Project): DoodChart {
  const days = shootDays(project)
  const worked = new Map<string, { element: Element & { castId: number }; days: Set<number> }>()
  days.forEach((day, index) => {
    const seen = new Set<string>()
    for (const person of peopleOn(project, day)) {
      if (seen.has(person.id)) continue
      seen.add(person.id)
      const row = worked.get(person.id)
      if (row) row.days.add(index)
      else worked.set(person.id, { element: person, days: new Set([index]) })
    }
  })
  const rows = [...worked.values()]
    .map((row) => ({
      castId: row.element.castId,
      name: row.element.name,
      codes: codesFor(days.length, row.days),
    }))
    .sort(byCast)
  return {
    days: days.map((day) => ({ dayId: day.dayId, number: day.number, label: day.label })),
    rows,
  }
}

function peopleOn(project: Project, day: ShootDay): (Element & { castId: number })[] {
  const people: (Element & { castId: number })[] = []
  for (const item of day.items) {
    if (item.kind === 'banner') continue
    if (item.kind === 'manual') {
      people.push(...castByIds(project, item.castIds))
      continue
    }
    const scene = project.scenes.find((candidate) => candidate.id === item.sceneId)
    if (!scene) continue
    people.push(...castOnScene(project, scene))
  }
  return people
}

function codesFor(count: number, worked: Set<number>): (DoodCode | '')[] {
  const indexes = [...worked].sort((left, right) => left - right)
  const first = indexes[0]
  const last = indexes[indexes.length - 1]
  if (first === undefined || last === undefined) return Array.from({ length: count }, () => '')
  return Array.from({ length: count }, (_, index) => codeAt(index, first, last, worked.has(index)))
}

function codeAt(index: number, first: number, last: number, on: boolean): DoodCode | '' {
  if (first === last) return on ? 'SWF' : ''
  if (index === first) return 'SW'
  if (index === last) return 'WF'
  if (index > first && index < last) return on ? 'W' : 'H'
  return ''
}

function byCast(left: { castId: number; name: string }, right: { castId: number; name: string }): number {
  if (left.castId !== right.castId) return left.castId - right.castId
  return left.name.localeCompare(right.name)
}
