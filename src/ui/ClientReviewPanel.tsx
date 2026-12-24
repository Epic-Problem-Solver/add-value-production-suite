import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { MoodBoard, Project, ShotList, Storyboard } from '../model'
import {
  buildMoodBoardReviewPayload,
  buildShotListReviewPayload,
  buildStoryboardReviewPayload,
  fetchClientReviewStatus,
  postClientReviewComment,
  publishClientReview,
  readStoredReviewId,
  resolveClientReviewComment,
  writeStoredReviewId,
  type ClientReviewKind,
  type ClientReviewStatus,
} from '../sync/client-review'
import { readSyncDisplayName, readSyncRelayUrl, writeSyncRelayUrl } from '../sync/prefs'
import { copyTextToClipboard } from './context-menu'
import { copy, fill } from './copy'

export type ClientReviewSource =
  | { kind: 'mood-board'; board: MoodBoard }
  | { kind: 'storyboard'; storyboard: Storyboard }
  | { kind: 'shot-list'; shotList: ShotList }

export interface ClientReviewPanelProps {
  project: Project
  source: ClientReviewSource
  onClose?: () => void
}

const POLL_INTERVAL_MS = 10_000

function sourceIdOf(source: ClientReviewSource): string {
  switch (source.kind) {
    case 'mood-board':
      return source.board.id
    case 'storyboard':
      return source.storyboard.id
    case 'shot-list':
      return source.shotList.id
  }
}

export default function ClientReviewPanel({ project, source, onClose }: ClientReviewPanelProps) {
  const kind: ClientReviewKind = source.kind
  const sourceId = sourceIdOf(source)

  const [relayUrl, setRelayUrl] = useState<string>(() => readSyncRelayUrl())
  const [review, setReview] = useState<ClientReviewStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState(false)
  const [replyText, setReplyText] = useState('')

  const refresh = useCallback(
    async (targetRelay: string, reviewId: string, silent = false) => {
      try {
        const next = await fetchClientReviewStatus(targetRelay, reviewId)
        setReview(next)
        setError('')
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Unable to reach review relay.')
        }
      }
    },
    [],
  )

  useEffect(() => {
    let cancelled = false
    const storedId = readStoredReviewId(project.id, kind, sourceId)
    void Promise.resolve().then(() => {
      if (cancelled) return
      if (!storedId) {
        setReview(null)
        return
      }
      void refresh(relayUrl, storedId, true)
    })
    return () => {
      cancelled = true
    }
  }, [project.id, kind, sourceId, relayUrl, refresh])

  useEffect(() => {
    if (!review) return
    const timer = window.setInterval(() => {
      void refresh(relayUrl, review.reviewId, true)
    }, POLL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [review, relayUrl, refresh])

  async function handlePublish() {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const normalized = writeSyncRelayUrl(relayUrl)
      setRelayUrl(normalized)
      const existingId = review?.reviewId ?? readStoredReviewId(project.id, kind, sourceId)
      const payload =
        source.kind === 'mood-board'
          ? await buildMoodBoardReviewPayload(project, source.board, existingId)
          : source.kind === 'storyboard'
            ? await buildStoryboardReviewPayload(project, source.storyboard, existingId)
            : await buildShotListReviewPayload(project, source.shotList, existingId)
      const published = await publishClientReview(normalized, payload)
      writeStoredReviewId(project.id, kind, sourceId, published.reviewId)
      setReview(published)
      setNotice(fill(copy.clientReviewPublished, { v: String(published.version) }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish client review.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCopy() {
    if (!review) return
    await copyTextToClipboard(review.url)
    setCopied(true)
    setNotice(copy.clientReviewLinkCopied)
    window.setTimeout(() => setCopied(false), 1600)
  }

  async function handleReply(event: FormEvent) {
    event.preventDefault()
    if (!review || !replyText.trim()) return
    setBusy(true)
    setError('')
    try {
      const updated = await postClientReviewComment(relayUrl, review.reviewId, review.token, {
        author: readSyncDisplayName(),
        body: replyText.trim(),
      })
      setReview(updated)
      setReplyText('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post reply.')
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleResolve(commentId: string, resolved: boolean) {
    if (!review) return
    setBusy(true)
    try {
      const updated = await resolveClientReviewComment(relayUrl, review.reviewId, commentId, resolved)
      setReview(updated)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update comment.')
    } finally {
      setBusy(false)
    }
  }

  const itemTitles = new Map((review?.items ?? []).map((item) => [item.id, item.title]))
  const approvalLabel = !review
    ? copy.clientReviewPending
    : review.approval.status === 'approved'
      ? fill(copy.clientReviewApproved, { by: review.approval.by || 'Client' })
      : review.approval.status === 'changes-requested'
        ? fill(copy.clientReviewChanges, { by: review.approval.by || 'Client' })
        : copy.clientReviewPending

  return (
    <section className="ui-card client-review-panel" aria-label={copy.clientReviewHeading}>
      <div className="ui-card-head">
        <h2>{copy.clientReviewHeading}</h2>
        <div className="client-review-head-actions">
          {review ? (
            <span className={`review-status-pill review-status-${review.approval.status}`}>
              {approvalLabel}
            </span>
          ) : null}
          {onClose ? (
            <button type="button" onClick={onClose}>
              {copy.close}
            </button>
          ) : null}
        </div>
      </div>

      <p className="help">{copy.clientReviewHelp}</p>

      <div className="client-review-controls">
        <label className="live-sync-field">
          <span>{copy.clientReviewRelayLabel}</span>
          <input
            type="text"
            value={relayUrl}
            onChange={(event) => setRelayUrl(event.target.value)}
            onBlur={() => setRelayUrl(writeSyncRelayUrl(relayUrl))}
          />
        </label>
        <div className="export-actions">
          <button type="button" className="primary" disabled={busy} onClick={() => void handlePublish()}>
            {review
              ? fill(copy.clientReviewPublishUpdate, { v: String(review.version + 1) })
              : copy.clientReviewPublish}
          </button>
          {review ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void refresh(relayUrl, review.reviewId, false)}
            >
              {copy.clientReviewRefresh}
            </button>
          ) : null}
        </div>
      </div>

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

      {review ? (
        <div className="client-review-body">
          <label className="live-sync-field">
            <span>{copy.clientReviewLinkLabel}</span>
            <input type="text" readOnly value={review.url} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <div className="export-actions">
            <button type="button" onClick={() => void handleCopy()}>
              {copied ? '✓ Copied' : copy.clientReviewCopyLink}
            </button>
            <a href={review.url} target="_blank" rel="noreferrer" className="cs-dispatch-open-link">
              {copy.clientReviewOpenLink}
            </a>
          </div>

          {review.approval.note ? (
            <p className="client-review-decision-note">
              <strong>{review.approval.by || 'Client'}:</strong> {review.approval.note}
            </p>
          ) : null}

          <div className="client-review-comments">
            <h3>{fill(copy.clientReviewCommentsHeading, { n: String(review.comments.length) })}</h3>
            {review.comments.length === 0 ? (
              <p className="help">{copy.clientReviewCommentsEmpty}</p>
            ) : (
              <ul className="client-review-comment-list">
                {review.comments.map((comment) => {
                  const target = comment.itemId ? itemTitles.get(comment.itemId) : undefined
                  return (
                    <li
                      key={comment.id}
                      className={
                        comment.resolved
                          ? 'client-review-comment client-review-comment-resolved'
                          : 'client-review-comment'
                      }
                    >
                      <div className="client-review-comment-head">
                        <strong>{comment.author}</strong>
                        {target ? <span className="meta-pill">{target}</span> : null}
                        {comment.resolved ? (
                          <span className="meta-pill">{copy.clientReviewResolvedTag}</span>
                        ) : null}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleResolve(comment.id, !comment.resolved)}
                        >
                          {comment.resolved ? copy.clientReviewReopen : copy.clientReviewResolve}
                        </button>
                      </div>
                      <p>{comment.body}</p>
                    </li>
                  )
                })}
              </ul>
            )}

            <form className="client-review-reply-form" onSubmit={(e) => void handleReply(e)}>
              <label className="live-sync-field">
                <span>{copy.clientReviewReplyLabel}</span>
                <input
                  type="text"
                  value={replyText}
                  placeholder={copy.clientReviewReplyPlaceholder}
                  onChange={(event) => setReplyText(event.target.value)}
                />
              </label>
              <button type="submit" disabled={busy || !replyText.trim()}>
                {copy.clientReviewReplySend}
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  )
}
