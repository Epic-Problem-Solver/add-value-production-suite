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
