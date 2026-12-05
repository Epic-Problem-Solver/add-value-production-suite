// Adapted from piersdeseilligny/betterfountain/src/afterwriting-parser.ts at 4f109ec1575c6ceb508a82310969f256cb41a0f7. MIT. (c) 2018 Piers Deseilligny.
// Adapted from piersdeseilligny/betterfountain/src/token.ts at 4f109ec1575c6ceb508a82310969f256cb41a0f7. MIT. (c) 2018 Piers Deseilligny.
// vscode, the config loader, and the HTML preview are not included. Classification, dual dialogue, and the emphasis lexer are.

import { newId } from '../model/ids'
import type { ImportIssue, IntExt, Scene, Script } from '../model/types'

/** Scene headings, cues, and emphasis. Names follow betterfountain's `regex` table. */
export const fountainRegex = {
  titleKey:
    /^(title|credit|authors|author|source|notes|draft date|date|watermark|contact info|contact|revision|copyright|font|tl|tc|tr|cc|br|bl|header|footer)\s*:\s*(.*)$/i,
  sceneHeading:
    /^[ \t]*([.](?![.])|(?:[*]{0,3}_?)(?:int|ext|est|int[.]?\/ext|i[.]?\/e)[. ])(.+?)(#[-.0-9a-z]+#)?$/i,
  bareHeading: /^[ \t]*(?:[*]{0,3}_?)(?:int[.]?\/ext|i[.]?\/e|int|ext|est)\.?\s*$/i,
  sceneNumber: /\s*#([-.0-9a-z]+)#[ \t]*$/i,
  character:
    /^[ \t]*(?![#!]|(\[\[)|(SUPERIMPOSE:))(((?!@)[^\p{Ll}\r\n]*?\p{Lu}[^\p{Ll}\r\n]*?)|((@)[^\r\n]*?))(\(.*\))?(\s*\^)?$/u,
  parenthetical: /^[ \t]*\(.+\)$/,
  transition: /^[ \t]*((?:FADE (?:TO BLACK|OUT)|CUT TO BLACK)\.|.+ TO:|TO:)$/,
  centered: /^[ \t]*>\s*.+\s*<\s*$/,
  forcedTransition: /^[ \t]*>\s*.+$/,
  synopsis: /^[ \t]*=(?!=+)\s*(.*)$/,
  section: /^[ \t]*(#+)(?: *)(.*)/,
  pageBreak: /^[ \t]*={3,}\s*$/,
  lineBreak: /^ {2,}$/,
  noteInline: /(?:\[{2}(?!\[+))([\s\S]+?)(?:\]{2}(?!\]+))/g,
  boldItalicUnderline: /(_{1}\*{3}(?=.+\*{3}_{1})|\*{3}_{1}(?=.+_{1}\*{3}))(.+?)(\*{3}_{1}|_{1}\*{3})/g,
  boldUnderline: /(_{1}\*{2}(?=.+\*{2}_{1})|\*{2}_{1}(?=.+_{1}\*{2}))(.+?)(\*{2}_{1}|_{1}\*{2})/g,
  italicUnderline: /(?:_{1}\*{1}(?=.+\*{1}_{1})|\*{1}_{1}(?=.+_{1}\*{1}))(.+?)(\*{1}_{1}|_{1}\*{1})/g,
  boldItalic: /(\*{3}(?=.+\*{3}))(.+?)(\*{3})/g,
  bold: /(\*{2}(?=.+\*{2}))(.+?)(\*{2})/g,
  italic: /(\*{1}(?=.+\*{1}))(.+?)(\*{1})/g,
  underline: /(_{1}(?=.+_{1}))(.+?)(_{1})/g,
}

export interface FountainParse {
  script: Script
  scenes: Scene[]
  /** Speaking characters in order of first cue, extensions stripped. */
  characters: string[]
  /** Speaking characters per scene, same order as `scenes`. */
  sceneCharacters: string[][]
  /** Dual-dialogue pairs per scene, left cue then the cue marked with ^. */
  dual: [string, string][][]
}

interface Draft {
  rawHeading: string
  number: string
  intExt: IntExt
  set: string
  timeOfDay: string
  heading: string
  lineStart: number
  lineEnd: number
  synopsis: string[]
  characters: string[]
  dual: [string, string][]
  hasContent: boolean
}

/**
 * Parse Fountain into a script and scenes.
 * `pageStart`, `eighths`, and `importReport.pageCount` stay 0 until pagination (step 2.6).
 * Line numbers are 1-based.
 */
export function parseFountain(source: string, ids: () => string = newId): FountainParse {
  const lines = splitLines(source)
  const stripped = stripComments(lines)
  const titlePage: Record<string, string> = {}
  const issues: ImportIssue[] = []
  const drafts: Draft[] = []
  const characters: string[] = []
  const known = new Set<string>()
  let titleOpen = false
  let titleLocked = false
  let titleKey: string | undefined
  let inDialogue = false
  let draft: Draft | undefined
  let lastSpeaker: string | undefined
  let nextAuto = 1
  const usedNumbers = new Set<string>()

  const takeNumber = (explicit: string | undefined): string => {
    if (explicit) {
      usedNumbers.add(explicit)
      const numeric = /^(\d+)/.exec(explicit)
      if (numeric?.[1]) nextAuto = Math.max(nextAuto, Number(numeric[1]) + 1)
      return explicit
    }
    while (usedNumbers.has(String(nextAuto))) nextAuto += 1
    const number = String(nextAuto)
    usedNumbers.add(number)
    nextAuto += 1
    return number
  }

  const close = (endLine: number) => {
    if (!draft) return
    draft.lineEnd = Math.max(draft.lineStart, endLine)
    if (!draft.hasContent) {
      issues.push({ line: draft.lineStart, kind: 'empty-scene', text: draft.rawHeading })
    }
    drafts.push(draft)
    draft = undefined
    inDialogue = false
    lastSpeaker = undefined
  }

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index] ?? ''
    const text = stripped[index] ?? ''
    const lineNo = index + 1

    if (isBlank(text)) {
      inDialogue = false
      if (titleOpen) {
        titleOpen = false
        titleLocked = true
      }
      continue
    }

    if (!titleLocked && !titleOpen && readTitle(text)) {
      titleOpen = true
    }

    if (titleOpen) {
      const title = readTitle(text)
      if (title) {
        titleKey = title.key
        appendTitle(titlePage, title.key, title.value)
        continue
      }
      if (!fountainRegex.sceneHeading.test(text) && !fountainRegex.bareHeading.test(text)) {
        if (titleKey) appendTitle(titlePage, titleKey, text.trim())
        continue
      }
      titleOpen = false
      titleLocked = true
    }

    if (inDialogue) {
      if (draft) draft.hasContent = true
      continue
    }

    const heading = readHeading(text)
    if (heading) {
      titleLocked = true
      close(lineNo - 1)
      const number = takeNumber(heading.explicit)
      draft = {
        rawHeading: raw.trim(),
        number,
        intExt: heading.intExt,
        set: heading.set,
        timeOfDay: heading.timeOfDay,
        heading: heading.heading,
        lineStart: lineNo,
        lineEnd: lineNo,
        synopsis: [],
        characters: [],
        dual: [],
        hasContent: false,
      }
      continue
    }

    if (fountainRegex.bareHeading.test(text)) {
      titleLocked = true
      issues.push({ line: lineNo, kind: 'unreadable-heading', text: raw.trim() })
      continue
    }

    if (text.startsWith('!')) {
      titleLocked = true
      if (draft) draft.hasContent = true
      continue
    }

    if (fountainRegex.centered.test(text) || fountainRegex.forcedTransition.test(text)) {
      titleLocked = true
      if (draft && fountainRegex.centered.test(text)) draft.hasContent = true
      continue
    }

    if (fountainRegex.transition.test(text) || fountainRegex.pageBreak.test(text) || fountainRegex.section.test(text)) {
      titleLocked = true
      continue
    }

    const synopsis = fountainRegex.synopsis.exec(text)
    if (synopsis) {
      titleLocked = true
      const note = (synopsis[1] ?? '').trim()
      if (draft && note) {
        draft.synopsis.push(note)
        draft.hasContent = true
      }
      continue
    }

    if (fountainRegex.character.test(text) && nextIsDialogue(stripped, index)) {
      titleLocked = true
      const cue = cueParts(text)
      if (cue.name && draft) {
        const kind = extensionKind(cue.extension)
        if (kind && !known.has(cue.name)) {
          issues.push({ line: lineNo, kind, text: raw.trim() })
        }
        if (!known.has(cue.name)) {
          known.add(cue.name)
          characters.push(cue.name)
        }
        if (!draft.characters.includes(cue.name)) draft.characters.push(cue.name)
        if (cue.dual && lastSpeaker) draft.dual.push([lastSpeaker, cue.name])
        lastSpeaker = cue.name
        draft.hasContent = true
        inDialogue = true
      }
      continue
    }

    titleLocked = true
    if (draft) draft.hasContent = true
  }

  close(lines.length)

  issues.sort((a, b) => a.line - b.line || a.kind.localeCompare(b.kind))
  const scenes = drafts.map((item) => toScene(item, ids()))
  return {
    script: {
      source: 'fountain',
      fountain: source,
      titlePage,
      locked: false,
      importReport: { sceneCount: scenes.length, pageCount: 0, issues },
    },
    scenes,
    characters,
    sceneCharacters: drafts.map((item) => item.characters),
    dual: drafts.map((item) => item.dual),
  }
}

/** Emphasis and notes, from betterfountain's `lexer`. Action keeps surrounding spaces. */
export function fountainLexer(value: string, type: string): string {
  if (!value) return value
  let text = value
    .replace(reset(fountainRegex.noteInline), '<span class="note">$1</span>')
    .replace(/\\\*/g, '[star]')
    .replace(/\\_/g, '[underline]')
    .replace(/\n/g, '<br />')
  const styles: { pattern: RegExp; replacement: string }[] = [
    { pattern: fountainRegex.boldItalicUnderline, replacement: '<span class="bold italic underline">$2</span>' },
    { pattern: fountainRegex.boldUnderline, replacement: '<span class="bold underline">$2</span>' },
    { pattern: fountainRegex.italicUnderline, replacement: '<span class="italic underline">$2</span>' },
    { pattern: fountainRegex.boldItalic, replacement: '<span class="bold italic">$2</span>' },
    { pattern: fountainRegex.bold, replacement: '<span class="bold">$2</span>' },
    { pattern: fountainRegex.italic, replacement: '<span class="italic">$2</span>' },
    { pattern: fountainRegex.underline, replacement: '<span class="underline">$2</span>' },
  ]
  for (const style of styles) text = text.replace(reset(style.pattern), style.replacement)
  text = text.replace(/\[star\]/g, '*').replace(/\[underline\]/g, '_')
  return type === 'action' ? text : text.trim()
}

function reset(pattern: RegExp): RegExp {
  pattern.lastIndex = 0
  return pattern
}

export function splitLines(source: string): string[] {
  const text = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source
  if (text.length === 0) return []
  const ended = /\r\n|\r|\n$/.test(text)
  const lines = text.split(/\r\n|\r|\n/)
  if (ended) lines.pop()
  return lines
}

function stripComments(lines: string[]): string[] {
  let depth = 0
  return lines.map((line) => {
    let out = ''
    let index = 0
    while (index < line.length) {
      if (line.startsWith('/*', index)) {
        depth += 1
        index += 2
        continue
      }
      if (depth > 0 && line.startsWith('*/', index)) {
        depth -= 1
        index += 2
        continue
      }
      if (depth === 0) out += line[index] ?? ''
      index += 1
    }
    return out
  })
}

function isBlank(text: string): boolean {
  return text.trim().length === 0 && !fountainRegex.lineBreak.test(text)
}

function readTitle(text: string): { key: string; value: string } | undefined {
  const match = fountainRegex.titleKey.exec(text.trim())
  if (!match?.[1]) return undefined
  return { key: match[1].toLowerCase(), value: (match[2] ?? '').trim() }
}

function appendTitle(titlePage: Record<string, string>, key: string, value: string) {
  const existing = titlePage[key]
  if (!existing) titlePage[key] = value
  else if (value) titlePage[key] = `${existing}\n${value}`
}

function readHeading(text: string): {
  heading: string
  intExt: IntExt
  set: string
  timeOfDay: string
  explicit?: string
} | undefined {
  const match = fountainRegex.sceneHeading.exec(text)
  if (!match) return undefined
  const number = fountainRegex.sceneNumber.exec(text)
  const explicit = number?.[1]
  const cleaned = text
    .trim()
    .replace(/^\./, '')
    .replace(fountainRegex.sceneNumber, '')
    .trim()
  const heading = cleaned.toUpperCase()
  const body = heading.replace(/^(INT\.?\/EXT\.?|I\.?\/E\.?|INT\.?|EXT\.?|EST\.?)\s+/, '').trim()
  const parts = body.split(/\s+[–—−-]\s+/)
  const timeOfDay = parts.length > 1 ? (parts[parts.length - 1] ?? '').trim() : ''
  const set = (parts.length > 1 ? parts.slice(0, -1).join(' - ') : body).trim()
  return { heading, intExt: classifyIntExt(heading), set, timeOfDay, explicit }
}

function classifyIntExt(heading: string): IntExt {
  if (/^(INT\.?\/EXT|I\.?\/E)\b/.test(heading)) return 'INT/EXT'
  if (/^(EXT|EST)\b/.test(heading)) return 'EXT'
  if (/^INT\b/.test(heading)) return 'INT'
  return 'INT'
}

function nextIsDialogue(lines: string[], index: number): boolean {
  const next = lines[index + 1]
  if (next === undefined) return false
  if (next.trim().length === 0) return fountainRegex.lineBreak.test(next)
  return true
}

function cueParts(line: string): { name: string; extension: string; dual: boolean } {
  let text = line.trim().replace(/^@\s*/, '')
  const dual = /\^\s*$/.test(text)
  if (dual) text = text.replace(/\s*\^\s*$/, '').trim()
  const extensionMatch = text.match(/\(([^)]*)\)\s*$/)
  const extension = extensionMatch?.[1]?.trim() ?? ''
  const name = text.replace(/\s*\([^)]*\)\s*$/, '').trim()
  return { name, extension, dual }
}

function extensionKind(extension: string): 'cont-d' | 'odd-cue' | null {
  const compact = extension.toUpperCase().replace(/[^A-Z]/g, '')
  if (compact === 'CONTD' || compact === 'CONTINUED') return 'cont-d'
  if (compact === 'VO' || compact === 'OS') return 'odd-cue'
  return null
}

function toScene(draft: Draft, id: string): Scene {
  return {
    id,
    number: draft.number,
    omitted: false,
    intExt: draft.intExt,
    set: draft.set,
    timeOfDay: draft.timeOfDay,
    heading: draft.heading,
    lineStart: draft.lineStart,
    lineEnd: draft.lineEnd,
    pageStart: 0,
    eighths: 0,
    synopsis: draft.synopsis.join('\n'),
    notes: '',
    elementIds: [],
    highlights: [],
  }
}
