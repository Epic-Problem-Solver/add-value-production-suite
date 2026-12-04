import { layoutLines } from './liner'
import { letterProfile, type PrintProfile } from './profiles'

export interface ScenePages {
  pageStart: number
  /** Whole eighths. At least 1. */
  eighths: number
  lines: number
}

export interface PageMap {
  pageCount: number
  linesPerPage: number
  scenes: ScenePages[]
}

/** Eighths are the scene's layout lines over lines per page, times 8, rounded up. Minimum 1/8. */
export function eighthsForLines(lines: number, linesPerPage: number): number {
  if (lines <= 0) return 1
  return Math.max(1, Math.ceil((lines / linesPerPage) * 8))
}

/** Page map for a Fountain script. Letter is the default profile. */
export function paginate(source: string, profile: PrintProfile = letterProfile): PageMap {
  const lines = layoutLines(source, profile)
  const perPage = profile.linesPerPage
  const counts: number[] = []
  for (const line of lines) {
    while (counts.length <= line.sceneIndex) counts.push(0)
    const bucket = counts[line.sceneIndex]
    if (bucket !== undefined) counts[line.sceneIndex] = bucket + 1
  }
  let consumed = 0
  const scenes: ScenePages[] = counts.map((count) => {
    const pageStart = Math.floor(consumed / perPage) + 1
    consumed += count
    return { pageStart, eighths: eighthsForLines(count, perPage), lines: count }
  })
  return {
    pageCount: lines.length === 0 ? 0 : Math.ceil(lines.length / perPage),
    linesPerPage: perPage,
    scenes,
  }
}
