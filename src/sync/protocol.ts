import { z } from 'zod'
import type { Command, Project } from '../model'
import { isValidRoomKey, type EncryptedPayload } from './crypto'

export const SYNC_PROTOCOL_VERSION = 1

export const encryptedPayloadSchema = z.object({
  iv: z.string().min(1).max(64),
  ct: z.string().min(1),
})

export const outboundOpSchema = z.object({
  opId: z.string().min(1).max(128),
  clientId: z.string().min(1).max(128),
  createdAt: z.string().min(1).max(64),
  payload: encryptedPayloadSchema,
})

export const sequencedOpSchema = outboundOpSchema.extend({
  seq: z.number().int().positive(),
})

export const snapshotEnvelopeSchema = z.object({
  baseSeq: z.number().int().nonnegative(),
  payload: encryptedPayloadSchema,
})

export const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    protocol: z.literal(SYNC_PROTOCOL_VERSION),
    roomId: z.string().min(4).max(128),
    clientId: z.string().min(1).max(128),
    lastSeq: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal('push-ops'),
    ops: z.array(outboundOpSchema).max(200),
  }),
  z.object({
    type: z.literal('put-snapshot'),
    baseSeq: z.number().int().nonnegative(),
    payload: encryptedPayloadSchema,
  }),
  z.object({
    type: z.literal('presence'),
    payload: encryptedPayloadSchema,
  }),
  z.object({
    type: z.literal('ping'),
    ts: z.number(),
  }),
])

export const serverMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('joined'),
    roomId: z.string(),
    headSeq: z.number().int().nonnegative(),
    hasSnapshot: z.boolean(),
    peerCount: z.number().int().nonnegative(),
    snapshot: snapshotEnvelopeSchema.optional(),
    ops: z.array(sequencedOpSchema),
  }),
  z.object({
    type: z.literal('ops'),
    ops: z.array(sequencedOpSchema),
  }),
  z.object({
    type: z.literal('ack'),
    acks: z.array(
      z.object({
        opId: z.string(),
        seq: z.number().int().positive(),
      }),
    ),
  }),
  z.object({
    type: z.literal('snapshot'),
    baseSeq: z.number().int().nonnegative(),
    payload: encryptedPayloadSchema,
  }),
  z.object({
    type: z.literal('presence'),
    clientId: z.string(),
    payload: encryptedPayloadSchema,
  }),
  z.object({
    type: z.literal('peer-joined'),
    clientId: z.string(),
    peerCount: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal('peer-left'),
    clientId: z.string(),
    peerCount: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal('error'),
    code: z.string(),
    message: z.string(),
  }),
  z.object({
    type: z.literal('pong'),
    ts: z.number(),
  }),
])

export type OutboundOp = z.infer<typeof outboundOpSchema>
export type SequencedOp = z.infer<typeof sequencedOpSchema>
export type SnapshotEnvelope = z.infer<typeof snapshotEnvelopeSchema>
export type ClientMessage = z.infer<typeof clientMessageSchema>
export type ServerMessage = z.infer<typeof serverMessageSchema>

export interface DecryptedProjectCommandOp {
  kind: 'project-command'
  command: Command
  mediaHashes?: string[]
  authorName?: string
}

export interface ProjectTeamComment {
  id: string
  author: string
  clientId: string
  view: string
  sceneId?: string
  body: string
  createdAt: string
  resolved?: boolean
}

export interface DecryptedProjectCommentOp {
  kind: 'project-comment'
  comment: ProjectTeamComment
}

export interface DecryptedProjectCommentResolveOp {
  kind: 'project-comment-resolve'
  commentId: string
  resolved: boolean
}

export type DecryptedProjectOp =
  | DecryptedProjectCommandOp
  | DecryptedProjectCommentOp
  | DecryptedProjectCommentResolveOp

export interface DecryptedProjectSnapshot {
  kind: 'project-snapshot'
  project: Project
  capturedAt: string
}

export interface DecryptedPresence {
  clientId: string
  name: string
  view: string
  sceneId?: string
  editingScript?: boolean
  updatedAt: string
}

export interface SyncInvite {
  roomId: string
  key: string
  relayUrl?: string
}

export interface SyncRoomConfig {
  projectId: string
  roomId: string
  key: string
  relayUrl: string
  lastSeq: number
  joinedAt: string
  role: 'host' | 'guest'
}

export interface QueuedSyncOp {
  opId: string
  projectId: string
  roomId: string
  clientId: string
  createdAt: string
  command: Command
  mediaHashes: string[]
  payload?: EncryptedPayload
}

export const DEFAULT_LOCAL_RELAY_URL = 'ws://127.0.0.1:8787'

export function normalizeRelayUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) return DEFAULT_LOCAL_RELAY_URL
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace(/^http/i, 'ws')
  }
  if (/^wss?:\/\//i.test(trimmed)) {
    return trimmed
  }
  return `ws://${trimmed}`
}

export function relayHttpBase(relayUrl: string): string {
  const ws = normalizeRelayUrl(relayUrl)
  return ws.replace(/^ws/i, 'http').replace(/\/+$/, '')
}

export function relayWsEndpoint(relayUrl: string, roomId: string, authKey?: string): string {
  const ws = normalizeRelayUrl(relayUrl).replace(/\/+$/, '')
  const base = `${ws}/rooms/${encodeURIComponent(roomId)}/ws`
  const key = authKey?.trim()
  return key ? `${base}?key=${encodeURIComponent(key)}` : base
}

export function syncAuthHeaders(authKey?: string): Record<string, string> {
  const key = authKey?.trim()
  return key ? { authorization: `Bearer ${key}` } : {}
}

export interface SyncAccountStatus {
  authRequired: boolean
  plan: 'indie' | 'studio' | 'self-hosted'
  status: string
  storageBytes: number
  storageLimitBytes: number
  emailsSent: number
  emailLimit: number
  smsSent: number
  smsLimit: number
  smsCredits: number
  backupRetentionDays: number
}

export async function fetchSyncAccountStatus(
  relayUrl: string,
  authKey?: string,
): Promise<SyncAccountStatus | null> {
  const http = relayHttpBase(relayUrl)
  const response = await fetch(`${http}/account/status`, {
    headers: syncAuthHeaders(authKey),
  })
  if (!response.ok) return null
  return (await response.json()) as SyncAccountStatus
}

export function relayMediaEndpoint(relayUrl: string, roomId: string, hash: string): string {
  const http = relayHttpBase(relayUrl)
  return `${http}/rooms/${encodeURIComponent(roomId)}/media/${encodeURIComponent(hash)}`
}

export function buildSyncInviteUrl(appBaseUrl: string, invite: SyncInvite): string {
  const cleanBase = appBaseUrl.split('#')[0] ?? appBaseUrl
  const params = new URLSearchParams()
  params.set('sync', `${invite.roomId}.${invite.key}`)
  if (invite.relayUrl) params.set('relay', normalizeRelayUrl(invite.relayUrl))
  return `${cleanBase}#${params.toString()}`
}

export function buildStudioSyncInviteUrl(appBaseUrl: string, invite: SyncInvite): string {
  const cleanBase = appBaseUrl.split('#')[0] ?? appBaseUrl
  const params = new URLSearchParams()
  params.set('studio-sync', `${invite.roomId}.${invite.key}`)
  if (invite.relayUrl) params.set('relay', normalizeRelayUrl(invite.relayUrl))
  return `${cleanBase}#${params.toString()}`
}

export function parseStudioSyncInvite(input: string): SyncInvite | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  const hashIndex = trimmed.indexOf('#')
  const candidate = hashIndex >= 0 ? trimmed.slice(hashIndex + 1) : trimmed
  if (candidate.includes('studio-sync=')) {
    const params = new URLSearchParams(candidate.replace(/^\/+/, ''))
    const pair = params.get('studio-sync')
    const relay = params.get('relay') ?? undefined
    if (pair) {
      const normalized = parseSyncInvite(relay ? `sync=${pair}&relay=${encodeURIComponent(relay)}` : pair)
      return normalized
    }
  }
  return parseSyncInvite(trimmed)
}

export function parseSyncInvite(input: string): SyncInvite | null {
  const trimmed = input.trim()
  if (!trimmed) return null

  const parsePair = (pair: string, relayUrl?: string): SyncInvite | null => {
    const dot = pair.indexOf('.')
    if (dot <= 0 || dot >= pair.length - 1) return null
    const roomId = pair.slice(0, dot).trim()
    const key = pair.slice(dot + 1).trim()
    if (!/^[A-Za-z0-9_-]{4,128}$/.test(roomId)) return null
    if (!isValidRoomKey(key)) return null
    return relayUrl ? { roomId, key, relayUrl: normalizeRelayUrl(relayUrl) } : { roomId, key }
  }

  // Case 1: Full URL or hash fragment containing sync=<roomId>.<key>
  const hashIndex = trimmed.indexOf('#')
  const candidate = hashIndex >= 0 ? trimmed.slice(hashIndex + 1) : trimmed
  if (candidate.includes('sync=')) {
    const params = new URLSearchParams(candidate.replace(/^\/+/, ''))
    const pair = params.get('sync')
    const relay = params.get('relay') ?? undefined
    if (pair) return parsePair(pair, relay)
  }

  // Case 2: Bare <roomId>.<key> room code
  return parsePair(trimmed)
}
