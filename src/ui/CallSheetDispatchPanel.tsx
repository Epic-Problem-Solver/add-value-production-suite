import { useCallback, useEffect, useState } from 'react'
import type { CallSheet, Contact, Project } from '../model'
import {
  buildCallSheetDispatchPayload,
  buildSmsComposeHref,
  fetchCallSheetStatus,
  publishCallSheet,
  readStoredDispatchId,
  sendCallSheetNotifications,
  summarizeCallSheetReceipts,
  writeStoredDispatchId,
  type CallSheetDispatchStatus,
  type RecipientReceiptStatus,
} from '../sync/callsheet-dispatch'
import { readSyncRelayUrl, writeSyncRelayUrl } from '../sync/prefs'
import { copyTextToClipboard } from './context-menu'
import { copy, fill } from './copy'

export interface CallSheetDispatchPanelProps {
  project: Project
  sheet: CallSheet
  contacts: readonly Contact[]
}

const POLL_INTERVAL_MS = 10_000

function receiptLabel(status: RecipientReceiptStatus): string {
  switch (status) {
    case 'confirmed':
      return copy.callSheetReceiptConfirmed
    case 'opened':
      return copy.callSheetReceiptOpened
    case 'sent':
      return copy.callSheetReceiptSent
    default:
      return copy.callSheetReceiptPending
  }
}

function formatShortTime(iso: string | undefined): string {
  if (!iso) return ''
  try {
    return new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(new Date(iso))
  } catch {
    return ''
  }
}

export default function CallSheetDispatchPanel({
  project,
  sheet,
  contacts,
}: CallSheetDispatchPanelProps) {
  const [relayUrl, setRelayUrl] = useState<string>(() => readSyncRelayUrl())
  const [dispatch, setDispatch] = useState<CallSheetDispatchStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [copiedToken, setCopiedToken] = useState<string | null>(null)
  const [sendEmail, setSendEmail] = useState(true)
  const [sendSms, setSendSms] = useState(false)

  const refreshStatus = useCallback(
    async (targetRelay: string, dispatchId: string, silent = false) => {
      try {
        const next = await fetchCallSheetStatus(targetRelay, dispatchId)
        setDispatch(next)
        setError('')
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Unable to reach delivery relay.')
        }
      }
    },
    [],
  )

  // Reconnect to previously published call sheet for this shoot day
  useEffect(() => {
    let cancelled = false
    const storedId = readStoredDispatchId(project.id, sheet.scheduleId, sheet.dayId)
    void Promise.resolve().then(() => {
      if (cancelled) return
      if (!storedId) {
        setDispatch(null)
        return
      }
      void refreshStatus(relayUrl, storedId, true)
    })
    return () => {
      cancelled = true
    }
  }, [project.id, sheet.scheduleId, sheet.dayId, relayUrl, refreshStatus])

  // Auto-poll live receipts while panel is open and a dispatch exists
  useEffect(() => {
    if (!dispatch) return
    const timer = window.setInterval(() => {
      void refreshStatus(relayUrl, dispatch.dispatchId, true)
    }, POLL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [dispatch, relayUrl, refreshStatus])

  const recipientCount = sheet.calls.length
  const summary = dispatch ? summarizeCallSheetReceipts(dispatch.recipients) : null

  async function handlePublishAndSend() {
    setError('')
    setNotice('')
    const existingId = dispatch?.dispatchId ?? readStoredDispatchId(project.id, sheet.scheduleId, sheet.dayId)
    const payload = buildCallSheetDispatchPayload(project, sheet, contacts, existingId)
    if (!payload || payload.recipients.length === 0) {
      setError(copy.callSheetDispatchEmptyRecipients)
      return
    }
    setBusy(true)
    try {
      const normalized = writeSyncRelayUrl(relayUrl)
      setRelayUrl(normalized)
      const published = await publishCallSheet(normalized, payload)
      writeStoredDispatchId(project.id, sheet.scheduleId, sheet.dayId, published.dispatchId)
      const notified = await sendCallSheetNotifications(normalized, published.dispatchId, {
        onlyUnconfirmed: false,
        sendEmail,
        sendSms,
      })
      setDispatch(notified)
      setNotice(
        fill(copy.callSheetDispatchPublished, {
          v: String(notified.version),
          n: String(notified.recipients.length),
        }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish call sheet.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRemindUnconfirmed() {
    if (!dispatch) return
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const updated = await sendCallSheetNotifications(relayUrl, dispatch.dispatchId, {
        onlyUnconfirmed: true,
        sendEmail,
        sendSms,
      })
      setDispatch(updated)
      const unconfirmed = summarizeCallSheetReceipts(updated.recipients).unconfirmed
      setNotice(fill(copy.callSheetDispatchReminded, { n: String(unconfirmed) }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send reminders.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCopyLink(token: string, url: string) {
    await copyTextToClipboard(url)
    setCopiedToken(token)
    setNotice(copy.callSheetDispatchLinkCopied)
    window.setTimeout(() => {
      setCopiedToken((prev) => (prev === token ? null : prev))
    }, 1600)
  }

  return (
    <section aria-label={copy.callSheetDispatchHeading} className="ui-card cs-dispatch-panel">
      <div className="ui-card-head">
        <h2>{copy.callSheetDispatchHeading}</h2>
        {dispatch ? <span className="meta-pill meta-pill-accent">v{dispatch.version}</span> : null}
      </div>
      <p className="help">{copy.callSheetDispatchHelp}</p>

      <div className="cs-dispatch-controls">
        <label className="live-sync-field">
          <span>{copy.callSheetDispatchRelayLabel}</span>
          <input
            type="text"
            value={relayUrl}
            onChange={(event) => setRelayUrl(event.target.value)}
            onBlur={() => setRelayUrl(writeSyncRelayUrl(relayUrl))}
          />
        </label>
        <div className="export-actions">
          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={sendEmail}
              onChange={(event) => setSendEmail(event.target.checked)}
            />
            <span>{copy.callSheetSendEmailLabel}</span>
          </label>
          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={sendSms}
              onChange={(event) => setSendSms(event.target.checked)}
            />
            <span>{copy.callSheetSendSmsLabel}</span>
          </label>
        </div>
        <p className="help">{copy.callSheetSendSmsHint}</p>
        <div className="export-actions">
          <button
            type="button"
            className="primary"
            disabled={busy || recipientCount === 0}
            onClick={() => void handlePublishAndSend()}
          >
            {dispatch
              ? fill(copy.callSheetDispatchPublishUpdate, { v: String(dispatch.version + 1) })
              : copy.callSheetDispatchPublishSend}
          </button>
          {dispatch && summary && summary.unconfirmed > 0 ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRemindUnconfirmed()}
            >
              {fill(copy.callSheetDispatchRemind, { n: String(summary.unconfirmed) })}
            </button>
          ) : null}
          {dispatch ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void refreshStatus(relayUrl, dispatch.dispatchId, false)}
            >
              {copy.callSheetDispatchRefresh}
            </button>
          ) : null}
        </div>
      </div>

      {recipientCount === 0 ? <p className="help">{copy.callSheetDispatchEmptyRecipients}</p> : null}

      {error ? (
        <p className="live-sync-error" role="alert">
          {error}
        </p>
      ) : null}

      {notice ? (
        <p className="help" role="status">
          {notice}
        </p>
      ) : null}

      {dispatch && summary ? (
        <>
          <div className="cs-dispatch-summary">
            <span className="meta-pill">{fill(copy.callSheetSummarySent, { n: String(summary.sent) })}</span>
            <span className="meta-pill">{fill(copy.callSheetSummaryOpened, { n: String(summary.opened) })}</span>
            <span className="meta-pill meta-pill-accent">
              {fill(copy.callSheetSummaryConfirmed, {
                n: String(summary.confirmed),
                total: String(summary.total),
              })}
            </span>
          </div>

          <p className="help">
            {dispatch.deliveryMode === 'local-preview'
              ? copy.callSheetDispatchLocalModeNote
              : fill(copy.callSheetDispatchLiveModeNote, { mode: dispatch.deliveryMode })}
          </p>

          <div className="cs-dispatch-table-wrap">
            <table className="cs-dispatch-table">
              <thead>
                <tr>
                  <th scope="col">{copy.callSheetDispatchColPerson}</th>
                  <th scope="col">{copy.callSheetDispatchColCall}</th>
                  <th scope="col">{copy.callSheetDispatchColContact}</th>
                  <th scope="col">{copy.callSheetDispatchColReceipt}</th>
                  <th scope="col">{copy.callSheetDispatchColLink}</th>
                </tr>
              </thead>
              <tbody>
                {dispatch.recipients.map((recipient) => {
                  const stamp = formatShortTime(
                    recipient.confirmedAt ?? recipient.openedAt ?? recipient.sentAt,
                  )
                  const contactInfo = [recipient.email, recipient.phone].filter(Boolean).join(' · ')
                  return (
                    <tr key={recipient.token}>
                      <td>
                        <strong>{recipient.name}</strong>
                        <div className="cs-dispatch-role">{recipient.role}</div>
                      </td>
                      <td>{recipient.callTime}</td>
                      <td>{contactInfo || '—'}</td>
                      <td>
                        <span className={`cs-receipt-badge cs-receipt-${recipient.status}`}>
                          {receiptLabel(recipient.status)}
                          {stamp ? ` · ${stamp}` : ''}
                        </span>
                        {recipient.lastError ? (
                          <div className="cs-dispatch-role">{recipient.lastError}</div>
                        ) : null}
                      </td>
                      <td>
                        <div className="cs-dispatch-link-actions">
                          <button
                            type="button"
                            onClick={() => void handleCopyLink(recipient.token, recipient.url)}
                          >
                            {copiedToken === recipient.token
                              ? '✓ Copied'
                              : copy.callSheetDispatchCopyLink}
                          </button>
                          {recipient.phone ? (
                            <a
                              href={buildSmsComposeHref(
                                recipient.phone,
                                dispatch.title,
                                dispatch.dayLabel,
                                recipient.callTime,
                                recipient.url,
                              )}
                              className="cs-dispatch-open-link"
                            >
                              {copy.callSheetDispatchTextLink}
                            </a>
                          ) : null}
                          <a
                            href={recipient.url}
                            target="_blank"
                            rel="noreferrer"
                            className="cs-dispatch-open-link"
                          >
                            {copy.callSheetDispatchOpenLink}
                          </a>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </section>
  )
}
