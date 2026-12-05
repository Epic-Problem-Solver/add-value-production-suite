import type { Strip } from '../model/types'
import { isNight } from './paper'

export type StripSortKey = 'set' | 'int-ext' | 'day-night' | 'cast'

type SceneSort = {
  id: string
  set: string
  intExt: string
  timeOfDay: string
  elementIds: readonly string[]
}

type ElementSort = {
  id: string
  name: string
  castId?: number
}

/** Sort scene and manual strips inside each day, and in the boneyard. Day breaks and banners stay put. */
export function sortScheduleStrips(
  strips: readonly Strip[],
  scenes: readonly SceneSort[],
  elements: readonly ElementSort[],
  key: StripSortKey,
): Strip[] {
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]))
  const elementById = new Map(elements.map((element) => [element.id, element]))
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
    movable.sort((left, right) => compareStrips(left, right, key, sceneById, elementById))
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
  key: StripSortKey,
  scenes: Map<string, SceneSort>,
  elements: Map<string, ElementSort>,
): number {
  return sortValue(left, key, scenes, elements).localeCompare(sortValue(right, key, scenes, elements))
}

function sortValue(
  strip: Strip,
  key: StripSortKey,
  scenes: Map<string, SceneSort>,
  elements: Map<string, ElementSort>,
): string {
  if (strip.kind === 'manual') {
    if (key === 'set') return strip.title
    if (key === 'cast') return castNames(strip.castIds, elements)
    return ''
  }
  if (strip.kind !== 'scene') return ''
  const scene = scenes.get(strip.sceneId)
  if (!scene) return ''
  if (key === 'set') return scene.set
  if (key === 'int-ext') return scene.intExt
  if (key === 'day-night') return isNight(scene.timeOfDay) ? 'night' : 'day'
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
