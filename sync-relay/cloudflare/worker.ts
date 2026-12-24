/**
 * Cloudflare Workers + Durable Objects + R2 deployable target for
 * Add Value Production Suite E2EE Real-Time Sync.
 *
 * Implements the exact same wire protocol and encrypted media endpoints as
 * `sync-relay/node/server.mjs`:
 * - GET  /health
 * - WS   /rooms/:roomId/ws
 * - PUT  /rooms/:roomId/media/:hash
 * - GET  /rooms/:roomId/media/:hash
 *
 * All project data, operations, presence, and media blobs are end-to-end
 * encrypted by clients with AES-256-GCM before transmission.
 */

interface CfWebSocket extends WebSocket {
  accept?: () => void
  serializeAttachment?: (value: unknown) => void
  deserializeAttachment?: () => unknown
}

interface CfDurableObjectStorage {
  get<T>(key: string): Promise<T | undefined>
  put<T>(key: string, value: T): Promise<void>
}

interface CfDurableObjectState {
  storage: CfDurableObjectStorage
  acceptWebSocket(ws: CfWebSocket, tags?: string[]): void
  getWebSockets(tag?: string): CfWebSocket[]
}

interface CfDurableObjectNamespace {
  idFromName(name: string): unknown
  get(id: unknown): { fetch(request: Request): Promise<Response> }
}

interface CfR2ObjectBody {
  arrayBuffer(): Promise<ArrayBuffer>
}

interface CfR2Bucket {
  put(key: string, value: ArrayBuffer | ReadableStream | string): Promise<unknown>
  get(key: string): Promise<CfR2ObjectBody | null>
}

interface Env {
  SYNC_ROOMS: CfDurableObjectNamespace
  SYNC_MEDIA: CfR2Bucket
  RESEND_API_KEY?: string
  CALLSHEET_FROM_EMAIL?: string
  TWILIO_ACCOUNT_SID?: string
  TWILIO_AUTH_TOKEN?: string
  TWILIO_FROM_NUMBER?: string
}

interface StoredCallSheetRecipient {
  token: string
  contactId: string
  name: string
  role: string
  email?: string
  phone?: string
  callTime: string
  html: string
  status: 'pending' | 'sent' | 'opened' | 'confirmed'
  sentAt?: string
  openedAt?: string
  confirmedAt?: string
  deliveryChannel?: string
  lastError?: string
}

interface StoredCallSheetDispatch {
  dispatchId: string
  version: number
  projectId: string
  scheduleId: string
  dayId: string
  title: string
  dayLabel: string
  date?: string
  generalCall: string
  publishedAt: string
  updatedAt: string
  recipients: StoredCallSheetRecipient[]
}

interface StoredReviewItem {
  id: string
  title: string
  subtitle?: string
  notes?: string
  meta?: string
  imageDataUrl?: string
  palette?: string[]
}

interface StoredReviewComment {
  id: string
  itemId?: string
  author: string
  body: string
  createdAt: string
  resolved?: boolean
}

interface StoredClientReview {
  reviewId: string
  token: string
  version: number
  kind: 'mood-board' | 'storyboard' | 'shot-list' | 'quote'
  projectTitle: string
  title: string
  subtitle?: string
  notes?: string
  createdAt: string
  updatedAt: string
  items: StoredReviewItem[]
  comments: StoredReviewComment[]
  approval: {
    status: 'pending' | 'approved' | 'changes-requested'
    by?: string
    note?: string
    updatedAt?: string
  }
}

interface StoredEncryptedPayload {
  iv: string
  ct: string
}

interface StoredOp {
  seq: number
  opId: string
  clientId: string
  createdAt: string
  payload: StoredEncryptedPayload
}

interface StoredSnapshot {
  baseSeq: number
  payload: StoredEncryptedPayload
}

interface RoomState {
  headSeq: number
  snapshot: StoredSnapshot | null
  ops: StoredOp[]
}

const MAX_ROOM_OPS = 5000
const SAFE_ID_RE = /^[A-Za-z0-9_-]{4,128}$/
const SAFE_HASH_RE = /^[A-Za-z0-9_-]{8,128}$/

const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
  'access-control-allow-headers': 'content-type',
}

function randomBase64Url(bytesLen = 16): string {
  const bytes = new Uint8Array(bytesLen)
  crypto.getRandomValues(bytes)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i] ?? 0)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function cfDeliveryMode(env: Env): 'local-preview' | 'email' | 'sms' | 'email+sms' {
  const hasEmail = Boolean(env.RESEND_API_KEY && env.CALLSHEET_FROM_EMAIL)
  const hasSms = Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER)
  if (hasEmail && hasSms) return 'email+sms'
  if (hasEmail) return 'email'
  if (hasSms) return 'sms'
  return 'local-preview'
}

function toPublicCallSheetStatus(dispatch: StoredCallSheetDispatch, origin: string, env: Env) {
  return {
    dispatchId: dispatch.dispatchId,
    version: dispatch.version,
    title: dispatch.title,
    dayLabel: dispatch.dayLabel,
    ...(dispatch.date ? { date: dispatch.date } : {}),
    generalCall: dispatch.generalCall,
    publishedAt: dispatch.publishedAt,
    updatedAt: dispatch.updatedAt,
    deliveryMode: cfDeliveryMode(env),
    recipients: dispatch.recipients.map((r) => ({
      token: r.token,
      contactId: r.contactId,
      name: r.name,
      role: r.role,
      ...(r.email ? { email: r.email } : {}),
      ...(r.phone ? { phone: r.phone } : {}),
      callTime: r.callTime,
      status: r.status,
      url: `${origin}/callsheets/${encodeURIComponent(dispatch.dispatchId)}/r/${encodeURIComponent(r.token)}`,
      ...(r.sentAt ? { sentAt: r.sentAt } : {}),
      ...(r.openedAt ? { openedAt: r.openedAt } : {}),
      ...(r.confirmedAt ? { confirmedAt: r.confirmedAt } : {}),
      ...(r.deliveryChannel ? { deliveryChannel: r.deliveryChannel } : {}),
      ...(r.lastError ? { lastError: r.lastError } : {}),
    })),
  }
}

function renderCfCallSheetPage(
  dispatch: StoredCallSheetDispatch,
  recipient: StoredCallSheetRecipient,
  confirmUrl: string,
): string {
  const confirmed = recipient.status === 'confirmed'
  const banner = [
    '<section id="avps-rsvp-banner" style="border:2px solid #111;border-radius:8px;padding:12px;margin:0 0 16px;background:#f7f4ec;color:#111;font-family:system-ui,sans-serif">',
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">',
    `<strong>${escapeHtml(recipient.name)} · Call ${escapeHtml(recipient.callTime)}</strong>`,
    `<span style="font-size:12px;padding:2px 8px;border:1px solid #111;border-radius:999px">v${dispatch.version}</span>`,
    '</div>',
    confirmed
      ? `<p id="avps-rsvp-status" style="margin:0;font-weight:700;color:#135c36">✓ Call time confirmed (${escapeHtml(recipient.confirmedAt ?? '')})</p>`
      : '<p id="avps-rsvp-status" style="margin:0 0 10px">Please confirm you have received your call time.</p>' +
        '<button id="avps-rsvp-btn" type="button" style="width:100%;min-height:44px;font-size:16px;font-weight:700;background:#111;color:#fff;border:0;border-radius:6px;cursor:pointer">Confirm call time</button>',
    '</section>',
    '<script>(function(){var b=document.getElementById("avps-rsvp-btn");if(!b)return;b.addEventListener("click",function(){b.disabled=true;b.textContent="Confirming...";fetch(' +
      JSON.stringify(confirmUrl) +
      ',{method:"POST"}).then(function(r){return r.json()}).then(function(d){var s=document.getElementById("avps-rsvp-status");if(s){s.textContent="✓ Call time confirmed"+(d&&d.confirmedAt?" ("+d.confirmedAt+")":"");s.style.fontWeight="700";s.style.color="#135c36"}b.remove()}).catch(function(){b.disabled=false;b.textContent="Confirm call time"})})})();</script>',
  ].join('')
  return recipient.html.includes('<main>')
    ? recipient.html.replace('<main>', `<main>${banner}`)
    : `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(dispatch.title)}</title></head><body><main>${banner}${recipient.html}</main></body></html>`
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      'content-type': 'application/json; charset=utf-8',
    },
  })
}

function toPublicReview(review: StoredClientReview, origin: string) {
  return {
    ...review,
    url: `${origin}/reviews/${encodeURIComponent(review.reviewId)}/v/${encodeURIComponent(review.token)}`,
  }
}

function renderCfReviewPage(review: StoredClientReview, origin: string): string {
  const commentUrl = `${origin}/reviews/${encodeURIComponent(review.reviewId)}/v/${encodeURIComponent(review.token)}/comment`
  const decisionUrl = `${origin}/reviews/${encodeURIComponent(review.reviewId)}/v/${encodeURIComponent(review.token)}/decision`
  const cards = review.items
    .map((item) => {
      const safeImg =
        item.imageDataUrl && /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(item.imageDataUrl)
          ? `<img style="width:100%;aspect-ratio:16/10;object-fit:cover;display:block" src="${item.imageDataUrl}" alt="${escapeHtml(item.title)}">`
          : ''
      return `<article style="background:#fff;border:1px solid #d4cdc0;border-radius:10px;overflow:hidden">${safeImg}<div style="padding:12px"><h3>${escapeHtml(item.title)}</h3>${item.meta ? `<p>${escapeHtml(item.meta)}</p>` : ''}${item.notes ? `<p>${escapeHtml(item.notes)}</p>` : ''}</div></article>`
    })
    .join('')
  const statusText =
    review.approval.status === 'approved'
      ? `✓ Approved by ${review.approval.by ?? 'Client'}`
      : review.approval.status === 'changes-requested'
        ? `Changes requested by ${review.approval.by ?? 'Client'}`
        : 'Awaiting client review'
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(review.title)}</title></head><body style="margin:0;background:#f7f4ec;color:#18130f;font-family:system-ui,sans-serif"><main style="max-width:1040px;margin:0 auto;padding:24px 16px"><header style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:20px"><div><small>${escapeHtml(review.projectTitle)} · v${review.version}</small><h1 style="margin:4px 0">${escapeHtml(review.title)}</h1></div><strong id="approval-pill">${escapeHtml(statusText)}</strong></header><section style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px;margin-bottom:24px">${cards}</section><section style="background:#fff;padding:16px;border-radius:10px;border:1px solid #d4cdc0;margin-bottom:16px"><input id="reviewer-name" placeholder="Your name" value="${escapeHtml(review.approval.by ?? '')}"><button id="btn-approve" type="button">Approve</button><button id="btn-changes" type="button">Request changes</button></section><section style="background:#fff;padding:16px;border-radius:10px;border:1px solid #d4cdc0"><form id="comment-form"><input id="comment-author" required placeholder="Your name"><textarea id="comment-body" required placeholder="Add a comment"></textarea><button type="submit">Post comment</button></form></section></main><script>(function(){var c=${JSON.stringify(commentUrl)},d=${JSON.stringify(decisionUrl)};function send(s){var by=document.getElementById('reviewer-name').value||'Client';fetch(d,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({status:s,by:by})}).then(function(r){return r.json()}).then(function(x){document.getElementById('approval-pill').textContent=x.approval.status==='approved'?'✓ Approved by '+by:'Changes requested by '+by})}document.getElementById('btn-approve').onclick=function(){send('approved')};document.getElementById('btn-changes').onclick=function(){send('changes-requested')};document.getElementById('comment-form').onsubmit=function(e){e.preventDefault();fetch(c,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({author:document.getElementById('comment-author').value,body:document.getElementById('comment-body').value})}).then(function(){document.getElementById('comment-body').value=''})}})();</script></body></html>`
}

export class SyncRoomDurableObject {
  private readonly ctx: CfDurableObjectState

  constructor(ctx: CfDurableObjectState) {
    this.ctx = ctx
  }

  private async loadState(): Promise<RoomState> {
    const saved = await this.ctx.storage.get<RoomState>('room')
    return saved ?? { headSeq: 0, snapshot: null, ops: [] }
  }

  private async saveState(state: RoomState): Promise<void> {
    if (state.ops.length > MAX_ROOM_OPS) {
      state.ops = state.ops.slice(-MAX_ROOM_OPS)
    }
    await this.ctx.storage.put('room', state)
  }

  private broadcast(exclude: CfWebSocket | null, message: unknown): void {
    const encoded = JSON.stringify(message)
    for (const peer of this.ctx.getWebSockets()) {
      if (peer === exclude) continue
      try {
        peer.send(encoded)
      } catch {
        // Ignore stale socket
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/__cs/')) {
      return this.handleCallSheetRequest(request, url)
    }
    if (url.pathname.startsWith('/__rev/')) {
      return this.handleReviewRequest(request, url)
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return jsonResponse({ error: 'Expected WebSocket upgrade' }, 426)
    }
    const pair = new (globalThis as unknown as { WebSocketPair: new () => { 0: CfWebSocket; 1: CfWebSocket } }).WebSocketPair()
    const client = pair[0]
    const server = pair[1]
    this.ctx.acceptWebSocket(server)
    return new Response(null, {
      status: 101,
      webSocket: client,
    } as ResponseInit)
  }

  private async handleCallSheetRequest(request: Request, url: URL): Promise<Response> {
    if (request.method === 'POST' && url.pathname === '/__cs/publish') {
      const body = (await request.json()) as {
        dispatchId: string
        origin: string
        payload: Record<string, unknown>
      }
      const existing = await this.ctx.storage.get<StoredCallSheetDispatch>('callsheet')
      const now = new Date().toISOString()
      const prevByContact = new Map((existing?.recipients ?? []).map((r) => [r.contactId, r]))
      const rawRecipients = Array.isArray(body.payload.recipients) ? body.payload.recipients : []
      const recipients: StoredCallSheetRecipient[] = rawRecipients.map((item) => {
        const raw = item as Record<string, unknown>
        const contactId = String(raw.contactId ?? '')
        const prior = prevByContact.get(contactId)
        return {
          token: prior ? prior.token : randomBase64Url(16),
          contactId,
          name: String(raw.name ?? 'Crew member'),
          role: String(raw.role ?? 'Crew'),
          ...(raw.email ? { email: String(raw.email) } : {}),
          ...(raw.phone ? { phone: String(raw.phone) } : {}),
          callTime: String(raw.callTime ?? 'TBD'),
          html: String(raw.html ?? ''),
          status: 'pending',
        }
      })
      const dispatch: StoredCallSheetDispatch = {
        dispatchId: body.dispatchId,
        version: existing ? existing.version + 1 : 1,
        projectId: String(body.payload.projectId ?? ''),
        scheduleId: String(body.payload.scheduleId ?? ''),
        dayId: String(body.payload.dayId ?? ''),
        title: String(body.payload.title ?? 'Call Sheet'),
        dayLabel: String(body.payload.dayLabel ?? 'Day 1'),
        ...(body.payload.date ? { date: String(body.payload.date) } : {}),
        generalCall: String(body.payload.generalCall ?? 'TBD'),
        publishedAt: existing ? existing.publishedAt : now,
        updatedAt: now,
        recipients,
      }
      await this.ctx.storage.put('callsheet', dispatch)
      return jsonResponse(dispatch)
    }

    if (request.method === 'GET' && url.pathname === '/__cs/get') {
      const dispatch = await this.ctx.storage.get<StoredCallSheetDispatch>('callsheet')
      if (!dispatch) return jsonResponse({ error: 'Not found' }, 404)
      return jsonResponse(dispatch)
    }

    if (request.method === 'PUT' && url.pathname === '/__cs/save') {
      const dispatch = (await request.json()) as StoredCallSheetDispatch
      await this.ctx.storage.put('callsheet', dispatch)
      return jsonResponse(dispatch)
    }

    if (request.method === 'POST' && url.pathname === '/__cs/open') {
      const { token } = (await request.json()) as { token: string }
      const dispatch = await this.ctx.storage.get<StoredCallSheetDispatch>('callsheet')
      if (!dispatch) return jsonResponse({ error: 'Not found' }, 404)
      const recipient = dispatch.recipients.find((r) => r.token === token)
      if (!recipient) return jsonResponse({ error: 'Recipient not found' }, 404)
      const now = new Date().toISOString()
      if (!recipient.openedAt) recipient.openedAt = now
      if (recipient.status === 'pending' || recipient.status === 'sent') recipient.status = 'opened'
      dispatch.updatedAt = now
      await this.ctx.storage.put('callsheet', dispatch)
      return jsonResponse({ dispatch, recipient })
    }

    if (request.method === 'POST' && url.pathname === '/__cs/confirm') {
      const { token } = (await request.json()) as { token: string }
      const dispatch = await this.ctx.storage.get<StoredCallSheetDispatch>('callsheet')
      if (!dispatch) return jsonResponse({ error: 'Not found' }, 404)
      const recipient = dispatch.recipients.find((r) => r.token === token)
      if (!recipient) return jsonResponse({ error: 'Recipient not found' }, 404)
      const now = new Date().toISOString()
      if (!recipient.openedAt) recipient.openedAt = now
      recipient.confirmedAt = now
      recipient.status = 'confirmed'
      dispatch.updatedAt = now
      await this.ctx.storage.put('callsheet', dispatch)
      return jsonResponse({ ok: true, status: 'confirmed', confirmedAt: now })
    }

    return jsonResponse({ error: 'Not found' }, 404)
  }

  private async handleReviewRequest(request: Request, url: URL): Promise<Response> {
    if (request.method === 'POST' && url.pathname === '/__rev/publish') {
      const body = (await request.json()) as { reviewId: string; payload: Record<string, unknown> }
      const existing = await this.ctx.storage.get<StoredClientReview>('review')
      const now = new Date().toISOString()
      const items = Array.isArray(body.payload.items) ? (body.payload.items as StoredReviewItem[]) : []
      const kind = ['mood-board', 'storyboard', 'shot-list', 'quote'].includes(String(body.payload.kind))
        ? (body.payload.kind as StoredClientReview['kind'])
        : 'mood-board'
      const review: StoredClientReview = {
        reviewId: body.reviewId,
        token: existing ? existing.token : randomBase64Url(16),
        version: existing ? existing.version + 1 : 1,
        kind,
        projectTitle: String(body.payload.projectTitle ?? 'Project'),
        title: String(body.payload.title ?? 'Client review'),
        ...(body.payload.subtitle ? { subtitle: String(body.payload.subtitle) } : {}),
        ...(body.payload.notes ? { notes: String(body.payload.notes) } : {}),
        createdAt: existing ? existing.createdAt : now,
        updatedAt: now,
        items,
        comments: existing ? existing.comments : [],
        approval: { status: 'pending' },
      }
      await this.ctx.storage.put('review', review)
      return jsonResponse(review)
    }

    if (request.method === 'GET' && url.pathname === '/__rev/get') {
      const review = await this.ctx.storage.get<StoredClientReview>('review')
      if (!review) return jsonResponse({ error: 'Not found' }, 404)
      return jsonResponse(review)
    }

    if (request.method === 'POST' && url.pathname === '/__rev/comment') {
      const input = (await request.json()) as { token: string; author?: string; body?: string; itemId?: string }
      const review = await this.ctx.storage.get<StoredClientReview>('review')
      if (!review || review.token !== input.token) return jsonResponse({ error: 'Not found' }, 404)
      const text = String(input.body ?? '').trim()
      if (text) {
        const now = new Date().toISOString()
        review.comments.push({
          id: randomBase64Url(9),
          ...(input.itemId ? { itemId: input.itemId } : {}),
          author: String(input.author ?? 'Client').trim() || 'Client',
          body: text,
          createdAt: now,
          resolved: false,
        })
        review.updatedAt = now
        await this.ctx.storage.put('review', review)
      }
      return jsonResponse(review)
    }

    if (request.method === 'POST' && url.pathname === '/__rev/decision') {
      const input = (await request.json()) as { token: string; status?: string; by?: string; note?: string }
      const review = await this.ctx.storage.get<StoredClientReview>('review')
      if (!review || review.token !== input.token) return jsonResponse({ error: 'Not found' }, 404)
      const now = new Date().toISOString()
      review.approval = {
        status: input.status === 'approved' ? 'approved' : 'changes-requested',
        by: String(input.by ?? 'Client').trim() || 'Client',
        ...(input.note ? { note: String(input.note).trim() } : {}),
        updatedAt: now,
      }
      review.updatedAt = now
      await this.ctx.storage.put('review', review)
      return jsonResponse(review)
    }

    if (request.method === 'POST' && url.pathname === '/__rev/resolve') {
      const input = (await request.json()) as { commentId: string; resolved: boolean }
      const review = await this.ctx.storage.get<StoredClientReview>('review')
      if (!review) return jsonResponse({ error: 'Not found' }, 404)
      const target = review.comments.find((c) => c.id === input.commentId)
      if (target) {
        target.resolved = Boolean(input.resolved)
        review.updatedAt = new Date().toISOString()
        await this.ctx.storage.put('review', review)
      }
      return jsonResponse(review)
    }

    return jsonResponse({ error: 'Not found' }, 404)
  }

  async webSocketMessage(ws: CfWebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(message) as Record<string, unknown>
    } catch {
      ws.send(JSON.stringify({ type: 'error', code: 'bad-json', message: 'Invalid JSON message.' }))
      return
    }
    const type = msg.type
    if (typeof type !== 'string') return

    if (type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', ts: typeof msg.ts === 'number' ? msg.ts : Date.now() }))
      return
    }

    if (type === 'hello') {
      const clientId = typeof msg.clientId === 'string' ? msg.clientId : ''
      const roomId = typeof msg.roomId === 'string' ? msg.roomId : ''
      const lastSeq = typeof msg.lastSeq === 'number' && msg.lastSeq >= 0 ? msg.lastSeq : 0
      if (!clientId) return

      ws.serializeAttachment?.({ clientId, roomId })
      const state = await this.loadState()
      const catchupOps = state.ops.filter((op) => op.seq > lastSeq)
      const peerCount = this.ctx.getWebSockets().length

      ws.send(
        JSON.stringify({
          type: 'joined',
          roomId,
          headSeq: state.headSeq,
          hasSnapshot: state.snapshot !== null,
          peerCount,
          ...(state.snapshot ? { snapshot: state.snapshot } : {}),
          ops: catchupOps,
        }),
      )
      this.broadcast(ws, { type: 'peer-joined', clientId, peerCount })
      return
    }

    const attachment = (ws.deserializeAttachment?.() ?? null) as { clientId?: string } | null
    const clientId = attachment?.clientId
    if (!clientId) {
      ws.send(JSON.stringify({ type: 'error', code: 'no-hello', message: 'Send hello first.' }))
      return
    }

    if (type === 'put-snapshot' && msg.payload && typeof msg.baseSeq === 'number') {
      const state = await this.loadState()
      state.snapshot = {
        baseSeq: Math.max(state.headSeq, msg.baseSeq),
        payload: msg.payload as StoredEncryptedPayload,
      }
      await this.saveState(state)
      this.broadcast(ws, {
        type: 'snapshot',
        baseSeq: state.snapshot.baseSeq,
        payload: state.snapshot.payload,
      })
      return
    }

    if (type === 'push-ops' && Array.isArray(msg.ops)) {
      const state = await this.loadState()
      const existingById = new Map(state.ops.map((op) => [op.opId, op.seq]))
      const acks: Array<{ opId: string; seq: number }> = []
      const newOps: StoredOp[] = []

      for (const rawItem of msg.ops) {
        const item = rawItem as Partial<StoredOp>
        if (!item || typeof item.opId !== 'string' || !item.payload) continue
        const dup = existingById.get(item.opId)
        if (dup !== undefined) {
          acks.push({ opId: item.opId, seq: dup })
          continue
        }
        state.headSeq += 1
        const sequenced: StoredOp = {
          seq: state.headSeq,
          opId: item.opId,
          clientId: typeof item.clientId === 'string' ? item.clientId : clientId,
          createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
          payload: item.payload,
        }
        state.ops.push(sequenced)
        existingById.set(sequenced.opId, sequenced.seq)
        acks.push({ opId: sequenced.opId, seq: sequenced.seq })
        newOps.push(sequenced)
      }

      if (newOps.length > 0) {
        await this.saveState(state)
        this.broadcast(ws, { type: 'ops', ops: newOps })
      }
      if (acks.length > 0) {
        ws.send(JSON.stringify({ type: 'ack', acks }))
      }
      return
    }

    if (type === 'presence' && msg.payload) {
      this.broadcast(ws, {
        type: 'presence',
        clientId,
        payload: msg.payload,
      })
    }
  }

  async webSocketClose(ws: CfWebSocket): Promise<void> {
    const attachment = (ws.deserializeAttachment?.() ?? null) as { clientId?: string } | null
    if (attachment?.clientId) {
      const peerCount = Math.max(0, this.ctx.getWebSockets().length - 1)
      this.broadcast(ws, {
        type: 'peer-left',
        clientId: attachment.clientId,
        peerCount,
      })
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS })
    }

    const url = new URL(request.url)
    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse({ ok: true, protocol: 1, runtime: 'cloudflare-workers' })
    }

    const origin = url.origin
    if (request.method === 'POST' && url.pathname === '/callsheets') {
      const payload = (await request.json()) as Record<string, unknown>
      const dispatchId =
        typeof payload.dispatchId === 'string' && SAFE_ID_RE.test(payload.dispatchId)
          ? payload.dispatchId
          : randomBase64Url(12)
      const stub = env.SYNC_ROOMS.get(env.SYNC_ROOMS.idFromName(`cs:${dispatchId}`))
      const savedRes = await stub.fetch(
        new Request('https://do/__cs/publish', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ dispatchId, origin, payload }),
        }),
      )
      const dispatch = (await savedRes.json()) as StoredCallSheetDispatch
      return jsonResponse(toPublicCallSheetStatus(dispatch, origin, env))
    }

    const csStatus = url.pathname.match(/^\/callsheets\/([^/]+)\/status$/)
    if (request.method === 'GET' && csStatus) {
      const dispatchId = decodeURIComponent(csStatus[1] ?? '')
      if (!SAFE_ID_RE.test(dispatchId)) return jsonResponse({ error: 'Invalid dispatchId' }, 400)
      const stub = env.SYNC_ROOMS.get(env.SYNC_ROOMS.idFromName(`cs:${dispatchId}`))
      const res = await stub.fetch(new Request('https://do/__cs/get'))
      if (!res.ok) return jsonResponse({ error: 'Call sheet not found' }, 404)
      const dispatch = (await res.json()) as StoredCallSheetDispatch
      return jsonResponse(toPublicCallSheetStatus(dispatch, origin, env))
    }

    const csNotify = url.pathname.match(/^\/callsheets\/([^/]+)\/notify$/)
    if (request.method === 'POST' && csNotify) {
      const dispatchId = decodeURIComponent(csNotify[1] ?? '')
      if (!SAFE_ID_RE.test(dispatchId)) return jsonResponse({ error: 'Invalid dispatchId' }, 400)
      const body = (await request.json().catch(() => ({}))) as { onlyUnconfirmed?: boolean }
      const stub = env.SYNC_ROOMS.get(env.SYNC_ROOMS.idFromName(`cs:${dispatchId}`))
      const getRes = await stub.fetch(new Request('https://do/__cs/get'))
      if (!getRes.ok) return jsonResponse({ error: 'Call sheet not found' }, 404)
      const dispatch = (await getRes.json()) as StoredCallSheetDispatch
      const mode = cfDeliveryMode(env)
      const now = new Date().toISOString()

      for (const recipient of dispatch.recipients) {
        if (body.onlyUnconfirmed && recipient.status === 'confirmed') continue
        const link = `${origin}/callsheets/${encodeURIComponent(dispatch.dispatchId)}/r/${encodeURIComponent(recipient.token)}`
        if (mode === 'local-preview') {
          recipient.sentAt = now
          recipient.deliveryChannel = 'local-preview'
          if (recipient.status === 'pending') recipient.status = 'sent'
          continue
        }
        const subject = `${dispatch.title} — ${dispatch.dayLabel} Call Sheet (v${dispatch.version})`
        const msg = `${dispatch.title} (${dispatch.dayLabel}): Your call time is ${recipient.callTime}. View & confirm: ${link}`
        let delivered = false
        if ((mode === 'email' || mode === 'email+sms') && recipient.email && env.RESEND_API_KEY && env.CALLSHEET_FROM_EMAIL) {
          const r = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
            body: JSON.stringify({ from: env.CALLSHEET_FROM_EMAIL, to: [recipient.email], subject, text: msg }),
          })
          if (r.ok) {
            delivered = true
            recipient.deliveryChannel = 'email'
          }
        }
        if ((mode === 'sms' || mode === 'email+sms') && recipient.phone && env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER) {
          const auth = btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`)
          const form = new URLSearchParams({ From: env.TWILIO_FROM_NUMBER, To: recipient.phone, Body: msg })
          const r = await fetch(
            `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(env.TWILIO_ACCOUNT_SID)}/Messages.json`,
            {
              method: 'POST',
              headers: { authorization: `Basic ${auth}`, 'content-type': 'application/x-www-form-urlencoded' },
              body: form.toString(),
            },
          )
          if (r.ok) {
            delivered = true
            recipient.deliveryChannel = recipient.deliveryChannel ? `${recipient.deliveryChannel}+sms` : 'sms'
          }
        }
        if (delivered || (!recipient.email && !recipient.phone)) {
          recipient.sentAt = now
          if (!recipient.deliveryChannel) recipient.deliveryChannel = 'link-only'
          if (recipient.status === 'pending') recipient.status = 'sent'
        }
      }
      dispatch.updatedAt = now
      await stub.fetch(
        new Request('https://do/__cs/save', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(dispatch),
        }),
      )
      return jsonResponse(toPublicCallSheetStatus(dispatch, origin, env))
    }

    const csConfirm = url.pathname.match(/^\/callsheets\/([^/]+)\/r\/([^/]+)\/confirm$/)
    if (request.method === 'POST' && csConfirm) {
      const dispatchId = decodeURIComponent(csConfirm[1] ?? '')
      const token = decodeURIComponent(csConfirm[2] ?? '')
      if (!SAFE_ID_RE.test(dispatchId) || !SAFE_ID_RE.test(token)) {
        return jsonResponse({ error: 'Invalid link' }, 400)
      }
      const stub = env.SYNC_ROOMS.get(env.SYNC_ROOMS.idFromName(`cs:${dispatchId}`))
      return stub.fetch(
        new Request('https://do/__cs/confirm', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token }),
        }),
      )
    }

    const csOpen = url.pathname.match(/^\/callsheets\/([^/]+)\/r\/([^/]+)$/)
    if (request.method === 'GET' && csOpen) {
      const dispatchId = decodeURIComponent(csOpen[1] ?? '')
      const token = decodeURIComponent(csOpen[2] ?? '')
      if (!SAFE_ID_RE.test(dispatchId) || !SAFE_ID_RE.test(token)) {
        return jsonResponse({ error: 'Invalid link' }, 400)
      }
      const stub = env.SYNC_ROOMS.get(env.SYNC_ROOMS.idFromName(`cs:${dispatchId}`))
      const openRes = await stub.fetch(
        new Request('https://do/__cs/open', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token }),
        }),
      )
      if (!openRes.ok) return jsonResponse({ error: 'Call sheet not found' }, 404)
      const { dispatch, recipient } = (await openRes.json()) as {
        dispatch: StoredCallSheetDispatch
        recipient: StoredCallSheetRecipient
      }
      const confirmUrl = `${origin}/callsheets/${encodeURIComponent(dispatch.dispatchId)}/r/${encodeURIComponent(recipient.token)}/confirm`
      return new Response(renderCfCallSheetPage(dispatch, recipient, confirmUrl), {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
        },
      })
    }

    if (request.method === 'POST' && url.pathname === '/reviews') {
      const payload = (await request.json()) as Record<string, unknown>
      const reviewId =
        typeof payload.reviewId === 'string' && SAFE_ID_RE.test(payload.reviewId)
          ? payload.reviewId
          : randomBase64Url(12)
      const stub = env.SYNC_ROOMS.get(env.SYNC_ROOMS.idFromName(`rev:${reviewId}`))
      const res = await stub.fetch(
        new Request('https://do/__rev/publish', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ reviewId, payload }),
        }),
      )
      const review = (await res.json()) as StoredClientReview
      return jsonResponse(toPublicReview(review, origin))
    }

    const revStatus = url.pathname.match(/^\/reviews\/([^/]+)\/status$/)
    if (request.method === 'GET' && revStatus) {
      const reviewId = decodeURIComponent(revStatus[1] ?? '')
      if (!SAFE_ID_RE.test(reviewId)) return jsonResponse({ error: 'Invalid reviewId' }, 400)
      const stub = env.SYNC_ROOMS.get(env.SYNC_ROOMS.idFromName(`rev:${reviewId}`))
      const res = await stub.fetch(new Request('https://do/__rev/get'))
      if (!res.ok) return jsonResponse({ error: 'Review not found' }, 404)
      return jsonResponse(toPublicReview((await res.json()) as StoredClientReview, origin))
    }

    const revResolve = url.pathname.match(/^\/reviews\/([^/]+)\/comments\/([^/]+)\/resolve$/)
    if (request.method === 'POST' && revResolve) {
      const reviewId = decodeURIComponent(revResolve[1] ?? '')
      const commentId = decodeURIComponent(revResolve[2] ?? '')
      if (!SAFE_ID_RE.test(reviewId) || !SAFE_ID_RE.test(commentId)) {
        return jsonResponse({ error: 'Invalid id' }, 400)
      }
      const body = (await request.json().catch(() => ({}))) as { resolved?: boolean }
      const stub = env.SYNC_ROOMS.get(env.SYNC_ROOMS.idFromName(`rev:${reviewId}`))
      const res = await stub.fetch(
        new Request('https://do/__rev/resolve', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ commentId, resolved: Boolean(body.resolved) }),
        }),
      )
      if (!res.ok) return jsonResponse({ error: 'Review not found' }, 404)
      return jsonResponse(toPublicReview((await res.json()) as StoredClientReview, origin))
    }

    const revComment = url.pathname.match(/^\/reviews\/([^/]+)\/v\/([^/]+)\/comment$/)
    if (request.method === 'POST' && revComment) {
      const reviewId = decodeURIComponent(revComment[1] ?? '')
      const token = decodeURIComponent(revComment[2] ?? '')
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
      const stub = env.SYNC_ROOMS.get(env.SYNC_ROOMS.idFromName(`rev:${reviewId}`))
      const res = await stub.fetch(
        new Request('https://do/__rev/comment', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...body, token }),
        }),
      )
      if (!res.ok) return jsonResponse({ error: 'Review not found' }, 404)
      return jsonResponse(toPublicReview((await res.json()) as StoredClientReview, origin))
    }

    const revDecision = url.pathname.match(/^\/reviews\/([^/]+)\/v\/([^/]+)\/decision$/)
    if (request.method === 'POST' && revDecision) {
      const reviewId = decodeURIComponent(revDecision[1] ?? '')
      const token = decodeURIComponent(revDecision[2] ?? '')
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
      const stub = env.SYNC_ROOMS.get(env.SYNC_ROOMS.idFromName(`rev:${reviewId}`))
      const res = await stub.fetch(
        new Request('https://do/__rev/decision', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...body, token }),
        }),
      )
      if (!res.ok) return jsonResponse({ error: 'Review not found' }, 404)
      return jsonResponse(toPublicReview((await res.json()) as StoredClientReview, origin))
    }

    const revPage = url.pathname.match(/^\/reviews\/([^/]+)\/v\/([^/]+)$/)
    if (request.method === 'GET' && revPage) {
      const reviewId = decodeURIComponent(revPage[1] ?? '')
      const token = decodeURIComponent(revPage[2] ?? '')
      const stub = env.SYNC_ROOMS.get(env.SYNC_ROOMS.idFromName(`rev:${reviewId}`))
      const res = await stub.fetch(new Request('https://do/__rev/get'))
      if (!res.ok) return jsonResponse({ error: 'Review not found' }, 404)
      const review = (await res.json()) as StoredClientReview
      if (review.token !== token) return jsonResponse({ error: 'Review not found' }, 404)
      return new Response(renderCfReviewPage(review, origin), {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
        },
      })
    }

    const wsMatch = url.pathname.match(/^\/rooms\/([^/]+)\/ws$/)
    if (wsMatch) {
      const roomId = decodeURIComponent(wsMatch[1] ?? '')
      if (!SAFE_ID_RE.test(roomId)) {
        return jsonResponse({ error: 'Invalid roomId' }, 400)
      }
      const id = env.SYNC_ROOMS.idFromName(roomId)
      return env.SYNC_ROOMS.get(id).fetch(request)
    }

    const mediaMatch = url.pathname.match(/^\/rooms\/([^/]+)\/media\/([^/]+)$/)
    if (mediaMatch) {
      const roomId = decodeURIComponent(mediaMatch[1] ?? '')
      const hash = decodeURIComponent(mediaMatch[2] ?? '')
      if (!SAFE_ID_RE.test(roomId) || !SAFE_HASH_RE.test(hash)) {
        return jsonResponse({ error: 'Invalid roomId or media hash' }, 400)
      }
      const key = `${roomId}/${hash}`
      if (request.method === 'PUT') {
        const body = await request.arrayBuffer()
        await env.SYNC_MEDIA.put(key, body)
        return jsonResponse({ ok: true, hash, bytes: body.byteLength })
      }
      if (request.method === 'GET') {
        const object = await env.SYNC_MEDIA.get(key)
        if (!object) return jsonResponse({ error: 'Media not found' }, 404)
        const bytes = await object.arrayBuffer()
        return new Response(bytes, {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            'content-type': 'application/octet-stream',
            'cache-control': 'public, max-age=31536000, immutable',
          },
        })
      }
    }

    return jsonResponse({ error: 'Not found' }, 404)
  },
}
