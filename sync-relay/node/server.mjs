import { Buffer } from 'node:buffer'
import { createServer } from 'node:http'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { URL } from 'node:url'
import { createCallSheetStore } from './callsheets.mjs'
import { createClientReviewStore } from './reviews.mjs'
import { upgradeToWebSocket } from './ws-frame.mjs'

const MAX_ROOM_OPS = 5000
const MAX_MEDIA_BYTES = 50 * 1024 * 1024
const SAFE_ID_RE = /^[A-Za-z0-9_-]{4,128}$/
const SAFE_HASH_RE = /^[A-Za-z0-9_-]{8,128}$/

function corsHeaders() {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
    'access-control-allow-headers': 'content-type, authorization',
  }
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    ...corsHeaders(),
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

async function readBodyBytes(req, limitBytes) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > limitBytes) {
      throw new Error('Payload too large')
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/**
 * Create an end-to-end encrypted WebSocket + Media sync relay server.
 * The relay stores and broadcasts opaque ciphertext only; it never sees
 * plaintext scripts, schedules, or media.
 */
export function createSyncRelayServer(options = {}) {
  const host = options.host ?? '127.0.0.1'
  const port = options.port ?? 8787
  const dataDir = options.dataDir ? path.resolve(options.dataDir) : null

  /** @type {Map<string, { headSeq: number, snapshot: { baseSeq: number, payload: { iv: string, ct: string } } | null, ops: Array<any>, seenOpIds: Map<string, number>, peers: Map<any, { clientId: string }>, media: Map<string, Buffer> }>} */
  const rooms = new Map()
  const callSheets = createCallSheetStore({ dataDir })
  const clientReviews = createClientReviewStore({ dataDir })

  async function loadRoom(roomId) {
    let room = rooms.get(roomId)
    if (room) return room
    room = {
      headSeq: 0,
      snapshot: null,
      ops: [],
      seenOpIds: new Map(),
      peers: new Map(),
      media: new Map(),
    }
    if (dataDir) {
      try {
        const file = path.join(dataDir, 'rooms', `${roomId}.json`)
        const raw = await readFile(file, 'utf8')
        const parsed = JSON.parse(raw)
        if (typeof parsed.headSeq === 'number') room.headSeq = parsed.headSeq
        if (parsed.snapshot) room.snapshot = parsed.snapshot
        if (Array.isArray(parsed.ops)) {
          room.ops = parsed.ops
          for (const op of room.ops) {
            if (op.opId && typeof op.seq === 'number') {
              room.seenOpIds.set(op.opId, op.seq)
            }
          }
        }
      } catch {
        // Fresh room
      }
    }
    rooms.set(roomId, room)
    return room
  }

  async function persistRoom(roomId, room) {
    if (!dataDir) return
    const dir = path.join(dataDir, 'rooms')
    await mkdir(dir, { recursive: true })
    const file = path.join(dir, `${roomId}.json`)
    const payload = JSON.stringify({
      headSeq: room.headSeq,
      snapshot: room.snapshot,
      ops: room.ops.slice(-MAX_ROOM_OPS),
    })
    await writeFile(file, payload, 'utf8')
  }

  function broadcast(room, excludeWs, message) {
    const encoded = JSON.stringify(message)
    for (const [peerWs] of room.peers.entries()) {
      if (peerWs === excludeWs) continue
      peerWs.sendText(encoded)
    }
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
    const pathname = url.pathname

    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders())
      res.end()
      return
    }

    if (req.method === 'GET' && pathname === '/health') {
      sendJson(res, 200, { ok: true, protocol: 1, rooms: rooms.size })
      return
    }

    const baseOrigin = `http://${req.headers.host ?? `${host}:${port}`}`

    if (req.method === 'POST' && pathname === '/callsheets') {
      try {
        const raw = await readBodyBytes(req, MAX_MEDIA_BYTES)
        const body = JSON.parse(raw.toString('utf8'))
        const status = await callSheets.publish(body, baseOrigin)
        sendJson(res, 200, status)
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid call sheet payload' })
      }
      return
    }

    const csStatusMatch = pathname.match(/^\/callsheets\/([^/]+)\/status$/)
    if (req.method === 'GET' && csStatusMatch) {
      const dispatchId = decodeURIComponent(csStatusMatch[1])
      if (!SAFE_ID_RE.test(dispatchId)) {
        sendJson(res, 400, { error: 'Invalid dispatchId' })
        return
      }
      const status = await callSheets.getStatus(dispatchId, baseOrigin)
      if (!status) {
        sendJson(res, 404, { error: 'Call sheet not found' })
        return
      }
      sendJson(res, 200, status)
      return
    }

    const csNotifyMatch = pathname.match(/^\/callsheets\/([^/]+)\/notify$/)
    if (req.method === 'POST' && csNotifyMatch) {
      const dispatchId = decodeURIComponent(csNotifyMatch[1])
      if (!SAFE_ID_RE.test(dispatchId)) {
        sendJson(res, 400, { error: 'Invalid dispatchId' })
        return
      }
      try {
        const raw = await readBodyBytes(req, 1024 * 1024)
        const body = raw.length > 0 ? JSON.parse(raw.toString('utf8')) : {}
        const status = await callSheets.notify(dispatchId, body, baseOrigin)
        if (!status) {
          sendJson(res, 404, { error: 'Call sheet not found' })
          return
        }
        sendJson(res, 200, status)
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid notify request' })
      }
      return
    }

    const csConfirmMatch = pathname.match(/^\/callsheets\/([^/]+)\/r\/([^/]+)\/confirm$/)
    if (req.method === 'POST' && csConfirmMatch) {
      const dispatchId = decodeURIComponent(csConfirmMatch[1])
      const token = decodeURIComponent(csConfirmMatch[2])
      if (!SAFE_ID_RE.test(dispatchId) || !SAFE_ID_RE.test(token)) {
        sendJson(res, 400, { error: 'Invalid call sheet link' })
        return
      }
      const result = await callSheets.confirmRecipient(dispatchId, token)
      if (!result) {
        sendJson(res, 404, { error: 'Recipient not found' })
        return
      }
      sendJson(res, 200, result)
      return
    }

    const csRecipientMatch = pathname.match(/^\/callsheets\/([^/]+)\/r\/([^/]+)$/)
    if (req.method === 'GET' && csRecipientMatch) {
      const dispatchId = decodeURIComponent(csRecipientMatch[1])
      const token = decodeURIComponent(csRecipientMatch[2])
      if (!SAFE_ID_RE.test(dispatchId) || !SAFE_ID_RE.test(token)) {
        sendJson(res, 400, { error: 'Invalid call sheet link' })
        return
      }
      const html = await callSheets.openRecipientPage(dispatchId, token, baseOrigin)
      if (!html) {
        sendJson(res, 404, { error: 'Call sheet not found' })
        return
      }
      const bytes = Buffer.from(html, 'utf8')
      res.writeHead(200, {
        ...corsHeaders(),
        'content-type': 'text/html; charset=utf-8',
        'content-length': bytes.length,
        'cache-control': 'no-store',
      })
      res.end(bytes)
      return
    }

    if (req.method === 'POST' && pathname === '/reviews') {
      try {
        const raw = await readBodyBytes(req, MAX_MEDIA_BYTES)
        const body = JSON.parse(raw.toString('utf8'))
        const status = await clientReviews.publish(body, baseOrigin)
        sendJson(res, 200, status)
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid review payload' })
      }
      return
    }

    const revStatusMatch = pathname.match(/^\/reviews\/([^/]+)\/status$/)
    if (req.method === 'GET' && revStatusMatch) {
      const reviewId = decodeURIComponent(revStatusMatch[1])
      if (!SAFE_ID_RE.test(reviewId)) {
        sendJson(res, 400, { error: 'Invalid reviewId' })
        return
      }
      const status = await clientReviews.getStatus(reviewId, baseOrigin)
      if (!status) {
        sendJson(res, 404, { error: 'Review not found' })
        return
      }
      sendJson(res, 200, status)
      return
    }

    const revResolveMatch = pathname.match(/^\/reviews\/([^/]+)\/comments\/([^/]+)\/resolve$/)
    if (req.method === 'POST' && revResolveMatch) {
      const reviewId = decodeURIComponent(revResolveMatch[1])
      const commentId = decodeURIComponent(revResolveMatch[2])
      if (!SAFE_ID_RE.test(reviewId) || !SAFE_ID_RE.test(commentId)) {
        sendJson(res, 400, { error: 'Invalid review or comment id' })
        return
      }
      const raw = await readBodyBytes(req, 64 * 1024)
      const body = raw.length > 0 ? JSON.parse(raw.toString('utf8')) : {}
      const status = await clientReviews.setCommentResolved(reviewId, commentId, body.resolved, baseOrigin)
      if (!status) {
        sendJson(res, 404, { error: 'Review not found' })
        return
      }
      sendJson(res, 200, status)
      return
    }

    const revCommentMatch = pathname.match(/^\/reviews\/([^/]+)\/v\/([^/]+)\/comment$/)
    if (req.method === 'POST' && revCommentMatch) {
      const reviewId = decodeURIComponent(revCommentMatch[1])
      const token = decodeURIComponent(revCommentMatch[2])
      if (!SAFE_ID_RE.test(reviewId) || !SAFE_ID_RE.test(token)) {
        sendJson(res, 400, { error: 'Invalid review link' })
        return
      }
      const raw = await readBodyBytes(req, 256 * 1024)
      const body = JSON.parse(raw.toString('utf8'))
      const status = await clientReviews.addComment(reviewId, token, body, baseOrigin)
      if (!status) {
        sendJson(res, 404, { error: 'Review not found' })
        return
      }
      sendJson(res, 200, status)
      return
    }

    const revDecisionMatch = pathname.match(/^\/reviews\/([^/]+)\/v\/([^/]+)\/decision$/)
    if (req.method === 'POST' && revDecisionMatch) {
      const reviewId = decodeURIComponent(revDecisionMatch[1])
      const token = decodeURIComponent(revDecisionMatch[2])
      if (!SAFE_ID_RE.test(reviewId) || !SAFE_ID_RE.test(token)) {
        sendJson(res, 400, { error: 'Invalid review link' })
        return
      }
      const raw = await readBodyBytes(req, 256 * 1024)
      const body = JSON.parse(raw.toString('utf8'))
      const status = await clientReviews.setDecision(reviewId, token, body, baseOrigin)
      if (!status) {
        sendJson(res, 404, { error: 'Review not found' })
        return
      }
      sendJson(res, 200, status)
      return
    }

    const revPageMatch = pathname.match(/^\/reviews\/([^/]+)\/v\/([^/]+)$/)
    if (req.method === 'GET' && revPageMatch) {
      const reviewId = decodeURIComponent(revPageMatch[1])
      const token = decodeURIComponent(revPageMatch[2])
      if (!SAFE_ID_RE.test(reviewId) || !SAFE_ID_RE.test(token)) {
        sendJson(res, 400, { error: 'Invalid review link' })
        return
      }
      const html = await clientReviews.renderPage(reviewId, token, baseOrigin)
      if (!html) {
        sendJson(res, 404, { error: 'Review not found' })
        return
      }
      const bytes = Buffer.from(html, 'utf8')
      res.writeHead(200, {
        ...corsHeaders(),
        'content-type': 'text/html; charset=utf-8',
        'content-length': bytes.length,
        'cache-control': 'no-store',
      })
      res.end(bytes)
      return
    }

    const mediaMatch = pathname.match(/^\/rooms\/([^/]+)\/media\/([^/]+)$/)
    if (mediaMatch) {
      const roomId = decodeURIComponent(mediaMatch[1])
      const hash = decodeURIComponent(mediaMatch[2])
      if (!SAFE_ID_RE.test(roomId) || !SAFE_HASH_RE.test(hash)) {
        sendJson(res, 400, { error: 'Invalid roomId or media hash' })
        return
      }
      const room = await loadRoom(roomId)
      if (req.method === 'PUT') {
        try {
          const bytes = await readBodyBytes(req, MAX_MEDIA_BYTES)
          room.media.set(hash, bytes)
          if (dataDir) {
            const mediaDir = path.join(dataDir, 'media', roomId)
            await mkdir(mediaDir, { recursive: true })
            await writeFile(path.join(mediaDir, hash), bytes)
          }
          sendJson(res, 200, { ok: true, hash, bytes: bytes.length })
        } catch (err) {
          sendJson(res, 413, { error: err instanceof Error ? err.message : 'Upload failed' })
        }
        return
      }
      if (req.method === 'GET') {
        let bytes = room.media.get(hash)
        if (!bytes && dataDir) {
          try {
            bytes = await readFile(path.join(dataDir, 'media', roomId, hash))
            room.media.set(hash, bytes)
          } catch {
            // missing
          }
        }
        if (!bytes) {
          sendJson(res, 404, { error: 'Media not found' })
          return
        }
        res.writeHead(200, {
          ...corsHeaders(),
          'content-type': 'application/octet-stream',
          'content-length': bytes.length,
          'cache-control': 'public, max-age=31536000, immutable',
        })
        res.end(bytes)
        return
      }
    }

    sendJson(res, 404, { error: 'Not found' })
  })

  server.on('upgrade', async (req, socket, head) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
    const wsMatch = url.pathname.match(/^\/rooms\/([^/]+)\/ws$/)
    if (!wsMatch) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n')
      socket.destroy()
      return
    }
    const roomId = decodeURIComponent(wsMatch[1])
    if (!SAFE_ID_RE.test(roomId)) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n')
      socket.destroy()
      return
    }

    const ws = upgradeToWebSocket(req, socket, head)
    if (!ws) return

    const room = await loadRoom(roomId)
    let clientId = null

    ws.onMessage = async (raw) => {
      let msg
      try {
        msg = JSON.parse(raw)
      } catch {
        ws.sendText(JSON.stringify({ type: 'error', code: 'bad-json', message: 'Invalid JSON message.' }))
        return
      }
      if (!msg || typeof msg.type !== 'string') return

      if (msg.type === 'ping') {
        ws.sendText(JSON.stringify({ type: 'pong', ts: typeof msg.ts === 'number' ? msg.ts : Date.now() }))
        return
      }

      if (msg.type === 'hello') {
        if (typeof msg.clientId !== 'string' || !msg.clientId) return
        clientId = msg.clientId
        room.peers.set(ws, { clientId })
        const lastSeq = typeof msg.lastSeq === 'number' && msg.lastSeq >= 0 ? msg.lastSeq : 0
        const catchupOps = room.ops.filter((op) => op.seq > lastSeq)
        ws.sendText(
          JSON.stringify({
            type: 'joined',
            roomId,
            headSeq: room.headSeq,
            hasSnapshot: room.snapshot !== null,
            peerCount: room.peers.size,
            ...(room.snapshot ? { snapshot: room.snapshot } : {}),
            ops: catchupOps,
          }),
        )
        broadcast(room, ws, {
          type: 'peer-joined',
          clientId,
          peerCount: room.peers.size,
        })
        return
      }

      if (!clientId) {
        ws.sendText(JSON.stringify({ type: 'error', code: 'no-hello', message: 'Send hello first.' }))
        return
      }

      if (msg.type === 'put-snapshot' && msg.payload && typeof msg.baseSeq === 'number') {
        room.snapshot = {
          baseSeq: Math.max(room.headSeq, msg.baseSeq),
          payload: msg.payload,
        }
        await persistRoom(roomId, room)
        broadcast(room, ws, {
          type: 'snapshot',
          baseSeq: room.snapshot.baseSeq,
          payload: room.snapshot.payload,
        })
        return
      }

      if (msg.type === 'push-ops' && Array.isArray(msg.ops)) {
        const acks = []
        const newOps = []
        for (const item of msg.ops) {
          if (!item || typeof item.opId !== 'string' || !item.payload) continue
          const existingSeq = room.seenOpIds.get(item.opId)
          if (existingSeq !== undefined) {
            acks.push({ opId: item.opId, seq: existingSeq })
            continue
          }
          room.headSeq += 1
          const sequenced = {
            seq: room.headSeq,
            opId: item.opId,
            clientId: typeof item.clientId === 'string' ? item.clientId : clientId,
            createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
            payload: item.payload,
          }
          room.ops.push(sequenced)
          room.seenOpIds.set(sequenced.opId, sequenced.seq)
          if (room.ops.length > MAX_ROOM_OPS) {
            const dropped = room.ops.shift()
            if (dropped) room.seenOpIds.delete(dropped.opId)
          }
          acks.push({ opId: sequenced.opId, seq: sequenced.seq })
          newOps.push(sequenced)
        }
        if (newOps.length > 0) {
          await persistRoom(roomId, room)
          broadcast(room, ws, { type: 'ops', ops: newOps })
        }
        if (acks.length > 0) {
          ws.sendText(JSON.stringify({ type: 'ack', acks }))
        }
        return
      }

      if (msg.type === 'presence' && msg.payload) {
        broadcast(room, ws, {
          type: 'presence',
          clientId,
          payload: msg.payload,
        })
      }
    }

    ws.onClose = () => {
      if (room.peers.has(ws)) {
        room.peers.delete(ws)
        if (clientId) {
          broadcast(room, ws, {
            type: 'peer-left',
            clientId,
            peerCount: room.peers.size,
          })
        }
      }
    }
  })

  return {
    server,
    rooms,
    listen() {
      return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, () => {
          server.off('error', reject)
          const address = server.address()
          const actualPort = typeof address === 'object' && address ? address.port : port
          resolve({
            host,
            port: actualPort,
            wsUrl: `ws://${host}:${actualPort}`,
            httpUrl: `http://${host}:${actualPort}`,
          })
        })
      })
    },
    close() {
      for (const room of rooms.values()) {
        for (const [peerWs] of room.peers.entries()) {
          peerWs.close(1001, 'Server shutting down')
        }
      }
      return new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections?.()
      })
    },
  }
}
