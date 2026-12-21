import { fountainRegex } from '../import/fountain'
import { formatCharacterContinued, type PaginationOptions } from '../paginate/liner'
import { profileForPaper } from '../paginate/profiles'
import { isStandaloneCharacterCue, type ScriptElementKind } from './smart-typing'

export interface PageBreakDecoration {
  pageNumber: number
  moreBefore?: boolean
  sceneContinuedBefore?: boolean
  sceneContinuedAfter?: boolean
  characterContinuedAfter?: string
}

export interface FormattedLine {
  index: number
  sourceLine: number
  charStart: number
  charEnd: number
  text: string
  kind: ScriptElementKind | 'centered' | 'synopsis' | 'section' | 'page-break'
  sceneIndex?: number
  pageMarkerBefore?: number
  pageBreakBefore?: PageBreakDecoration
}

export interface FocusRequest {
  start: number
  end: number
  seq: number
  scroll: boolean
}

export function buildFormattedLines(
  fountain: string,
  paper: 'letter' | 'a4',
  pagination?: PaginationOptions,
): FormattedLine[] {
  const rawLines = fountain.split('\n')
  const rawCount = rawLines.length

  // Skip leading Fountain title-page block (edited on the Title page tab).
  let bodyStartIdx = 0
  let firstNonBlank = 0
  while (firstNonBlank < rawCount && (rawLines[firstNonBlank] ?? '').trim().length === 0) {
    firstNonBlank += 1
  }
  if (firstNonBlank < rawCount && fountainRegex.titleKey.test(rawLines[firstNonBlank] ?? '')) {
    let idx = firstNonBlank
    while (idx < rawCount && (rawLines[idx] ?? '').trim().length > 0) idx += 1
    while (idx < rawCount && (rawLines[idx] ?? '').trim().length === 0) idx += 1
    bodyStartIdx = idx
  }

  if (bodyStartIdx >= rawCount) {
    return [
      {
        index: 0,
        sourceLine: rawCount,
        charStart: fountain.length,
        charEnd: fountain.length,
        text: '',
        kind: 'blank',
      },
    ]
  }

  let offset = 0
  for (let i = 0; i < bodyStartIdx; i += 1) {
    offset += (rawLines[i]?.length ?? 0) + 1
  }

  const profile = profileForPaper(paper)
  const linesPerPage = profile.linesPerPage
  const bodyCount = rawCount - bodyStartIdx
  const out: FormattedLine[] = new Array<FormattedLine>(bodyCount)
  let inDialogue = false
  let activeCharacter = ''
  let sceneIndex = 0
  let currentSceneNumber = -1
  let consumedLines = 0
  let page = 1
  let prevTrimmed = ''
  let currTrimmed = (rawLines[bodyStartIdx] ?? '').trim()
  const mores = Boolean(pagination?.moresAndContinueds)
  const sceneCont = Boolean(pagination?.sceneContinueds)
  const smartBreaks = mores || sceneCont

  for (let i = 0; i < bodyCount; i += 1) {
    const rawIdx = bodyStartIdx + i
    const text = rawLines[rawIdx] ?? ''
    const trimmed = currTrimmed
    const nextTrimmed = i + 1 < bodyCount ? (rawLines[rawIdx + 1] ?? '').trim() : ''
    const charStart = offset
    const charEnd = charStart + text.length
    offset = charEnd + 1

    let kind: FormattedLine['kind'] = 'action'
    let currentSceneIdx: number | undefined

    if (!trimmed) {
      kind = 'blank'
      inDialogue = false
      activeCharacter = ''
    } else if (trimmed.startsWith('[[') && trimmed.endsWith(']]')) {
      kind = 'note'
    } else if (fountainRegex.pageBreak.test(trimmed)) {
      kind = 'page-break'
      inDialogue = false
      activeCharacter = ''
    } else if (trimmed.charCodeAt(0) === 35 && fountainRegex.section.test(trimmed)) {
      kind = 'section'
      inDialogue = false
      activeCharacter = ''
    } else if (trimmed.charCodeAt(0) === 61 && fountainRegex.synopsis.test(trimmed)) {
      kind = 'synopsis'
    } else if (trimmed.charCodeAt(0) === 62 && fountainRegex.centered.test(trimmed)) {
      kind = 'centered'
      inDialogue = false
      activeCharacter = ''
    } else if (fountainRegex.sceneHeading.test(trimmed)) {
      kind = 'scene-heading'
      inDialogue = false
      activeCharacter = ''
      currentSceneIdx = sceneIndex
      currentSceneNumber = sceneIndex
      sceneIndex += 1
    } else if (
      (trimmed.charCodeAt(0) === 62 && fountainRegex.forcedTransition.test(trimmed)) ||
      fountainRegex.transition.test(trimmed)
    ) {
      kind = 'transition'
      inDialogue = false
      activeCharacter = ''
    } else if (inDialogue) {
      if (trimmed.charCodeAt(0) === 40 && (trimmed.endsWith(')') || fountainRegex.parenthetical.test(trimmed))) {
        kind = 'parenthetical'
      } else {
        kind = 'dialogue'
      }
    } else if (
      !prevTrimmed &&
      fountainRegex.character.test(trimmed) &&
      (nextTrimmed.length > 0 || isStandaloneCharacterCue(trimmed))
    ) {
      kind = 'character'
      inDialogue = true
      activeCharacter = trimmed
    } else {
      kind = 'action'
      inDialogue = false
      activeCharacter = ''
    }

    let pageMarkerBefore: number | undefined
    let pageBreakBefore: PageBreakDecoration | undefined
    if (kind === 'page-break') {
      page += 1
      consumedLines = 0
      pageMarkerBefore = page
      pageBreakBefore = { pageNumber: page }
    } else {
      const cost = estimateFormattedLineCost(text, kind, profile)
      const orphanHeading = smartBreaks && kind === 'scene-heading' && consumedLines > 0 && consumedLines + cost + 2 > linesPerPage
      const orphanChar = smartBreaks && kind === 'character' && consumedLines > 0 && consumedLines + cost + 2 > linesPerPage
      if (consumedLines > 0 && (consumedLines + cost > linesPerPage || orphanHeading || orphanChar)) {
        page += 1
        consumedLines = 0
        pageMarkerBefore = page
        const prevLine = i > 0 ? out[i - 1] : undefined
        const splitDialogue =
          mores &&
          Boolean(activeCharacter) &&
          (kind === 'dialogue' || kind === 'parenthetical') &&
          prevLine !== undefined &&
          (prevLine.kind === 'dialogue' || prevLine.kind === 'parenthetical')
        const splitScene =
          sceneCont &&
          currentSceneNumber >= 0 &&
          kind !== 'scene-heading' &&
          prevLine !== undefined
        pageBreakBefore = {
          pageNumber: page,
          ...(splitDialogue
            ? { moreBefore: true, characterContinuedAfter: formatCharacterContinued(activeCharacter) }
            : {}),
          ...(splitScene ? { sceneContinuedBefore: true, sceneContinuedAfter: true } : {}),
        }
      }
      consumedLines += cost
    }

    out[i] = {
      index: i,
      sourceLine: rawIdx + 1,
      charStart,
      charEnd,
      text,
      kind,
      ...(currentSceneIdx !== undefined ? { sceneIndex: currentSceneIdx } : {}),
      ...(pageMarkerBefore !== undefined ? { pageMarkerBefore } : {}),
      ...(pageBreakBefore !== undefined ? { pageBreakBefore } : {}),
    }

    prevTrimmed = trimmed
    currTrimmed = nextTrimmed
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
