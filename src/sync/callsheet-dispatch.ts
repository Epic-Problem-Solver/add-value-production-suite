import { z } from 'zod'
import { callSheetView } from '../callsheet/document'
import { phoneCallSheetHtml } from '../export/callsheet-html'
import type { CallSheet, Contact, Project } from '../model'
import { readSyncAuthKey } from './prefs'
import { relayHttpBase, syncAuthHeaders } from './protocol'

export type RecipientReceiptStatus = 'pending' | 'sent' | 'opened' | 'confirmed'

export interface CallSheetRecipientPayload {
  contactId: string
  name: string
  role: string
  email?: string
  phone?: string
  callTime: string
  html: string
}

export interface PublishCallSheetPayload {
  dispatchId?: string
  projectId: string
  scheduleId: string
  dayId: string
  title: string
  dayLabel: string
  date?: string
  generalCall: string
  recipients: CallSheetRecipientPayload[]
}

export const recipientReceiptSchema = z.object({
  token: z.string(),
  contactId: z.string(),
  name: z.string(),
  role: z.string(),
  email: z.string().optional(),
  phone: z.string().optional(),
  callTime: z.string(),
  status: z.enum(['pending', 'sent', 'opened', 'confirmed']),
  url: z.string(),
  sentAt: z.string().optional(),
  openedAt: z.string().optional(),
  confirmedAt: z.string().optional(),
  deliveryChannel: z.string().optional(),
  lastError: z.string().optional(),
})

export const callSheetDispatchStatusSchema = z.object({
  dispatchId: z.string(),
  version: z.number().int().positive(),
  title: z.string(),
  dayLabel: z.string(),
  date: z.string().optional(),
  generalCall: z.string(),
  publishedAt: z.string(),
  updatedAt: z.string(),
  deliveryMode: z.enum(['local-preview', 'email', 'sms', 'email+sms']),
  recipients: z.array(recipientReceiptSchema),
})

export type CallSheetRecipientReceipt = z.infer<typeof recipientReceiptSchema>
export type CallSheetDispatchStatus = z.infer<typeof callSheetDispatchStatusSchema>

export interface ReceiptSummary {
  total: number
  sent: number
  opened: number
  confirmed: number
  unconfirmed: number
}

const DISPATCH_STORAGE_PREFIX = 'avps:callsheet-dispatch:'

function dispatchKey(projectId: string, scheduleId: string, dayId: string): string {
  return `${DISPATCH_STORAGE_PREFIX}${projectId}:${scheduleId}:${dayId}`
}

export function readStoredDispatchId(projectId: string, scheduleId: string, dayId: string): string | null {
  try {
    return window.localStorage.getItem(dispatchKey(projectId, scheduleId, dayId))
  } catch {
    return null
  }
}

export function writeStoredDispatchId(
  projectId: string,
  scheduleId: string,
  dayId: string,
  dispatchId: string,
): void {
  try {
    window.localStorage.setItem(dispatchKey(projectId, scheduleId, dayId), dispatchId)
  } catch {
    // ignore storage errors
  }
}

export function clearStoredDispatchId(projectId: string, scheduleId: string, dayId: string): void {
  try {
    window.localStorage.removeItem(dispatchKey(projectId, scheduleId, dayId))
  } catch {
    // ignore storage errors
  }
}

export function summarizeCallSheetReceipts(
  recipients: readonly CallSheetRecipientReceipt[],
): ReceiptSummary {
  let sent = 0
  let opened = 0
  let confirmed = 0
  for (const r of recipients) {
    if (r.status === 'sent' || r.status === 'opened' || r.status === 'confirmed') sent += 1
    if (r.status === 'opened' || r.status === 'confirmed') opened += 1
    if (r.status === 'confirmed') confirmed += 1
  }
  return {
    total: recipients.length,
    sent,
    opened,
    confirmed,
    unconfirmed: recipients.length - confirmed,
  }
}

export function buildCallSheetDispatchPayload(
  project: Project,
  sheet: CallSheet,
  contacts: readonly Contact[],
  existingDispatchId?: string | null,
): PublishCallSheetPayload | null {
  const sharedView = callSheetView(project, sheet, contacts)
  if (!sharedView) return null

  const byId = new Map(contacts.map((c) => [c.id, c]))
  const roleByContactId = new Map<string, string>()
  for (const ref of project.contacts) {
    if (ref.role.trim() && !roleByContactId.has(ref.contactId)) {
      roleByContactId.set(ref.contactId, ref.role.trim())
    }
  }
  const recipients: CallSheetRecipientPayload[] = []

  for (const call of sheet.calls) {
    const person = byId.get(call.contactId)
    if (!person) continue
    const personalView = callSheetView(project, sheet, contacts, person.id) ?? sharedView
    const html = phoneCallSheetHtml(personalView)
    const email = person.email?.trim()
    const phone = person.phone?.trim()
    recipients.push({
      contactId: person.id,
      name: person.name.trim() || 'Crew member',
      role: roleByContactId.get(person.id) || 'Crew',
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
      callTime: call.time.trim() || sheet.generalCall.trim() || 'TBD',
      html,
    })
  }

  return {
    ...(existingDispatchId ? { dispatchId: existingDispatchId } : {}),
    projectId: project.id,
    scheduleId: sheet.scheduleId,
    dayId: sheet.dayId,
    title: sharedView.title || project.title,
    dayLabel: sharedView.dayLabel,
    ...(sharedView.date ? { date: sharedView.date } : {}),
    generalCall: sheet.generalCall.trim() || 'TBD',
    recipients,
  }
}

async function readRelayError(response: Response, fallback: string): Promise<string> {
  try {
    const data = (await response.json()) as { error?: unknown }
    if (typeof data?.error === 'string' && data.error.trim()) return data.error.trim()
  } catch {
    // ignore non-JSON error bodies
  }
  return `${fallback} (${response.status}).`
}

export function buildSmsComposeHref(
  phone: string,
  title: string,
  dayLabel: string,
  callTime: string,
  url: string,
): string {
  const digits = phone.replace(/[^+\d]/g, '')
  const body = `${title} (${dayLabel}): Your call time is ${callTime}. View & confirm: ${url}`
  return `sms:${digits}?&body=${encodeURIComponent(body)}`
}

export async function publishCallSheet(
  relayUrl: string,
  payload: PublishCallSheetPayload,
): Promise<CallSheetDispatchStatus> {
  const base = relayHttpBase(relayUrl)
  const response = await fetch(`${base}/callsheets`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...syncAuthHeaders(readSyncAuthKey()),
    },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    throw new Error(await readRelayError(response, 'Call sheet publish failed'))
  }
  const json: unknown = await response.json()
  return callSheetDispatchStatusSchema.parse(json)
}

export async function fetchCallSheetStatus(
  relayUrl: string,
  dispatchId: string,
): Promise<CallSheetDispatchStatus> {
  const base = relayHttpBase(relayUrl)
  const response = await fetch(`${base}/callsheets/${encodeURIComponent(dispatchId)}/status`, {
    headers: syncAuthHeaders(readSyncAuthKey()),
  })
  if (!response.ok) {
    throw new Error(await readRelayError(response, 'Unable to fetch call sheet receipts'))
  }
  const json: unknown = await response.json()
  return callSheetDispatchStatusSchema.parse(json)
}

export async function sendCallSheetNotifications(
  relayUrl: string,
  dispatchId: string,
  options: { onlyUnconfirmed?: boolean; sendEmail?: boolean; sendSms?: boolean } = {},
): Promise<CallSheetDispatchStatus> {
  const base = relayHttpBase(relayUrl)
  const response = await fetch(`${base}/callsheets/${encodeURIComponent(dispatchId)}/notify`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...syncAuthHeaders(readSyncAuthKey()),
    },
    body: JSON.stringify({
      onlyUnconfirmed: Boolean(options.onlyUnconfirmed),
      sendEmail: options.sendEmail !== false,
      sendSms: options.sendSms === true,
    }),
  })
  if (!response.ok) {
    throw new Error(await readRelayError(response, 'Call sheet delivery failed'))
  }
  const json: unknown = await response.json()
  return callSheetDispatchStatusSchema.parse(json)
}
