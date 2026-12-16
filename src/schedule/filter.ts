import type { IntExt, Scene, Strip } from '../model/types'
import { isNight } from './paper'

export type FilterMode = 'highlight' | 'isolate'

export interface StripFilter {
  castId: string
  locationId: string
  elementId: string
  intExt: '' | IntExt
  dayNight: '' | 'day' | 'night'
  storyDay: string
  episodeId?: string
  blockEpisodeIds?: readonly string[]
}

export const emptyStripFilter: StripFilter = {
  castId: '',
  locationId: '',
  elementId: '',
  intExt: '',
  dayNight: '',
  storyDay: '',
  episodeId: '',
}

export function hasActiveFilter(filter: StripFilter): boolean {
  return (
    filter.castId !== '' ||
    filter.locationId !== '' ||
    filter.elementId !== '' ||
    filter.intExt !== '' ||
    filter.dayNight !== '' ||
    filter.storyDay !== '' ||
    Boolean(filter.episodeId) ||
    Boolean(filter.blockEpisodeIds && filter.blockEpisodeIds.length > 0)
  )
}

export function stripMatchesFilter(
  strip: Strip,
  scene: Scene | null,
  filter: StripFilter,
): boolean {
  if (!hasActiveFilter(filter)) return true
  if (strip.kind === 'day' || strip.kind === 'banner') return true

  if (strip.kind === 'manual') {
    if (
      filter.locationId ||
      filter.intExt ||
      filter.dayNight ||
      filter.storyDay ||
      filter.episodeId ||
      (filter.blockEpisodeIds && filter.blockEpisodeIds.length > 0)
    ) {
      return false
    }
    if (filter.castId && !strip.castIds.includes(filter.castId)) return false
    if (filter.elementId && !strip.castIds.includes(filter.elementId)) return false
    return true
  }

  if (!scene) return false

  if (filter.episodeId && scene.episodeId !== filter.episodeId) return false
  if (filter.blockEpisodeIds && filter.blockEpisodeIds.length > 0) {
    if (!scene.episodeId || !filter.blockEpisodeIds.includes(scene.episodeId)) return false
  }

  if (filter.intExt && scene.intExt !== filter.intExt) return false

  if (filter.dayNight) {
    const night = isNight(scene.timeOfDay)
    if (filter.dayNight === 'night' && !night) return false
    if (filter.dayNight === 'day' && night) return false
  }

  if (filter.locationId && scene.locationId !== filter.locationId) return false

  if (filter.storyDay && (scene.storyDay?.trim() ?? '') !== filter.storyDay) return false

  const ids = allSceneElementIds(scene)
  if (filter.castId && !ids.has(filter.castId)) return false
  if (filter.elementId && !ids.has(filter.elementId)) return false

  return true
}

function allSceneElementIds(scene: Scene): Set<string> {
  const ids = new Set(scene.elementIds)
  for (const highlight of scene.highlights) {
    if (!highlight.lost) ids.add(highlight.elementId)
  }
  return ids
}
