import { fountainRegex, parseFountain, splitLines } from '../import/fountain'
import { newId, type Scene, type Script } from '../model'
import { paginate } from '../paginate/paginate'
import { profileForPaper } from '../paginate/profiles'

export type HelperSnippetKind = 'scene-heading' | 'dual-dialogue' | 'intercut' | 'montage' | 'transition'

export interface EditResult {
  text: string
  cursor: number
}

export interface TextMatch {
  start: number
  end: number
}

/** Create a starter Fountain script for a brand-new project with no imported script yet. */
export function createStarterScript(
  title: string,
  paper: 'letter' | 'a4',
  ids: () => string = newId,
): { script: Script; scenes: Scene[] } {
  const safeTitle = title.trim() || 'Untitled'
  const fountain = `Title: ${safeTitle}\nCredit: Written by\nAuthor: \n\nINT. LOCATION - DAY\n\n`
  const parsed = parseFountain(fountain, ids)
  const map = paginate(fountain, profileForPaper(paper))
  const scenes = parsed.scenes.map((scene, index) => {
    const measured = map.scenes[index]
    return measured ? { ...scene, pageStart: measured.pageStart, eighths: measured.eighths } : scene
  })
  return {
    script: {
      ...parsed.script,
      source: 'fountain',
      importReport: { ...parsed.script.importReport, pageCount: map.pageCount },
    },
    scenes,
  }
}

/** Insert a Fountain formatting helper at the current selection with clean blank-line boundaries. */
export function insertHelperSnippet(
  text: string,
  start: number,
  end: number,
  kind: HelperSnippetKind,
): EditResult {
  const safeStart = Math.max(0, Math.min(start, text.length))
  const safeEnd = Math.max(safeStart, Math.min(end, text.length))
  const before = text.slice(0, safeStart)
  const after = text.slice(safeEnd)
  const lead = before.length === 0 ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  const trail = after.length === 0 ? '\n' : after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n'

  let body: string
  let offset: number
  switch (kind) {
    case 'scene-heading':
      body = 'INT.  - DAY'
      offset = 'INT. '.length
      break
    case 'dual-dialogue':
      body = 'CHARACTER ONE\nFirst line.\n\nCHARACTER TWO ^\nSecond line.'
      offset = 0
      break
    case 'intercut':
      body = 'INTERCUT - '
      offset = body.length
      break
    case 'montage':
      body = 'BEGIN MONTAGE\n\n- \n\nEND MONTAGE'
      offset = 'BEGIN MONTAGE\n\n- '.length
      break
    case 'transition':
      body = '> CUT TO:'
      offset = body.length
      break
  }

  const nextText = `${before}${lead}${body}${trail}${after}`
  return { text: nextText, cursor: before.length + lead.length + offset }
}

/**
 * Rename a speaking character across character cues (preserving extensions like (V.O.), (CONT'D), ^).
 * When `includeBody` is true, also replaces whole-word matches in action and dialogue lines.
 */
export function renameCharacterInFountain(
  fountain: string,
  fromName: string,
  toName: string,
  includeBody = false,
): { fountain: string; count: number } {
  const source = fromName.trim()
  const target = toName.trim()
  if (!source || !target) return { fountain, count: 0 }
  const sourceKey = source.toUpperCase()
  const targetUpper = target.toUpperCase()
  const lines = splitLines(fountain)
  const trailingNewline = /\r\n|\r|\n$/.test(fountain)
  let count = 0
  let inDialogue = false

  const wordRe = includeBody ? new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(source)}(?![\\p{L}\\p{N}])`, 'giu') : null

  const out = lines.map((line, index) => {
    const trimmed = line.trim()
    if (!trimmed) {
      inDialogue = false
      return line
    }
    if (fountainRegex.sceneHeading.test(trimmed)) {
      inDialogue = false
      return line
    }
    const next = (lines[index + 1] ?? '').trim()
    if (!inDialogue && fountainRegex.character.test(trimmed) && next.length > 0) {
      inDialogue = true
      const replaced = replaceCueLine(line, sourceKey, targetUpper)
      if (replaced !== line) {
        count += 1
        return replaced
      }
      return line
    }
    if (wordRe) {
      let lineHits = 0
      const replaced = line.replace(wordRe, (matched) => {
        lineHits += 1
        return matchCase(matched, target)
      })
      count += lineHits
      return replaced
    }
    return line
  })

  return {
    fountain: out.join('\n') + (trailingNewline ? '\n' : ''),
    count,
  }
}

function replaceCueLine(line: string, sourceUpper: string, targetUpper: string): string {
  const match = /^([ \t]*)(@?)([^(\r\n^]+?)([ \t]*(?:\([^)]*\)[ \t]*)*?)([ \t]*\^?[ \t]*)$/.exec(line)
  if (!match) return line
  const [, indent = '', forced = '', rawName = '', extensions = '', caret = ''] = match
  const cleaned = rawName.trim().toUpperCase()
  if (cleaned !== sourceUpper) return line
  return `${indent}${forced}${targetUpper}${extensions}${caret}`
}

function matchCase(sample: string, replacement: string): string {
  if (sample === sample.toUpperCase() && /\p{Lu}/u.test(sample)) return replacement.toUpperCase()
  if (sample === sample.toLowerCase()) return replacement.toLowerCase()
  return replacement
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function findTextMatches(text: string, query: string, matchCaseFlag = false): TextMatch[] {
  if (query.length === 0) return []
  const haystack = matchCaseFlag ? text : text.toLowerCase()
  const needle = matchCaseFlag ? query : query.toLowerCase()
  const matches: TextMatch[] = []
  let from = 0
  while (from <= haystack.length) {
    const at = haystack.indexOf(needle, from)
    if (at < 0) break
    matches.push({ start: at, end: at + query.length })
    from = at + query.length
  }
  return matches
}

export function replaceAllMatches(
  text: string,
  query: string,
  replacement: string,
  matchCaseFlag = false,
): { text: string; count: number } {
  const matches = findTextMatches(text, query, matchCaseFlag)
  if (matches.length === 0) return { text, count: 0 }
  let out = ''
  let cursor = 0
  for (const match of matches) {
    out += text.slice(cursor, match.start) + replacement
    cursor = match.end
  }
  out += text.slice(cursor)
  return { text: out, count: matches.length }
}
