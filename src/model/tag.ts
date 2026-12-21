import { parseFountain, splitLines } from '../import/fountain'
import { paginate } from '../paginate/paginate'
import { profileForPaper } from '../paginate/profiles'
import { activeEpisodeScenes } from './episodes'
import { newId } from './ids'
import type { Highlight, Id, Project, Scene, Script } from './types'

/** Where `quote` sits for this occurrence. `-1` when that occurrence is gone. */
export function findOccurrence(text: string, quote: string, occurrence: number): number {
  if (quote.length === 0 || occurrence < 1) return -1
  let from = 0
  let seen = 0
  while (from <= text.length) {
    const at = text.indexOf(quote, from)
    if (at < 0) return -1
    seen += 1
    if (seen === occurrence) return at
    from = at + quote.length
  }
  return -1
}

/** 1-based count of `quote` at or before `start`. */
export function occurrenceOf(text: string, quote: string, start: number): number {
  if (quote.length === 0) return 0
  let count = 0
  let from = 0
  while (from <= text.length) {
    const at = text.indexOf(quote, from)
    if (at < 0 || at > start) break
    count += 1
    from = at + quote.length
  }
  return count
}

export function sceneBody(fountain: string, scene: Scene): string {
  const lines = splitLines(fountain)
  return lines.slice(scene.lineStart - 1, scene.lineEnd).join('\n')
}

export interface TextSlice {
  text: string
  elementId?: Id
}

export interface HighlightRange {
  start: number
  end: number
  elementId: Id
}

/** Resolve all active highlight ranges once per scene body. Sorted by start, then end. */
export function resolveHighlightRanges(sceneText: string, highlights: readonly Highlight[]): HighlightRange[] {
  const ranges: HighlightRange[] = []
  for (const highlight of highlights) {
    if (highlight.lost) continue
    const at = findOccurrence(sceneText, highlight.quote, highlight.occurrence)
    if (at < 0) continue
    ranges.push({ start: at, end: at + highlight.quote.length, elementId: highlight.elementId })
  }
  ranges.sort((a, b) => a.start - b.start || a.end - b.end)
  return ranges
}

/** Slice one line using pre-resolved highlight ranges. Overlaps keep the earlier tag. */
export function sliceLineWithRanges(
  lineStart: number,
  lineLength: number,
  sceneText: string,
  ranges: readonly HighlightRange[],
): TextSlice[] {
  const lineEnd = lineStart + lineLength
  const slices: TextSlice[] = []
  let cursor = lineStart
  for (const range of ranges) {
    if (range.start >= lineEnd) break
    if (range.end <= cursor) continue
    const start = Math.max(range.start, cursor)
    const end = Math.min(range.end, lineEnd)
    if (end <= start) continue
    if (start > cursor) slices.push({ text: sceneText.slice(cursor, start) })
    slices.push({ text: sceneText.slice(start, end), elementId: range.elementId })
    cursor = end
  }
  if (cursor < lineEnd) slices.push({ text: sceneText.slice(cursor, lineEnd) })
  return slices
}

/** One source line, with tag ranges that fall on it. Overlaps keep the earlier tag. */
export function lineSlices(
  lineStart: number,
  line: string,
  sceneText: string,
  highlights: readonly Highlight[],
): TextSlice[] {
  return sliceLineWithRanges(lineStart, line.length, sceneText, resolveHighlightRanges(sceneText, highlights))
}

export function retargetHighlights(highlights: readonly Highlight[], text: string): Highlight[] {
  return highlights.map((highlight) => {
    if (findOccurrence(text, highlight.quote, highlight.occurrence) < 0) return { ...highlight, lost: true }
    if (!highlight.lost) return highlight
    const next = { ...highlight }
    delete next.lost
    return next
  })
}

function lineEnding(source: string): string {
  if (source.includes('\r\n')) return '\r\n'
  if (source.includes('\r')) return '\r'
  return '\n'
}

export function replaceSceneBody(fountain: string, scene: Scene, body: string): string {
  const bom = fountain.charCodeAt(0) === 0xfeff ? '\uFEFF' : ''
  const ending = lineEnding(fountain)
  const lines = splitLines(fountain)
  const bodyLines = body.length === 0 ? [] : body.split(/\r\n|\r|\n/)
  const next = [...lines.slice(0, scene.lineStart - 1), ...bodyLines, ...lines.slice(scene.lineEnd)]
  let joined = next.join(ending)
  if (/\r\n|\r|\n$/.test(fountain)) joined += ending
  return bom + joined
}

function headingPairs(oldScenes: Scene[], newScenes: Scene[]): Array<[number, number]> {
  const n = oldScenes.length
  const m = newScenes.length
  const scores: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      const row = scores[i]
      const left = oldScenes[i]
      const right = newScenes[j]
      if (!row) continue
      const down = scores[i + 1]?.[j] ?? 0
      const across = row[j + 1] ?? 0
      if (left && right && left.heading === right.heading) row[j] = (scores[i + 1]?.[j + 1] ?? 0) + 1
      else row[j] = Math.max(down, across)
    }
  }
  const pairs: Array<[number, number]> = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    const left = oldScenes[i]
    const right = newScenes[j]
    if (left && right && left.heading === right.heading) {
      pairs.push([i, j])
      i += 1
      j += 1
    } else if ((scores[i + 1]?.[j] ?? 0) >= (scores[i]?.[j + 1] ?? 0)) i += 1
    else j += 1
  }
  return pairs
}

function matchScenes(oldScenes: Scene[], newScenes: Scene[], locked: boolean): Map<number, Scene> {
  const used = new Set<string>()
  const pairs = new Map<number, Scene>()
  if (locked) {
    newScenes.forEach((scene, index) => {
      const found = oldScenes.find((old) => !used.has(old.id) && old.number === scene.number)
      if (!found) return
      used.add(found.id)
      pairs.set(index, found)
    })
  }
  const oldLeft = oldScenes.filter((scene) => !used.has(scene.id))
  const newLeft = newScenes
    .map((scene, index) => ({ scene, index }))
    .filter((item) => !pairs.has(item.index))
  for (const [oldAt, newAt] of headingPairs(
    oldLeft,
    newLeft.map((item) => item.scene),
  )) {
    const previous = oldLeft[oldAt]
    const fresh = newLeft[newAt]
    if (!previous || !fresh) continue
    pairs.set(fresh.index, previous)
  }
  return pairs
}

function keepScene(previous: Scene, fresh: Scene, locked: boolean, text: string): Scene {
  const next: Scene = {
    ...fresh,
    id: previous.id,
    number: locked ? previous.number : fresh.number,
    omitted: previous.omitted,
    synopsis: previous.synopsis,
    notes: previous.notes,
    elementIds: [...previous.elementIds],
    highlights: retargetHighlights(previous.highlights, text),
  }
  if (previous.episodeId) next.episodeId = previous.episodeId
  if (previous.locationId) next.locationId = previous.locationId
  if (previous.storyDay) next.storyDay = previous.storyDay
  if (previous.estPrepMin !== undefined) next.estPrepMin = previous.estPrepMin
  if (previous.estShootMin !== undefined) next.estShootMin = previous.estShootMin
  if (previous.storyTagIds && previous.storyTagIds.length > 0) {
    next.storyTagIds = [...previous.storyTagIds]
  }
  return next
}

/**
 * Replace the fountain and match scenes back.
 * A locked script keeps scene numbers. A tag stays when its quote is still there.
 */
export function reviseScript(project: Project, fountain: string, ids: () => Id = newId): { script: Script; scenes: Scene[] } {
  if (!project.script) throw new Error('There is no script to edit.')
  const parsed = parseFountain(fountain, ids)
  const map = paginate(fountain, profileForPaper(project.settings.paper))
  const pdf = project.script.source === 'pdf'
  const measured =
    map.scenes.length === parsed.scenes.length
      ? parsed.scenes.map((scene, index) => {
          const pages = map.scenes[index]
          if (!pages) return scene
          return {
            ...scene,
            eighths: pages.eighths,
            pageStart: pdf ? scene.pageStart : pages.pageStart,
          }
        })
      : parsed.scenes
  const pairs = matchScenes(activeEpisodeScenes(project), measured, project.script.locked)
  const scenes = measured.map((fresh, index) => {
    const previous = pairs.get(index)
    if (!previous) return fresh
    return keepScene(previous, fresh, project.script?.locked ?? false, sceneBody(fountain, fresh))
  })
  const pageCount =
    pdf || map.scenes.length !== parsed.scenes.length
      ? project.script.importReport.pageCount
      : map.pageCount
  return {
    script: {
      ...project.script,
      fountain,
      titlePage: parsed.script.titlePage,
      importReport: { ...parsed.script.importReport, pageCount },
    },
    scenes,
  }
}

export function reviseSceneText(
  project: Project,
  sceneId: Id,
  body: string,
  ids: () => Id = newId,
): { script: Script; scenes: Scene[] } {
  if (!project.script) throw new Error('There is no script to edit.')
  const scene = project.scenes.find((item) => item.id === sceneId)
  if (!scene) throw new Error('That scene is not in the script.')
  return reviseScript(project, replaceSceneBody(project.script.fountain, scene, body), ids)
}
