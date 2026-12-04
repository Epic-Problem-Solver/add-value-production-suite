import { stripWindowsName } from '../files/name'
import { newId } from '../model/ids'
import { parseFdx } from './fdx'
import { fountainRegex, parseFountain } from './fountain'
import type { ImportRejected, ImportedScript } from './result'
import { parseTxt } from './txt'

/** Read a Fountain, Final Draft, or text file. PDF is parsed on the main thread. */
export function importTextScript(
  name: string,
  text: string,
  ids: () => string = newId,
): ImportedScript | ImportRejected {
  const ext = extensionOf(name)
  if (ext === 'fdx') {
    const parsed = parseFdx(text, ids)
    if (!parsed.ok) return parsed
    return {
      ok: true,
      script: parsed.script,
      scenes: parsed.scenes,
      categories: parsed.categories,
      elements: parsed.elements,
      reviews: allCapsReviews(parsed.script.fountain),
    }
  }
  const parsed = ext === 'txt' ? parseTxt(text, ids) : parseFountain(text, ids)
  return {
    ok: true,
    script: parsed.script,
    scenes: parsed.scenes,
    categories: [],
    elements: [],
    reviews: allCapsReviews(parsed.script.fountain),
  }
}

/**
 * All-caps action such as "GET. OUT." is listed for review.
 * A cue extension in parentheses is not, and a scene heading is not.
 * Line numbers match the Fountain parser: one trailing empty line is dropped.
 */
export function allCapsReviews(source: string): { line: number; text: string }[] {
  const lines = source.split(/\r\n|\r|\n/)
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  const reviews: { line: number; text: string }[] = []
  for (let index = 0; index < lines.length; index += 1) {
    const text = (lines[index] ?? '').trim()
    if (!text) continue
    if (fountainRegex.sceneHeading.test(text) || fountainRegex.bareHeading.test(text)) continue
    if (fountainRegex.transition.test(text) || fountainRegex.parenthetical.test(text)) continue
    const bare = text.replace(/\s*\([^)]*\)\s*$/, '').trim()
    if (!bare.includes('.')) continue
    if (bare !== bare.toUpperCase() || !/\p{Lu}/u.test(bare)) continue
    reviews.push({ line: index + 1, text })
  }
  return reviews
}

export function importTitle(name: string): string {
  const base = (name.split(/[/\\]/).pop() ?? name).trim()
  const dot = base.lastIndexOf('.')
  const stem = dot > 0 ? base.slice(0, dot) : base
  const cleaned = stripWindowsName(stem).replace(/[. ]+$/g, '').trim()
  return cleaned.length > 0 ? cleaned : 'Script'
}

export function extensionOf(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? name
  const dot = base.lastIndexOf('.')
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : ''
}
