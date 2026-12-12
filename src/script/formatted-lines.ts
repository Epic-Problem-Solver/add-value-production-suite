import { fountainRegex } from '../import/fountain'
import { profileForPaper } from '../paginate/profiles'
import type { ScriptElementKind } from './smart-typing'

export interface FormattedLine {
  index: number
  sourceLine: number
  charStart: number
  charEnd: number
  text: string
  kind: ScriptElementKind | 'centered' | 'synopsis' | 'section' | 'page-break'
  sceneIndex?: number
  pageMarkerBefore?: number
}

export interface FocusRequest {
  start: number
  end: number
  seq: number
  scroll: boolean
}

export function buildFormattedLines(fountain: string, paper: 'letter' | 'a4'): FormattedLine[] {
  const rawLines = fountain.split('\n')
  const lineStarts: number[] = []
  let offset = 0
  for (const line of rawLines) {
    lineStarts.push(offset)
    offset += line.length + 1
  }

  // Skip leading Fountain title-page block (edited on the Title page tab).
  let bodyStartIdx = 0
  let firstNonBlank = 0
  while (firstNonBlank < rawLines.length && (rawLines[firstNonBlank] ?? '').trim().length === 0) {
    firstNonBlank += 1
  }
  if (firstNonBlank < rawLines.length && fountainRegex.titleKey.test(rawLines[firstNonBlank] ?? '')) {
    let idx = firstNonBlank
    while (idx < rawLines.length && (rawLines[idx] ?? '').trim().length > 0) idx += 1
    while (idx < rawLines.length && (rawLines[idx] ?? '').trim().length === 0) idx += 1
    bodyStartIdx = idx
  }

  const bodyLines = rawLines.slice(bodyStartIdx)
  if (bodyLines.length === 0) {
    return [
      {
        index: 0,
        sourceLine: rawLines.length,
        charStart: fountain.length,
        charEnd: fountain.length,
        text: '',
        kind: 'blank',
      },
    ]
  }

  const profile = profileForPaper(paper)
  const linesPerPage = profile.linesPerPage
  const out: FormattedLine[] = []
  let inDialogue = false
  let sceneIndex = 0
  let consumedLines = 0
  let page = 1

  for (let i = 0; i < bodyLines.length; i += 1) {
    const rawIdx = bodyStartIdx + i
    const text = bodyLines[i] ?? ''
    const trimmed = text.trim()
    const charStart = lineStarts[rawIdx] ?? 0
    const charEnd = charStart + text.length
    const prevTrimmed = i > 0 ? (bodyLines[i - 1] ?? '').trim() : ''
    const nextTrimmed = (bodyLines[i + 1] ?? '').trim()

    let kind: FormattedLine['kind'] = 'action'
    let currentSceneIdx: number | undefined

    if (!trimmed) {
      kind = 'blank'
      inDialogue = false
    } else if (/^\[\[.*\]\]$/.test(trimmed)) {
      kind = 'note'
    } else if (fountainRegex.pageBreak.test(trimmed)) {
      kind = 'page-break'
      inDialogue = false
    } else if (fountainRegex.section.test(trimmed)) {
      kind = 'section'
      inDialogue = false
    } else if (fountainRegex.synopsis.test(trimmed)) {
      kind = 'synopsis'
    } else if (fountainRegex.centered.test(trimmed)) {
      kind = 'centered'
      inDialogue = false
    } else if (fountainRegex.sceneHeading.test(trimmed)) {
      kind = 'scene-heading'
      inDialogue = false
      currentSceneIdx = sceneIndex
      sceneIndex += 1
    } else if (fountainRegex.forcedTransition.test(trimmed) || fountainRegex.transition.test(trimmed)) {
      kind = 'transition'
      inDialogue = false
    } else if (inDialogue) {
      if (fountainRegex.parenthetical.test(trimmed) || (trimmed.startsWith('(') && trimmed.endsWith(')'))) {
        kind = 'parenthetical'
      } else {
        kind = 'dialogue'
      }
    } else if (
      !prevTrimmed &&
      fountainRegex.character.test(trimmed) &&
      (nextTrimmed.length > 0 || trimmed === trimmed.toUpperCase())
    ) {
      kind = 'character'
      inDialogue = true
    } else {
      kind = 'action'
      inDialogue = false
    }

    let pageMarkerBefore: number | undefined
    if (kind === 'page-break') {
      page += 1
      consumedLines = 0
      pageMarkerBefore = page
    } else {
      const cost = estimateFormattedLineCost(text, kind, profile)
      if (consumedLines > 0 && consumedLines + cost > linesPerPage) {
        page += 1
        consumedLines = 0
        pageMarkerBefore = page
      }
      consumedLines += cost
    }

    out.push({
      index: i,
      sourceLine: rawIdx + 1,
      charStart,
      charEnd,
      text,
      kind,
      ...(currentSceneIdx !== undefined ? { sceneIndex: currentSceneIdx } : {}),
      ...(pageMarkerBefore !== undefined ? { pageMarkerBefore } : {}),
    })
  }

  return out
}

function estimateFormattedLineCost(
  text: string,
  kind: FormattedLine['kind'],
  profile: ReturnType<typeof profileForPaper>,
): number {
  if (kind === 'synopsis' || kind === 'section' || kind === 'note' || kind === 'page-break') return 0
  if (kind === 'blank') return 1
  if (kind === 'scene-heading') return Math.max(1, Math.ceil(text.length / profile.action)) + 1
  if (kind === 'character' || kind === 'transition') return 1
  if (kind === 'parenthetical') return Math.max(1, Math.ceil(text.length / profile.parenthetical))
  if (kind === 'dialogue') return Math.max(1, Math.ceil(text.length / profile.dialogue))
  return Math.max(1, Math.ceil(text.length / profile.action))
}
