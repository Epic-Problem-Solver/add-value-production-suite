import { apply, newId, validate, type AtomicCommand, type Command, type Project } from '../model'
import {
  deleteQueuedSyncOps,
  enqueueSyncOp,
  getMedia,
  listQueuedSyncOps,
  saveMedia,
  saveSyncRoom,
  type StoredMedia,
} from '../store/db'
import { decryptBytes, decryptJson, encryptBytes, encryptJson, importRoomKey } from './crypto'
import { readSyncAuthKey } from './prefs'
import {
  relayMediaEndpoint,
  relayWsEndpoint,
  serverMessageSchema,
  syncAuthHeaders,
  SYNC_PROTOCOL_VERSION,
  type ClientMessage,
  type DecryptedPresence,
  type DecryptedProjectCommandOp,
  type DecryptedProjectCommentOp,
  type DecryptedProjectCommentResolveOp,
  type DecryptedProjectOp,
  type DecryptedProjectSnapshot,
  type OutboundOp,
  type ProjectTeamComment,
  type QueuedSyncOp,
  type SequencedOp,
  type ServerMessage,
  type SyncRoomConfig,
} from './protocol'

export type SyncConnectionState = 'disconnected' | 'connecting' | 'syncing' | 'connected' | 'reconnecting' | 'error'

export interface PeerPresence extends DecryptedPresence {
  lastSeenMs: number
}

export interface SyncStatusSnapshot {
  state: SyncConnectionState
  roomId: string | null
  relayUrl: string | null
  peerCount: number
  queuedCount: number
  lastSyncedAt: string | null
  lastError: string | null
  peers: PeerPresence[]
  comments: ProjectTeamComment[]
}

export interface SyncClientCallbacks {
  getProject: () => Project | null
  applyRemoteCommands: (commands: Command[], meta: { authorName?: string; conflictBackup?: boolean }) => void
  loadRemoteSnapshot: (project: Project) => void
  onStatusChange: (status: SyncStatusSnapshot) => void
}

const PRESENCE_TTL_MS = 45_000
const HEARTBEAT_MS = 25_000
const MAX_BACKOFF_MS = 15_000

/**
 * Extract content-addressed media hashes referenced by a command so we can
 * proactively upload them before peers apply the command.
 */
export function extractMediaHashesFromCommand(command: Command): string[] {
  const hashes = new Set<string>()
  const visit = (cmd: AtomicCommand) => {
    if (cmd.type === 'add-media' && cmd.hash) {
      hashes.add(cmd.hash)
    } else if (cmd.type === 'add-idea' && cmd.idea.mediaHash) {
      hashes.add(cmd.idea.mediaHash)
    } else if (cmd.type === 'update-idea' && cmd.patch.mediaHash) {
      hashes.add(cmd.patch.mediaHash)
    } else if (cmd.type === 'add-location') {
      for (const h of cmd.location.photos ?? []) hashes.add(h)
    } else if (cmd.type === 'update-location') {
      for (const h of cmd.patch.photos ?? []) hashes.add(h)
    } else if (cmd.type === 'add-storyboard') {
      for (const frame of cmd.storyboard.frames) {
        if (frame.image) hashes.add(frame.image)
      }
    } else if (cmd.type === 'update-storyboard') {
      for (const frame of cmd.patch.frames ?? []) {
        if (frame.image) hashes.add(frame.image)
      }
    } else if (cmd.type === 'add-mood-board') {
      for (const item of cmd.moodBoard.items) {
        if (item.image) hashes.add(item.image)
      }
    } else if (cmd.type === 'update-mood-board') {
      for (const item of cmd.patch.items ?? []) {
        if (item.image) hashes.add(item.image)
      }
    }
  }
  if (command.type === 'batch') {
    for (const sub of command.commands) visit(sub)
  } else {
    visit(command)
  }
  return [...hashes]
}

export function commandTouchesScript(command: Command): boolean {
  if (command.type === 'set-script') return true
  if (command.type === 'batch') return command.commands.some((c) => c.type === 'set-script')
  return false
}

/**
 * Reconnecting end-to-end encrypted project sync client.
 * Speaks the shared JSON-over-WebSocket protocol + content-addressed encrypted media HTTP API.
 */
export class ProjectSyncClient {
  private config: SyncRoomConfig
  private clientId: string
  private displayName: string
  private callbacks: SyncClientCallbacks
  private cryptoKey: CryptoKey | null = null
  private ws: WebSocket | null = null
  private closed = false
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private backoffMs = 800
  private inflightOpIds = new Set<string>()
  private uploadedMedia = new Set<string>()
  private peerMap = new Map<string, PeerPresence>()
  private commentMap = new Map<string, ProjectTeamComment>()
  private lastPresenceView = 'script'
  private lastPresenceSceneId: string | undefined
  private lastPresenceEditingScript = false

  private status: SyncStatusSnapshot

  constructor(
    config: SyncRoomConfig,
    clientId: string,
    displayName: string,
    callbacks: SyncClientCallbacks,
  ) {
    this.config = { ...config }
    this.clientId = clientId
    this.displayName = displayName
    this.callbacks = callbacks
    this.status = {
      state: 'connecting',
      roomId: config.roomId,
      relayUrl: config.relayUrl,
      peerCount: 1,
      queuedCount: 0,
      lastSyncedAt: null,
      lastError: null,
      peers: [],
      comments: [],
    }
  }

  get roomConfig(): SyncRoomConfig {
    return { ...this.config }
  }

  get currentStatus(): SyncStatusSnapshot {
    return { ...this.status, peers: this.activePeers(), comments: this.sortedComments() }
  }

  setDisplayName(name: string): void {
    this.displayName = name
    void this.sendPresence(this.lastPresenceView, this.lastPresenceSceneId, this.lastPresenceEditingScript)
  }

  async start(): Promise<void> {
    this.closed = false
    try {
      this.cryptoKey = await importRoomKey(this.config.key)
    } catch (err) {
      this.updateStatus({
        state: 'error',
        lastError: err instanceof Error ? err.message : 'Invalid encryption key.',
      })
      return
    }
    const queued = await listQueuedSyncOps(this.config.projectId)
    this.updateStatus({ state: 'connecting', queuedCount: queued.length, lastError: null })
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
        this.ws.close(1000, 'client disconnect')
      } catch {
        // ignore
      }
      this.ws = null
    }
    this.peerMap.clear()
    this.updateStatus({ state: 'disconnected', peerCount: 0 })
  }

  /**
   * Queue a local domain command for E2EE sync. Persists to IndexedDB outbox first
   * so edits made offline are never lost.
   */
  async pushLocalCommand(command: Command): Promise<void> {
    if (this.closed) return
    const key = this.cryptoKey ?? (await importRoomKey(this.config.key))
    const mediaHashes = extractMediaHashesFromCommand(command)
    const inner: DecryptedProjectCommandOp = {
      kind: 'project-command',
      command,
      mediaHashes,
      authorName: this.displayName,
    }
    const payload = await encryptJson(key, inner)
    const op: QueuedSyncOp = {
      opId: newId(),
      projectId: this.config.projectId,
      roomId: this.config.roomId,
      clientId: this.clientId,
      createdAt: new Date().toISOString(),
      command,
      mediaHashes,
      payload,
    }
    await enqueueSyncOp(op)
    const queued = await listQueuedSyncOps(this.config.projectId)
    this.updateStatus({ queuedCount: queued.length })
    void this.flushOutbox()
  }

  async sendPresence(view: string, sceneId?: string, editingScript = false): Promise<void> {
    this.lastPresenceView = view
    this.lastPresenceSceneId = sceneId
    this.lastPresenceEditingScript = editingScript
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN || !this.cryptoKey) return
    const presence: DecryptedPresence = {
      clientId: this.clientId,
      name: this.displayName,
      view,
      ...(sceneId ? { sceneId } : {}),
      ...(editingScript ? { editingScript: true } : {}),
      updatedAt: new Date().toISOString(),
    }
    const payload = await encryptJson(this.cryptoKey, presence)
    this.send({ type: 'presence', payload })
  }

  async postComment(body: string, view: string, sceneId?: string): Promise<void> {
    const cleaned = body.trim()
    if (this.closed || !cleaned) return
    const key = this.cryptoKey ?? (await importRoomKey(this.config.key))
    const comment: ProjectTeamComment = {
      id: newId(),
      author: this.displayName,
      clientId: this.clientId,
      view,
      ...(sceneId ? { sceneId } : {}),
      body: cleaned,
      createdAt: new Date().toISOString(),
      resolved: false,
    }
    this.commentMap.set(comment.id, comment)
    this.updateStatus({})
    const inner: DecryptedProjectCommentOp = {
      kind: 'project-comment',
      comment,
    }
    const payload = await encryptJson(key, inner)
    this.send({
      type: 'push-ops',
      ops: [
        {
          opId: newId(),
          clientId: this.clientId,
          createdAt: comment.createdAt,
          payload,
        },
      ],
    })
  }

  async setCommentResolved(commentId: string, resolved: boolean): Promise<void> {
    if (this.closed) return
    const existing = this.commentMap.get(commentId)
    if (existing) {
      this.commentMap.set(commentId, { ...existing, resolved })
      this.updateStatus({})
    }
    const key = this.cryptoKey ?? (await importRoomKey(this.config.key))
    const inner: DecryptedProjectCommentResolveOp = {
      kind: 'project-comment-resolve',
      commentId,
      resolved,
    }
    const payload = await encryptJson(key, inner)
    this.send({
      type: 'push-ops',
      ops: [
        {
          opId: newId(),
          clientId: this.clientId,
          createdAt: new Date().toISOString(),
          payload,
        },
      ],
    })
  }

  private openSocket(): void {
    if (this.closed) return
    const url = relayWsEndpoint(this.config.relayUrl, this.config.roomId, readSyncAuthKey())
    let socket: WebSocket
    try {
      socket = new WebSocket(url)
    } catch (err) {
      this.updateStatus({
        state: 'reconnecting',
        lastError: err instanceof Error ? err.message : 'Unable to connect to sync relay.',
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
        lastError: 'Sync connection interrupted. Edits are queued locally.',
      })
    })

    socket.addEventListener('close', () => {
      if (this.ws === socket) this.ws = null
      this.stopHeartbeat()
      this.inflightOpIds.clear()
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
      this.pruneStalePeers()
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
      case 'ack':
        await this.handleAck(msg.acks)
        break
      case 'snapshot':
        await this.handleIncomingSnapshot(msg.baseSeq, msg.payload)
        break
      case 'presence':
        await this.handleIncomingPresence(msg.clientId, msg.payload)
        break
      case 'peer-joined':
        this.updateStatus({ peerCount: msg.peerCount })
        void this.sendPresence(this.lastPresenceView, this.lastPresenceSceneId, this.lastPresenceEditingScript)
        break
      case 'peer-left':
        this.peerMap.delete(msg.clientId)
        this.updateStatus({ peerCount: msg.peerCount })
        break
      case 'error':
        this.updateStatus({ lastError: msg.message })
        break
      case 'pong':
        break
    }
  }

  private async handleJoined(msg: Extract<ServerMessage, { type: 'joined' }>): Promise<void> {
    if (!this.cryptoKey) return

    // If room has no snapshot yet and we have a local project, seed the room.
    const localProject = this.callbacks.getProject()
    if (!msg.hasSnapshot && localProject) {
      await this.uploadAllProjectMedia(localProject)
      const snapshotPayload: DecryptedProjectSnapshot = {
        kind: 'project-snapshot',
        project: localProject,
        capturedAt: new Date().toISOString(),
      }
      const encrypted = await encryptJson(this.cryptoKey, snapshotPayload)
      this.send({ type: 'put-snapshot', baseSeq: msg.headSeq, payload: encrypted })
      this.config.lastSeq = Math.max(this.config.lastSeq, msg.headSeq)
      await saveSyncRoom(this.config)
    } else if (msg.snapshot && this.config.lastSeq < msg.snapshot.baseSeq) {
      await this.handleIncomingSnapshot(msg.snapshot.baseSeq, msg.snapshot.payload)
    } else if (msg.snapshot && !localProject) {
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

    await this.flushOutbox()
    void this.sendPresence(this.lastPresenceView, this.lastPresenceSceneId, this.lastPresenceEditingScript)
  }

  private async handleIncomingSnapshot(
    baseSeq: number,
    payload: { iv: string; ct: string },
  ): Promise<void> {
    if (!this.cryptoKey) return
    try {
      const decrypted = await decryptJson<DecryptedProjectSnapshot>(this.cryptoKey, payload)
      if (decrypted.kind !== 'project-snapshot') return
      const validated = validate(decrypted.project)
      await this.downloadMissingMedia(validated)
      this.config.projectId = validated.id
      this.config.lastSeq = Math.max(this.config.lastSeq, baseSeq)
      await saveSyncRoom(this.config)
      this.callbacks.loadRemoteSnapshot(validated)
      this.updateStatus({ lastSyncedAt: new Date().toISOString() })
    } catch {
      this.updateStatus({
        state: 'error',
        lastError: 'Unable to decrypt project snapshot. Check that the invite key matches.',
      })
    }
  }

  private async handleIncomingOps(ops: SequencedOp[]): Promise<void> {
    if (!this.cryptoKey || ops.length === 0) return
    const queued = await listQueuedSyncOps(this.config.projectId)
    const hasLocalScriptQueued = queued.some((op) => commandTouchesScript(op.command))

    const commandsToApply: Command[] = []
    let lastAuthor: string | undefined
    let needsScriptConflictBackup = false
    let maxSeq = this.config.lastSeq
    const mediaToFetch = new Set<string>()

    let commentsChanged = false
    for (const op of ops) {
      if (op.seq > maxSeq) maxSeq = op.seq
      try {
        const decrypted = await decryptJson<DecryptedProjectOp>(this.cryptoKey, op.payload)
        if (decrypted.kind === 'project-comment') {
          this.commentMap.set(decrypted.comment.id, decrypted.comment)
          commentsChanged = true
          continue
        }
        if (decrypted.kind === 'project-comment-resolve') {
          const existing = this.commentMap.get(decrypted.commentId)
          if (existing) {
            this.commentMap.set(decrypted.commentId, { ...existing, resolved: decrypted.resolved })
            commentsChanged = true
          }
          continue
        }
        // Ignore our own echoed project-command ops
        if (op.clientId === this.clientId) continue
        if (decrypted.kind !== 'project-command') continue
        for (const h of decrypted.mediaHashes ?? []) mediaToFetch.add(h)
        if (hasLocalScriptQueued && commandTouchesScript(decrypted.command)) {
          needsScriptConflictBackup = true
        }
        commandsToApply.push(decrypted.command)
        if (decrypted.authorName) lastAuthor = decrypted.authorName
      } catch {
        // Skip undecryptable op rather than crashing the loop
      }
    }

    if (mediaToFetch.size > 0) {
      await this.fetchMediaHashes([...mediaToFetch])
    }

    if (commandsToApply.length > 0) {
      this.callbacks.applyRemoteCommands(commandsToApply, {
        authorName: lastAuthor,
        conflictBackup: needsScriptConflictBackup,
      })
    }

    if (maxSeq > this.config.lastSeq) {
      this.config.lastSeq = maxSeq
      await saveSyncRoom(this.config)
    }
    this.updateStatus({
      lastSyncedAt: new Date().toISOString(),
      ...(commentsChanged ? {} : {}),
    })
  }

  private async handleAck(acks: Array<{ opId: string; seq: number }>): Promise<void> {
    if (acks.length === 0) return
    const ackedIds = acks.map((a) => a.opId)
    for (const id of ackedIds) this.inflightOpIds.delete(id)
    const maxSeq = acks.reduce((acc, item) => Math.max(acc, item.seq), this.config.lastSeq)
    if (maxSeq > this.config.lastSeq) {
      this.config.lastSeq = maxSeq
      await saveSyncRoom(this.config)
    }
    await deleteQueuedSyncOps(ackedIds)
    const remaining = await listQueuedSyncOps(this.config.projectId)
    this.updateStatus({
      queuedCount: remaining.length,
      lastSyncedAt: new Date().toISOString(),
    })
  }

  private async handleIncomingPresence(
    clientId: string,
    payload: { iv: string; ct: string },
  ): Promise<void> {
    if (!this.cryptoKey || clientId === this.clientId) return
    try {
      const decrypted = await decryptJson<DecryptedPresence>(this.cryptoKey, payload)
      this.peerMap.set(clientId, { ...decrypted, lastSeenMs: Date.now() })
      this.updateStatus({})
    } catch {
      // ignore invalid presence packet
    }
  }

  private async flushOutbox(): Promise<void> {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN || !this.cryptoKey) return
    const queued = await listQueuedSyncOps(this.config.projectId)
    const pending = queued.filter((op) => !this.inflightOpIds.has(op.opId))
    if (pending.length === 0) return

    // Upload any referenced media blobs first so peers can render them immediately.
    const mediaHashes = new Set<string>()
    for (const op of pending) {
      for (const hash of op.mediaHashes) mediaHashes.add(hash)
    }
    if (mediaHashes.size > 0) {
      await this.uploadMediaHashes([...mediaHashes])
    }

    const outbound: OutboundOp[] = []
    for (const op of pending.slice(0, 100)) {
      const payload =
        op.payload ??
        (await encryptJson(this.cryptoKey, {
          kind: 'project-command',
          command: op.command,
          mediaHashes: op.mediaHashes,
          authorName: this.displayName,
        } satisfies DecryptedProjectCommandOp))
      this.inflightOpIds.add(op.opId)
      outbound.push({
        opId: op.opId,
        clientId: op.clientId,
        createdAt: op.createdAt,
        payload,
      })
    }

    if (outbound.length > 0) {
      this.send({ type: 'push-ops', ops: outbound })
    }
  }

  private async uploadAllProjectMedia(project: Project): Promise<void> {
    const hashes = Object.keys(project.media ?? {})
    if (hashes.length === 0) return
    await this.uploadMediaHashes(hashes)
  }

  private async uploadMediaHashes(hashes: string[]): Promise<void> {
    if (!this.cryptoKey) return
    for (const hash of hashes) {
      if (this.uploadedMedia.has(hash)) continue
      const stored = await getMedia(hash)
      if (!stored) continue
      try {
        const envelope = new TextEncoder().encode(
          JSON.stringify({ mime: stored.mime, name: stored.name }),
        )
        const raw = new Uint8Array(stored.data)
        const framed = new Uint8Array(4 + envelope.byteLength + raw.byteLength)
        new DataView(framed.buffer).setUint32(0, envelope.byteLength, false)
        framed.set(envelope, 4)
        framed.set(raw, 4 + envelope.byteLength)

        const encrypted = await encryptBytes(this.cryptoKey, framed)
        const res = await fetch(relayMediaEndpoint(this.config.relayUrl, this.config.roomId, hash), {
          method: 'PUT',
          headers: {
            'content-type': 'application/octet-stream',
            ...syncAuthHeaders(readSyncAuthKey()),
          },
          body: encrypted as BodyInit,
        })
        if (res.ok) {
          this.uploadedMedia.add(hash)
        }
      } catch {
        // Non-fatal: media can be retried on next sync
      }
    }
  }

  private async downloadMissingMedia(project: Project): Promise<void> {
    const hashes = Object.keys(project.media ?? {})
    if (hashes.length === 0) return
    await this.fetchMediaHashes(hashes)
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
        const metaBytes = framed.subarray(4, 4 + metaLen)
        const meta = JSON.parse(new TextDecoder().decode(metaBytes)) as { mime: string; name: string }
        const dataBytes = framed.slice(4 + metaLen)
        const stored: StoredMedia = {
          mime: meta.mime || 'application/octet-stream',
          name: meta.name || hash,
          data: dataBytes.buffer,
        }
        await saveMedia(hash, stored)
      } catch {
        // Non-fatal: media may still be uploading
      }
    }
  }

  private pruneStalePeers(): void {
    const cutoff = Date.now() - PRESENCE_TTL_MS
    let changed = false
    for (const [id, peer] of this.peerMap.entries()) {
      if (peer.lastSeenMs < cutoff) {
        this.peerMap.delete(id)
        changed = true
      }
    }
    if (changed) this.updateStatus({})
  }

  private activePeers(): PeerPresence[] {
    const cutoff = Date.now() - PRESENCE_TTL_MS
    return [...this.peerMap.values()]
      .filter((peer) => peer.lastSeenMs >= cutoff)
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  private sortedComments(): ProjectTeamComment[] {
    return [...this.commentMap.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  }

  private updateStatus(patch: Partial<SyncStatusSnapshot>): void {
    this.status = {
      ...this.status,
      ...patch,
      peers: this.activePeers(),
      comments: this.sortedComments(),
    }
    this.callbacks.onStatusChange(this.currentStatus)
  }
}

/**
 * Helper to apply an array of remote commands safely onto a local Project,
 * optionally capturing a local conflict backup snapshot when script edits collide.
 */
export function applyRemoteSyncCommands(
  project: Project,
  commands: readonly Command[],
  options: { conflictBackup?: boolean; authorName?: string } = {},
): Project {
  let next = project
  if (options.conflictBackup && project.script && project.script.fountain.trim().length > 0) {
    const label = options.authorName
      ? `Sync backup before ${options.authorName}'s script edit`
      : 'Sync conflict backup'
    try {
      next = apply(next, {
        type: 'add-snapshot',
        snapshot: {
          id: newId(),
          fountain: project.script.fountain,
          sceneIds: project.scenes.map((scene) => scene.id),
          label,
          createdAt: new Date().toISOString(),
          auto: true,
        },
      })
    } catch {
      // Non-fatal
    }
  }
  for (const command of commands) {
    try {
      next = apply(next, command)
    } catch {
      // Skip stale or out-of-order command without corrupting the project
    }
  }
  return next
}
