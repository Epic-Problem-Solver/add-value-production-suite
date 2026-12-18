import { useEffect, useId, useRef, useState } from 'react'

export type PillTone = 'neutral' | 'accent' | 'success' | 'danger' | 'muted'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  disabled?: boolean
  title?: string
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
  size = 'md',
}: {
  value: T
  options: readonly SegmentedOption<T>[]
  onChange: (next: T) => void
  ariaLabel: string
  className?: string
  size?: 'sm' | 'md'
}) {
  return (
    <div
      className={['ui-segmented', size === 'sm' ? 'ui-segmented-sm' : '', className ?? ''].filter(Boolean).join(' ')}
      role="group"
      aria-label={ariaLabel}
    >
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            className="ui-segmented-btn"
            aria-pressed={active}
            disabled={opt.disabled}
            title={opt.title}
            onClick={() => {
              if (!opt.disabled && opt.value !== value) onChange(opt.value)
            }}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

export function SegmentedRadioGroup<T extends string>({
  name,
  value,
  options,
  onChange,
  legend,
  className,
}: {
  name?: string
  value: T
  options: readonly SegmentedOption<T>[]
  onChange: (next: T) => void
  legend: string
  className?: string
}) {
  const autoName = useId()
  const groupName = name ?? autoName
  return (
    <fieldset className={['ui-segmented-fieldset', className ?? ''].filter(Boolean).join(' ')}>
      <legend>{legend}</legend>
      <div className="ui-segmented">
        {options.map((opt) => {
          const checked = opt.value === value
          return (
            <label
              key={opt.value}
              className="ui-segmented-radio"
              data-checked={checked ? 'true' : 'false'}
              title={opt.title}
            >
              <input
                type="radio"
                name={groupName}
                value={opt.value}
                checked={checked}
                disabled={opt.disabled}
                onChange={() => onChange(opt.value)}
              />
              <span>{opt.label}</span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

export function InlineInput({
  value,
  onCommit,
  placeholder,
  ariaLabel,
  className,
  id,
  type = 'text',
  inputMode,
  list,
  disabled,
  autoFocus,
}: {
  value: string
  onCommit: (next: string) => void
  placeholder?: string
  ariaLabel?: string
  className?: string
  id?: string
  type?: 'text' | 'email' | 'tel' | 'url' | 'number'
  inputMode?: 'text' | 'numeric' | 'decimal' | 'tel' | 'email' | 'url'
  list?: string
  disabled?: boolean
  autoFocus?: boolean
}) {
  const [draft, setDraft] = useState(value)
  const [prevValue, setPrevValue] = useState(value)
  const [flashing, setFlashing] = useState(false)
  const flashTimer = useRef<number | null>(null)
  const committedRef = useRef(value)
  if (value !== prevValue) {
    setPrevValue(value)
    setDraft(value)
  }

  useEffect(() => {
    committedRef.current = value
  }, [value])

  useEffect(() => {
    return () => {
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current)
    }
  }, [])

  function commit(next: string) {
    if (next !== committedRef.current) {
      committedRef.current = next
      onCommit(next)
      setFlashing(true)
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current)
      flashTimer.current = window.setTimeout(() => setFlashing(false), 620)
    }
  }

  return (
    <input
      id={id}
      type={type}
      inputMode={inputMode}
      list={list}
      disabled={disabled}
      autoFocus={autoFocus}
      className={['ui-inline-input', flashing ? 'is-saved-flash' : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => commit(draft)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          commit(draft)
          event.currentTarget.blur()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          setDraft(value)
          event.currentTarget.blur()
        }
      }}
    />
  )
}

export function InlineTextarea({
  value,
  onCommit,
  placeholder,
  ariaLabel,
  className,
  id,
  rows = 2,
}: {
  value: string
  onCommit: (next: string) => void
  placeholder?: string
  ariaLabel?: string
  className?: string
  id?: string
  rows?: number
}) {
  const [draft, setDraft] = useState(value)
  const [prevValue, setPrevValue] = useState(value)
  const [flashing, setFlashing] = useState(false)
  const flashTimer = useRef<number | null>(null)
  const committedRef = useRef(value)
  if (value !== prevValue) {
    setPrevValue(value)
    setDraft(value)
  }

  useEffect(() => {
    committedRef.current = value
  }, [value])

  useEffect(() => {
    return () => {
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current)
    }
  }, [])

  function commit(next: string) {
    if (next !== committedRef.current) {
      committedRef.current = next
      onCommit(next)
      setFlashing(true)
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current)
      flashTimer.current = window.setTimeout(() => setFlashing(false), 620)
    }
  }

  return (
    <textarea
      id={id}
      rows={rows}
      className={['ui-inline-textarea', flashing ? 'is-saved-flash' : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => commit(draft)}
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
          event.preventDefault()
          commit(draft)
          event.currentTarget.blur()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          setDraft(value)
          event.currentTarget.blur()
        }
      }}
    />
  )
}

export function StepperInput({
  value,
  onChange,
  min = 0,
  max,
  step = 1,
  unit,
  ariaLabel,
  id,
  className,
}: {
  value: number
  onChange: (next: number) => void
  min?: number
  max?: number
  step?: number
  unit?: string
  ariaLabel: string
  id?: string
  className?: string
}) {
  const [text, setText] = useState(String(value))
  const [prev, setPrev] = useState(value)
  if (value !== prev) {
    setPrev(value)
    setText(String(value))
  }

  function clamp(next: number): number {
    let clamped = next
    if (min !== undefined) clamped = Math.max(min, clamped)
    if (max !== undefined) clamped = Math.min(max, clamped)
    return Math.round(clamped * 1000) / 1000
  }

  function stepBy(delta: number) {
    const next = clamp(value + delta)
    setText(String(next))
    if (next !== value) onChange(next)
  }

  function commitText(raw: string) {
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) {
      setText(String(value))
      return
    }
    const next = clamp(parsed)
    setText(String(next))
    if (next !== value) onChange(next)
  }

  return (
    <div className={['ui-stepper', className ?? ''].filter(Boolean).join(' ')}>
      <button
        type="button"
        className="ui-stepper-btn"
        aria-label="Decrease"
        title={`Decrease ${ariaLabel}`}
        disabled={min !== undefined && value <= min}
        onClick={() => stepBy(-step)}
      >
        −
      </button>
      <input
        id={id}
        type="number"
        className="ui-stepper-input"
        value={text}
        min={min}
        max={max}
        step={step}
        aria-label={ariaLabel}
        onChange={(event) => {
          const raw = event.target.value
          setText(raw)
          const parsed = Number(raw)
          if (raw.trim() !== '' && Number.isFinite(parsed)) {
            const clamped = clamp(parsed)
            if (clamped !== value) onChange(clamped)
          }
        }}
        onBlur={() => commitText(text)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commitText(text)
            event.currentTarget.blur()
          }
        }}
      />
      {unit ? <span className="ui-stepper-unit">{unit}</span> : null}
      <button
        type="button"
        className="ui-stepper-btn"
        aria-label="Increase"
        title={`Increase ${ariaLabel}`}
        disabled={max !== undefined && value >= max}
        onClick={() => stepBy(step)}
      >
        +
      </button>
    </div>
  )
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
  className,
  disabled,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  className?: string
  disabled?: boolean
}) {
  return (
    <label className={['ui-switch', className ?? ''].filter(Boolean).join(' ')} data-checked={checked ? 'true' : 'false'}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="ui-switch-track" aria-hidden="true">
        <span className="ui-switch-thumb" />
      </span>
      <span className="ui-switch-label">{label}</span>
    </label>
  )
}

export function StatusPopoverPill<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
}: {
  value: T
  options: readonly { value: T; label: string; tone?: PillTone }[]
  onChange: (next: T) => void
  ariaLabel: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const current = options.find((o) => o.value === value) ?? options[0]

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={wrapRef} className={['ui-popover-wrap', className ?? ''].filter(Boolean).join(' ')}>
      <button
        type="button"
        className="ui-pill-btn"
        data-tone={current?.tone ?? 'neutral'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={(event) => {
          event.stopPropagation()
          setOpen((prev) => !prev)
        }}
      >
        <span className="ui-pill-dot" aria-hidden="true" />
        <span>{current?.label ?? value}</span>
        <span className="ui-pill-caret" aria-hidden="true">▾</span>
      </button>
      {open ? (
        <div className="ui-popover-menu" role="menu" aria-label={ariaLabel}>
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="menuitemradio"
              aria-checked={opt.value === value}
              className={opt.value === value ? 'ui-popover-item active' : 'ui-popover-item'}
              onClick={(event) => {
                event.stopPropagation()
                setOpen(false)
                if (opt.value !== value) onChange(opt.value)
              }}
            >
              <span className="ui-pill-dot" data-tone={opt.tone ?? 'neutral'} aria-hidden="true" />
              <span>{opt.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function StarRating({
  value,
  onChange,
  ariaLabel,
  max = 5,
}: {
  value: number
  onChange: (next: number) => void
  ariaLabel: string
  max?: number
}) {
  return (
    <div className="ui-stars" role="group" aria-label={ariaLabel}>
      {Array.from({ length: max }, (_, idx) => {
        const score = idx + 1
        const lit = score <= value
        return (
          <button
            key={score}
            type="button"
            className={lit ? 'ui-star-btn lit' : 'ui-star-btn'}
            aria-label={`${score} star${score === 1 ? '' : 's'}`}
            aria-pressed={lit}
            onClick={() => onChange(score)}
          >
            ★
          </button>
        )
      })}
    </div>
  )
}
