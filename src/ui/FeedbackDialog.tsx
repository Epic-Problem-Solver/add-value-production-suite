import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { copyTextToClipboard } from './context-menu'
import { ToggleSwitch } from './controls'
import { copy, fill } from './copy'
import type { DensityMode, DevicePosture } from './density'
import {
  buildFeedbackMailtoUrl,
  buildGithubIssueUrl,
  collectFeedbackEnvironment,
  feedbackAreaForView,
  feedbackAreaOptions,
  formatFeedbackMarkdown,
  resolveFeedbackEndpoint,
  submitFeedbackToWorker,
  type FeedbackDraft,
  type FeedbackType,
} from './feedback'
import type { NavItemId } from './modules'

interface FeedbackDialogProps {
  view: 'home' | NavItemId
  initialArea?: string
  posture: DevicePosture
  density: DensityMode
  theme: string
  onClose: () => void
}

const typeChoices: { id: FeedbackType; label: string }[] = [
  { id: 'bug', label: copy.feedbackTypeBug },
  { id: 'feature', label: copy.feedbackTypeFeature },
  { id: 'ux', label: copy.feedbackTypeUx },
  { id: 'general', label: copy.feedbackTypeGeneral },
]

export function FeedbackDialog({ view, initialArea, posture, density, theme, onClose }: FeedbackDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const summaryRef = useRef<HTMLInputElement>(null)

  const endpoint = useMemo(() => resolveFeedbackEndpoint(), [])
  const hasRelay = endpoint.length > 0
  const areaOptions = useMemo(() => feedbackAreaOptions(), [])

  const [type, setType] = useState<FeedbackType>('bug')
  const [area, setArea] = useState<string>(() => initialArea ?? feedbackAreaForView(view))
  const [summary, setSummary] = useState('')
  const [details, setDetails] = useState('')
  const [steps, setSteps] = useState('')
  const [contact, setContact] = useState('')
  const [honeypot, setHoneypot] = useState('')
  const [includeEnv, setIncludeEnv] = useState(true)

  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [submittedIssue, setSubmittedIssue] = useState<{
    issueNumber: number | null
    issueUrl: string | null
  } | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    summaryRef.current?.focus()
    const onCancel = (event: Event) => {
      event.preventDefault()
      if (!submitting) onClose()
    }
    dialog.addEventListener('cancel', onCancel)
    return () => {
      dialog.removeEventListener('cancel', onCancel)
      if (dialog.open) dialog.close()
    }
  }, [onClose, submitting])

  const envInfo = useMemo(
    () => (includeEnv ? collectFeedbackEnvironment({ view, posture, density, theme }) : null),
    [includeEnv, view, posture, density, theme],
  )

  const draft: FeedbackDraft = useMemo(
    () => ({
      type,
      area,
      summary,
      details,
      steps: type === 'bug' ? steps : '',
      contact,
      website: honeypot,
      environment: envInfo,
    }),
    [type, area, summary, details, steps, contact, honeypot, envInfo],
  )

  const formattedMarkdown = useMemo(() => formatFeedbackMarkdown(draft), [draft])
  const mailtoUrl = useMemo(() => buildFeedbackMailtoUrl(draft), [draft])
  const githubUrl = useMemo(() => buildGithubIssueUrl(draft), [draft])

  const detailsPlaceholder =
    type === 'bug'
      ? copy.feedbackDetailsPlaceholderBug
      : type === 'feature'
        ? copy.feedbackDetailsPlaceholderFeature
        : copy.feedbackDetailsPlaceholderGeneral

  function validateForm(): string | null {
    if (summary.trim().length < 3) return copy.feedbackValidationSummary
    if (details.trim().length < 5) return copy.feedbackValidationDetails
    return null
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    setErrorMessage('')
    setStatusMessage('')

    const validationError = validateForm()
    if (validationError) {
      setErrorMessage(validationError)
      return
    }

    if (!hasRelay) {
      window.location.href = mailtoUrl
      setStatusMessage(copy.feedbackMailtoOpened)
      return
    }

    setSubmitting(true)
    const result = await submitFeedbackToWorker(endpoint, draft)
    setSubmitting(false)

    if (result.ok) {
      setSubmittedIssue({ issueNumber: result.issueNumber, issueUrl: result.issueUrl })
      return
    }

    if (result.offline) {
      setErrorMessage(copy.feedbackOfflineError)
    } else {
      setErrorMessage(`${result.error} ${copy.feedbackErrorFallback}`)
    }
  }

  async function handleCopy() {
    setErrorMessage('')
    const copied = await copyTextToClipboard(formattedMarkdown)
    setStatusMessage(copied ? copy.feedbackCopiedStatus : copy.feedbackCopyFailed)
  }

  function resetForm() {
    setSummary('')
    setDetails('')
    setSteps('')
    setErrorMessage('')
    setStatusMessage('')
    setSubmittedIssue(null)
    requestAnimationFrame(() => summaryRef.current?.focus())
  }

  return (
    <dialog ref={dialogRef} className="studio-dialog feedback-dialog" aria-labelledby="feedback-dialog-title">
      <div className="dialog-header">
        <div className="dialog-title-group">
          <span className="phase-pill" data-phase="project">
            {copy.appName}
          </span>
          <h2 id="feedback-dialog-title">{copy.feedbackHeading}</h2>
        </div>
        <button
          type="button"
          className="btn-ghost dialog-close-btn"
          aria-label={copy.close}
          disabled={submitting}
          onClick={onClose}
        >
          ×
        </button>
      </div>

      {submittedIssue ? (
        <div className="feedback-success" role="status">
          <p className="feedback-success-heading">{copy.feedbackSuccessHeading}</p>
          <p className="dialog-subtitle">
            {submittedIssue.issueNumber
              ? fill(copy.feedbackSuccessWithIssue, { number: String(submittedIssue.issueNumber) })
              : copy.feedbackSuccessNoIssue}
          </p>
          <div className="dialog-actions">
            {submittedIssue.issueUrl ? (
              <a
                className="feedback-link-btn"
                href={submittedIssue.issueUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {copy.feedbackViewIssue}
              </a>
            ) : null}
            <button type="button" onClick={resetForm}>
              {copy.feedbackSendAnother}
            </button>
            <button type="button" className="primary" onClick={onClose}>
              {copy.close}
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="dialog-subtitle">{hasRelay ? copy.feedbackSubtitleRelay : copy.feedbackSubtitleMailto}</p>
          <form className="dialog-form feedback-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
            <fieldset className="feedback-type-fieldset">
              <legend>{copy.feedbackTypeLabel}</legend>
              <div className="feedback-type-group" role="radiogroup" aria-label={copy.feedbackTypeLabel}>
                {typeChoices.map((choice) => (
                  <button
                    key={choice.id}
                    type="button"
                    role="radio"
                    aria-checked={type === choice.id}
                    className={type === choice.id ? 'feedback-type-btn active' : 'feedback-type-btn'}
                    disabled={submitting}
                    onClick={() => setType(choice.id)}
                  >
                    {choice.label}
                  </button>
                ))}
              </div>
            </fieldset>

            <label htmlFor="feedback-summary" className="ui-prop-item">
              <span className="ui-prop-label">{copy.feedbackSummaryLabel}</span>
              <input
                ref={summaryRef}
                id="feedback-summary"
                type="text"
                className="ui-inline-input ui-inline-title"
                required
                maxLength={200}
                value={summary}
                placeholder={copy.feedbackSummaryPlaceholder}
                onChange={(event) => setSummary(event.target.value)}
                disabled={submitting}
              />
            </label>

            <div className="field-grid-2">
              <label htmlFor="feedback-area" className="ui-prop-item">
                <span className="ui-prop-label">{copy.feedbackAreaLabel}</span>
                <select
                  id="feedback-area"
                  className="ui-select-pill"
                  value={area}
                  onChange={(event) => setArea(event.target.value)}
                  disabled={submitting}
                >
                  {areaOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <label htmlFor="feedback-contact" className="ui-prop-item">
                <span className="ui-prop-label">{copy.feedbackContactLabel}</span>
                <input
                  id="feedback-contact"
                  type="text"
                  className="ui-inline-input"
                  maxLength={200}
                  value={contact}
                  placeholder={copy.feedbackContactPlaceholder}
                  onChange={(event) => setContact(event.target.value)}
                  disabled={submitting}
                />
              </label>
            </div>

            <label htmlFor="feedback-details" className="ui-prop-item">
              <span className="ui-prop-label">{copy.feedbackDetailsLabel}</span>
              <textarea
                id="feedback-details"
                className="ui-inline-textarea"
                rows={4}
                required
                maxLength={8000}
                value={details}
                placeholder={detailsPlaceholder}
                onChange={(event) => setDetails(event.target.value)}
                disabled={submitting}
              />
            </label>

            {type === 'bug' ? (
              <label htmlFor="feedback-steps" className="ui-prop-item">
                <span className="ui-prop-label">{copy.feedbackStepsLabel}</span>
                <textarea
                  id="feedback-steps"
                  className="ui-inline-textarea"
                  rows={3}
                  maxLength={4000}
                  value={steps}
                  placeholder={copy.feedbackStepsPlaceholder}
                  onChange={(event) => setSteps(event.target.value)}
                  disabled={submitting}
                />
              </label>
            ) : null}

            <div className="feedback-honeypot" aria-hidden="true">
              <label htmlFor="feedback-website">
                <span>Website</span>
                <input
                  id="feedback-website"
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(event) => setHoneypot(event.target.value)}
                />
              </label>
            </div>

            <ToggleSwitch
              className="feedback-check"
              checked={includeEnv}
              onChange={setIncludeEnv}
              label={copy.feedbackIncludeEnv}
              disabled={submitting}
            />

            <details className="feedback-preview">
              <summary>{copy.feedbackPreviewToggle}</summary>
              <pre className="feedback-preview-code">{formattedMarkdown}</pre>
            </details>

            {errorMessage ? (
              <p className="feedback-notice feedback-error" role="alert">
                {errorMessage}
              </p>
            ) : null}

            {statusMessage ? (
              <p className="feedback-notice" role="status">
                {statusMessage}
              </p>
            ) : null}

            <div className="feedback-footer">
              <div className="feedback-secondary-links">
                <button type="button" className="btn-ghost" onClick={() => void handleCopy()} disabled={submitting}>
                  {copy.feedbackCopyAction}
                </button>
                {hasRelay ? (
                  <a className="feedback-link-btn" href={mailtoUrl}>
                    {copy.feedbackSubmitEmail}
                  </a>
                ) : null}
                <a
                  className="feedback-link-btn"
                  href={githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {copy.feedbackOpenGithub}
                </a>
              </div>
              <div className="dialog-actions feedback-primary-actions">
                <button type="button" onClick={onClose} disabled={submitting}>
                  {copy.cancel}
                </button>
                <button type="submit" className="primary" disabled={submitting}>
                  {submitting
                    ? copy.feedbackSubmitting
                    : hasRelay
                      ? copy.feedbackSubmitRelay
                      : copy.feedbackSubmitEmail}
                </button>
              </div>
            </div>
          </form>
        </>
      )}
    </dialog>
  )
}
