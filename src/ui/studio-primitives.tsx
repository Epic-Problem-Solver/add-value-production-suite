import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { QuietUndoBanner } from './studio-store'

/**
 * Tactile action button that settles subtly on press and morphs cleanly
 * in-place to a quiet confirmation state instead of popping modal alerts.
 */
export function ConfirmActionButton({
  label,
  confirmedLabel = 'Saved',
  busyLabel = 'Working…',
  onAction,
  className,
  disabled,
  title,
}: {
  label: string
  confirmedLabel?: string
  busyLabel?: string
  onAction: () => void | boolean | Promise<void | boolean>
  className?: string
  disabled?: boolean
  title?: string
}) {
  const [phase, setPhase] = useState<'idle' | 'busy' | 'done'>('idle')
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  async function handleClick() {
    if (disabled || phase === 'busy') return
    setPhase('busy')
    try {
      const result = await onAction()
      if (result === false) {
        setPhase('idle')
        return
      }
      setPhase('done')
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setPhase('idle'), 1450)
    } catch {
      setPhase('idle')
    }
  }

  return (
    <button
      type="button"
      className={[
        'studio-tactile-btn',
        phase === 'done' ? 'is-confirmed' : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      disabled={disabled || phase === 'busy'}
      title={title}
      onClick={() => void handleClick()}
    >
      {phase === 'busy' ? busyLabel : phase === 'done' ? `✓ ${confirmedLabel}` : label}
    </button>
  )
}

export interface QuickCaptureChip {
  label: string
  fillText?: string
  onClick?: () => void
}

/**
 * Single-line smart capture bar replacing heavy "New Item" modal forms.
 * Supports natural shorthand typing plus gentle clickable starter chips underneath.
 */
export function QuickCaptureBar({
  placeholder,
  ariaLabel,
  submitLabel = 'Add',
  hint,
  chips,
  onSubmit,
}: {
  placeholder: string
  ariaLabel: string
  submitLabel?: string
  hint?: string
  chips?: readonly QuickCaptureChip[]
  onSubmit: (value: string) => boolean | void
}) {
  const [draft, setDraft] = useState('')
  const [justAdded, setJustAdded] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = draft.trim()
    if (!trimmed) return
    const ok = onSubmit(trimmed)
    if (ok !== false) {
      setDraft('')
      setJustAdded(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setJustAdded(false), 620)
    }
  }

  return (
    <div className="studio-quick-wrap">
      <form
        className={['studio-quick-bar', justAdded ? 'is-saved-flash' : ''].filter(Boolean).join(' ')}
        onSubmit={handleSubmit}
      >
        <input
          ref={inputRef}
          type="text"
          className="studio-quick-input"
          value={draft}
          placeholder={placeholder}
          aria-label={ariaLabel}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button
          type="submit"
          className="primary studio-tactile-btn studio-quick-submit"
          disabled={draft.trim().length === 0}
        >
          {submitLabel}
        </button>
      </form>
      {(hint || (chips && chips.length > 0)) ? (
        <div className="studio-quick-sub">
          {hint ? <span className="studio-quick-hint">{hint}</span> : null}
          {chips && chips.length > 0 ? (
            <div className="studio-quick-chips">
              {chips.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  className="studio-chip-btn"
                  onClick={() => {
                    if (chip.onClick) {
                      chip.onClick()
                    } else if (chip.fillText !== undefined) {
                      setDraft(chip.fillText)
                      inputRef.current?.focus()
                    }
                  }}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * Quiet, unobtrusive bottom bar offering one-click Undo after instant actions.
 */
export function QuietUndoToast({
  banner,
  onUndo,
  onDismiss,
}: {
  banner: QuietUndoBanner | null
  onUndo: () => void
  onDismiss: () => void
}) {
  if (!banner) return null
  return (
    <div className="studio-undo-toast" role="status" aria-live="polite">
      <span className="studio-undo-dot" aria-hidden="true" />
      <span className="studio-undo-text">{banner.message}</span>
      {banner.canUndo ? (
        <button type="button" className="studio-undo-btn" onClick={onUndo}>
          Undo
        </button>
      ) : null}
      <button
        type="button"
        className="studio-undo-close"
        aria-label="Dismiss notification"
        onClick={onDismiss}
      >
        ×
      </button>
    </div>
  )
}
