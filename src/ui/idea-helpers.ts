import type { FieldIdeaKind, FieldVoiceMemo } from '../model'

export const VOICE_EMBED_PATTERN = /!\[\[voice:([^\]]+)\]\]/g

export type IdeaBodySegment =
  | {
      kind: 'text'
      index: number
      value: string
      start: number
      end: number
    }
  | {
      kind: 'voice'
      memoId: string
      memo: FieldVoiceMemo | undefined
      start: number
      end: number
      orphaned?: boolean
    }

export function makeVoiceEmbedToken(memoId: string): string {
  return `![[voice:${memoId}]]`
}

/**
 * Split an idea's body text into interleaved text segments and implanted voice memo blocks.
 * Always starts and ends with a text segment so the user can write freely before, between,
 * and after implanted voice memos. Any voice memo attached to the doc without an inline token
 * is appended gracefully so recordings are never hidden.
 */
export function parseIdeaBodySegments(text: string, voiceMemos: readonly FieldVoiceMemo[] = []): IdeaBodySegment[] {
  const memoById = new Map(voiceMemos.map((memo) => [memo.id, memo]))
  const seenMemoIds = new Set<string>()
  const segments: IdeaBodySegment[] = []
  const re = new RegExp(VOICE_EMBED_PATTERN.source, 'g')
  let lastIndex = 0
  let textIndex = 0

  for (const match of text.matchAll(re)) {
    const start = match.index ?? 0
    const raw = match[0]
    const memoId = (match[1] ?? '').trim()
    const end = start + raw.length

    segments.push({
      kind: 'text',
      index: textIndex++,
      value: text.slice(lastIndex, start),
      start: lastIndex,
      end: start,
    })

    if (memoId) {
      seenMemoIds.add(memoId)
      segments.push({
        kind: 'voice',
        memoId,
        memo: memoById.get(memoId),
        start,
        end,
      })
    }
    lastIndex = end
  }

  segments.push({
    kind: 'text',
    index: textIndex++,
    value: text.slice(lastIndex),
    start: lastIndex,
    end: text.length,
  })

  for (const memo of voiceMemos) {
    if (seenMemoIds.has(memo.id)) continue
    segments.push({
      kind: 'voice',
      memoId: memo.id,
      memo,
      start: text.length,
      end: text.length,
      orphaned: true,
    })
  }

  return segments
}

/** Replace one text segment in the original text while preserving all voice tokens. */
export function replaceIdeaTextSegment(text: string, segmentStart: number, segmentEnd: number, nextValue: string): string {
  return `${text.slice(0, segmentStart)}${nextValue}${text.slice(segmentEnd)}`
}

/** Implant a voice memo embed token at the given character offset with clean newline spacing. */
export function insertVoiceEmbedAt(text: string, offset: number, memoId: string): { text: string; nextCursor: number } {
  const clamped = Math.max(0, Math.min(offset, text.length))
  const before = text.slice(0, clamped)
  const after = text.slice(clamped)
  const token = makeVoiceEmbedToken(memoId)
  const prefix = before.length === 0 ? '' : before.endsWith('\n') ? '' : '\n'
  const suffix = after.length === 0 ? '\n' : after.startsWith('\n') ? '' : '\n'
  const inserted = `${prefix}${token}${suffix}`
  return {
    text: `${before}${inserted}${after}`,
    nextCursor: before.length + inserted.length + (after.startsWith('\n') ? 1 : 0),
  }
}

/** Remove an implanted voice memo embed token from text, collapsing excess blank lines cleanly. */
export function removeVoiceEmbedFromText(text: string, memoId: string): string {
  const token = makeVoiceEmbedToken(memoId)
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return text
    .replace(new RegExp(`\\n?${escaped}\\n?`, 'g'), (match) => (match.startsWith('\n') && match.endsWith('\n') ? '\n' : ''))
    .replace(/\n{3,}/g, '\n\n')
}

/** Extract Obsidian-style inline #tags from text (ignores markdown headings like "# Title"). */
export function extractInlineTags(text: string): string[] {
  const stripped = text.replace(VOICE_EMBED_PATTERN, ' ')
  const found: string[] = []
  const seen = new Set<string>()
  const re = /(?:^|[\s(])#([a-zA-Z][\w/-]{0,31})/g
  for (const match of stripped.matchAll(re)) {
    const tag = match[1]?.toLowerCase()
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    found.push(tag)
  }
  return found
}

/** Clean snippet for docs sidebar and search previews. */
export function stripVoiceTokensForPreview(text: string): string {
  return text
    .replace(VOICE_EMBED_PATTERN, ' [Voice memo] ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function formatVoiceDuration(durationSec: number | undefined): string {
  if (durationSec === undefined || !Number.isFinite(durationSec) || durationSec < 0) return ''
  const total = Math.round(durationSec)
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function formatShortTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

export function deriveIdeaTitle(title: string, text: string, kind: FieldIdeaKind, hasVoice: boolean): string {
  const cleanTitle = title.trim()
  if (cleanTitle) return cleanTitle
  const firstLine = stripVoiceTokensForPreview(text.split(/\r?\n/).find((line) => line.trim().length > 0) ?? '')
    .replace(/^#+\s*/, '')
    .trim()
  if (firstLine) return firstLine.slice(0, 64)
  if (kind === 'voice' || hasVoice) {
    return `Voice memo · ${formatShortTimestamp(new Date().toISOString()) || 'clip'}`
  }
  return ''
}
