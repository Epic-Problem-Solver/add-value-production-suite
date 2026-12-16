import { describe, expect, it } from 'vitest'
import { buildProjectMerge } from '../../src/files/sync'
import { apply, createProject, newId, projectSchema, type FieldVoiceMemo } from '../../src/model'
import {
  deriveIdeaTitle,
  extractInlineTags,
  formatVoiceDuration,
  insertVoiceEmbedAt,
  makeVoiceEmbedToken,
  parseIdeaBodySegments,
  removeVoiceEmbedFromText,
  replaceIdeaTextSegment,
  stripVoiceTokensForPreview,
} from '../../src/ui/idea-helpers'

describe('idea-helpers', () => {
  it('parses interleaved text and implanted voice memos, plus orphaned memos', () => {
    const memoA: FieldVoiceMemo = {
      id: 'memo-a',
      mediaHash: 'hash-a',
      label: 'Rain beat',
      durationSec: 12,
      createdAt: '2026-12-16T10:00:00.000Z',
    }
    const memoB: FieldVoiceMemo = {
      id: 'memo-b',
      mediaHash: 'hash-b',
      label: 'Orphan clip',
      createdAt: '2026-12-16T10:01:00.000Z',
    }
    const text = `Intro line\n${makeVoiceEmbedToken('memo-a')}\nAfter clip`
    const segments = parseIdeaBodySegments(text, [memoA, memoB])

    expect(segments.map((s) => s.kind)).toEqual(['text', 'voice', 'text', 'voice'])
    expect(segments[0]).toMatchObject({ kind: 'text', value: 'Intro line\n' })
    expect(segments[1]).toMatchObject({ kind: 'voice', memoId: 'memo-a', memo: memoA })
    expect(segments[2]).toMatchObject({ kind: 'text', value: '\nAfter clip' })
    expect(segments[3]).toMatchObject({ kind: 'voice', memoId: 'memo-b', memo: memoB, orphaned: true })
  })

  it('inserts, replaces around, and removes implanted voice tokens cleanly', () => {
    const { text, nextCursor } = insertVoiceEmbedAt('First line\nSecond line', 10, 'clip-1')
    expect(text).toBe('First line\n![[voice:clip-1]]\nSecond line')
    expect(nextCursor).toBe('First line\n![[voice:clip-1]]\n'.length)

    const segments = parseIdeaBodySegments(text, [
      { id: 'clip-1', mediaHash: 'h1', createdAt: '2026-12-16T10:00:00.000Z' },
    ])
    const afterSeg = segments[2]
    expect(afterSeg?.kind).toBe('text')
    if (afterSeg?.kind === 'text') {
      const updated = replaceIdeaTextSegment(text, afterSeg.start, afterSeg.end, '\nEdited second line')
      expect(updated).toBe('First line\n![[voice:clip-1]]\nEdited second line')
      expect(removeVoiceEmbedFromText(updated, 'clip-1')).toBe('First line\nEdited second line')
    }
  })

  it('extracts inline Obsidian #tags without picking up markdown headings', () => {
    const body = '## Opening Beat\n# Not a tag\nFlicker headlights #lighting and #Sound-Design (#night) #lighting'
    expect(extractInlineTags(body)).toEqual(['lighting', 'sound-design', 'night'])
  })

  it('formats previews, durations, and fallback titles', () => {
    expect(stripVoiceTokensForPreview('Before ![[voice:abc]] after')).toBe('Before [Voice memo] after')
    expect(formatVoiceDuration(65)).toBe('1:05')
    expect(formatVoiceDuration(4)).toBe('0:04')
    expect(deriveIdeaTitle('', '## First heading\nBody', 'note', false)).toBe('First heading')
    expect(deriveIdeaTitle('Explicit', 'Body', 'note', false)).toBe('Explicit')
  })
})

describe('FieldIdea voiceMemos model & sync', () => {
  it('applies add-idea and update-idea with voiceMemos and passes schema validation', () => {
    const base = createProject({ title: 'Test Film' })
    const ideaId = newId()
    const memo: FieldVoiceMemo = {
      id: newId(),
      mediaHash: 'abc123hash',
      label: 'Porch rain',
      durationSec: 8,
      createdAt: '2026-12-16T10:00:00.000Z',
    }

    const withIdea = apply(base, {
      type: 'add-idea',
      idea: {
        id: ideaId,
        kind: 'note',
        title: 'Porch scene',
        text: `Notes\n${makeVoiceEmbedToken(memo.id)}`,
        voiceMemos: [memo],
        tags: ['rain'],
        createdAt: '2026-12-16T10:00:00.000Z',
        updatedAt: '2026-12-16T10:00:00.000Z',
      },
    })
    expect(projectSchema.safeParse(withIdea).success).toBe(true)
    expect(withIdea.ideas?.[0]?.voiceMemos).toEqual([memo])

    const cleared = apply(withIdea, {
      type: 'update-idea',
      ideaId,
      patch: { text: 'Notes', voiceMemos: null, updatedAt: '2026-12-16T10:05:00.000Z' },
    })
    expect(cleared.ideas?.[0]?.voiceMemos).toBeUndefined()
  })

  it('syncs updated voiceMemos during cross-device project merge', () => {
    const base = createProject({ title: 'Sync Film' })
    const ideaId = newId()
    const local = apply(base, {
      type: 'add-idea',
      idea: {
        id: ideaId,
        kind: 'note',
        title: 'Car scene',
        text: 'Initial beat',
        tags: [],
        createdAt: '2026-12-16T10:00:00.000Z',
        updatedAt: '2026-12-16T10:00:00.000Z',
      },
    })
    const memo: FieldVoiceMemo = {
      id: newId(),
      mediaHash: 'voicehash99',
      label: 'Engine idle',
      durationSec: 5,
      createdAt: '2026-12-16T10:02:00.000Z',
    }
    const incoming = apply(local, {
      type: 'update-idea',
      ideaId,
      patch: {
        text: `Initial beat\n${makeVoiceEmbedToken(memo.id)}`,
        voiceMemos: [memo],
        updatedAt: '2026-12-16T10:02:00.000Z',
      },
    })

    const plan = buildProjectMerge(local, incoming)
    expect(plan.summary.ideasAdded).toBe(1)
    let merged = local
    for (const cmd of plan.commands) merged = apply(merged, cmd)
    expect(merged.ideas?.[0]?.voiceMemos).toEqual([memo])
  })
})
