import { useEffect, useState } from 'react'
import { resolveHelpTip } from './tooltips'

interface ActiveTip {
  text: string
  left: number
  top: number
  placement: 'above' | 'below'
}

const interactiveSelector = 'button, a, summary, input, select, textarea, [data-tip]'

/**
 * Global hover & focus help tooltip layer.
 * Active only when `enabled` is true; Escape dismisses immediately (WCAG 1.4.13).
 */
export function HelpTooltipLayer({ enabled }: { enabled: boolean }) {
  const [tip, setTip] = useState<ActiveTip | null>(null)

  useEffect(() => {
    if (!enabled) return

    let activeEl: HTMLElement | null = null

    const showFor = (raw: EventTarget | null) => {
      if (!(raw instanceof Element)) {
        activeEl = null
        setTip(null)
        return
      }
      const candidate = raw.closest<HTMLElement>(interactiveSelector)
      if (!candidate) {
        activeEl = null
        setTip(null)
        return
      }
      const text = resolveHelpTip(candidate)
      if (!text) {
        activeEl = null
        setTip(null)
        return
      }
      activeEl = candidate
      setTip(positionTooltip(candidate, text))
    }

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      showFor(event.target)
    }

    const onPointerOut = (event: PointerEvent) => {
      if (!activeEl) return
      const next = event.relatedTarget
      if (next instanceof Node && activeEl.contains(next)) return
      activeEl = null
      setTip(null)
    }

    const onFocusIn = (event: FocusEvent) => {
      showFor(event.target)
    }

    const onFocusOut = () => {
      activeEl = null
      setTip(null)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && activeEl) {
        activeEl = null
        setTip(null)
      }
    }

    const onScrollOrClick = () => {
      if (!activeEl) return
      activeEl = null
      setTip(null)
    }

    document.addEventListener('pointerover', onPointerOver, true)
    document.addEventListener('pointerout', onPointerOut, true)
    document.addEventListener('focusin', onFocusIn, true)
    document.addEventListener('focusout', onFocusOut, true)
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('pointerdown', onScrollOrClick, true)
    window.addEventListener('scroll', onScrollOrClick, true)

    return () => {
      document.removeEventListener('pointerover', onPointerOver, true)
      document.removeEventListener('pointerout', onPointerOut, true)
      document.removeEventListener('focusin', onFocusIn, true)
      document.removeEventListener('focusout', onFocusOut, true)
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('pointerdown', onScrollOrClick, true)
      window.removeEventListener('scroll', onScrollOrClick, true)
    }
  }, [enabled])

  if (!enabled || !tip) return null

  return (
    <div
      className="help-tooltip"
      role="tooltip"
      data-placement={tip.placement}
      style={{ left: tip.left, top: tip.top }}
    >
      {tip.text}
    </div>
  )
}

function positionTooltip(target: HTMLElement, text: string): ActiveTip {
  const rect = target.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const estimatedWidth = Math.min(280, Math.max(140, vw - 24))
  const margin = 12
  const gap = 8

  const centerX = rect.left + rect.width / 2
  const left = Math.max(margin, Math.min(vw - estimatedWidth - margin, centerX - estimatedWidth / 2))

  const preferBelow = rect.bottom + 84 < vh || rect.top < 72
  if (preferBelow) {
    return { text, left, top: Math.min(vh - margin, rect.bottom + gap), placement: 'below' }
  }
  return { text, left, top: Math.max(margin, rect.top - gap), placement: 'above' }
}
