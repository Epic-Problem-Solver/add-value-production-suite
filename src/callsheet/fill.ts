import {
  episodesOnScenes,
  formatSceneCode,
  type DayEpisodeBreakdown,
} from '../model/episodes'
import type { CallSheet, CallSheetPatch, CallTime, Element, Project, Scene } from '../model/types'
import { castByIds, castOnScene } from '../schedule/cast'
import { shootDays, type DayItem, type ShootDay } from '../schedule/days'

export interface DayLine {
  key: string
  text: string
}

export interface DayCast {
  id: string
  castId: number
  name: string
}

export interface DayFill {
  scenes: DayLine[]
  cast: DayCast[]
  locationIds: string[]
  agenda: DayLine[]
  contactIds: string[]
  episodes: DayEpisodeBreakdown[]
}

type CastMember = Element & { castId: number }

/** Scenes, cast, locations, agenda, and contact ids for one shoot day. Null when that day is gone. */
export function dayFill(project: Project, dayId: string): DayFill | null {
  const day = shootDays(project).find((item) => item.dayId === dayId)
  if (!day) return null
  const cast = castOnDay(project, day)
  const dayScenes = day.items
    .filter((item): item is Extract<DayItem, { kind: 'scene' }> => item.kind === 'scene')
    .map((item) => sceneOf(project, item.sceneId))
    .filter((scene): scene is Scene => Boolean(scene && !scene.omitted))
  return {
    scenes: sceneLines(project, day),
    cast: cast.map((member) => ({ id: member.id, castId: member.castId, name: member.name })),
    locationIds: locationIdsOf(project, day),
    agenda: agendaOf(day),
    contactIds: contactIdsOf(project, cast),
    episodes: episodesOnScenes(project, dayScenes),
  }
}

/** Keeps a saved call when the contact is still on the project. New contacts start with an empty time. */
export function nextCalls(existing: readonly CallTime[], contactIds: readonly string[]): CallTime[] {
  const byId = new Map<string, CallTime>()
  for (const call of existing) {
    if (!byId.has(call.contactId)) byId.set(call.contactId, call)
  }
  return contactIds.map((contactId) => byId.get(contactId) ?? { contactId, time: '' })
}

export function nextLocationIds(derived: readonly string[]): string[] {
  return [...derived]
}

/** Patch calls and location ids only when the shoot day no longer matches the sheet. */
export function callSheetPatch(sheet: CallSheet, fill: DayFill): CallSheetPatch | null {
  const calls = nextCalls(sheet.calls, fill.contactIds)
  const locationIds = nextLocationIds(fill.locationIds)
  const patch: CallSheetPatch = {}
  if (!sameCalls(sheet.calls, calls)) patch.calls = calls
  if (!sameIds(sheet.locationIds, locationIds)) patch.locationIds = locationIds
  if (patch.calls === undefined && patch.locationIds === undefined) return null
  return patch
}

function sceneLines(project: Project, day: ShootDay): DayLine[] {
  const lines: DayLine[] = []
  day.items.forEach((item, index) => {
    if (item.kind === 'manual') {
      lines.push({ key: `manual:${index}`, text: item.title })
      return
    }
    if (item.kind !== 'scene') return
    const scene = sceneOf(project, item.sceneId)
    if (!scene || scene.omitted) return
    lines.push({ key: scene.id, text: `${formatSceneCode(project, scene)} ${scene.heading}`.trim() })
  })
  return lines
}

function agendaOf(day: ShootDay): DayLine[] {
  const lines: DayLine[] = []
  day.items.forEach((item, index) => {
    if (item.kind !== 'banner') return
    lines.push({ key: `banner:${index}`, text: item.text })
  })
  return lines
}

function locationIdsOf(project: Project, day: ShootDay): string[] {
  const seen = new Set<string>()
  const ids: string[] = []
  for (const item of day.items) {
    if (item.kind !== 'scene') continue
    const scene = sceneOf(project, item.sceneId)
    if (!scene || scene.omitted || !scene.locationId || seen.has(scene.locationId)) continue
    if (!project.locations.some((location) => location.id === scene.locationId)) continue
    seen.add(scene.locationId)
    ids.push(scene.locationId)
  }
  return ids
}

function castOnDay(project: Project, day: ShootDay): CastMember[] {
  const seen = new Set<string>()
  const found: CastMember[] = []
  for (const item of day.items) {
    for (const member of membersOf(project, item)) {
      if (seen.has(member.id)) continue
      seen.add(member.id)
      found.push(member)
    }
  }
  found.sort((left, right) => {
    if (left.castId !== right.castId) return left.castId - right.castId
    return left.name.localeCompare(right.name)
  })
  return found
}

function membersOf(project: Project, item: DayItem): CastMember[] {
  if (item.kind === 'banner') return []
  if (item.kind === 'manual') return castByIds(project, item.castIds)
  const scene = sceneOf(project, item.sceneId)
  if (!scene || scene.omitted) return []
  return castOnScene(project, scene)
}

function contactIdsOf(project: Project, cast: readonly CastMember[]): string[] {
  const rank = new Map(cast.map((member) => [member.id, member.castId]))
  const linked: { contactId: string; castId: number; index: number }[] = []
  project.contacts.forEach((ref, index) => {
    if (!ref.castElementId) return
    const castId = rank.get(ref.castElementId)
    if (castId === undefined) return
    linked.push({ contactId: ref.contactId, castId, index })
  })
  linked.sort((left, right) => left.castId - right.castId || left.index - right.index)
  const seen = new Set<string>()
  const ids: string[] = []
  for (const row of linked) {
    if (seen.has(row.contactId)) continue
    seen.add(row.contactId)
    ids.push(row.contactId)
  }
  for (const ref of project.contacts) {
    if (seen.has(ref.contactId)) continue
    seen.add(ref.contactId)
    ids.push(ref.contactId)
  }
  return ids
}

function sceneOf(project: Project, sceneId: string): Scene | undefined {
  return project.scenes.find((scene) => scene.id === sceneId)
}

function sameCalls(left: readonly CallTime[], right: readonly CallTime[]): boolean {
  if (left.length !== right.length) return false
  return left.every((call, index) => call === right[index])
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false
  return left.every((id, index) => id === right[index])
}
