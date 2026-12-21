import { fountainRegex, splitLines } from '../import/fountain'

export interface DiffLine {
  kind: 'same' | 'add' | 'remove'
  text: string
  oldLine?: number
  newLine?: number
}

export interface ScriptDiff {
  lines: DiffLine[]
  added: number
  removed: number
  unchanged: number
}

const MAX_LCS_CELLS = 250_000

/** Line-by-line diff between two script drafts. Trims common prefix/suffix so large scripts stay fast. */
export function diffScriptLines(beforeText: string, afterText: string): ScriptDiff {
  const before = splitLines(beforeText)
  const after = splitLines(afterText)

  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) {
    start += 1
  }

  let endBefore = before.length
  let endAfter = after.length
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore -= 1
    endAfter -= 1
  }

  const lines: DiffLine[] = []
  for (let i = 0; i < start; i += 1) {
    lines.push({ kind: 'same', text: before[i] ?? '', oldLine: i + 1, newLine: i + 1 })
  }

  const midBefore = before.slice(start, endBefore)
  const midAfter = after.slice(start, endAfter)

  if (midBefore.length * midAfter.length <= MAX_LCS_CELLS) {
    appendLcsDiff(lines, midBefore, midAfter, start)
  } else {
    // Fallback for huge completely-rewritten drafts so diff never allocates excessive memory.
    for (let i = 0; i < midBefore.length; i += 1) {
      lines.push({ kind: 'remove', text: midBefore[i] ?? '', oldLine: start + i + 1 })
    }
    for (let j = 0; j < midAfter.length; j += 1) {
      lines.push({ kind: 'add', text: midAfter[j] ?? '', newLine: start + j + 1 })
    }
  }

  for (let offset = 0; offset < before.length - endBefore; offset += 1) {
    lines.push({
      kind: 'same',
      text: before[endBefore + offset] ?? '',
      oldLine: endBefore + offset + 1,
      newLine: endAfter + offset + 1,
    })
  }

  let added = 0
  let removed = 0
  let unchanged = 0
  for (const line of lines) {
    if (line.kind === 'add') added += 1
    else if (line.kind === 'remove') removed += 1
    else unchanged += 1
  }
  return { lines, added, removed, unchanged }
}

function appendLcsDiff(out: DiffLine[], left: string[], right: string[], baseOffset: number) {
  const n = left.length
  const m = right.length
  const dp: Int32Array[] = Array.from({ length: n + 1 }, () => new Int32Array(m + 1))

  for (let i = n - 1; i >= 0; i -= 1) {
    const row = dp[i]!
    const nextRow = dp[i + 1]!
    const leftLine = left[i]
    for (let j = m - 1; j >= 0; j -= 1) {
      if (leftLine === right[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1
      } else {
        const down = nextRow[j] ?? 0
        const across = row[j + 1] ?? 0
        row[j] = down >= across ? down : across
      }
    }
  }

  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (left[i] === right[j]) {
      out.push({ kind: 'same', text: left[i] ?? '', oldLine: baseOffset + i + 1, newLine: baseOffset + j + 1 })
      i += 1
      j += 1
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      out.push({ kind: 'remove', text: left[i] ?? '', oldLine: baseOffset + i + 1 })
      i += 1
    } else {
      out.push({ kind: 'add', text: right[j] ?? '', newLine: baseOffset + j + 1 })
      j += 1
    }
  }
  while (i < n) {
    out.push({ kind: 'remove', text: left[i] ?? '', oldLine: baseOffset + i + 1 })
    i += 1
  }
  while (j < m) {
    out.push({ kind: 'add', text: right[j] ?? '', newLine: baseOffset + j + 1 })
    j += 1
  }
}

export interface FountainSceneChunk {
  heading: string
  normalizedHeading: string
  text: string
}

export interface SceneDiffItem {
  index: number
  heading: string
  status: 'same' | 'modified' | 'current-only' | 'snapshot-only'
  currentText: string | null
  snapshotText: string | null
}

export interface SceneDraftComparison {
  preamble: string
  items: SceneDiffItem[]
}

/** Convert a 1-based line number into a 0-based character offset in `fountain`. */
export function charOffsetForLine(fountain: string, oneBasedLine: number): number {
  if (oneBasedLine <= 1) return 0
  const lines = fountain.split('\n')
  let offset = 0
  const limit = Math.min(oneBasedLine - 1, lines.length)
  for (let i = 0; i < limit; i += 1) {
    offset += (lines[i]?.length ?? 0) + 1
  }
  return Math.min(offset, fountain.length)
}

/** Split a Fountain script into its leading preamble (title page/notes) and scene chunks. */
export function splitFountainScenes(fountain: string): {
  preamble: string
  scenes: FountainSceneChunk[]
} {
  const lines = splitLines(fountain)
  const starts: number[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = (lines[i] ?? '').trim()
    if (fountainRegex.sceneHeading.test(trimmed)) starts.push(i)
  }
  if (starts.length === 0) {
    return { preamble: fountain.trimEnd(), scenes: [] }
  }
  const preamble = lines.slice(0, starts[0]).join('\n').trimEnd()
  const scenes: FountainSceneChunk[] = starts.map((start, idx) => {
    const end = idx + 1 < starts.length ? starts[idx + 1]! : lines.length
    const chunkLines = lines.slice(start, end)
    while (chunkLines.length > 1 && (chunkLines[chunkLines.length - 1] ?? '').trim() === '') {
      chunkLines.pop()
    }
    const heading = (chunkLines[0] ?? '').trim()
    return {
      heading,
      normalizedHeading: heading.replace(/\s+#[^#]+#\s*$/, '').trim().toUpperCase(),
      text: chunkLines.join('\n'),
    }
  })
  return { preamble, scenes }
}

/**
 * Align scenes between a snapshot draft and the current draft for scene-level
 * comparison and cherry-pick merging.
 */
export function diffScriptByScene(snapshotFountain: string, currentFountain: string): SceneDraftComparison {
  const snap = splitFountainScenes(snapshotFountain)
  const curr = splitFountainScenes(currentFountain)
  const n = snap.scenes.length
  const m = curr.scenes.length

  const dp: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (snap.scenes[i]!.normalizedHeading === curr.scenes[j]!.normalizedHeading) {
        dp[i]![j] = (dp[i + 1]?.[j + 1] ?? 0) + 1
      } else {
        dp[i]![j] = Math.max(dp[i + 1]?.[j] ?? 0, dp[i]?.[j + 1] ?? 0)
      }
    }
  }

  const items: SceneDiffItem[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    const s = snap.scenes[i]!
    const c = curr.scenes[j]!
    if (s.normalizedHeading === c.normalizedHeading) {
      items.push({
        index: items.length,
        heading: c.heading,
        status: s.text.trim() === c.text.trim() ? 'same' : 'modified',
        currentText: c.text,
        snapshotText: s.text,
      })
      i += 1
      j += 1
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      items.push({
        index: items.length,
        heading: s.heading,
        status: 'snapshot-only',
        currentText: null,
        snapshotText: s.text,
      })
      i += 1
    } else {
      items.push({
        index: items.length,
        heading: c.heading,
        status: 'current-only',
        currentText: c.text,
        snapshotText: null,
      })
      j += 1
    }
  }
  while (i < n) {
    const s = snap.scenes[i]!
    items.push({
      index: items.length,
      heading: s.heading,
      status: 'snapshot-only',
      currentText: null,
      snapshotText: s.text,
    })
    i += 1
  }
  while (j < m) {
    const c = curr.scenes[j]!
    items.push({
      index: items.length,
      heading: c.heading,
      status: 'current-only',
      currentText: c.text,
      snapshotText: null,
    })
    j += 1
  }

  return { preamble: curr.preamble || snap.preamble, items }
}

/** Build a merged Fountain script by cherry-picking each scene from current or snapshot. */
export function mergeScenesFromDrafts(
  comparison: SceneDraftComparison,
  choices: Readonly<Record<number, 'current' | 'snapshot'>>,
): string {
  const parts: string[] = []
  if (comparison.preamble.trim().length > 0) parts.push(comparison.preamble.trimEnd())
  for (const item of comparison.items) {
    const pick = choices[item.index] ?? 'current'
    const chosen = pick === 'snapshot' ? item.snapshotText : item.currentText
    if (chosen && chosen.trim().length > 0) parts.push(chosen.trimEnd())
  }
  return parts.length > 0 ? `${parts.join('\n\n')}\n` : ''
}
