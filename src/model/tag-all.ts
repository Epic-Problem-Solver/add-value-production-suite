import { occurrenceOf, resolveHighlightRanges, sceneBody } from './tag'
import type { AtomicCommand, Command, Id, Project } from './types'

export interface TagAllOptions {
  phrase?: string
  wholeWord?: boolean
}

export interface TagAllMatch {
  key: string
  sceneId: Id
  sceneNumber: string
  sceneHeading: string
  quote: string
  occurrence: number
  lineNumber: number
  lineText: string
  start: number
  end: number
}

const wordCharRe = /[\p{L}\p{N}_]/u

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && ch.length > 0 && wordCharRe.test(ch)
}

function lineInfoAt(body: string, offset: number): { lineOffset: number; lineText: string } {
  let lineOffset = 0
  let lineStart = 0
  for (let index = 0; index < offset; index += 1) {
    if (body.charCodeAt(index) === 10) {
      lineOffset += 1
      lineStart = index + 1
    }
  }
  const nextBreak = body.indexOf('\n', lineStart)
  const lineEnd = nextBreak < 0 ? body.length : nextBreak
  return {
    lineOffset,
    lineText: body.slice(lineStart, lineEnd).trim(),
  }
}

/**
 * Scan every non-omitted scene in `project.script.fountain` for occurrences of
 * `options.phrase` (defaulting to the element's name) that are not yet tagged
 * for `elementId`. Computes exact `quote` and 1-based `occurrence` per scene so
 * each match resolves cleanly through `findOccurrence` and `apply({ type: 'tag' })`.
 */
export function findUntaggedOccurrences(
  project: Project,
  elementId: Id,
  options: TagAllOptions = {},
): TagAllMatch[] {
  if (!project.script) return []
  const element = project.elements.find((item) => item.id === elementId)
  const phrase = (options.phrase ?? element?.name ?? '').trim()
  if (!phrase) return []

  const wholeWord = options.wholeWord ?? true
  const needle = phrase.toLowerCase()
  const needleLength = needle.length
  const startsWithWord = isWordChar(phrase[0])
  const endsWithWord = isWordChar(phrase[phrase.length - 1])
  const fountain = project.script.fountain
  const matches: TagAllMatch[] = []

  for (const scene of project.scenes) {
    if (scene.omitted) continue
    const body = sceneBody(fountain, scene)
    if (!body) continue
    const lowerBody = body.toLowerCase()
    const existingRanges = resolveHighlightRanges(body, scene.highlights).filter(
      (range) => range.elementId === elementId,
    )
    const exactHighlightKeys = new Set(
      scene.highlights
        .filter((highlight) => highlight.elementId === elementId)
        .map((highlight) => `${highlight.quote}\0${highlight.occurrence}`),
    )

    let from = 0
    while (from <= lowerBody.length - needleLength) {
      const at = lowerBody.indexOf(needle, from)
      if (at < 0) break
      const end = at + needleLength

      if (wholeWord) {
        if (startsWithWord && at > 0 && isWordChar(body[at - 1])) {
          from = at + 1
          continue
        }
        if (endsWithWord && end < body.length && isWordChar(body[end])) {
          from = at + 1
          continue
        }
      }
      from = end

      const quote = body.slice(at, end)
      if (quote.trim().length === 0) continue
      const occurrence = occurrenceOf(body, quote, at)
      if (occurrence < 1) continue

      const exactKey = `${quote}\0${occurrence}`
      if (exactHighlightKeys.has(exactKey)) continue
      if (existingRanges.some((range) => range.start < end && range.end > at)) continue

      const { lineOffset, lineText } = lineInfoAt(body, at)
      matches.push({
        key: `${scene.id}\0${quote}\0${occurrence}`,
        sceneId: scene.id,
        sceneNumber: scene.number,
        sceneHeading: scene.heading,
        quote,
        occurrence,
        lineNumber: scene.lineStart + lineOffset,
        lineText,
        start: at,
        end,
      })
    }
  }

  return matches
}

/** Build a single batch command so Ctrl+Z undoes the entire Tag-All in one step. */
export function buildTagAllCommand(
  elementId: Id,
  matches: readonly Pick<TagAllMatch, 'sceneId' | 'quote' | 'occurrence'>[],
): Command | null {
  if (matches.length === 0) return null
  const commands: AtomicCommand[] = matches.map((match) => ({
    type: 'tag',
    sceneId: match.sceneId,
    elementId,
    quote: match.quote,
    occurrence: match.occurrence,
  }))
  return { type: 'batch', commands }
}
