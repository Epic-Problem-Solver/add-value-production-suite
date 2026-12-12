import { fountainRegex, splitLines } from '../import/fountain'
import { profileForPaper } from '../paginate/profiles'
import { readTitlePage } from './title-page'

export interface EmphasisRun {
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
}

export interface DialogueBlock {
  character: string
  characterLine?: number
  items: Array<{ kind: 'parenthetical' | 'dialogue'; text: string; line?: number }>
}

export type PreviewBlock =
  | { kind: 'scene_heading'; text: string; number?: string; sceneIndex: number; lineStart?: number; lineEnd?: number }
  | { kind: 'action'; text: string; lineStart?: number; lineEnd?: number }
  | { kind: 'dialogue'; block: DialogueBlock; lineStart?: number; lineEnd?: number }
  | { kind: 'dual_dialogue'; left: DialogueBlock; right: DialogueBlock; lineStart?: number; lineEnd?: number }
  | { kind: 'transition'; text: string; lineStart?: number; lineEnd?: number }
  | { kind: 'centered'; text: string; lineStart?: number; lineEnd?: number }
  | { kind: 'section'; depth: number; text: string; lineStart?: number; lineEnd?: number }
  | { kind: 'synopsis'; text: string; lineStart?: number; lineEnd?: number }
  | { kind: 'page_break'; lineStart?: number; lineEnd?: number }
  | { kind: 'page_marker'; page: number }

export interface PreviewOptions {
  paper?: 'letter' | 'a4'
  includePageMarkers?: boolean
}

/** Parse Fountain screenplay body into formatted preview blocks (including dual dialogue and optional page markers). */
export function buildPreviewBlocks(fountain: string, options: PreviewOptions = {}): PreviewBlock[] {
  const { body, bodyLineStart } = readTitlePage(fountain)
  const lines = splitLines(body)
  const rawBlocks: PreviewBlock[] = []
  let activeDialogue: { block: DialogueBlock; dual: boolean; lineStart: number; lineEnd: number } | null = null
  let sceneIndex = 0

  const flushDialogue = () => {
    if (!activeDialogue) return
    const { block, dual, lineStart, lineEnd } = activeDialogue
    activeDialogue = null
    if (dual) {
      const previous = rawBlocks[rawBlocks.length - 1]
      if (previous?.kind === 'dialogue') {
        rawBlocks[rawBlocks.length - 1] = {
          kind: 'dual_dialogue',
          left: previous.block,
          right: block,
          lineStart: previous.lineStart ?? lineStart,
          lineEnd,
        }
        return
      }
    }
    rawBlocks.push({ kind: 'dialogue', block, lineStart, lineEnd })
  }

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index] ?? ''
    const trimmed = raw.trim()
    const lineNo = bodyLineStart + index

    if (!trimmed) {
      flushDialogue()
      continue
    }

    if (activeDialogue) {
      if (fountainRegex.parenthetical.test(trimmed)) {
        activeDialogue.block.items.push({ kind: 'parenthetical', text: trimmed, line: lineNo })
      } else {
        activeDialogue.block.items.push({ kind: 'dialogue', text: trimmed, line: lineNo })
      }
      activeDialogue.lineEnd = lineNo
      continue
    }

    if (fountainRegex.pageBreak.test(trimmed)) {
      rawBlocks.push({ kind: 'page_break', lineStart: lineNo, lineEnd: lineNo })
      continue
    }

    const section = fountainRegex.section.exec(trimmed)
    if (section) {
      rawBlocks.push({
        kind: 'section',
        depth: Math.min(3, (section[1] ?? '#').length),
        text: (section[2] ?? '').trim(),
        lineStart: lineNo,
        lineEnd: lineNo,
      })
      continue
    }

    const synopsis = fountainRegex.synopsis.exec(trimmed)
    if (synopsis) {
      rawBlocks.push({ kind: 'synopsis', text: (synopsis[1] ?? '').trim(), lineStart: lineNo, lineEnd: lineNo })
      continue
    }

    if (fountainRegex.centered.test(trimmed)) {
      rawBlocks.push({
        kind: 'centered',
        text: trimmed.replace(/^>\s*/, '').replace(/\s*<$/, ''),
        lineStart: lineNo,
        lineEnd: lineNo,
      })
      continue
    }

    if (fountainRegex.forcedTransition.test(trimmed)) {
      rawBlocks.push({
        kind: 'transition',
        text: trimmed.replace(/^>\s*/, ''),
        lineStart: lineNo,
        lineEnd: lineNo,
      })
      continue
    }

    if (fountainRegex.sceneHeading.test(trimmed)) {
      const numMatch = fountainRegex.sceneNumber.exec(trimmed)
      const number = numMatch?.[1]
      const cleaned = trimmed
        .replace(/^\.(?!\.)/, '')
        .replace(fountainRegex.sceneNumber, '')
        .trim()
        .toUpperCase()
      const currentSceneIndex = sceneIndex
      sceneIndex += 1
      rawBlocks.push(
        number
          ? {
              kind: 'scene_heading',
              text: cleaned,
              number,
              sceneIndex: currentSceneIndex,
              lineStart: lineNo,
              lineEnd: lineNo,
            }
          : {
              kind: 'scene_heading',
              text: cleaned,
              sceneIndex: currentSceneIndex,
              lineStart: lineNo,
              lineEnd: lineNo,
            },
      )
      continue
    }

    if (fountainRegex.transition.test(trimmed)) {
      rawBlocks.push({ kind: 'transition', text: trimmed, lineStart: lineNo, lineEnd: lineNo })
      continue
    }

    const next = (lines[index + 1] ?? '').trim()
    if (fountainRegex.character.test(trimmed) && next.length > 0) {
      const dual = /\^\s*$/.test(trimmed)
      const character = trimmed.replace(/^@/, '').replace(/\s*\^\s*$/, '').trim()
      activeDialogue = {
        block: { character, characterLine: lineNo, items: [] },
        dual,
        lineStart: lineNo,
        lineEnd: lineNo,
      }
      continue
    }

    rawBlocks.push({ kind: 'action', text: raw, lineStart: lineNo, lineEnd: lineNo })
  }

  flushDialogue()
  if (!options.includePageMarkers) return rawBlocks

  return insertPageMarkers(rawBlocks, options.paper ?? 'letter')
}

function insertPageMarkers(blocks: PreviewBlock[], paper: 'letter' | 'a4'): PreviewBlock[] {
  const profile = profileForPaper(paper)
  const linesPerPage = profile.linesPerPage
  const out: PreviewBlock[] = []
  let lineCount = 0
  let page = 1

  for (const block of blocks) {
    if (block.kind === 'page_break') {
      out.push(block)
      page += 1
      lineCount = 0
      out.push({ kind: 'page_marker', page })
      continue
    }

    const cost = estimateBlockLines(block, profile)
    if (lineCount > 0 && lineCount + cost > linesPerPage) {
      page += 1
      lineCount = 0
      out.push({ kind: 'page_marker', page })
    }
    out.push(block)
    lineCount += cost
  }
  return out
}

function estimateBlockLines(block: PreviewBlock, profile: ReturnType<typeof profileForPaper>): number {
  switch (block.kind) {
    case 'scene_heading':
      return Math.max(1, Math.ceil(block.text.length / profile.action)) + 2
    case 'action':
    case 'centered':
      return Math.max(1, Math.ceil(block.text.length / profile.action)) + 1
    case 'transition':
      return 2
    case 'dialogue':
      return dialogueLineCost(block.block, profile) + 1
    case 'dual_dialogue':
      return Math.max(dialogueLineCost(block.left, profile), dialogueLineCost(block.right, profile)) + 1
    case 'section':
    case 'synopsis':
    case 'page_break':
    case 'page_marker':
      return 0
  }
}

function dialogueLineCost(block: DialogueBlock, profile: ReturnType<typeof profileForPaper>): number {
  let total = 1
  for (const item of block.items) {
    const width = item.kind === 'parenthetical' ? profile.parenthetical : profile.dialogue
    total += Math.max(1, Math.ceil(item.text.length / width))
  }
  return total
}

const inlinePattern = /(\*{3}(.+?)\*{3}|\*{2}(.+?)\*{2}|\*(.+?)\*|_(.+?)_)/g

/** Tokenize simple Fountain bold/italic/underline emphasis safely for React text rendering. */
export function parseEmphasis(text: string): EmphasisRun[] {
  const runs: EmphasisRun[] = []
  let lastIndex = 0
  inlinePattern.lastIndex = 0
  for (const match of text.matchAll(inlinePattern)) {
    const start = match.index ?? 0
    if (start > lastIndex) runs.push({ text: text.slice(lastIndex, start) })
    if (match[2] !== undefined) runs.push({ text: match[2], bold: true, italic: true })
    else if (match[3] !== undefined) runs.push({ text: match[3], bold: true })
    else if (match[4] !== undefined) runs.push({ text: match[4], italic: true })
    else if (match[5] !== undefined) runs.push({ text: match[5], underline: true })
    lastIndex = start + match[0].length
  }
  if (lastIndex < text.length) runs.push({ text: text.slice(lastIndex) })
  return runs.length > 0 ? runs : [{ text }]
}
