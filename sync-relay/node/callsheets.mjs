/* global fetch */
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'

function randomToken(bytes = 16) {
  return randomBytes(bytes).toString('base64url')
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export function detectDeliveryMode(env = process.env) {
  const hasEmail = Boolean(env.RESEND_API_KEY && env.CALLSHEET_FROM_EMAIL)
  const hasSms = Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER)
  if (hasEmail && hasSms) return 'email+sms'
  if (hasEmail) return 'email'
  if (hasSms) return 'sms'
  return 'local-preview'
}

/**
 * Inject an accessible, touch-friendly RSVP confirmation banner into a
 * recipient's mobile HTML call sheet.
 */
export function renderLiveCallSheetPage(dispatch, recipient, confirmEndpoint) {
  const confirmed = recipient.status === 'confirmed'
  const confirmedStamp = recipient.confirmedAt ? escapeHtml(recipient.confirmedAt) : ''
  const versionBadge = `v${dispatch.version}`
  const banner = [
    '<section id="avps-rsvp-banner" style="border:2px solid #111;border-radius:8px;padding:12px;margin:0 0 16px;background:#f7f4ec;color:#111;font-family:system-ui,sans-serif">',
    `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">`,
    `<strong>${escapeHtml(recipient.name)} · Call ${escapeHtml(recipient.callTime)}</strong>`,
    `<span style="font-size:12px;padding:2px 8px;border:1px solid #111;border-radius:999px">${versionBadge}</span>`,
    '</div>',
    confirmed
      ? `<p id="avps-rsvp-status" style="margin:0;font-weight:700;color:#135c36">✓ Call time confirmed (${confirmedStamp})</p>`
      : `<p id="avps-rsvp-status" style="margin:0 0 10px">Please confirm you have received your call time.</p>` +
        `<button id="avps-rsvp-btn" type="button" style="width:100%;min-height:44px;font-size:16px;font-weight:700;background:#111;color:#fff;border:0;border-radius:6px;cursor:pointer">Confirm call time</button>`,
    '</section>',
    '<script>',
    '(function(){',
    'var btn=document.getElementById("avps-rsvp-btn");if(!btn)return;',
    'btn.addEventListener("click",function(){',
    'btn.disabled=true;btn.textContent="Confirming...";',
    `fetch(${JSON.stringify(confirmEndpoint)},{method:"POST"})`,
    '.then(function(r){return r.json()})',
    '.then(function(data){',
    'var st=document.getElementById("avps-rsvp-status");',
    'if(st){st.textContent="✓ Call time confirmed"+(data&&data.confirmedAt?" ("+data.confirmedAt+")":"");st.style.fontWeight="700";st.style.color="#135c36";}',
    'btn.remove();',
    '})',
    '.catch(function(){btn.disabled=false;btn.textContent="Confirm call time";});',
    '});',
    '})();',
    '</script>',
  ].join('')

  const baseHtml = String(recipient.html || '')
  if (baseHtml.includes('<main>')) {
    return baseHtml.replace('<main>', `<main>${banner}`)
  }
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(dispatch.title)}</title></head><body><main>${banner}${baseHtml}</main></body></html>`
}

async function deliverToRecipient(dispatch, recipient, url, env = process.env, options = {}) {
  const mode = detectDeliveryMode(env)
  const allowEmail = options.sendEmail !== false
  const allowSms = options.sendSms === true
  const subject = `${dispatch.title} — ${dispatch.dayLabel} Call Sheet (v${dispatch.version})`
  const message = `${dispatch.title} (${dispatch.dayLabel}): Your call time is ${recipient.callTime}. View & confirm: ${url}`

  if (mode === 'local-preview') {
    return { ok: true, channel: 'local-preview' }
  }

  let delivered = false
  let lastError = ''
  const channels = []

  if (allowEmail && (mode === 'email' || mode === 'email+sms') && recipient.email) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from: env.CALLSHEET_FROM_EMAIL,
          to: [recipient.email],
          subject,
          text: message,
          html: `<p>${escapeHtml(message)}</p><p><a href="${escapeHtml(url)}">Open &amp; Confirm Call Sheet</a></p>`,
        }),
      })
      if (res.ok) {
        delivered = true
        channels.push('email')
      } else {
        lastError = `Email failed (${res.status})`
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Email send error'
    }
  }

  if (allowSms && (mode === 'sms' || mode === 'email+sms') && recipient.phone) {
    try {
      const auth = globalThis.btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`)
      const form = new globalThis.URLSearchParams({
        From: env.TWILIO_FROM_NUMBER,
        To: recipient.phone,
        Body: `${message} Reply STOP to opt out.`,
      })
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(env.TWILIO_ACCOUNT_SID)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            authorization: `Basic ${auth}`,
            'content-type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
        },
      )
      if (res.ok) {
        delivered = true
        channels.push('sms')
      } else {
        lastError = `SMS failed (${res.status})`
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'SMS send error'
    }
  }

  if (!delivered && !lastError) {
    // Recipient had no email/phone matching the configured channel; fall back to link-ready
    return { ok: true, channel: 'link-only' }
  }
  return delivered
    ? { ok: true, channel: channels.join('+') }
    : { ok: false, error: lastError || 'Delivery failed' }
}

export function createCallSheetStore(options = {}) {
  const dataDir = options.dataDir ? path.resolve(options.dataDir) : null
  const env = options.env ?? process.env
  /** @type {Map<string, any>} */
  const dispatches = new Map()

  async function load(dispatchId) {
    const existing = dispatches.get(dispatchId)
    if (existing) return existing
    if (!dataDir) return null
    try {
      const raw = await readFile(path.join(dataDir, 'callsheets', `${dispatchId}.json`), 'utf8')
      const parsed = JSON.parse(raw)
      dispatches.set(dispatchId, parsed)
      return parsed
    } catch {
      return null
    }
  }

  async function persist(dispatch) {
    dispatches.set(dispatch.dispatchId, dispatch)
    if (!dataDir) return
    const dir = path.join(dataDir, 'callsheets')
    await mkdir(dir, { recursive: true })
    await writeFile(path.join(dir, `${dispatch.dispatchId}.json`), JSON.stringify(dispatch), 'utf8')
  }

  function toPublicStatus(dispatch, baseOrigin) {
    return {
      dispatchId: dispatch.dispatchId,
      version: dispatch.version,
      title: dispatch.title,
      dayLabel: dispatch.dayLabel,
      ...(dispatch.date ? { date: dispatch.date } : {}),
      generalCall: dispatch.generalCall,
      publishedAt: dispatch.publishedAt,
      updatedAt: dispatch.updatedAt,
      deliveryMode: detectDeliveryMode(env),
      recipients: dispatch.recipients.map((r) => ({
        token: r.token,
        contactId: r.contactId,
        name: r.name,
        role: r.role,
        ...(r.email ? { email: r.email } : {}),
        ...(r.phone ? { phone: r.phone } : {}),
        callTime: r.callTime,
        status: r.status,
        url: `${baseOrigin}/callsheets/${encodeURIComponent(dispatch.dispatchId)}/r/${encodeURIComponent(r.token)}`,
        ...(r.sentAt ? { sentAt: r.sentAt } : {}),
        ...(r.openedAt ? { openedAt: r.openedAt } : {}),
        ...(r.confirmedAt ? { confirmedAt: r.confirmedAt } : {}),
        ...(r.deliveryChannel ? { deliveryChannel: r.deliveryChannel } : {}),
        ...(r.lastError ? { lastError: r.lastError } : {}),
      })),
    }
  }

  async function publish(body, baseOrigin) {
    const now = new Date().toISOString()
    const existing = body.dispatchId ? await load(String(body.dispatchId)) : null
    const dispatchId = existing ? existing.dispatchId : randomToken(12)
    const version = existing ? existing.version + 1 : 1
    const prevByContact = new Map(
      (existing?.recipients ?? []).map((item) => [item.contactId, item]),
    )

    const recipients = (Array.isArray(body.recipients) ? body.recipients : []).map((raw) => {
      const prior = prevByContact.get(raw.contactId)
      return {
        token: prior ? prior.token : randomToken(16),
        contactId: String(raw.contactId ?? ''),
        name: String(raw.name ?? 'Crew member'),
        role: String(raw.role ?? 'Crew'),
        ...(raw.email ? { email: String(raw.email) } : {}),
        ...(raw.phone ? { phone: String(raw.phone) } : {}),
        callTime: String(raw.callTime ?? 'TBD'),
        html: String(raw.html ?? ''),
        status: 'pending',
      }
    })

    const dispatch = {
      dispatchId,
      version,
      projectId: String(body.projectId ?? ''),
      scheduleId: String(body.scheduleId ?? ''),
      dayId: String(body.dayId ?? ''),
      title: String(body.title ?? 'Call Sheet'),
      dayLabel: String(body.dayLabel ?? 'Day 1'),
      ...(body.date ? { date: String(body.date) } : {}),
      generalCall: String(body.generalCall ?? 'TBD'),
      publishedAt: existing ? existing.publishedAt : now,
      updatedAt: now,
      recipients,
    }
    await persist(dispatch)
    return toPublicStatus(dispatch, baseOrigin)
  }

  async function notify(dispatchId, options, baseOrigin) {
    const dispatch = await load(dispatchId)
    if (!dispatch) return null
    const onlyUnconfirmed = Boolean(options?.onlyUnconfirmed)
    const sendEmail = options?.sendEmail !== false
    const sendSms = options?.sendSms === true
    const now = new Date().toISOString()

    for (const recipient of dispatch.recipients) {
      if (onlyUnconfirmed && recipient.status === 'confirmed') continue
      const url = `${baseOrigin}/callsheets/${encodeURIComponent(dispatch.dispatchId)}/r/${encodeURIComponent(recipient.token)}`
      const result = await deliverToRecipient(dispatch, recipient, url, env, { sendEmail, sendSms })
      if (result.ok) {
        recipient.sentAt = now
        recipient.deliveryChannel = result.channel
        delete recipient.lastError
        if (recipient.status === 'pending') {
          recipient.status = 'sent'
        }
      } else {
        recipient.lastError = result.error
      }
    }
    dispatch.updatedAt = now
    await persist(dispatch)
    return toPublicStatus(dispatch, baseOrigin)
  }

  async function openRecipientPage(dispatchId, token, baseOrigin) {
    const dispatch = await load(dispatchId)
    if (!dispatch) return null
    const recipient = dispatch.recipients.find((r) => r.token === token)
    if (!recipient) return null
    const now = new Date().toISOString()
    if (!recipient.openedAt) recipient.openedAt = now
    if (recipient.status === 'pending' || recipient.status === 'sent') {
      recipient.status = 'opened'
    }
    dispatch.updatedAt = now
    await persist(dispatch)
    const confirmUrl = `${baseOrigin}/callsheets/${encodeURIComponent(dispatch.dispatchId)}/r/${encodeURIComponent(recipient.token)}/confirm`
    return renderLiveCallSheetPage(dispatch, recipient, confirmUrl)
  }

  async function confirmRecipient(dispatchId, token) {
    const dispatch = await load(dispatchId)
    if (!dispatch) return null
    const recipient = dispatch.recipients.find((r) => r.token === token)
    if (!recipient) return null
    const now = new Date().toISOString()
    if (!recipient.openedAt) recipient.openedAt = now
    recipient.confirmedAt = now
    recipient.status = 'confirmed'
    dispatch.updatedAt = now
    await persist(dispatch)
    return { ok: true, status: 'confirmed', confirmedAt: now }
  }

  async function getStatus(dispatchId, baseOrigin) {
    const dispatch = await load(dispatchId)
    if (!dispatch) return null
    return toPublicStatus(dispatch, baseOrigin)
  }

  return {
    publish,
    notify,
    openRecipientPage,
    confirmRecipient,
    getStatus,
  }
}
