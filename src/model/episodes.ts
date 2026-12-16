import type { CastTier, Episode, EpisodeStatus, Id, ProductionBlock, Project, Scene } from './types'

export const EPISODE_STATUS_LABELS: Record<EpisodeStatus, string> = {
  outline: 'Outline',
  draft: 'Draft',
  prep: 'Prep',
  shooting: 'Shooting',
  post: 'Post',
  locked: 'Locked',
}

export const CAST_TIER_LABELS: Record<CastTier, string> = {
  'series-regular': 'Series Regular',
  recurring: 'Recurring',
  'guest-star': 'Guest Star',
  'co-star': 'Co-Star',
  'day-player': 'Day Player',
}

export function isEpisodicProject(project: Project | undefined): boolean {
  if (!project) return false
  return project.workspace?.format === 'episodic' || (project.episodes?.length ?? 0) > 0
}

export function projectEpisodes(project: Project | undefined): Episode[] {
  return project?.episodes ?? []
}

export function projectBlocks(project: Project | undefined): ProductionBlock[] {
  return project?.blocks ?? []
}

export function activeEpisode(project: Project | undefined): Episode | undefined {
  const episodes = projectEpisodes(project)
  if (episodes.length === 0) return undefined
  if (project?.activeEpisodeId) {
    const found = episodes.find((episode) => episode.id === project.activeEpisodeId)
    if (found) return found
  }
  return episodes[0]
}

export function episodeById(project: Project | undefined, episodeId: Id | undefined): Episode | undefined {
  if (!episodeId) return undefined
  return projectEpisodes(project).find((episode) => episode.id === episodeId)
}

export function blockById(project: Project | undefined, blockId: Id | undefined): ProductionBlock | undefined {
  if (!blockId) return undefined
  return projectBlocks(project).find((block) => block.id === blockId)
}

export function episodeLabel(episode: Pick<Episode, 'code' | 'title'>): string {
  const code = episode.code.trim()
  const title = episode.title.trim()
  if (code && title) return `${code} · ${title}`
  return code || title || 'Untitled episode'
}

export function scenesForEpisode(project: Project, episodeId: Id | undefined): Scene[] {
  if (!episodeId) return project.scenes
  return project.scenes.filter((scene) => scene.episodeId === episodeId)
}

export function activeEpisodeScenes(project: Project): Scene[] {
  const current = activeEpisode(project)
  if (!current) return project.scenes
  return project.scenes.filter((scene) => scene.episodeId === current.id || scene.episodeId === undefined)
}

export function nextEpisodeDefaults(episodes: readonly Episode[]): {
  code: string
  title: string
  seasonNumber: number
  episodeNumber: number
} {
  if (episodes.length === 0) {
    return { code: '101', title: 'Pilot', seasonNumber: 1, episodeNumber: 1 }
  }
  let maxSeason = 1
  let maxEpisodeInSeason = 0
  for (const ep of episodes) {
    const season = ep.seasonNumber ?? 1
    if (season > maxSeason) {
      maxSeason = season
      maxEpisodeInSeason = ep.episodeNumber ?? 0
    } else if (season === maxSeason) {
      maxEpisodeInSeason = Math.max(maxEpisodeInSeason, ep.episodeNumber ?? 0)
    }
  }
  const nextNumber = maxEpisodeInSeason > 0 ? maxEpisodeInSeason + 1 : episodes.length + 1
  const code = `${maxSeason}${String(nextNumber).padStart(2, '0')}`
  return {
    code,
    title: `Episode ${nextNumber}`,
    seasonNumber: maxSeason,
    episodeNumber: nextNumber,
  }
}

export function sceneEpisodePrefix(project: Project, scene: Pick<Scene, 'episodeId'>): string | undefined {
  const ep = episodeById(project, scene.episodeId)
  return ep?.code.trim() || undefined
}

export function formatSceneCode(project: Project, scene: Pick<Scene, 'episodeId' | 'number'>): string {
  const prefix = sceneEpisodePrefix(project, scene)
  return prefix ? `${prefix}-${scene.number}` : scene.number
}

export interface DayEpisodeBreakdown {
  episodeId: Id
  code: string
  title: string
  scenes: number
  eighths: number
}

export function episodesOnScenes(project: Project, scenes: readonly Scene[]): DayEpisodeBreakdown[] {
  const map = new Map<Id, DayEpisodeBreakdown>()
  const order: Id[] = []
  for (const scene of scenes) {
    if (scene.omitted || !scene.episodeId) continue
    const ep = episodeById(project, scene.episodeId)
    if (!ep) continue
    const existing = map.get(ep.id)
    if (existing) {
      existing.scenes += 1
      existing.eighths += scene.eighths
    } else {
      order.push(ep.id)
      map.set(ep.id, {
        episodeId: ep.id,
        code: ep.code,
        title: ep.title,
        scenes: 1,
        eighths: scene.eighths,
      })
    }
  }
  return order.map((id) => map.get(id)!)
}
