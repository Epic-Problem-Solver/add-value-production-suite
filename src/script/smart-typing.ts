import { fountainRegex, parseFountain, type FountainParse } from '../import/fountain'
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

export interface AutocompleteContext {
  knownCharacters: readonly string[]
  knownSets: readonly string[]
}

const HEADING_PREFIXES = ['INT. ', 'EXT. ', 'INT./EXT. ', 'EXT./INT. ', 'I/E. ']
const TIMES_OF_DAY = ['DAY', 'NIGHT', 'CONTINUOUS', 'LATER', 'DAWN', 'DUSK', 'MOMENTS LATER', 'SAME']
const EXTENSIONS = ['(V.O.)', '(O.S.)', "(CONT'D)", '(O.C.)', '(PRE-LAP)']
const PARTIAL_HEADING_PREFIX_RE =
  /^(?:I|IN|INT\.?|E|EX|EXT\.?|ES|EST\.?|I\/|I\/E\.?|INT\.?\/(?:E|EX|EXT\.?)?|EXT\.?\/(?:I|IN|INT\.?)?)$/i

/**
 * Determine whether a standalone uppercase line (with no dialogue below it yet)
 * should be treated as a Character cue. Avoids jarring jumps to center on the
 * first capital letter of an action sentence ("A", "I", "T") or while typing
 * a scene heading prefix ("IN", "INT", "INT.", "EX", "EXT", "EXT.").
 */
export function isStandaloneCharacterCue(trimmed: string): boolean {
  if (!trimmed) return false
  if (trimmed.startsWith('@')) return true
  if (trimmed !== trimmed.toUpperCase()) return false
  if (PARTIAL_HEADING_PREFIX_RE.test(trimmed)) return false
  const upperLetters = trimmed.match(/\p{Lu}/gu)
  return (upperLetters?.length ?? 0) >= 2
}

/** Precompute known character names and sets from a Fountain draft + project for O(1) autocomplete lookups. */
export function buildAutocompleteContext(
  fountain: string,
  project: Project,
  preParsed?: FountainParse,
): AutocompleteContext {
  const parsed = preParsed ?? parseFountain(fountain)
  return {
    knownCharacters: collectKnownCharacters(parsed.characters, project),
    knownSets: collectKnownSets(
      parsed.scenes.map((scene) => scene.set),
      project.scenes.map((scene) => scene.set),
    ),
  }
}

function readLineBoundsAt(text: string, pos: number): { start: number; end: number; trimmed: string } {
  const start = pos <= 0 ? 0 : text.lastIndexOf('\n', pos - 1) + 1
  const nextNl = text.indexOf('\n', pos)
  const end = nextNl < 0 ? text.length : nextNl
  return { start, end, trimmed: text.slice(start, end).trim() }
}

function readPrevLineBounds(text: string, currentLineStart: number): { start: number; end: number; trimmed: string } | null {
  if (currentLineStart <= 0) return null
  const end = currentLineStart - 1
  const start = end <= 0 ? 0 : text.lastIndexOf('\n', end - 1) + 1
  return { start, end, trimmed: text.slice(start, end).trim() }
}

function readNextLineTrimmed(text: string, currentLineEnd: number): string {
  if (currentLineEnd >= text.length) return ''
  const nextStart = currentLineEnd + 1
  const nextNl = text.indexOf('\n', nextStart)
  const nextEnd = nextNl < 0 ? text.length : nextNl
  return text.slice(nextStart, nextEnd).trim()
}

function findTitlePageEndOffset(text: string): number {
  let pos = 0
  const len = text.length
  while (pos < len) {
    const nl = text.indexOf('\n', pos)
    const end = nl < 0 ? len : nl
    const line = text.slice(pos, end)
    if (line.trim().length > 0) {
      if (!fountainRegex.titleKey.test(line)) return -1
      let scanPos = nl < 0 ? len : nl + 1
      let blockEnd = end
      while (scanPos < len) {
        const nextNl = text.indexOf('\n', scanPos)
        const nextEnd = nextNl < 0 ? len : nextNl
        if (text.slice(scanPos, nextEnd).trim().length === 0) break
        blockEnd = nextEnd
        if (nextNl < 0) break
        scanPos = nextNl + 1
      }
      return blockEnd
    }
    if (nl < 0) break
    pos = nl + 1
  }
  return -1
}

/** Locate line boundaries (character offsets) and classify the Fountain element at `cursor` without splitting the entire script. */
export function classifyCursorLine(text: string, cursor: number): CursorLineInfo {
  const safeCursor = Math.max(0, Math.min(cursor, text.length))
  const lineStart = safeCursor <= 0 ? 0 : text.lastIndexOf('\n', safeCursor - 1) + 1
  const nextNewline = text.indexOf('\n', safeCursor)
  const lineEnd = nextNewline < 0 ? text.length : nextNewline
  const lineText = text.slice(lineStart, lineEnd)

  let lineIndex = 0
  let nl = text.indexOf('\n')
  while (nl !== -1 && nl < lineStart) {
    lineIndex += 1
    nl = text.indexOf('\n', nl + 1)
  }

  // Determine whether the cursor is in the leading title-page header block (scans only the top header).
  const titleEndOffset = findTitlePageEndOffset(text)
  if (titleEndOffset >= 0 && lineStart <= titleEndOffset) {
    return { kind: 'title-page', lineIndex, lineStart, lineEnd, lineText, inDialogue: false }
  }

  // Walk preceding lines backwards ONLY until the previous blank line to detect active dialogue context.
  let sawCharacterAbove = false
  let prev = readPrevLineBounds(text, lineStart)
  const prevLineTrimmed = prev ? prev.trimmed : ''
  while (prev) {
    if (!prev.trimmed) break
    if (fountainRegex.sceneHeading.test(prev.trimmed) || fountainRegex.transition.test(prev.trimmed)) {
      sawCharacterAbove = false
      break
    }
    const above = readPrevLineBounds(text, prev.start)
    if ((!above || !above.trimmed) && fountainRegex.character.test(prev.trimmed)) {
      sawCharacterAbove = true
      break
    }
    prev = above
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
  const nextLineTrimmed = readNextLineTrimmed(text, lineEnd)
  if (
    !prevLineTrimmed &&
    fountainRegex.character.test(trimmed) &&
    (nextLineTrimmed.length > 0 || isStandaloneCharacterCue(trimmed))
  ) {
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

  let prefix = ''
  if (target === 'character') {
    const prev = readPrevLineBounds(text, info.lineStart)
    if (prev && prev.trimmed.length > 0) {
      prefix = '\n'
    }
  }

  const nextText = `${text.slice(0, info.lineStart)}${prefix}${nextLine}${text.slice(info.lineEnd)}`
  return { text: nextText, cursor: info.lineStart + prefix.length + cursorOffset }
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

  const atLineEnd = start >= info.lineStart + info.lineText.trimEnd().length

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
  context?: AutocompleteContext,
): AutocompleteState | null {
  const safeCursor = Math.max(0, Math.min(cursor, text.length))
  const local = readLineBoundsAt(text, safeCursor)
  const typed = text.slice(local.start, safeCursor)
  const trimmed = typed.trimStart()
  if (trimmed.length === 0) return null

  const info = classifyCursorLine(text, safeCursor)
  if (info.kind === 'title-page' || info.kind === 'note') return null

  const leadSpaces = typed.length - trimmed.length
  const replaceBase = info.lineStart + leadSpaces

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
      replaceEnd: safeCursor,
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
        replaceEnd: safeCursor,
      }))
      return items.length > 0 ? { category: 'time-of-day', items } : null
    }

    // 3. Known sets after INT. / EXT.
    const setPrefix = afterPrefix.toUpperCase()
    const knownSets =
      context?.knownSets ??
      collectKnownSets(
        parseFountain(text).scenes.map((s) => s.set),
        project.scenes.map((s) => s.set),
      )
    const setStart = replaceBase + (trimmed.length - afterPrefix.length)
    const items = knownSets
      .filter((set) => set.toUpperCase().startsWith(setPrefix) && set.toUpperCase() !== setPrefix)
      .slice(0, 8)
      .map((set) => ({
        label: set,
        detail: 'Set',
        insertText: `${set} - `,
        replaceStart: setStart,
        replaceEnd: safeCursor,
      }))
    return items.length > 0 ? { category: 'set', items } : null
  }

  // 4. Scene heading prefix ("I", "IN", "INT", "E", "EX", "EXT") when on a fresh paragraph line.
  const prevLine = readPrevLineBounds(text, info.lineStart)?.trimmed ?? ''
  const upperTyped = trimmed.toUpperCase()
  if (!info.inDialogue && !prevLine && upperTyped.length <= 9) {
    const matchingPrefixes = HEADING_PREFIXES.filter(
      (prefix) => prefix.startsWith(upperTyped) && prefix.trim() !== upperTyped,
    )
    const knownCharacters =
      context?.knownCharacters ?? collectKnownCharacters(parseFountain(text).characters, project)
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
          replaceEnd: safeCursor,
        })),
        ...matchingChars.map((name) => ({
          label: name,
          detail: 'Character',
          insertText: name,
          replaceStart: replaceBase,
          replaceEnd: safeCursor,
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
          replaceEnd: safeCursor,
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
