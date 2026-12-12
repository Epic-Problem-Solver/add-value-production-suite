import { splitLines } from '../import/fountain'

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
