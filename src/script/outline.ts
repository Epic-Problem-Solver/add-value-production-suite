import { fountainRegex, parseFountain, splitLines, type FountainParse } from '../import/fountain'
import { paginate } from '../paginate/paginate'
import { profileForPaper } from '../paginate/profiles'
import type { EditResult } from './helpers'
import { readTitlePage } from './title-page'

export interface SceneOutlineItem {
  index: number
  number: string
  heading: string
  intExt: 'INT' | 'EXT' | 'INT/EXT'
  set: string
  timeOfDay: string
  lineStart: number
  lineEnd: number
  charStart: number
  charEnd: number
  pageStart: number
  eighths: number
  synopsis: string
  noteCount: number
}

export interface ScriptNoteItem {
  id: string
  text: string
  line: number
  charStart: number
  charEnd: number
  sceneNumber?: string
  sceneHeading?: string
}

export interface ScriptStats {
  scenes: number
  pages: number
  estimatedMinutes: number
  words: number
  characters: number
}

/** Build a scene-by-scene outline with character offsets, pagination, synopses, and note counts. */
export function extractSceneOutline(
  fountain: string,
  paper: 'letter' | 'a4',
  preParsed?: FountainParse,
): SceneOutlineItem[] {
  const parsed = preParsed ?? parseFountain(fountain)
  const map = paginate(fountain, profileForPaper(paper))
  const lineStarts = computeLineStartOffsets(fountain)
  const notes = extractInlineNotes(fountain, parsed)

  let noteCursor = 0
  return parsed.scenes.map((scene, index) => {
    const measured = map.scenes[index]
    const charStart = lineStarts[scene.lineStart - 1] ?? 0
    const nextScene = parsed.scenes[index + 1]
    const charEnd = nextScene ? (lineStarts[nextScene.lineStart - 1] ?? fountain.length) : fountain.length
    let noteCount = 0
    while (noteCursor < notes.length && notes[noteCursor]!.line < scene.lineStart) {
      noteCursor += 1
    }
    let scan = noteCursor
    while (scan < notes.length && notes[scan]!.line <= scene.lineEnd) {
      noteCount += 1
      scan += 1
    }
    noteCursor = scan

    return {
      index,
      number: scene.number,
      heading: scene.heading,
      intExt: scene.intExt,
      set: scene.set,
      timeOfDay: scene.timeOfDay,
      lineStart: scene.lineStart,
      lineEnd: scene.lineEnd,
      charStart,
      charEnd,
      pageStart: measured?.pageStart ?? 1,
      eighths: measured?.eighths ?? 1,
      synopsis: scene.synopsis,
      noteCount,
    }
  })
}

/** Move a scene block cleanly from `fromIndex` to `toIndex`, preserving title page, preamble, and # section headers verbatim. */
export function reorderScenesInFountain(
  fountain: string,
  fromIndex: number,
  toIndex: number,
): string {
  const parsed = parseFountain(fountain)
  const count = parsed.scenes.length
  if (
    count < 2 ||
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= count ||
    toIndex >= count
  ) {
    return fountain
  }

  const lines = splitLines(fountain)
  const trailingNewline = /\r\n|\r|\n$/.test(fountain)
  const firstSceneStart = Math.max(0, (parsed.scenes[0]?.lineStart ?? 1) - 1)
  const sceneLineMap = new Map<number, number>()
  parsed.scenes.forEach((scene, index) => {
    sceneLineMap.set(Math.max(0, scene.lineStart - 1), index)
  })

  // Detect any Fountain # section headers after the title page so they stay anchored and aren't swallowed by a preceding scene.
  const { bodyLineStart } = readTitlePage(fountain)
  const minIdx = Math.max(0, bodyLineStart - 1)
  const markers: Array<{ kind: 'section' | 'scene'; lineIndex: number }> = []
  let commentDepth = 0
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? ''
    if (raw.includes('/*')) commentDepth += 1
    if (commentDepth === 0 && i >= minIdx) {
      if (sceneLineMap.has(i)) {
        markers.push({ kind: 'scene', lineIndex: i })
      } else if (fountainRegex.section.test(raw.trim())) {
        markers.push({ kind: 'section', lineIndex: i })
      }
    }
    if (commentDepth > 0 && raw.includes('*/')) commentDepth = Math.max(0, commentDepth - 1)
  }

  const firstMarkerLine = markers[0]?.lineIndex ?? firstSceneStart
  const preamble = lines.slice(0, firstMarkerLine)
  const segmentBlocks = markers.map((marker, index) => {
    const nextStart = markers[index + 1] ? markers[index + 1]!.lineIndex : lines.length
    const slice = lines.slice(marker.lineIndex, nextStart)
    while (slice.length > 0 && (slice[slice.length - 1] ?? '').trim().length === 0) slice.pop()
    return { kind: marker.kind, lines: slice }
  })

  const sceneSlotIndices: number[] = []
  segmentBlocks.forEach((seg, idx) => {
    if (seg.kind === 'scene') sceneSlotIndices.push(idx)
  })
  if (sceneSlotIndices.length !== count) return fountain

  const sceneBlocks = sceneSlotIndices.map((slot) => segmentBlocks[slot]!.lines)
  const [moved] = sceneBlocks.splice(fromIndex, 1)
  if (!moved) return fountain
  sceneBlocks.splice(toIndex, 0, moved)

  sceneSlotIndices.forEach((slot, idx) => {
    segmentBlocks[slot] = { kind: 'scene', lines: sceneBlocks[idx]! }
  })

  const trimmedPreamble = [...preamble]
  while (trimmedPreamble.length > 0 && (trimmedPreamble[trimmedPreamble.length - 1] ?? '').trim().length === 0) {
    trimmedPreamble.pop()
  }

  const outLines: string[] = []
  if (trimmedPreamble.length > 0) {
    outLines.push(...trimmedPreamble, '')
  }
  segmentBlocks.forEach((seg, index) => {
    if (index > 0) outLines.push('')
    outLines.push(...seg.lines)
  })

  return outLines.join('\n') + (trailingNewline ? '\n' : '')
}

/** Set or update the Fountain `= synopsis` line immediately under the given scene heading. */
export function updateSceneSynopsisInFountain(
  fountain: string,
  sceneIndex: number,
  newSynopsis: string,
): string {
  const parsed = parseFountain(fountain)
  const scene = parsed.scenes[sceneIndex]
  if (!scene) return fountain

  const lines = splitLines(fountain)
  const trailingNewline = /\r\n|\r|\n$/.test(fountain)
  const start = Math.max(0, scene.lineStart - 1)
  let nextStart = parsed.scenes[sceneIndex + 1] ? parsed.scenes[sceneIndex + 1]!.lineStart - 1 : lines.length
  // Stop before any Fountain # section header so section-level synopses stay untouched.
  for (let i = start + 1; i < nextStart; i += 1) {
    if (fountainRegex.section.test((lines[i] ?? '').trim())) {
      nextStart = i
      break
    }
  }

  // Remove existing `= ...` synopsis lines inside this scene.
  const kept: string[] = []
  for (let i = start; i < nextStart; i += 1) {
    const line = lines[i] ?? ''
    if (i > start && fountainRegex.synopsis.test(line.trim())) continue
    kept.push(line)
  }

  const cleanLines = newSynopsis
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => `= ${line}`)

  if (cleanLines.length > 0) {
    // Insert right after the heading line (index 0 in `kept`).
    kept.splice(1, 0, ...cleanLines)
  }

  const nextAll = [...lines.slice(0, start), ...kept, ...lines.slice(nextStart)]
  return nextAll.join('\n') + (trailingNewline ? '\n' : '')
}

/** Extract all Fountain inline `[[notes]]` with exact character offsets and scene context. */
export function extractInlineNotes(fountain: string, preParsed?: FountainParse): ScriptNoteItem[] {
  if (!fountain.includes('[[')) return []
  const parsed = preParsed ?? parseFountain(fountain)
  const lineStarts = computeLineStartOffsets(fountain)
  const notes: ScriptNoteItem[] = []
  const pattern = /\[\[(?!\[)([\s\S]+?)\]\]/g
  pattern.lastIndex = 0

  let index = 0
  for (const match of fountain.matchAll(pattern)) {
    const charStart = match.index ?? 0
    const charEnd = charStart + match[0].length
    const text = (match[1] ?? '').trim()
    if (!text) continue
    const line = lineNumberForOffset(lineStarts, charStart)
    const scene = findSceneForLine(parsed.scenes, line)
    index += 1
    notes.push({
      id: `note-${index}-${charStart}`,
      text,
      line,
      charStart,
      charEnd,
      ...(scene ? { sceneNumber: scene.number, sceneHeading: scene.heading } : {}),
    })
  }
  return notes
}

/** Insert a Fountain inline `[[note]]` at the current cursor/selection. */
export function insertInlineNote(
  text: string,
  start: number,
  end: number,
  noteText = '',
): EditResult {
  const safeStart = Math.max(0, Math.min(start, text.length))
  const safeEnd = Math.max(safeStart, Math.min(end, text.length))
  const content = noteText.trim() || text.slice(safeStart, safeEnd).trim()
  const snippet = `[[${content}]]`
  const nextText = `${text.slice(0, safeStart)}${snippet}${text.slice(safeEnd)}`
  const cursor = content.length > 0 ? safeStart + snippet.length : safeStart + 2
  return { text: nextText, cursor }
}

/** Compute live script metrics: pages, estimated runtime (~1 min/page), body words, scenes, and speaking characters. */
export function computeScriptStats(
  fountain: string,
  paper: 'letter' | 'a4',
  preParsed?: FountainParse,
): ScriptStats {
  const parsed = preParsed ?? parseFountain(fountain)
  const map = paginate(fountain, profileForPaper(paper))
  const { body } = readTitlePage(fountain)
  const strippedBody =
    body.includes('[[') || body.includes('/*')
      ? body.replace(/\[\[[\s\S]*?\]\]/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ')
      : body
  let words = 0
  let inWord = false
  for (let i = 0; i < strippedBody.length; i += 1) {
    const code = strippedBody.charCodeAt(i)
    const isSpace = code <= 32 || code === 160
    if (isSpace) {
      inWord = false
    } else if (!inWord) {
      inWord = true
      words += 1
    }
  }

  return {
    scenes: parsed.scenes.length,
    pages: map.pageCount,
    estimatedMinutes: map.pageCount,
    words,
    characters: parsed.characters.length,
  }
}

/** Format whole eighths as standard screenplay fraction text (e.g., 11 -> "1 3/8"). */
export function formatEighths(eighths: number): string {
  const safe = Math.max(1, Math.round(eighths))
  const whole = Math.floor(safe / 8)
  const rem = safe % 8
  if (whole === 0) return `${rem}/8`
  if (rem === 0) return `${whole}`
  return `${whole} ${rem}/8`
}

export function computeLineStartOffsets(text: string): number[] {
  const offsets: number[] = [0]
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') offsets.push(i + 1)
  }
  return offsets
}

function lineNumberForOffset(lineStarts: readonly number[], offset: number): number {
  let lo = 0
  let hi = lineStarts.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if ((lineStarts[mid] ?? 0) <= offset) lo = mid + 1
    else hi = mid - 1
  }
  return Math.max(1, hi + 1)
}

function findSceneForLine<T extends { lineStart: number; lineEnd: number }>(
  scenes: readonly T[],
  line: number,
): T | undefined {
  let current: T | undefined
  for (const scene of scenes) {
    if (scene.lineStart <= line) current = scene
    else break
  }
  return current
}
