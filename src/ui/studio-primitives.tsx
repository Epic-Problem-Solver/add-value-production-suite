import { useEffect, useRef, useState } from 'react'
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
