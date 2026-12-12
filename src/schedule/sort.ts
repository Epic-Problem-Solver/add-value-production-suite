import type { Strip } from '../model/types'
import { isNight } from './paper'

export type StripSortKey = 'set' | 'location' | 'int-ext' | 'day-night' | 'cast' | 'story-day'

type SceneSort = {
  id: string
  set: string
  intExt: string
  timeOfDay: string
  elementIds: readonly string[]
  locationId?: string
  storyDay?: string
}

type ElementSort = {
  id: string
  name: string
  castId?: number
}

type LocationSort = {
  id: string
  name: string
}

/**
 * Sort scene and manual strips inside each day, and in the boneyard. Day breaks and banners stay put.
 * Accepts a single sort key or an ordered array of keys for multi-level sorting.
 */
export function sortScheduleStrips(
  strips: readonly Strip[],
  scenes: readonly SceneSort[],
  elements: readonly ElementSort[],
  key: StripSortKey | readonly StripSortKey[],
  locations: readonly LocationSort[] = [],
): Strip[] {
  const keys: readonly StripSortKey[] = Array.isArray(key) ? key : [key]
  if (keys.length === 0) return strips.slice()
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]))
  const elementById = new Map(elements.map((element) => [element.id, element]))
  const locationById = new Map(locations.map((loc) => [loc.id, loc.name]))
  const next = strips.slice()
  let start = 0
  for (let index = 0; index <= next.length; index += 1) {
    const strip = next[index]
    if (index !== next.length && strip?.kind !== 'day') continue
    const slots: number[] = []
    const movable: Strip[] = []
    for (let cursor = start; cursor < index; cursor += 1) {
      const item = next[cursor]
      if (!item || (item.kind !== 'scene' && item.kind !== 'manual')) continue
      slots.push(cursor)
      movable.push(item)
    }
    movable.sort((left, right) => compareStrips(left, right, keys, sceneById, elementById, locationById))
    slots.forEach((slot, slotIndex) => {
      const item = movable[slotIndex]
      if (item) next[slot] = item
    })
    start = index + 1
  }
  return next
}

function compareStrips(
  left: Strip,
  right: Strip,
  keys: readonly StripSortKey[],
  scenes: Map<string, SceneSort>,
  elements: Map<string, ElementSort>,
  locations: Map<string, string>,
): number {
  for (const key of keys) {
    const diff = compareByKey(left, right, key, scenes, elements, locations)
    if (diff !== 0) return diff
  }
  return 0
}

function compareByKey(
  left: Strip,
  right: Strip,
  key: StripSortKey,
  scenes: Map<string, SceneSort>,
  elements: Map<string, ElementSort>,
  locations: Map<string, string>,
): number {
  const leftVal = sortValue(left, key, scenes, elements, locations)
  const rightVal = sortValue(right, key, scenes, elements, locations)
  if (key === 'story-day') {
    const leftNum = Number(leftVal)
    const rightNum = Number(rightVal)
    if (leftVal !== '' && rightVal !== '' && Number.isFinite(leftNum) && Number.isFinite(rightNum)) {
      if (leftNum !== rightNum) return leftNum - rightNum
    }
    if (leftVal === '' && rightVal !== '') return 1
    if (leftVal !== '' && rightVal === '') return -1
  }
  return leftVal.localeCompare(rightVal)
}

function sortValue(
  strip: Strip,
  key: StripSortKey,
  scenes: Map<string, SceneSort>,
  elements: Map<string, ElementSort>,
  locations: Map<string, string>,
): string {
  if (strip.kind === 'manual') {
    if (key === 'set' || key === 'location') return strip.title
    if (key === 'cast') return castNames(strip.castIds, elements)
    return ''
  }
  if (strip.kind !== 'scene') return ''
  const scene = scenes.get(strip.sceneId)
  if (!scene) return ''
  if (key === 'set') return scene.set
  if (key === 'location') return (scene.locationId ? locations.get(scene.locationId) : undefined) ?? scene.set
  if (key === 'int-ext') return scene.intExt
  if (key === 'day-night') return isNight(scene.timeOfDay) ? 'night' : 'day'
  if (key === 'story-day') return scene.storyDay?.trim() ?? ''
  return castNames(scene.elementIds, elements)
}

function castNames(ids: readonly string[], elements: Map<string, ElementSort>): string {
  return ids
    .map((id) => elements.get(id))
    .filter((element): element is ElementSort => element !== undefined)
    .sort((left, right) => (left.castId ?? Number.MAX_SAFE_INTEGER) - (right.castId ?? Number.MAX_SAFE_INTEGER) || left.name.localeCompare(right.name))
    .map((element) => element.name)
    .join('\n')
}
