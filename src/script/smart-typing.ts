import { fountainRegex, parseFountain, splitLines } from '../import/fountain'
import type { Project } from '../model'
import type { EditResult } from './helpers'

export type ScriptElementKind =
  | 'scene-heading'
  | 'action'
  | 'character'
  | 'parenthetical'
  | 'dialogue'
  | 'transition'
  | 'note'
  | 'title-page'
  | 'blank'

export type ConvertibleElementKind =
  | 'scene-heading'
  | 'action'
  | 'character'
  | 'parenthetical'
  | 'dialogue'
  | 'transition'

export interface CursorLineInfo {
  kind: ScriptElementKind
  lineIndex: number
  lineStart: number
  lineEnd: number
  lineText: string
  inDialogue: boolean
}

export interface AutocompleteItem {
  label: string
  detail: string
  insertText: string
  replaceStart: number
  replaceEnd: number
}

export interface AutocompleteState {
  category: 'heading-prefix' | 'set' | 'time-of-day' | 'character' | 'extension'
  items: AutocompleteItem[]
}

const HEADING_PREFIXES = ['INT. ', 'EXT. ', 'INT./EXT. ', 'EXT./INT. ', 'I/E. ']
const TIMES_OF_DAY = ['DAY', 'NIGHT', 'CONTINUOUS', 'LATER', 'DAWN', 'DUSK', 'MOMENTS LATER', 'SAME']
const EXTENSIONS = ['(V.O.)', '(O.S.)', "(CONT'D)", '(O.C.)', '(PRE-LAP)']

/** Locate line boundaries (character offsets) and classify the Fountain element at `cursor`. */
export function classifyCursorLine(text: string, cursor: number): CursorLineInfo {
  const safeCursor = Math.max(0, Math.min(cursor, text.length))
  const lineStart = text.lastIndexOf('\n', safeCursor - 1) + 1
  const nextNewline = text.indexOf('\n', safeCursor)
  const lineEnd = nextNewline < 0 ? text.length : nextNewline
  const lineText = text.slice(lineStart, lineEnd)

  const before = text.slice(0, lineStart)
  const lineIndex = before.length === 0 ? 0 : before.split('\n').length - 1
  const lines = splitLines(text)

  // Determine whether the cursor is in the leading title-page header block.
  let titleEndLine = -1
  let firstNonBlank = 0
  while (firstNonBlank < lines.length && (lines[firstNonBlank] ?? '').trim().length === 0) {
    firstNonBlank += 1
  }
  if (firstNonBlank < lines.length && fountainRegex.titleKey.test(lines[firstNonBlank] ?? '')) {
    let idx = firstNonBlank
    while (idx < lines.length && (lines[idx] ?? '').trim().length > 0) idx += 1
    titleEndLine = idx - 1
  }

  if (titleEndLine >= 0 && lineIndex <= titleEndLine) {
    return { kind: 'title-page', lineIndex, lineStart, lineEnd, lineText, inDialogue: false }
  }

  // Walk preceding lines from the previous blank line to detect active dialogue context.
  let prevIdx = lineIndex - 1
  let sawCharacterAbove = false
  while (prevIdx >= 0) {
    const prev = (lines[prevIdx] ?? '').trim()
    if (!prev) break
    if (fountainRegex.sceneHeading.test(prev) || fountainRegex.transition.test(prev)) {
      sawCharacterAbove = false
      break
    }
    const above = prevIdx > 0 ? (lines[prevIdx - 1] ?? '').trim() : ''
    if (!above && fountainRegex.character.test(prev)) {
      sawCharacterAbove = true
      break
    }
    prevIdx -= 1
  }

  const trimmed = lineText.trim()
  if (trimmed.length === 0) {
    return { kind: 'blank', lineIndex, lineStart, lineEnd, lineText, inDialogue: sawCharacterAbove }
  }
  if (/^\[\[.*\]\]$/.test(trimmed)) {
    return { kind: 'note', lineIndex, lineStart, lineEnd, lineText, inDialogue: sawCharacterAbove }
  }
  if (fountainRegex.sceneHeading.test(trimmed)) {
    return { kind: 'scene-heading', lineIndex, lineStart, lineEnd, lineText, inDialogue: false }
  }
  if (fountainRegex.forcedTransition.test(trimmed) || fountainRegex.transition.test(trimmed)) {
    return { kind: 'transition', lineIndex, lineStart, lineEnd, lineText, inDialogue: false }
  }
  if (sawCharacterAbove) {
    if (fountainRegex.parenthetical.test(trimmed) || (trimmed.startsWith('(') && trimmed.endsWith(')'))) {
      return { kind: 'parenthetical', lineIndex, lineStart, lineEnd, lineText, inDialogue: true }
    }
    return { kind: 'dialogue', lineIndex, lineStart, lineEnd, lineText, inDialogue: true }
  }
  const prevLineTrimmed = lineIndex > 0 ? (lines[lineIndex - 1] ?? '').trim() : ''
  const nextLineTrimmed = (lines[lineIndex + 1] ?? '').trim()
  if (!prevLineTrimmed && fountainRegex.character.test(trimmed) && (nextLineTrimmed.length > 0 || trimmed === trimmed.toUpperCase())) {
    return { kind: 'character', lineIndex, lineStart, lineEnd, lineText, inDialogue: false }
  }
  return { kind: 'action', lineIndex, lineStart, lineEnd, lineText, inDialogue: false }
}

/** Convert the current line into the requested Fountain screenplay element cleanly. */
export function convertLineElement(
  text: string,
  cursor: number,
  target: ConvertibleElementKind,
  originalCase?: string,
): EditResult {
  const info = classifyCursorLine(text, cursor)
  const raw = info.lineText.trim()
  const cleaned = stripElementMarkers(raw)

  let nextLine = cleaned
  let cursorOffset = cleaned.length

  switch (target) {
    case 'scene-heading': {
      if (!cleaned) {
        nextLine = 'INT.  - DAY'
        cursorOffset = 'INT. '.length
      } else if (fountainRegex.sceneHeading.test(cleaned)) {
        nextLine = cleaned.toUpperCase()
        cursorOffset = nextLine.length
      } else {
        nextLine = `INT. ${cleaned.toUpperCase()}`
        cursorOffset = nextLine.length
      }
      break
    }
    case 'character': {
      nextLine = cleaned.toUpperCase()
      cursorOffset = nextLine.length
      break
    }
    case 'parenthetical': {
      const inner = cleaned.replace(/^\(+/, '').replace(/\)+$/, '').trim()
      nextLine = `(${inner})`
      cursorOffset = inner.length > 0 ? nextLine.length : 1
      break
    }
    case 'dialogue': {
      nextLine = cleaned.replace(/^\(+/, '').replace(/\)+$/, '').trim()
      cursorOffset = nextLine.length
      break
    }
    case 'transition': {
      if (!cleaned) {
        nextLine = '> CUT TO:'
        cursorOffset = nextLine.length
      } else {
        const upper = cleaned.toUpperCase()
        nextLine = fountainRegex.transition.test(upper) ? upper : `> ${upper}`
        cursorOffset = nextLine.length
      }
      break
    }
    case 'action': {
      if (originalCase && originalCase.trim().toUpperCase() === cleaned.toUpperCase()) {
        nextLine = originalCase
      } else if (isAllCapsText(cleaned)) {
        nextLine = toSentenceCase(cleaned)
      } else {
        nextLine = cleaned
      }
      cursorOffset = nextLine.length
      break
    }
  }

  const nextText = `${text.slice(0, info.lineStart)}${nextLine}${text.slice(info.lineEnd)}`
  return { text: nextText, cursor: info.lineStart + cursorOffset }
}

/** Final Draft / WriterDuet style Tab cycling for screenplay elements. */
export function handleSmartTab(
  text: string,
  start: number,
  end: number,
  shiftKey = false,
  originalCase?: string,
): EditResult {
  const safeStart = Math.max(0, Math.min(start, text.length))
  const safeEnd = Math.max(safeStart, Math.min(end, text.length))
  const info = classifyCursorLine(text, safeStart)
  const trimmed = info.lineText.trim()

  // Inside dialogue: Tab toggles parenthetical cleanly.
  if (info.inDialogue) {
    if (info.kind === 'parenthetical') {
      const inner = trimmed.replace(/^\(+/, '').replace(/\)+$/, '').trim()
      const nextText = `${text.slice(0, info.lineStart)}${inner}${text.slice(info.lineEnd)}`
      return { text: nextText, cursor: info.lineStart + inner.length }
    }
    const inner = trimmed.replace(/^\(+/, '').replace(/\)+$/, '').trim()
    const nextLine = `(${inner})`
    const nextText = `${text.slice(0, info.lineStart)}${nextLine}${text.slice(info.lineEnd)}`
    return { text: nextText, cursor: info.lineStart + (inner.length > 0 ? nextLine.length - 1 : 1) }
  }

  // Blank line outside dialogue: cycle blank -> INT.  -> > CUT TO: -> blank.
  if (info.kind === 'blank') {
    const snippet = shiftKey ? '> CUT TO:' : 'INT. '
    const nextText = `${text.slice(0, safeStart)}${snippet}${text.slice(safeEnd)}`
    return { text: nextText, cursor: safeStart + snippet.length }
  }

  // Non-empty line outside dialogue: cycle Action -> Character -> Scene Heading -> Transition -> Action.
  const cycle: ConvertibleElementKind[] = ['action', 'character', 'scene-heading', 'transition']
  const currentIdx = cycle.indexOf(info.kind as ConvertibleElementKind)
  const baseIdx = currentIdx >= 0 ? currentIdx : 0
  const nextIdx = (baseIdx + (shiftKey ? cycle.length - 1 : 1)) % cycle.length
  return convertLineElement(text, safeStart, cycle[nextIdx]!, originalCase)
}

/**
 * Smart Enter for natural screenplay flow:
 * - Scene Heading -> blank line + Action
 * - Character cue -> single newline into Dialogue
 * - Parenthetical -> jump past ')' + single newline into Dialogue
 * - Transition -> blank line ready for next scene
 * Returns `null` when default browser Enter should run untouched.
 */
export function handleSmartEnter(text: string, start: number, end: number): EditResult | null {
  if (start !== end) return null
  const info = classifyCursorLine(text, start)
  const trimmed = info.lineText.trim()
  if (!trimmed) return null

  const atLineEnd = start === info.lineEnd

  if (info.kind === 'parenthetical') {
    if (trimmed === '()') {
      const nextText = `${text.slice(0, info.lineStart)}${text.slice(info.lineEnd)}`
      return { text: nextText, cursor: info.lineStart }
    }
    const rightBeforeClose = start === info.lineEnd - 1 && text[start] === ')'
    if (atLineEnd || rightBeforeClose) {
      const insertAt = info.lineEnd
      const nextText = `${text.slice(0, insertAt)}\n${text.slice(insertAt)}`
      return { text: nextText, cursor: insertAt + 1 }
    }
    return null
  }

  if (!atLineEnd) return null

  if (info.kind === 'scene-heading' || info.kind === 'transition') {
    const alreadyBlankAfter = text.slice(info.lineEnd).startsWith('\n\n')
    const insertion = alreadyBlankAfter ? '\n' : '\n\n'
    const nextText = `${text.slice(0, start)}${insertion}${text.slice(end)}`
    return { text: nextText, cursor: start + insertion.length }
  }

  if (info.kind === 'character') {
    const nextText = `${text.slice(0, start)}\n${text.slice(end)}`
    return { text: nextText, cursor: start + 1 }
  }

  return null
}

/** Toggle Fountain emphasis (**bold**, *italic*, _underline_) around the current selection or cursor. */
export function wrapSelectionEmphasis(
  text: string,
  start: number,
  end: number,
  kind: 'bold' | 'italic' | 'underline',
): EditResult {
  const marker = kind === 'bold' ? '**' : kind === 'italic' ? '*' : '_'
  const len = marker.length
  const safeStart = Math.max(0, Math.min(start, text.length))
  const safeEnd = Math.max(safeStart, Math.min(end, text.length))
  const selected = text.slice(safeStart, safeEnd)

  // Unwrap if the selection itself starts & ends with the marker.
  if (selected.length >= len * 2 && selected.startsWith(marker) && selected.endsWith(marker)) {
    const inner = selected.slice(len, selected.length - len)
    const nextText = `${text.slice(0, safeStart)}${inner}${text.slice(safeEnd)}`
    return { text: nextText, cursor: safeStart + inner.length }
  }

  // Unwrap if the surrounding characters immediately outside the selection are the marker.
  const before = text.slice(Math.max(0, safeStart - len), safeStart)
  const after = text.slice(safeEnd, safeEnd + len)
  if (before === marker && after === marker && safeStart >= len) {
    const nextText = `${text.slice(0, safeStart - len)}${selected}${text.slice(safeEnd + len)}`
    return { text: nextText, cursor: safeStart - len + selected.length }
  }

  const nextText = `${text.slice(0, safeStart)}${marker}${selected}${marker}${text.slice(safeEnd)}`
  if (selected.length === 0) {
    return { text: nextText, cursor: safeStart + len }
  }
  return { text: nextText, cursor: safeStart + len + selected.length + len }
}

/** Compute contextual autocomplete suggestions at the cursor for characters, headings, sets, times, and extensions. */
export function getAutocompleteSuggestions(
  text: string,
  cursor: number,
  project: Project,
): AutocompleteState | null {
  const info = classifyCursorLine(text, cursor)
  if (info.kind === 'title-page' || info.kind === 'note') return null

  const typed = text.slice(info.lineStart, cursor)
  const trimmed = typed.trimStart()
  const leadSpaces = typed.length - trimmed.length
  const replaceBase = info.lineStart + leadSpaces

  if (trimmed.length === 0) return null

  const parsed = parseFountain(text)

  // 1. Character extension after "(" on a character-like line (e.g., "MAE (V").
  const extMatch = /^([A-Z0-9 .'-]+)\s+(\([^)]*)$/.exec(trimmed)
  if (extMatch && !info.inDialogue) {
    const partial = extMatch[2]!.toUpperCase()
    const extStart = replaceBase + typed.trimStart().lastIndexOf('(')
    const items = EXTENSIONS.filter((ext) => ext.startsWith(partial) && ext !== partial).map((ext) => ({
      label: ext,
      detail: 'Extension',
      insertText: ext,
      replaceStart: extStart,
      replaceEnd: cursor,
    }))
    return items.length > 0 ? { category: 'extension', items } : null
  }

  // 2. Time of day after " - " inside a scene heading.
  const headingPrefixMatch = /^(INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\.?\/E\.?|INT\.?|EXT\.?|EST\.?)\s+(.*)$/i.exec(
    trimmed,
  )
  if (headingPrefixMatch) {
    const afterPrefix = headingPrefixMatch[2] ?? ''
    const dashIndex = afterPrefix.lastIndexOf(' - ')
    if (dashIndex >= 0) {
      const partialTime = afterPrefix.slice(dashIndex + 3).toUpperCase()
      const timeStart = replaceBase + (trimmed.length - afterPrefix.slice(dashIndex + 3).length)
      const items = TIMES_OF_DAY.filter(
        (tod) => (partialTime.length === 0 || tod.startsWith(partialTime)) && tod !== partialTime,
      ).map((tod) => ({
        label: tod,
        detail: 'Time of day',
        insertText: tod,
        replaceStart: timeStart,
        replaceEnd: cursor,
      }))
      return items.length > 0 ? { category: 'time-of-day', items } : null
    }

    // 3. Known sets after INT. / EXT.
    const setPrefix = afterPrefix.toUpperCase()
    const knownSets = collectKnownSets(parsed.scenes.map((s) => s.set), project.scenes.map((s) => s.set))
    const setStart = replaceBase + (trimmed.length - afterPrefix.length)
    const items = knownSets
      .filter((set) => set.toUpperCase().startsWith(setPrefix) && set.toUpperCase() !== setPrefix)
      .slice(0, 8)
      .map((set) => ({
        label: set,
        detail: 'Set',
        insertText: `${set} - `,
        replaceStart: setStart,
        replaceEnd: cursor,
      }))
    return items.length > 0 ? { category: 'set', items } : null
  }

  // 4. Scene heading prefix ("I", "IN", "INT", "E", "EX", "EXT") when on a fresh paragraph line.
  const lines = splitLines(text)
  const prevLine = info.lineIndex > 0 ? (lines[info.lineIndex - 1] ?? '').trim() : ''
  const upperTyped = trimmed.toUpperCase()
  if (!info.inDialogue && !prevLine && upperTyped.length <= 9) {
    const matchingPrefixes = HEADING_PREFIXES.filter(
      (prefix) => prefix.startsWith(upperTyped) && prefix.trim() !== upperTyped,
    )
    const knownCharacters = collectKnownCharacters(parsed.characters, project)
    const matchingChars = knownCharacters
      .filter((name) => name.toUpperCase().startsWith(upperTyped) && name.toUpperCase() !== upperTyped)
      .slice(0, 6)

    if (matchingPrefixes.length > 0 && (upperTyped.length >= 2 || matchingChars.length === 0)) {
      const items: AutocompleteItem[] = [
        ...matchingPrefixes.map((prefix) => ({
          label: prefix.trim(),
          detail: 'Scene heading',
          insertText: prefix,
          replaceStart: replaceBase,
          replaceEnd: cursor,
        })),
        ...matchingChars.map((name) => ({
          label: name,
          detail: 'Character',
          insertText: name,
          replaceStart: replaceBase,
          replaceEnd: cursor,
        })),
      ].slice(0, 8)
      return items.length > 0 ? { category: 'heading-prefix', items } : null
    }

    // 5. Character cue autocomplete (uppercase or matching known character on a fresh block).
    if (matchingChars.length > 0 && (trimmed === upperTyped || upperTyped.length >= 2)) {
      return {
        category: 'character',
        items: matchingChars.map((name) => ({
          label: name,
          detail: 'Character',
          insertText: name,
          replaceStart: replaceBase,
          replaceEnd: cursor,
        })),
      }
    }
  }

  return null
}

/** Apply a chosen autocomplete suggestion at its exact replacement range. */
export function applyAutocomplete(text: string, item: AutocompleteItem): EditResult {
  const nextText = `${text.slice(0, item.replaceStart)}${item.insertText}${text.slice(item.replaceEnd)}`
  return { text: nextText, cursor: item.replaceStart + item.insertText.length }
}

function collectKnownCharacters(scriptChars: readonly string[], project: Project): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const castCategoryIds = new Set(
    project.categories.filter((cat) => cat.name.toLowerCase() === 'cast').map((cat) => cat.id),
  )
  const add = (name: string) => {
    const upper = name.trim().toUpperCase()
    if (!upper || seen.has(upper)) return
    seen.add(upper)
    out.push(upper)
  }
  for (const name of scriptChars) add(name)
  for (const element of project.elements) {
    if (element.castId !== undefined || element.categoryIds.some((id) => castCategoryIds.has(id))) {
      add(element.name)
    }
  }
  return out
}

function collectKnownSets(parsedSets: readonly string[], projectSets: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const add = (name: string) => {
    const upper = name.trim().toUpperCase()
    if (!upper || seen.has(upper)) return
    seen.add(upper)
    out.push(upper)
  }
  for (const set of parsedSets) add(set)
  for (const set of projectSets) add(set)
  return out
}

function stripElementMarkers(raw: string): string {
  return raw
    .replace(/^\.(?!\.)/, '')
    .replace(/^@\s*/, '')
    .replace(/^>\s*/, '')
    .replace(/\s*<$/, '')
    .trim()
}

function isAllCapsText(value: string): boolean {
  return /\p{Lu}/u.test(value) && !/\p{Ll}/u.test(value)
}

/** Convert an ALL-CAPS line to clean sentence case (capitalizing sentence starts and standalone "I"). */
export function toSentenceCase(value: string): string {
  const lower = value.toLowerCase()
  return lower
    .replace(/(^|[.!?]\s+)(\p{Ll})/gu, (_, prefix: string, ch: string) => `${prefix}${ch.toUpperCase()}`)
    .replace(/(^|[\s("'])i(?=[\s.,!?;:'")]|$)/g, '$1I')
}
