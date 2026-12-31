import { newId, type Contact } from '../model'
import { getMedia, saveMedia, saveSyncRoom, type StoredMedia } from '../store/db'
import type { StudioCommand, StudioWorkspace } from '../studio/types'
import { decryptBytes, decryptJson, encryptBytes, encryptJson, importRoomKey } from './crypto'
import { readSyncAuthKey } from './prefs'
import {
  relayMediaEndpoint,
  relayWsEndpoint,
  serverMessageSchema,
  syncAuthHeaders,
  SYNC_PROTOCOL_VERSION,
  type ClientMessage,
  type SequencedOp,
  type ServerMessage,
  type SyncRoomConfig,
} from './protocol'
import type { SyncConnectionState } from './client'

export const STUDIO_SYNC_ROOM_KEY = '__studio__'

export type DecryptedStudioOp =
  | { kind: 'studio-command'; command: StudioCommand; mediaHashes?: string[]; authorName?: string }
  | { kind: 'studio-contact-upsert'; contact: Contact; authorName?: string }
  | { kind: 'studio-contact-delete'; contactId: string; authorName?: string }

export interface DecryptedStudioSnapshot {
  kind: 'studio-snapshot'
  workspace: StudioWorkspace
  contacts: Contact[]
  capturedAt: string
}

export interface StudioSyncStatusSnapshot {
  state: SyncConnectionState
  roomId: string | null
  relayUrl: string | null
  peerCount: number
  lastSyncedAt: string | null
  lastError: string | null
}

export interface StudioSyncClientCallbacks {
  getState: () => { workspace: StudioWorkspace; contacts: Contact[] } | null
  applyRemoteOps: (ops: DecryptedStudioOp[]) => Promise<void>
  loadRemoteSnapshot: (workspace: StudioWorkspace, contacts: Contact[]) => Promise<void>
  onStatusChange: (status: StudioSyncStatusSnapshot) => void
}

const HEARTBEAT_MS = 25_000
const MAX_BACKOFF_MS = 15_000

function collectStudioMediaHashes(workspace: StudioWorkspace): string[] {
  const hashes = new Set<string>()
  if (workspace.profile.logoMediaId) hashes.add(workspace.profile.logoMediaId)
  for (const item of workspace.gearItems) {
    if (item.photoMediaId) hashes.add(item.photoMediaId)
  }
  for (const item of workspace.propItems ?? []) {
    if (item.photoMediaId) hashes.add(item.photoMediaId)
  }
  for (const item of workspace.costumeItems ?? []) {
    if (item.photoMediaId) hashes.add(item.photoMediaId)
  }
  for (const item of workspace.stopMotionItems ?? []) {
    if (item.photoMediaId) hashes.add(item.photoMediaId)
  }
  return [...hashes]
}

function collectCommandMediaHashes(command: StudioCommand): string[] {
  const hashes = new Set<string>()
  if (command.type === 'update-profile' && command.patch.logoMediaId) {
    hashes.add(command.patch.logoMediaId)
  } else if (command.type === 'add-gear-item' && command.item.photoMediaId) {
    hashes.add(command.item.photoMediaId)
  } else if (command.type === 'update-gear-item' && command.patch.photoMediaId) {
    hashes.add(command.patch.photoMediaId)
  } else if (command.type === 'add-prop-item' && command.item.photoMediaId) {
    hashes.add(command.item.photoMediaId)
  } else if (command.type === 'update-prop-item' && command.patch.photoMediaId) {
    hashes.add(command.patch.photoMediaId)
  } else if (command.type === 'add-prop-items') {
    for (const item of command.items) {
      if (item.photoMediaId) hashes.add(item.photoMediaId)
    }
  } else if (command.type === 'add-costume-item' && command.item.photoMediaId) {
    hashes.add(command.item.photoMediaId)
  } else if (command.type === 'update-costume-item' && command.patch.photoMediaId) {
    hashes.add(command.patch.photoMediaId)
  } else if (command.type === 'add-costume-items') {
    for (const item of command.items) {
      if (item.photoMediaId) hashes.add(item.photoMediaId)
    }
  } else if (command.type === 'add-gear-items') {
    for (const item of command.items) {
      if (item.photoMediaId) hashes.add(item.photoMediaId)
    }
  } else if (command.type === 'add-stop-motion-item' && command.item.photoMediaId) {
    hashes.add(command.item.photoMediaId)
  } else if (command.type === 'update-stop-motion-item' && command.patch.photoMediaId) {
    hashes.add(command.patch.photoMediaId)
  } else if (command.type === 'add-stop-motion-items') {
    for (const item of command.items) {
      if (item.photoMediaId) hashes.add(item.photoMediaId)
    }
  } else if (command.type === 'replace-workspace') {
    for (const h of collectStudioMediaHashes(command.workspace)) hashes.add(h)
  }
  return [...hashes]
}

/**
 * Reconnecting end-to-end encrypted sync client for Home Studio Management
 * (Studio Profile, Gear Locker, Crew & Clients Vault, Legal Docs, Contacts).
 */
export class StudioSyncClient {
  private config: SyncRoomConfig
  private clientId: string
  private displayName: string
  private callbacks: StudioSyncClientCallbacks
  private cryptoKey: CryptoKey | null = null
  private ws: WebSocket | null = null
  private closed = false
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private backoffMs = 800
  private uploadedMedia = new Set<string>()
  private pendingOps: Array<{ opId: string; createdAt: string; op: DecryptedStudioOp }> = []
  private status: StudioSyncStatusSnapshot

  constructor(
    config: SyncRoomConfig,
    clientId: string,
    displayName: string,
    callbacks: StudioSyncClientCallbacks,
  ) {
    this.config = { ...config, projectId: STUDIO_SYNC_ROOM_KEY }
    this.clientId = clientId
    this.displayName = displayName
    this.callbacks = callbacks
    this.status = {
      state: 'connecting',
      roomId: config.roomId,
      relayUrl: config.relayUrl,
      peerCount: 1,
      lastSyncedAt: null,
      lastError: null,
    }
  }

  get roomConfig(): SyncRoomConfig {
    return { ...this.config }
  }

  async start(): Promise<void> {
    this.closed = false
    try {
      this.cryptoKey = await importRoomKey(this.config.key)
    } catch (err) {
      this.updateStatus({
        state: 'error',
        lastError: err instanceof Error ? err.message : 'Invalid studio sync key.',
      })
      return
    }
    this.updateStatus({ state: 'connecting', lastError: null })
    this.openSocket()
  }

  stop(): void {
    this.closed = true
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'studio sync disconnect')
      } catch {
        // ignore
      }
      this.ws = null
    }
    this.updateStatus({ state: 'disconnected', peerCount: 0 })
  }

  async pushStudioCommand(command: StudioCommand): Promise<void> {
    const mediaHashes = collectCommandMediaHashes(command)
    await this.enqueueOp({
      kind: 'studio-command',
      command,
      ...(mediaHashes.length > 0 ? { mediaHashes } : {}),
      authorName: this.displayName,
    })
  }

  async pushContactUpsert(contact: Contact): Promise<void> {
    await this.enqueueOp({
      kind: 'studio-contact-upsert',
      contact,
      authorName: this.displayName,
    })
  }

  async pushContactDelete(contactId: string): Promise<void> {
    await this.enqueueOp({
      kind: 'studio-contact-delete',
      contactId,
      authorName: this.displayName,
    })
  }

  private async enqueueOp(op: DecryptedStudioOp): Promise<void> {
    if (this.closed) return
    this.pendingOps.push({
      opId: newId(),
      createdAt: new Date().toISOString(),
      op,
    })
    await this.flushPending()
  }

  private openSocket(): void {
    if (this.closed) return
    let socket: WebSocket
    try {
      socket = new WebSocket(relayWsEndpoint(this.config.relayUrl, this.config.roomId, readSyncAuthKey()))
    } catch (err) {
      this.updateStatus({
        state: 'reconnecting',
        lastError: err instanceof Error ? err.message : 'Unable to connect to relay.',
      })
      this.scheduleReconnect()
      return
    }
    this.ws = socket

    socket.addEventListener('open', () => {
      if (this.closed || this.ws !== socket) return
      this.backoffMs = 800
      this.updateStatus({ state: 'syncing', lastError: null })
      this.send({
        type: 'hello',
        protocol: SYNC_PROTOCOL_VERSION,
        roomId: this.config.roomId,
        clientId: this.clientId,
        lastSeq: this.config.lastSeq,
      })
      this.startHeartbeat()
    })

    socket.addEventListener('message', (event) => {
      if (this.closed || this.ws !== socket) return
      const raw = typeof event.data === 'string' ? event.data : ''
      if (!raw) return
      void this.handleRawMessage(raw)
    })

    socket.addEventListener('error', () => {
      if (this.closed || this.ws !== socket) return
      this.updateStatus({
        state: 'reconnecting',
        lastError: 'Studio sync interrupted. Reconnecting…',
      })
    })

    socket.addEventListener('close', () => {
      if (this.ws === socket) this.ws = null
      this.stopHeartbeat()
      if (this.closed) return
      this.updateStatus({ state: 'reconnecting' })
      this.scheduleReconnect()
    })
  }

  private startHeartbeat(): void {
    this.stopHeartbeat()
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.send({ type: 'ping', ts: Date.now() })
      }
    }, HEARTBEAT_MS)
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer) return
    const delay = this.backoffMs
    this.backoffMs = Math.min(MAX_BACKOFF_MS, Math.round(this.backoffMs * 1.6))
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.openSocket()
    }, delay)
  }

  private send(message: ClientMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
    this.ws.send(JSON.stringify(message))
  }

  private async handleRawMessage(raw: string): Promise<void> {
    let parsedJson: unknown
    try {
      parsedJson = JSON.parse(raw)
    } catch {
      return
    }
    const parsed = serverMessageSchema.safeParse(parsedJson)
    if (!parsed.success) return
    const msg: ServerMessage = parsed.data

    switch (msg.type) {
      case 'joined':
        await this.handleJoined(msg)
        break
      case 'ops':
        await this.handleIncomingOps(msg.ops)
        break
      case 'ack': {
        const acked = new Set(msg.acks.map((a) => a.opId))
        this.pendingOps = this.pendingOps.filter((item) => !acked.has(item.opId))
        const maxSeq = msg.acks.reduce((acc, a) => Math.max(acc, a.seq), this.config.lastSeq)
        if (maxSeq > this.config.lastSeq) {
          this.config.lastSeq = maxSeq
          await saveSyncRoom(this.config)
        }
        this.updateStatus({ lastSyncedAt: new Date().toISOString() })
        break
      }
      case 'snapshot':
        await this.handleIncomingSnapshot(msg.baseSeq, msg.payload)
        break
      case 'peer-joined':
      case 'peer-left':
        this.updateStatus({ peerCount: msg.peerCount })
        break
      case 'error':
        this.updateStatus({ lastError: msg.message })
        break
      case 'pong':
      case 'presence':
        break
    }
  }

  private async handleJoined(msg: Extract<ServerMessage, { type: 'joined' }>): Promise<void> {
    if (!this.cryptoKey) return
    const local = this.callbacks.getState()

    if (!msg.hasSnapshot && local) {
      await this.uploadMediaHashes(collectStudioMediaHashes(local.workspace))
      const snap: DecryptedStudioSnapshot = {
        kind: 'studio-snapshot',
        workspace: local.workspace,
        contacts: local.contacts,
        capturedAt: new Date().toISOString(),
      }
      const encrypted = await encryptJson(this.cryptoKey, snap)
      this.send({ type: 'put-snapshot', baseSeq: msg.headSeq, payload: encrypted })
      this.config.lastSeq = Math.max(this.config.lastSeq, msg.headSeq)
      await saveSyncRoom(this.config)
    } else if (msg.snapshot && (!local || this.config.lastSeq < msg.snapshot.baseSeq)) {
      await this.handleIncomingSnapshot(msg.snapshot.baseSeq, msg.snapshot.payload)
    }

    if (msg.ops.length > 0) {
      await this.handleIncomingOps(msg.ops)
    }

    this.updateStatus({
      state: 'connected',
      peerCount: msg.peerCount,
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
    })

    await this.flushPending()
  }

  private async handleIncomingSnapshot(
    baseSeq: number,
    payload: { iv: string; ct: string },
  ): Promise<void> {
    if (!this.cryptoKey) return
    try {
      const snap = await decryptJson<DecryptedStudioSnapshot>(this.cryptoKey, payload)
      if (snap.kind !== 'studio-snapshot') return
      await this.fetchMediaHashes(collectStudioMediaHashes(snap.workspace))
      await this.callbacks.loadRemoteSnapshot(snap.workspace, snap.contacts)
      this.config.lastSeq = Math.max(this.config.lastSeq, baseSeq)
      await saveSyncRoom(this.config)
      this.updateStatus({ lastSyncedAt: new Date().toISOString() })
    } catch {
      this.updateStatus({
        state: 'error',
        lastError: 'Unable to decrypt Studio snapshot. Verify the invite link.',
      })
    }
  }

  private async handleIncomingOps(ops: SequencedOp[]): Promise<void> {
    if (!this.cryptoKey || ops.length === 0) return
    let maxSeq = this.config.lastSeq
    const remoteOps: DecryptedStudioOp[] = []
    const mediaHashes = new Set<string>()

    for (const op of ops) {
      if (op.seq > maxSeq) maxSeq = op.seq
      if (op.clientId === this.clientId) continue
      try {
        const decoded = await decryptJson<DecryptedStudioOp>(this.cryptoKey, op.payload)
        if (decoded.kind === 'studio-command') {
          for (const h of decoded.mediaHashes ?? []) mediaHashes.add(h)
          remoteOps.push(decoded)
        } else if (
          decoded.kind === 'studio-contact-upsert' ||
          decoded.kind === 'studio-contact-delete'
        ) {
          remoteOps.push(decoded)
        }
      } catch {
        // skip undecryptable op
      }
    }

    if (mediaHashes.size > 0) {
      await this.fetchMediaHashes([...mediaHashes])
    }
    if (remoteOps.length > 0) {
      await this.callbacks.applyRemoteOps(remoteOps)
    }
    if (maxSeq > this.config.lastSeq) {
      this.config.lastSeq = maxSeq
      await saveSyncRoom(this.config)
    }
    this.updateStatus({ lastSyncedAt: new Date().toISOString() })
  }

  private async flushPending(): Promise<void> {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN || !this.cryptoKey) return
    if (this.pendingOps.length === 0) return

    const mediaHashes = new Set<string>()
    for (const item of this.pendingOps) {
      if (item.op.kind === 'studio-command') {
        for (const h of item.op.mediaHashes ?? []) mediaHashes.add(h)
      }
    }
    if (mediaHashes.size > 0) {
      await this.uploadMediaHashes([...mediaHashes])
    }

    const batch = []
    for (const item of this.pendingOps.slice(0, 100)) {
      const payload = await encryptJson(this.cryptoKey, item.op)
      batch.push({
        opId: item.opId,
        clientId: this.clientId,
        createdAt: item.createdAt,
        payload,
      })
    }
    if (batch.length > 0) {
      this.send({ type: 'push-ops', ops: batch })
    }
  }

  private async uploadMediaHashes(hashes: string[]): Promise<void> {
    if (!this.cryptoKey) return
    for (const hash of hashes) {
      if (this.uploadedMedia.has(hash)) continue
      const stored = await getMedia(hash)
      if (!stored) continue
      try {
        const meta = new TextEncoder().encode(JSON.stringify({ mime: stored.mime, name: stored.name }))
        const raw = new Uint8Array(stored.data)
        const framed = new Uint8Array(4 + meta.byteLength + raw.byteLength)
        new DataView(framed.buffer).setUint32(0, meta.byteLength, false)
        framed.set(meta, 4)
        framed.set(raw, 4 + meta.byteLength)
        const encrypted = await encryptBytes(this.cryptoKey, framed)
        const res = await fetch(relayMediaEndpoint(this.config.relayUrl, this.config.roomId, hash), {
          method: 'PUT',
          headers: {
            'content-type': 'application/octet-stream',
            ...syncAuthHeaders(readSyncAuthKey()),
          },
          body: encrypted as BodyInit,
        })
        if (res.ok) this.uploadedMedia.add(hash)
      } catch {
        // non-fatal
      }
    }
  }

  private async fetchMediaHashes(hashes: string[]): Promise<void> {
    if (!this.cryptoKey) return
    for (const hash of hashes) {
      const existing = await getMedia(hash)
      if (existing) continue
      try {
        const res = await fetch(relayMediaEndpoint(this.config.relayUrl, this.config.roomId, hash))
        if (!res.ok) continue
        const encrypted = new Uint8Array(await res.arrayBuffer())
        const framed = await decryptBytes(this.cryptoKey, encrypted)
        if (framed.byteLength < 4) continue
        const metaLen = new DataView(framed.buffer, framed.byteOffset, framed.byteLength).getUint32(0, false)
        if (4 + metaLen > framed.byteLength) continue
        const meta = JSON.parse(new TextDecoder().decode(framed.subarray(4, 4 + metaLen))) as {
          mime: string
          name: string
        }
        const stored: StoredMedia = {
          mime: meta.mime || 'application/octet-stream',
          name: meta.name || hash,
          data: framed.slice(4 + metaLen).buffer,
        }
        await saveMedia(hash, stored)
      } catch {
        // non-fatal
      }
    }
  }

  private updateStatus(patch: Partial<StudioSyncStatusSnapshot>): void {
    this.status = { ...this.status, ...patch }
    this.callbacks.onStatusChange({ ...this.status })
  }
}
