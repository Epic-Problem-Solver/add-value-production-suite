import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'

const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

const OPCODE_CONT = 0x0
const OPCODE_TEXT = 0x1
const OPCODE_CLOSE = 0x8
const OPCODE_PING = 0x9
const OPCODE_PONG = 0xa

/**
 * Compute RFC 6455 Sec-WebSocket-Accept header value.
 */
export function computeAcceptKey(secKey) {
  return createHash('sha1').update(`${secKey}${WS_MAGIC}`).digest('base64')
}

/**
 * Encode a server-to-client WebSocket frame (unmasked per RFC 6455).
 */
export function encodeWsFrame(opcode, payloadBuffer) {
  const payload = Buffer.isBuffer(payloadBuffer) ? payloadBuffer : Buffer.from(payloadBuffer)
  const len = payload.length
  let header
  if (len < 126) {
    header = Buffer.allocUnsafe(2)
    header[0] = 0x80 | (opcode & 0x0f)
    header[1] = len
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4)
    header[0] = 0x80 | (opcode & 0x0f)
    header[1] = 126
    header.writeUInt16BE(len, 2)
  } else {
    header = Buffer.allocUnsafe(10)
    header[0] = 0x80 | (opcode & 0x0f)
    header[1] = 127
    header.writeBigUInt64BE(BigInt(len), 2)
  }
  return Buffer.concat([header, payload])
}

/**
 * Minimal RFC 6455 WebSocket wrapper over a Node `net.Socket`.
 * Zero external dependencies so the self-hosted relay stays self-contained.
 */
export class MinimalWebSocket {
  constructor(socket, maxPayloadBytes = 16 * 1024 * 1024) {
    this.socket = socket
    this.maxPayloadBytes = maxPayloadBytes
    this.buffer = Buffer.alloc(0)
    this.fragmentChunks = []
    this.fragmentOpcode = 0
    this.closed = false
    this.onMessage = null
    this.onClose = null

    socket.on('data', (chunk) => this.#onData(chunk))
    socket.on('close', () => this.#emitClose())
    socket.on('error', () => this.#emitClose())
  }

  sendText(text) {
    if (this.closed || this.socket.destroyed) return
    const frame = encodeWsFrame(OPCODE_TEXT, Buffer.from(text, 'utf8'))
    this.socket.write(frame)
  }

  close(code = 1000, reason = '') {
    if (this.closed) return
    this.closed = true
    if (!this.socket.destroyed) {
      const reasonBuf = Buffer.from(reason, 'utf8')
      const body = Buffer.allocUnsafe(2 + reasonBuf.length)
      body.writeUInt16BE(code, 0)
      reasonBuf.copy(body, 2)
      try {
        this.socket.write(encodeWsFrame(OPCODE_CLOSE, body))
      } catch {
        // ignore
      }
      this.socket.end()
    }
    this.#emitClose()
  }

  #emitClose() {
    if (this.closed && !this.onClose) return
    this.closed = true
    const cb = this.onClose
    this.onClose = null
    if (cb) cb()
  }

  #onData(chunk) {
    if (this.closed) return
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk])

    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0]
      const b1 = this.buffer[1]
      const fin = (b0 & 0x80) !== 0
      const opcode = b0 & 0x0f
      const masked = (b1 & 0x80) !== 0
      let payloadLen = b1 & 0x7f
      let offset = 2

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return
        payloadLen = this.buffer.readUInt16BE(2)
        offset = 4
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return
        const bigLen = this.buffer.readBigUInt64BE(2)
        if (bigLen > BigInt(this.maxPayloadBytes)) {
          this.close(1009, 'Message too large')
          return
        }
        payloadLen = Number(bigLen)
        offset = 10
      }

      if (payloadLen > this.maxPayloadBytes) {
        this.close(1009, 'Message too large')
        return
      }

      const maskBytes = masked ? 4 : 0
      const totalLen = offset + maskBytes + payloadLen
      if (this.buffer.length < totalLen) return

      const payload = Buffer.allocUnsafe(payloadLen)
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4)
        const raw = this.buffer.subarray(offset + 4, totalLen)
        for (let i = 0; i < payloadLen; i += 1) {
          payload[i] = raw[i] ^ mask[i & 3]
        }
      } else {
        this.buffer.copy(payload, 0, offset, totalLen)
      }

      this.buffer = this.buffer.subarray(totalLen)
      this.#handleFrame(fin, opcode, payload)
    }
  }

  #handleFrame(fin, opcode, payload) {
    if (opcode === OPCODE_PING) {
      if (!this.socket.destroyed) {
        this.socket.write(encodeWsFrame(OPCODE_PONG, payload))
      }
      return
    }
    if (opcode === OPCODE_PONG) return
    if (opcode === OPCODE_CLOSE) {
      this.close(1000, 'Peer closed')
      return
    }
    if (opcode === OPCODE_TEXT) {
      if (fin) {
        if (this.onMessage) this.onMessage(payload.toString('utf8'))
      } else {
        this.fragmentOpcode = OPCODE_TEXT
        this.fragmentChunks = [payload]
      }
      return
    }
    if (opcode === OPCODE_CONT && this.fragmentOpcode === OPCODE_TEXT) {
      this.fragmentChunks.push(payload)
      if (fin) {
        const full = Buffer.concat(this.fragmentChunks)
        this.fragmentChunks = []
        this.fragmentOpcode = 0
        if (this.onMessage) this.onMessage(full.toString('utf8'))
      }
    }
  }
}

export function upgradeToWebSocket(req, socket, head) {
  const secKey = req.headers['sec-websocket-key']
  if (!secKey || typeof secKey !== 'string') {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n')
    socket.destroy()
    return null
  }
  const accept = computeAcceptKey(secKey.trim())
  const responseHeaders = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${accept}`,
    '\r\n',
  ].join('\r\n')
  socket.write(responseHeaders)
  const ws = new MinimalWebSocket(socket)
  if (head && head.length > 0) {
    socket.emit('data', head)
  }
  return ws
}
