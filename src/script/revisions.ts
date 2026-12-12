import { revisionColors, type Project, type RevisionColor, type Snapshot } from '../model/types'
import { layoutLines } from '../paginate/liner'
import { paginate } from '../paginate/paginate'
import { profileForPaper, type PrintProfile } from '../paginate/profiles'
import { diffScriptLines } from './diff'

export const revisionColorLabels: Record<RevisionColor, string> = {
  white: 'White',
  blue: 'Blue',
  pink: 'Pink',
  yellow: 'Yellow',
  green: 'Green',
  goldenrod: 'Goldenrod',
  buff: 'Buff',
  salmon: 'Salmon',
  cherry: 'Cherry',
  tan: 'Tan',
  ivory: 'Ivory',
  gray: 'Gray',
  lavender: 'Lavender',
}

export interface RevisionComparison {
  /** 1-based line numbers in the current Fountain draft that changed relative to the baseline. */
  changedLines: Set<number>
  /** Sorted 1-based screenplay page numbers containing at least one changed layout line. */
  changedPages: number[]
  /** Fast lookup set of changed 1-based page numbers. */
  changedPageSet: Set<number>
  totalPages: number
  addedLines: number
  removedLines: number
}

export interface ActiveRevisionInfo {
  color?: RevisionColor
  round?: number
  date?: string
  baselineSnapshot: Snapshot | null
  comparison: RevisionComparison | null
  header?: string
}

export function revisionColorLabel(color: RevisionColor, round?: number): string {
  const base = revisionColorLabels[color]
  if (round !== undefined && round > 1) return `${base} ${round}`
  return base
}

/** Advance to the next color in the 13-color Hollywood cycle, incrementing `round` after Lavender. */
export function nextRevisionStep(
  color?: RevisionColor,
  round?: number,
): { color: RevisionColor; round: number } {
  const safeRound = Math.max(1, Math.floor(round ?? 1))
  if (!color) return { color: revisionColors[0], round: safeRound }
  const index = revisionColors.indexOf(color)
  if (index < 0) return { color: revisionColors[0], round: safeRound }
  if (index + 1 < revisionColors.length) {
    return { color: revisionColors[index + 1]!, round: safeRound }
  }
  return { color: revisionColors[0], round: safeRound + 1 }
}

export function formatRevisionHeader(
  color?: RevisionColor,
  date?: string,
  round?: number,
): string | undefined {
  const cleanDate = date?.trim() ?? ''
  const colorPart = color ? revisionColorLabel(color, round).toUpperCase() : ''
  if (colorPart && cleanDate) return `${colorPart} REV. ${cleanDate}`
  if (colorPart) return `${colorPart} REV.`
  if (cleanDate) return `REV. ${cleanDate}`
  return undefined
}

/**
 * Compare `currentFountain` against `baselineFountain` and map line changes
 * onto 1-based line indices and pagination page numbers.
 */
export function compareRevisionDraft(
  baselineFountain: string,
  currentFountain: string,
  profile: PrintProfile,
): RevisionComparison {
  const diff = diffScriptLines(baselineFountain, currentFountain)
  const changedLines = new Set<number>()

  let index = 0
  while (index < diff.lines.length) {
    const entry = diff.lines[index]!
    if (entry.kind === 'same') {
      index += 1
      continue
    }
    const hunkStart = index
    let hasAdd = false
    let hasRemove = false
    while (index < diff.lines.length && diff.lines[index]!.kind !== 'same') {
      const current = diff.lines[index]!
      if (current.kind === 'add') {
        hasAdd = true
        if (current.newLine !== undefined) changedLines.add(current.newLine)
      } else if (current.kind === 'remove') {
        hasRemove = true
      }
      index += 1
    }
    if (hasRemove && !hasAdd) {
      const anchor = findDeletionAnchor(diff.lines, hunkStart, index)
      if (anchor !== undefined) changedLines.add(anchor)
    }
  }

  const lines = layoutLines(currentFountain, profile)
  const map = paginate(currentFountain, profile)
  const changedPageSet = new Set<number>()
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!
    if (!changedLines.has(line.sourceLine)) continue
    const page = Math.floor(i / profile.linesPerPage) + 1
    changedPageSet.add(page)
  }
  const changedPages = [...changedPageSet].sort((a, b) => a - b)

  return {
    changedLines,
    changedPages,
    changedPageSet,
    totalPages: map.pageCount,
    addedLines: diff.added,
    removedLines: diff.removed,
  }
}

function findDeletionAnchor(
  lines: ReadonlyArray<{ kind: 'same' | 'add' | 'remove'; text: string; newLine?: number }>,
  hunkStart: number,
  hunkEnd: number,
): number | undefined {
  let fallbackNext: number | undefined
  for (let i = hunkEnd; i < lines.length; i += 1) {
    const entry = lines[i]!
    if (entry.kind !== 'same' || entry.newLine === undefined) continue
    if (entry.text.trim().length > 0) return entry.newLine
    if (fallbackNext === undefined) fallbackNext = entry.newLine
  }
  let fallbackPrev: number | undefined
  for (let i = hunkStart - 1; i >= 0; i -= 1) {
    const entry = lines[i]!
    if (entry.kind !== 'same' || entry.newLine === undefined) continue
    if (entry.text.trim().length > 0) return entry.newLine
    if (fallbackPrev === undefined) fallbackPrev = entry.newLine
  }
  return fallbackNext ?? fallbackPrev
}

/** Resolve active revision settings and live comparison for a project. */
export function resolveProjectRevision(project: Project, currentFountain?: string): ActiveRevisionInfo {
  const script = project.script
  if (!script) return { baselineSnapshot: null, comparison: null }
  const baselineSnapshot = script.revisionBaseSnapshotId
    ? (project.snapshots.find((snapshot) => snapshot.id === script.revisionBaseSnapshotId) ?? null)
    : null
  const comparison = baselineSnapshot
    ? compareRevisionDraft(
        baselineSnapshot.fountain,
        currentFountain ?? script.fountain,
        profileForPaper(project.settings.paper),
      )
    : null
  const header = formatRevisionHeader(script.revisionColor, script.revisionDate, script.revisionRound)
  const info: ActiveRevisionInfo = { baselineSnapshot, comparison }
  if (script.revisionColor) info.color = script.revisionColor
  if (script.revisionRound) info.round = script.revisionRound
  if (script.revisionDate) info.date = script.revisionDate
  if (header) info.header = header
  return info
}

export function hasChangedLineInRange(
  changedLines: ReadonlySet<number> | undefined,
  lineStart?: number,
  lineEnd?: number,
): boolean {
  if (!changedLines || changedLines.size === 0 || lineStart === undefined) return false
  const end = lineEnd ?? lineStart
  for (let line = lineStart; line <= end; line += 1) {
    if (changedLines.has(line)) return true
  }
  return false
}
