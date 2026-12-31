import { z } from 'zod'
import type { MoodBoard, Project, ShotList, Storyboard } from '../model'
import { getMedia } from '../store/db'
import { readSyncAuthKey } from './prefs'
import { relayHttpBase, syncAuthHeaders } from './protocol'

export type ClientReviewKind = 'mood-board' | 'storyboard' | 'shot-list' | 'quote'
export type ReviewApprovalState = 'pending' | 'approved' | 'changes-requested'

export const reviewItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: z.string().optional(),
  notes: z.string().optional(),
  meta: z.string().optional(),
  imageDataUrl: z.string().optional(),
  palette: z.array(z.string()).optional(),
})

export const reviewCommentSchema = z.object({
  id: z.string(),
  itemId: z.string().optional(),
  author: z.string(),
  body: z.string(),
  createdAt: z.string(),
  resolved: z.boolean().optional(),
})

export const reviewApprovalSchema = z.object({
  status: z.enum(['pending', 'approved', 'changes-requested']),
  by: z.string().optional(),
  note: z.string().optional(),
  updatedAt: z.string().optional(),
})

export const clientReviewStatusSchema = z.object({
  reviewId: z.string(),
  token: z.string(),
  version: z.number().int().positive(),
  kind: z.enum(['mood-board', 'storyboard', 'shot-list', 'quote']),
  projectTitle: z.string(),
  title: z.string(),
  subtitle: z.string().optional(),
  notes: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  url: z.string(),
  items: z.array(reviewItemSchema),
  comments: z.array(reviewCommentSchema),
  approval: reviewApprovalSchema,
})

export type ReviewItem = z.infer<typeof reviewItemSchema>
export type ReviewComment = z.infer<typeof reviewCommentSchema>
export type ReviewApproval = z.infer<typeof reviewApprovalSchema>
export type ClientReviewStatus = z.infer<typeof clientReviewStatusSchema>

export interface PublishClientReviewPayload {
  reviewId?: string
  kind: ClientReviewKind
  projectId: string
  sourceId: string
  projectTitle: string
  title: string
  subtitle?: string
  notes?: string
  items: ReviewItem[]
}

const REVIEW_STORAGE_PREFIX = 'avps:client-review:'

function reviewStorageKey(projectId: string, kind: ClientReviewKind, sourceId: string): string {
  return `${REVIEW_STORAGE_PREFIX}${projectId}:${kind}:${sourceId}`
}

export function readStoredReviewId(
  projectId: string,
  kind: ClientReviewKind,
  sourceId: string,
): string | null {
  try {
    return window.localStorage.getItem(reviewStorageKey(projectId, kind, sourceId))
  } catch {
    return null
  }
}

export function writeStoredReviewId(
  projectId: string,
  kind: ClientReviewKind,
  sourceId: string,
  reviewId: string,
): void {
  try {
    window.localStorage.setItem(reviewStorageKey(projectId, kind, sourceId), reviewId)
  } catch {
    // ignore storage failures
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

async function resolveMediaDataUrl(hash: string | undefined): Promise<string | undefined> {
  if (!hash) return undefined
  if (hash.startsWith('data:image/')) return hash
  try {
    const stored = await getMedia(hash)
    if (!stored || !stored.mime.startsWith('image/')) return undefined
    const b64 = bytesToBase64(new Uint8Array(stored.data))
    return `data:${stored.mime};base64,${b64}`
  } catch {
    return undefined
  }
}

function swatchToHex(swatch: { r: number; g: number; b: number }): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
  return (
    '#' +
    [clamp(swatch.r), clamp(swatch.g), clamp(swatch.b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  )
}

export async function buildMoodBoardReviewPayload(
  project: Project,
  board: MoodBoard,
  existingReviewId?: string | null,
): Promise<PublishClientReviewPayload> {
  const items: ReviewItem[] = []
  for (let i = 0; i < board.items.length; i += 1) {
    const entry = board.items[i]!
    const imageDataUrl = await resolveMediaDataUrl(entry.image)
    const palette = (entry.palette ?? []).map(swatchToHex)
    items.push({
      id: entry.id,
      title: entry.caption.trim() || `Reference ${i + 1}`,
      ...(entry.notes.trim() ? { notes: entry.notes.trim() } : {}),
      ...(imageDataUrl ? { imageDataUrl } : {}),
      ...(palette.length > 0 ? { palette } : {}),
    })
  }
  return {
    ...(existingReviewId ? { reviewId: existingReviewId } : {}),
    kind: 'mood-board',
    projectId: project.id,
    sourceId: board.id,
    projectTitle: project.title,
    title: board.name.trim() || 'Mood board',
    subtitle: `Lookbook · ${items.length} item${items.length === 1 ? '' : 's'}`,
    ...(board.notes.trim() ? { notes: board.notes.trim() } : {}),
    items,
  }
}

export async function buildStoryboardReviewPayload(
  project: Project,
  storyboard: Storyboard,
  existingReviewId?: string | null,
): Promise<PublishClientReviewPayload> {
  const items: ReviewItem[] = []
  for (let i = 0; i < storyboard.frames.length; i += 1) {
    const frame = storyboard.frames[i]!
    const imageDataUrl = await resolveMediaDataUrl(frame.image)
    const metaParts = [
      frame.shotSize?.trim(),
      frame.cameraMove ? 'Camera move' : '',
      frame.durationSec ? `${frame.durationSec}s` : '',
    ].filter(Boolean)
    items.push({
      id: frame.id,
      title: frame.title.trim() || `Frame ${frame.number || i + 1}`,
      subtitle: `Frame ${frame.number || i + 1}`,
      ...(metaParts.length > 0 ? { meta: metaParts.join(' · ') } : {}),
      ...(frame.notes.trim() ? { notes: frame.notes.trim() } : {}),
      ...(imageDataUrl ? { imageDataUrl } : {}),
    })
  }
  return {
    ...(existingReviewId ? { reviewId: existingReviewId } : {}),
    kind: 'storyboard',
    projectId: project.id,
    sourceId: storyboard.id,
    projectTitle: project.title,
    title: storyboard.name.trim() || 'Storyboard',
    subtitle: `Storyboard · ${items.length} frame${items.length === 1 ? '' : 's'}${storyboard.aspectRatio ? ` · ${storyboard.aspectRatio}` : ''}`,
    items,
  }
}

export async function buildShotListReviewPayload(
  project: Project,
  shotList: ShotList,
  existingReviewId?: string | null,
): Promise<PublishClientReviewPayload> {
  const items: ReviewItem[] = []
  for (let i = 0; i < shotList.shots.length; i += 1) {
    const shot = shotList.shots[i]!
    const imageDataUrl = await resolveMediaDataUrl(shot.image)
    const metaParts = [shot.size, shot.angle, shot.movement, shot.lens, shot.equipment]
      .map((v) => v.trim())
      .filter(Boolean)
    items.push({
      id: shot.id,
      title: shot.description.trim() || `Shot ${shot.number || i + 1}`,
      subtitle: `Shot ${shot.number || i + 1}`,
      ...(metaParts.length > 0 ? { meta: metaParts.join(' · ') } : {}),
      ...(shot.notes.trim() ? { notes: shot.notes.trim() } : {}),
      ...(imageDataUrl ? { imageDataUrl } : {}),
    })
  }
  return {
    ...(existingReviewId ? { reviewId: existingReviewId } : {}),
    kind: 'shot-list',
    projectId: project.id,
    sourceId: shotList.id,
    projectTitle: project.title,
    title: shotList.name.trim() || 'Shot list',
    subtitle: `Shot list · ${items.length} shot${items.length === 1 ? '' : 's'}`,
    items,
  }
}

export async function publishClientReview(
  relayUrl: string,
  payload: PublishClientReviewPayload,
): Promise<ClientReviewStatus> {
  const base = relayHttpBase(relayUrl)
  const response = await fetch(`${base}/reviews`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...syncAuthHeaders(readSyncAuthKey()),
    },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    throw new Error(`Client review publish failed (${response.status}).`)
  }
  return clientReviewStatusSchema.parse(await response.json())
}

export async function fetchClientReviewStatus(
  relayUrl: string,
  reviewId: string,
): Promise<ClientReviewStatus> {
  const base = relayHttpBase(relayUrl)
  const response = await fetch(`${base}/reviews/${encodeURIComponent(reviewId)}/status`)
  if (!response.ok) {
    throw new Error(`Unable to fetch client review (${response.status}).`)
  }
  return clientReviewStatusSchema.parse(await response.json())
}

export async function postClientReviewComment(
  relayUrl: string,
  reviewId: string,
  token: string,
  input: { author: string; body: string; itemId?: string },
): Promise<ClientReviewStatus> {
  const base = relayHttpBase(relayUrl)
  const response = await fetch(
    `${base}/reviews/${encodeURIComponent(reviewId)}/v/${encodeURIComponent(token)}/comment`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    },
  )
  if (!response.ok) {
    throw new Error(`Unable to post comment (${response.status}).`)
  }
  return clientReviewStatusSchema.parse(await response.json())
}

export async function resolveClientReviewComment(
  relayUrl: string,
  reviewId: string,
  commentId: string,
  resolved: boolean,
): Promise<ClientReviewStatus> {
  const base = relayHttpBase(relayUrl)
  const response = await fetch(
    `${base}/reviews/${encodeURIComponent(reviewId)}/comments/${encodeURIComponent(commentId)}/resolve`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...syncAuthHeaders(readSyncAuthKey()),
      },
      body: JSON.stringify({ resolved }),
    },
  )
  if (!response.ok) {
    throw new Error(`Unable to update comment (${response.status}).`)
  }
  return clientReviewStatusSchema.parse(await response.json())
}
