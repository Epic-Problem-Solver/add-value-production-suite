import { describe, expect, it } from 'vitest'
import { createProject, type Command } from '../../src/model'
import {
  applyRemoteSyncCommands,
  buildStudioSyncInviteUrl,
  buildSyncInviteUrl,
  decryptBytes,
  decryptJson,
  encryptBytes,
  encryptJson,
  extractMediaHashesFromCommand,
  generateRoomId,
  generateRoomKey,
  importRoomKey,
  parseStudioSyncInvite,
  parseSyncInvite,
  relayMediaEndpoint,
  relayWsEndpoint,
  SYNC_PROTOCOL_VERSION,
} from '../../src/sync'
// @ts-expect-error Node relay is plain ESM .mjs
import { createSyncRelayServer } from '../../sync-relay/node/server.mjs'

describe('sync crypto & protocol', () => {
  it('encrypts and decrypts JSON payloads with AES-256-GCM and rejects wrong keys', async () => {
    const keyA = await importRoomKey(generateRoomKey())
    const keyB = await importRoomKey(generateRoomKey())

    const secret = { kind: 'project-command', title: 'Top Secret Script', scene: 12 }
    const encrypted = await encryptJson(keyA, secret)
    expect(encrypted.ct).not.toContain('Top Secret Script')

    const decrypted = await decryptJson<typeof secret>(keyA, encrypted)
    expect(decrypted).toEqual(secret)

    await expect(decryptJson(keyB, encrypted)).rejects.toThrow()
  })

  it('encrypts and decrypts binary media blobs cleanly', async () => {
    const key = await importRoomKey(generateRoomKey())
    const bytes = new Uint8Array([1, 2, 3, 4, 250, 251, 252, 253, 254, 255])
    const cipher = await encryptBytes(key, bytes)
    expect(cipher.byteLength).toBeGreaterThan(bytes.byteLength)

    const plain = await decryptBytes(key, cipher)
    expect(Array.from(plain)).toEqual(Array.from(bytes))
  })

  it('builds and parses invite links and compact room codes', () => {
    const roomId = generateRoomId()
    const key = generateRoomKey()
    const url = buildSyncInviteUrl('https://productionsuite.addvaluestudios.com/app/', {
      roomId,
      key,
      relayUrl: 'wss://sync.example.com/',
    })
    expect(url).toContain('#sync=')
    expect(url).toContain(roomId)

    const parsed = parseSyncInvite(url)
    expect(parsed).toEqual({
      roomId,
      key,
      relayUrl: 'wss://sync.example.com',
    })

    const compact = parseSyncInvite(`${roomId}.${key}`)
    expect(compact).toEqual({ roomId, key })

    const studioUrl = buildStudioSyncInviteUrl('https://productionsuite.addvaluestudios.com/app/', {
      roomId,
      key,
      relayUrl: 'wss://sync.example.com/',
    })
    expect(studioUrl).toContain('#studio-sync=')
    expect(parseStudioSyncInvite(studioUrl)).toEqual({
      roomId,
      key,
      relayUrl: 'wss://sync.example.com',
    })

    expect(parseSyncInvite('not-a-valid-invite')).toBeNull()
  })

  it('captures a local conflict backup snapshot when remote script edits collide', () => {
    const base = createProject({ title: 'Collision Test' })
    const localScript = {
      source: 'fountain' as const,
      fountain: 'INT. DINER - NIGHT\n\nLocal unsynced line.',
      titlePage: {},
      locked: false,
      importReport: { sceneCount: 1, pageCount: 1, issues: [] },
    }
    const withLocalScript = { ...base, script: localScript }
    const remoteCmd: Command = {
      type: 'set-script',
      script: {
        ...localScript,
        fountain: 'INT. DINER - NIGHT\n\nTeammate line.',
      },
    }

    const updated = applyRemoteSyncCommands(withLocalScript, [remoteCmd], {
      conflictBackup: true,
      authorName: 'Maya',
    })

    expect(updated.script?.fountain).toContain('Teammate line.')
    expect(updated.snapshots).toHaveLength(1)
    expect(updated.snapshots[0]?.label).toContain('Maya')
    expect(updated.snapshots[0]?.fountain).toContain('Local unsynced line.')
  })

  it('extracts media hashes from commands for proactive blob upload', () => {
    const cmd: Command = {
      type: 'batch',
      commands: [
        {
          type: 'add-media',
          hash: 'sha256_abc12345',
          media: { mime: 'image/png', name: 'scout.png', bytes: 1024 },
        },
        {
          type: 'add-idea',
          idea: {
            id: 'idea-1',
            kind: 'photo',
            title: 'Lobby angle',
            text: '',
            tags: [],
            mediaHash: 'sha256_def67890',
            createdAt: '2026-12-23T00:00:00.000Z',
          },
        },
      ],
    }
    expect(extractMediaHashesFromCommand(cmd).sort()).toEqual(['sha256_abc12345', 'sha256_def67890'])
  })
})

describe('Node E2EE sync relay integration', () => {
  it('relays encrypted snapshots, live ops, presence, and media blobs between two peers', async () => {
    const relay = createSyncRelayServer({ host: '127.0.0.1', port: 0 })
    const { wsUrl, httpUrl } = await relay.listen()

    try {
      // 1. Health endpoint
      const healthRes = await fetch(`${httpUrl}/health`)
      expect(healthRes.ok).toBe(true)
      const health = (await healthRes.json()) as { ok: boolean; protocol: number }
      expect(health.ok).toBe(true)
      expect(health.protocol).toBe(SYNC_PROTOCOL_VERSION)

      const roomId = generateRoomId()
      const roomKey = await importRoomKey(generateRoomKey())

      // Helper to open a Node 22 global WebSocket and collect messages
      const openPeer = (clientId: string) =>
        new Promise<{ ws: WebSocket; messages: Array<Record<string, unknown>>; nextMessage: (type: string) => Promise<Record<string, unknown>> }>((resolve, reject) => {
          const ws = new WebSocket(relayWsEndpoint(wsUrl, roomId))
          const messages: Array<Record<string, unknown>> = []
          const waiters: Array<{ type: string; resolve: (msg: Record<string, unknown>) => void }> = []

          ws.addEventListener('message', (event) => {
            const parsed = JSON.parse(String(event.data)) as Record<string, unknown>
            messages.push(parsed)
            const idx = waiters.findIndex((w) => w.type === parsed.type)
            if (idx >= 0) {
              const [waiter] = waiters.splice(idx, 1)
              waiter?.resolve(parsed)
            }
          })

          const nextMessage = (type: string) => {
            const existing = messages.find((m) => m.type === type)
            if (existing) return Promise.resolve(existing)
            return new Promise<Record<string, unknown>>((res) => {
              waiters.push({ type, resolve: res })
            })
          }

          ws.addEventListener('open', () => {
            ws.send(
              JSON.stringify({
                type: 'hello',
                protocol: SYNC_PROTOCOL_VERSION,
                roomId,
                clientId,
                lastSeq: 0,
              }),
            )
            resolve({ ws, messages, nextMessage })
          })
          ws.addEventListener('error', reject)
        })

      // 2. Host joins empty room and uploads encrypted snapshot
      const host = await openPeer('peer-host')
      const hostJoined = await host.nextMessage('joined')
      expect(hostJoined.hasSnapshot).toBe(false)

      const project = createProject({ title: 'Live Sync Film' })
      const encryptedSnapshot = await encryptJson(roomKey, {
        kind: 'project-snapshot',
        project,
        capturedAt: new Date().toISOString(),
      })
      host.ws.send(JSON.stringify({ type: 'put-snapshot', baseSeq: 0, payload: encryptedSnapshot }))

      // 3. Guest joins and receives encrypted snapshot
      const guest = await openPeer('peer-guest')
      const guestJoined = await guest.nextMessage('joined')
      expect(guestJoined.hasSnapshot).toBe(true)
      expect(guestJoined.peerCount).toBe(2)

      const snap = guestJoined.snapshot as { baseSeq: number; payload: { iv: string; ct: string } }
      const decodedSnap = await decryptJson<{ kind: string; project: { title: string } }>(roomKey, snap.payload)
      expect(decodedSnap.project.title).toBe('Live Sync Film')

      // 4. Host pushes an encrypted command op -> Host gets ack, Guest receives op
      const opPayload = await encryptJson(roomKey, {
        kind: 'project-command',
        command: { type: 'rename-project', title: 'Live Sync Film (Director Cut)' },
        authorName: 'Micah',
      })
      host.ws.send(
        JSON.stringify({
          type: 'push-ops',
          ops: [
            {
              opId: 'op-1',
              clientId: 'peer-host',
              createdAt: new Date().toISOString(),
              payload: opPayload,
            },
          ],
        }),
      )

      const ack = await host.nextMessage('ack')
      expect((ack.acks as Array<{ opId: string; seq: number }>)[0]).toEqual({ opId: 'op-1', seq: 1 })

      const guestOpsMsg = await guest.nextMessage('ops')
      const relayedOp = (guestOpsMsg.ops as Array<{ seq: number; payload: { iv: string; ct: string } }>)[0]!
      expect(relayedOp.seq).toBe(1)
      const decodedOp = await decryptJson<{ command: { title: string } }>(roomKey, relayedOp.payload)
      expect(decodedOp.command.title).toBe('Live Sync Film (Director Cut)')

      // 5. Encrypted media blob PUT & GET
      const mediaBytes = new Uint8Array([10, 20, 30, 40, 50])
      const encryptedMedia = await encryptBytes(roomKey, mediaBytes)
      const mediaUrl = relayMediaEndpoint(wsUrl, roomId, 'hash_0123456789abcdef')
      const putRes = await fetch(mediaUrl, {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        body: encryptedMedia as BodyInit,
      })
      expect(putRes.ok).toBe(true)

      const getRes = await fetch(mediaUrl)
      expect(getRes.ok).toBe(true)
      const fetchedCipher = new Uint8Array(await getRes.arrayBuffer())
      const decryptedMedia = await decryptBytes(roomKey, fetchedCipher)
      expect(Array.from(decryptedMedia)).toEqual(Array.from(mediaBytes))

      host.ws.close()
      guest.ws.close()
    } finally {
      await relay.close()
    }
  })
})
