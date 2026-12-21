// Adapted from piersdeseilligny/betterfountain/src/pdf/liner.ts at 4f109ec1575c6ceb508a82310969f256cb41a0f7. MIT. (c) 2018 Piers Deseilligny.
// `split_text` wraps on the last space that fits. Page breaks are one line per `lines_per_page`.
// (MORE) / (CONT'D) and side-by-side dual dialogue are not inserted here. Stage 5 draws the script PDF from this same page map.

import { fountainRegex } from '../import/fountain'
import type { PrintProfile } from './profiles'

export type LayoutKind =
  | 'scene_heading'
  | 'action'
  | 'character'
  | 'parenthetical'
  | 'dialogue'
  | 'transition'
  | 'blank'

export interface LayoutLine {
  sceneIndex: number
  kind: LayoutKind
  text: string
  sourceLine: number
  /** True when synthesized by smart pagination (e.g. (MORE), (CONT'D), CONTINUED:). */
  synthetic?: boolean
}

export interface PaginationOptions {
  moresAndContinueds?: boolean
  sceneContinueds?: boolean
}

export function formatCharacterContinued(characterText: string): string {
  const cleaned = characterText.trim().replace(/\s*\^\s*$/, '').trim()
  if (!cleaned) return "(CONT'D)"
  if (/\(CONT'D\)\s*$/i.test(cleaned)) return cleaned
  return `${cleaned} (CONT'D)`
}

/**
 * Group layout lines into pages.
 * When both options are off, uses exact fixed-chunk slicing (preserving legacy eighths & golden PDFs).
 * When enabled, prevents orphaned scene headings / character cues and inserts
 * `(MORE)` / `CHARACTER (CONT'D)` and/or `(CONTINUED)` / `CONTINUED:` across page breaks.
 */
export function paginateLayoutLines(
  lines: readonly LayoutLine[],
  linesPerPage: number,
  options?: PaginationOptions,
): LayoutLine[][] {
  const mores = Boolean(options?.moresAndContinueds)
  const sceneCont = Boolean(options?.sceneContinueds)
  if (!mores && !sceneCont) {
    const pages: LayoutLine[][] = []
    for (let start = 0; start < lines.length; start += linesPerPage) {
      pages.push(lines.slice(start, start + linesPerPage))
    }
    return pages
  }

  const pages: LayoutLine[][] = []
  let idx = 0
  let activeCharacter = ''
  let pendingCharacterCont: string | null = null
  let pendingSceneCont = false

  while (idx < lines.length) {
    const page: LayoutLine[] = []
    const currentSceneAtStart = lines[idx]!.sceneIndex

    if (pendingSceneCont) {
      page.push({
        sceneIndex: currentSceneAtStart,
        kind: 'scene_heading',
        text: 'CONTINUED:',
        sourceLine: -1,
        synthetic: true,
      })
      pendingSceneCont = false
    }
    if (pendingCharacterCont) {
      page.push({
        sceneIndex: currentSceneAtStart,
        kind: 'character',
        text: formatCharacterContinued(pendingCharacterCont),
        sourceLine: -1,
        synthetic: true,
      })
      pendingCharacterCont = null
    }

    // Reserve bottom slot(s) if we might need (MORE) or (CONTINUED)
    const maxFooterLines = (mores ? 1 : 0) + (sceneCont ? 1 : 0)
    const softLimit = Math.max(2, linesPerPage - maxFooterLines)

    while (idx < lines.length && page.length < linesPerPage) {
      const line = lines[idx]!
      const remaining = linesPerPage - page.length

      // Orphan protection: never leave a scene heading alone on the last line(s) of a page.
      if (line.kind === 'scene_heading' && page.length > 0 && remaining <= 1 + maxFooterLines) {
        break
      }

      // Orphan protection: never leave a character cue (or character + parenthetical) without dialogue.
      if (line.kind === 'character' && page.length > 0) {
        const nextLine = lines[idx + 1]
        const needed = nextLine?.kind === 'parenthetical' ? 3 : 2
        if (remaining < needed + maxFooterLines) {
          break
        }
      }

      // Stop before softLimit if a split dialogue or scene continuation will need footer lines.
      if (page.length >= softLimit && idx + 1 < lines.length) {
        const nextLine = lines[idx + 1]!
        const splitsDialogue =
          mores &&
          (line.kind === 'dialogue' || line.kind === 'parenthetical') &&
          (nextLine.kind === 'dialogue' || nextLine.kind === 'parenthetical')
        const splitsScene = sceneCont && line.sceneIndex === nextLine.sceneIndex
        const footerNeeded = (splitsDialogue ? 1 : 0) + (splitsScene ? 1 : 0)
        if (footerNeeded > 0 && page.length + 1 + footerNeeded > linesPerPage) {
          break
        }
      }

      if (line.kind === 'character') activeCharacter = line.text
      else if (line.kind === 'blank' || line.kind === 'scene_heading' || line.kind === 'action' || line.kind === 'transition') {
        activeCharacter = ''
      }

      page.push(line)
      idx += 1
    }

    // Safety guard: if nothing was consumed (e.g. tiny linesPerPage), consume at least one line.
    if (page.every((item) => item.synthetic) && idx < lines.length) {
      const line = lines[idx]!
      if (line.kind === 'character') activeCharacter = line.text
      page.push(line)
      idx += 1
    }

    // Trim trailing blank lines on page break
    while (page.length > 1 && page[page.length - 1]?.kind === 'blank') {
      page.pop()
    }

    // Check if there is a next page and whether dialogue or scene continues across the break
    if (idx < lines.length) {
      const lastReal = [...page].reverse().find((item) => !item.synthetic)
      const nextLine = lines[idx]!
      const dialogueSplit =
        mores &&
        Boolean(activeCharacter) &&
        lastReal !== undefined &&
        (lastReal.kind === 'dialogue' || lastReal.kind === 'parenthetical') &&
        (nextLine.kind === 'dialogue' || nextLine.kind === 'parenthetical')
      const sceneSplit =
        sceneCont &&
        lastReal !== undefined &&
        lastReal.sceneIndex >= 0 &&
        lastReal.sceneIndex === nextLine.sceneIndex &&
        nextLine.kind !== 'scene_heading'

      if (dialogueSplit) {
        page.push({
          sceneIndex: lastReal.sceneIndex,
          kind: 'character',
          text: '(MORE)',
          sourceLine: -1,
          synthetic: true,
        })
        pendingCharacterCont = activeCharacter
      }
      if (sceneSplit) {
        page.push({
          sceneIndex: lastReal.sceneIndex,
          kind: 'transition',
          text: '(CONTINUED)',
          sourceLine: -1,
          synthetic: true,
        })
        pendingSceneCont = true
      }
    }

    pages.push(page)
  }

  return pages
}

/** Wrap `text` to `max` characters, breaking on the last space that fits. */
export function wrapText(text: string, max: number): string[] {
  const lines: string[] = []
  let rest = text
  while (rest.length > max) {
    let pointer = rest.slice(0, max + 1).lastIndexOf(' ')
    if (pointer <= 0) pointer = max
    lines.push(rest.slice(0, pointer))
    rest = rest.slice(pointer).replace(/^ /, '')
  }
  if (rest.length > 0) lines.push(rest)
  return lines
}

function pushWrapped(
  lines: LayoutLine[],
  sceneIndex: number,
  kind: LayoutKind,
  text: string,
  max: number,
  sourceLine: number,
) {
  const pieces = wrapText(text, max)
  for (const piece of pieces) lines.push({ sceneIndex, kind, text: piece, sourceLine })
}

function widthFor(kind: string, profile: PrintProfile): number {
  if (kind === 'scene_heading') return profile.sceneHeading
  if (kind === 'character') return profile.character
  if (kind === 'parenthetical') return profile.parenthetical
  if (kind === 'dialogue') return profile.dialogue
  if (kind === 'transition') return profile.transition
  return profile.action
}

/**
 * Layout lines after the title page. Each line names the scene it belongs to.
 * A blank source line is one layout line. Dialogue stays dialogue until a blank line.
 */
export function layoutLines(source: string, profile: PrintProfile): LayoutLine[] {
  const raw = source.split(/\r\n|\r|\n/)
  if (raw.length > 0 && raw[raw.length - 1] === '') raw.pop()
  const lines: LayoutLine[] = []
  let sceneIndex = -1
  let dialogue = false
  for (let index = 0; index < raw.length; index += 1) {
    const sourceLine = index + 1
    const text = (raw[index] ?? '').trim()
    if (!text) {
      dialogue = false
      if (sceneIndex >= 0) lines.push({ sceneIndex, kind: 'blank', text: '', sourceLine })
      continue
    }
    if (fountainRegex.sceneHeading.test(text)) {
      dialogue = false
      sceneIndex += 1
      pushWrapped(lines, sceneIndex, 'scene_heading', text, widthFor('scene_heading', profile), sourceLine)
      continue
    }
    if (sceneIndex < 0) continue
    const next = (raw[index + 1] ?? '').trim()
    let kind: LayoutKind = 'action'
    if (fountainRegex.parenthetical.test(text)) kind = 'parenthetical'
    else if (!dialogue && fountainRegex.transition.test(text)) kind = 'transition'
    else if (!dialogue && fountainRegex.character.test(text) && next) {
      kind = 'character'
      dialogue = true
    } else if (dialogue) kind = 'dialogue'
    pushWrapped(lines, sceneIndex, kind, text, widthFor(kind, profile), sourceLine)
  }
  return lines
}
