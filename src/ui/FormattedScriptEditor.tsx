import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import {
  buildFormattedLines,
  type FocusRequest,
  type FormattedLine,
} from '../script/formatted-lines'
import type { AutocompleteItem, AutocompleteState, ConvertibleElementKind } from '../script/smart-typing'
import { copy } from './copy'
import type { ScriptInkMode } from './editor-prefs'

const SUPPORTS_FIELD_SIZING =
  typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content')

interface LineIdState {
  ids: number[]
  nextId: number
}

function makeInitialIds(count: number): LineIdState {
  const ids = new Array<number>(count)
  for (let i = 0; i < count; i += 1) ids[i] = i + 1
  return { ids, nextId: count + 1 }
}

function reconcileLineIds(prev: LineIdState, nextCount: number, pivotIndex: number): LineIdState {
  const prevCount = prev.ids.length
  if (prevCount === nextCount) return prev
  let nextId = prev.nextId
  if (nextCount === 0) return { ids: [], nextId }
  if (prevCount === 0) {
    const fresh = new Array<number>(nextCount)
    for (let i = 0; i < nextCount; i += 1) {
      fresh[i] = nextId
      nextId += 1
    }
    return { ids: fresh, nextId }
  }
  const delta = nextCount - prevCount
  const nextIds = prev.ids.slice()
  if (delta > 0) {
    const insertAt = Math.max(0, Math.min(prevCount, pivotIndex - delta + 1))
    const added = new Array<number>(delta)
    for (let i = 0; i < delta; i += 1) {
      added[i] = nextId
      nextId += 1
    }
    nextIds.splice(insertAt, 0, ...added)
  } else {
    const removeCount = -delta
    const removeAt = Math.max(0, Math.min(prevCount - removeCount, pivotIndex + 1))
    nextIds.splice(removeAt, removeCount)
  }
  return { ids: nextIds, nextId }
}

function findLineIndexForOffset(lines: readonly FormattedLine[], offset: number): number {
  const len = lines.length
  if (len === 0) return 0
  let lo = 0
  let hi = len - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const line = lines[mid]!
    if (offset < line.charStart) {
      hi = mid - 1
    } else if (offset > line.charEnd) {
      lo = mid + 1
    } else {
      return mid
    }
  }
  return Math.max(0, Math.min(len - 1, lo))
}

let measureCtx: CanvasRenderingContext2D | null | undefined

function estimateColsPerLine(el: HTMLTextAreaElement, style: CSSStyleDeclaration): number {
  const fontSize = Number.parseFloat(style.fontSize) || 14
  let chWidth = fontSize * 0.6
  if (measureCtx === undefined) {
    try {
      const canvas = document.createElement('canvas')
      measureCtx = canvas.getContext('2d')
    } catch {
      measureCtx = null
    }
  }
  if (measureCtx) {
    measureCtx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const measured = measureCtx.measureText('MMMMMMMMMM').width / 10
    if (measured > 0) chWidth = measured
  }
  const padLeft = Number.parseFloat(style.paddingLeft) || 0
  const padRight = Number.parseFloat(style.paddingRight) || 0
  const innerWidth = Math.max(chWidth, el.clientWidth - padLeft - padRight)
  return Math.max(1, Math.floor(innerWidth / chWidth))
}

function computeVisualLineStarts(text: string, cols: number): number[] {
  const starts: number[] = [0]
  if (text.length <= cols) return starts
  let lineStart = 0
  const len = text.length
  while (lineStart + cols < len) {
    let breakAt = -1
    const limit = lineStart + cols
    for (let i = limit; i > lineStart; i -= 1) {
      if (text.charCodeAt(i) === 32) {
        breakAt = i + 1
        break
      }
    }
    lineStart = breakAt > lineStart ? breakAt : limit
    starts.push(lineStart)
  }
  return starts
}

function isOnFirstVisualLine(el: HTMLTextAreaElement, text: string, pos: number): boolean {
  const style = window.getComputedStyle(el)
  const lineHeight = Number.parseFloat(style.lineHeight) || (Number.parseFloat(style.fontSize) || 14) * 1.45
  if (el.scrollHeight <= lineHeight * 1.55) return true
  const cols = estimateColsPerLine(el, style)
  if (cols <= 1) return pos === 0
  const wraps = computeVisualLineStarts(text, cols)
  return wraps.length <= 1 || pos < wraps[1]!
}

function isOnLastVisualLine(el: HTMLTextAreaElement, text: string, pos: number): boolean {
  const style = window.getComputedStyle(el)
  const lineHeight = Number.parseFloat(style.lineHeight) || (Number.parseFloat(style.fontSize) || 14) * 1.45
  if (el.scrollHeight <= lineHeight * 1.55) return true
  const cols = estimateColsPerLine(el, style)
  if (cols <= 1) return pos >= text.length
  const wraps = computeVisualLineStarts(text, cols)
  return wraps.length <= 1 || pos >= wraps[wraps.length - 1]!
}

function ensureElementVisible(el: HTMLElement, center: boolean) {
  if (center) {
    el.scrollIntoView({ block: 'center' })
    return
  }
  const container = el.closest('.formatted-editor-wrap')
  if (!container) {
    el.scrollIntoView({ block: 'nearest' })
    return
  }
  const elRect = el.getBoundingClientRect()
  const boxRect = container.getBoundingClientRect()
  const margin = Math.max(el.offsetHeight * 2, 24)
  if (elRect.top < boxRect.top + margin || elRect.bottom > boxRect.bottom - margin) {
    el.scrollIntoView({ block: 'nearest' })
  }
}

function lineAriaLabel(kind: FormattedLine['kind']): string {
  switch (kind) {
    case 'scene-heading':
      return 'Scene heading'
    case 'character':
      return 'Character cue'
    case 'parenthetical':
      return 'Parenthetical'
    case 'dialogue':
      return 'Dialogue'
    case 'transition':
      return 'Transition'
    case 'centered':
      return 'Centered line'
    case 'synopsis':
      return 'Synopsis'
    case 'section':
      return 'Section heading'
    case 'note':
      return 'Inline note'
    case 'page-break':
      return 'Page break'
    case 'blank':
      return 'Blank line'
    default:
      return 'Action line'
  }
}

export function FormattedScriptEditor({
  draft,
  paper,
  locked,
  scriptInk,
  cursorPos,
  focusRequest,
  forcedActiveKind,
  changedLines,
  autocomplete,
  activeAcIndex,
  onAcceptAutocomplete,
  onCursorChange,
  onDraftChange,
  onKeyCommand,
  onBlurCommit,
}: {
  draft: string
  paper: 'letter' | 'a4'
  locked: boolean
  scriptInk: ScriptInkMode
  cursorPos: number
  focusRequest: FocusRequest | null
  forcedActiveKind?: ConvertibleElementKind | null
  changedLines?: ReadonlySet<number>
  autocomplete: AutocompleteState | null
  activeAcIndex: number
  onAcceptAutocomplete: (item: AutocompleteItem) => void
  onCursorChange: (start: number, end: number) => void
  onDraftChange: (
    nextDraft: string,
    nextCursor: number,
    isTyping: boolean,
    editedKind?: FormattedLine['kind'],
  ) => void
  onKeyCommand: (
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
    globalStart: number,
    globalEnd: number,
  ) => boolean
  onBlurCommit: () => void
}) {
  const lines = useMemo(() => buildFormattedLines(draft, paper), [draft, paper])
  const activeLineIndex = useMemo(() => findLineIndexForOffset(lines, cursorPos), [cursorPos, lines])

  const [idState, setIdState] = useState<LineIdState>(() => makeInitialIds(lines.length))
  let effectiveIdState = idState
  if (idState.ids.length !== lines.length) {
    effectiveIdState = reconcileLineIds(idState, lines.length, activeLineIndex)
    setIdState(effectiveIdState)
  }
  const lineIds = effectiveIdState.ids

  const sheetRef = useRef<HTMLDivElement>(null)
  const inputRefs = useRef<Map<number, HTMLTextAreaElement>>(new Map())
  const linesRef = useRef(lines)
  const lineIdsRef = useRef(lineIds)
  const idToIndexRef = useRef<Map<number, number>>(new Map())
  const draftRef = useRef(draft)
  const lockedRef = useRef(locked)
  const activeLineIndexRef = useRef(activeLineIndex)
  const forcedActiveKindRef = useRef(forcedActiveKind ?? null)
  const onCursorChangeRef = useRef(onCursorChange)
  const onDraftChangeRef = useRef(onDraftChange)
  const onKeyCommandRef = useRef(onKeyCommand)
  const lastAppliedSeqRef = useRef(focusRequest?.seq ?? 0)
  const applyingFocusRef = useRef(false)
  const lastCursorRef = useRef<{ start: number; end: number }>({ start: -1, end: -1 })
  const preferredColRef = useRef<number | null>(null)
  const pendingCaretRef = useRef<{ lineId: number; pos: number } | null>(null)

  useLayoutEffect(() => {
    linesRef.current = lines
    lineIdsRef.current = lineIds
    draftRef.current = draft
    lockedRef.current = locked
    activeLineIndexRef.current = activeLineIndex
    forcedActiveKindRef.current = forcedActiveKind ?? null
    onCursorChangeRef.current = onCursorChange
    onDraftChangeRef.current = onDraftChange
    onKeyCommandRef.current = onKeyCommand
    const map = new Map<number, number>()
    for (let i = 0; i < lineIds.length; i += 1) {
      map.set(lineIds[i]!, i)
    }
    idToIndexRef.current = map
    const pendingCaret = pendingCaretRef.current
    if (pendingCaret) {
      pendingCaretRef.current = null
      const el = inputRefs.current.get(pendingCaret.lineId)
      if (el && document.activeElement === el) {
        const safePos = Math.max(0, Math.min(el.value.length, pendingCaret.pos))
        applyingFocusRef.current = true
        try {
          el.setSelectionRange(safePos, safePos)
        } finally {
          applyingFocusRef.current = false
        }
      }
    }
  }, [activeLineIndex, draft, forcedActiveKind, lineIds, lines, locked, onCursorChange, onDraftChange, onKeyCommand])

  const emitCursorChange = useCallback((start: number, end: number) => {
    if (lastCursorRef.current.start === start && lastCursorRef.current.end === end) return
    lastCursorRef.current = { start, end }
    onCursorChangeRef.current(start, end)
  }, [])

  const focusLineAt = useCallback(
    (lineIndex: number, column: number, center = false) => {
      const currentLines = linesRef.current
      const currentIds = lineIdsRef.current
      const target = currentLines[lineIndex]
      const targetId = currentIds[lineIndex]
      if (!target || targetId === undefined) return
      const el = inputRefs.current.get(targetId)
      if (!el) return
      const safeCol = Math.max(0, Math.min(target.text.length, column))
      applyingFocusRef.current = true
      try {
        if (document.activeElement !== el) el.focus({ preventScroll: true })
        el.setSelectionRange(safeCol, safeCol)
        ensureElementVisible(el, center)
      } finally {
        applyingFocusRef.current = false
      }
      emitCursorChange(target.charStart + safeCol, target.charStart + safeCol)
    },
    [emitCursorChange],
  )

  useLayoutEffect(() => {
    if (!focusRequest || focusRequest.seq === lastAppliedSeqRef.current) return
    const targetIdx = findLineIndexForOffset(lines, focusRequest.start)
    const target = lines[targetIdx]
    const targetId = lineIds[targetIdx]
    if (!target || targetId === undefined) return
    const el = inputRefs.current.get(targetId)
    if (!el) return
    lastAppliedSeqRef.current = focusRequest.seq
    const localStart = Math.max(0, Math.min(target.text.length, focusRequest.start - target.charStart))
    const localEnd = Math.max(localStart, Math.min(target.text.length, focusRequest.end - target.charStart))
    preferredColRef.current = null
    applyingFocusRef.current = true
    try {
      if (document.activeElement !== el) el.focus({ preventScroll: true })
      el.setSelectionRange(localStart, localEnd)
      ensureElementVisible(el, focusRequest.scroll)
    } finally {
      applyingFocusRef.current = false
    }
    lastCursorRef.current = { start: target.charStart + localStart, end: target.charStart + localEnd }
  }, [focusRequest, lineIds, lines])

  const registerRowRef = useCallback((lineId: number, el: HTMLTextAreaElement | null) => {
    if (el) inputRefs.current.set(lineId, el)
    else inputRefs.current.delete(lineId)
  }, [])

  const handleRowSelect = useCallback(
    (lineId: number, localStart: number, localEnd: number) => {
      if (applyingFocusRef.current) return
      const idx = idToIndexRef.current.get(lineId)
      if (idx === undefined) return
      const line = linesRef.current[idx]
      if (!line) return
      emitCursorChange(line.charStart + localStart, line.charStart + localEnd)
    },
    [emitCursorChange],
  )

  const handleRowChange = useCallback((lineId: number, nextValue: string, localCursor: number) => {
    const idx = idToIndexRef.current.get(lineId)
    if (idx === undefined) return
    const line = linesRef.current[idx]
    if (!line) return
    preferredColRef.current = null
    const multilinePaste = nextValue.includes('\n')
    const isCharLine =
      line.kind === 'character' ||
      (idx === activeLineIndexRef.current && forcedActiveKindRef.current === 'character')
    let finalValue = nextValue
    let finalCursor = localCursor
    if (isCharLine && !multilinePaste && !nextValue.trimStart().startsWith('@')) {
      const before = nextValue.slice(0, localCursor).toUpperCase()
      const after = nextValue.slice(localCursor).toUpperCase()
      finalValue = before + after
      finalCursor = before.length
      if (finalValue !== nextValue) {
        pendingCaretRef.current = { lineId, pos: finalCursor }
      }
    }
    const currentDraft = draftRef.current
    const nextDraft = `${currentDraft.slice(0, line.charStart)}${finalValue}${currentDraft.slice(line.charEnd)}`
    const nextCursor = line.charStart + finalCursor
    lastCursorRef.current = { start: nextCursor, end: nextCursor }
    onDraftChangeRef.current(
      nextDraft,
      nextCursor,
      !multilinePaste,
      isCharLine ? 'character' : line.kind,
    )
  }, [])

  const handleRowMouseDown = useCallback(
    (lineId: number, event: ReactMouseEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) return
      const idx = idToIndexRef.current.get(lineId)
      if (idx === undefined) return
      const line = linesRef.current[idx]
      const el = inputRefs.current.get(lineId)
      if (!line || !el) return
      event.preventDefault()
      const rect = el.getBoundingClientRect()
      const col = event.clientX < rect.left ? 0 : line.text.length
      preferredColRef.current = null
      focusLineAt(idx, col, false)
    },
    [focusLineAt],
  )

  const handleRowKeyDown = useCallback(
    (lineId: number, event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
      const idx = idToIndexRef.current.get(lineId)
      if (idx === undefined) return
      const currentLines = linesRef.current
      const line = currentLines[idx]
      if (!line) return

      const el = event.currentTarget
      const localStart = el.selectionStart
      const localEnd = el.selectionEnd
      const globalStart = line.charStart + localStart
      const globalEnd = line.charStart + localEnd

      if (onKeyCommandRef.current(event, globalStart, globalEnd)) {
        preferredColRef.current = null
        return
      }

      if (event.key === 'ArrowUp' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
        if (idx > 0 && isOnFirstVisualLine(el, line.text, localStart)) {
          event.preventDefault()
          const targetCol = preferredColRef.current ?? localStart
          preferredColRef.current = targetCol
          const prev = currentLines[idx - 1]!
          focusLineAt(idx - 1, Math.min(targetCol, prev.text.length), false)
          return
        }
        return
      }

      if (event.key === 'ArrowDown' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
        if (idx < currentLines.length - 1 && isOnLastVisualLine(el, line.text, localEnd)) {
          event.preventDefault()
          const targetCol = preferredColRef.current ?? localStart
          preferredColRef.current = targetCol
          const next = currentLines[idx + 1]!
          focusLineAt(idx + 1, Math.min(targetCol, next.text.length), false)
          return
        }
        return
      }

      preferredColRef.current = null

      if (lockedRef.current) return
      const currentDraft = draftRef.current

      if (event.key === 'Backspace' && localStart === 0 && localEnd === 0 && idx > 0 && line.charStart > 0) {
        event.preventDefault()
        const joinAt = line.charStart - 1
        const nextDraft = `${currentDraft.slice(0, joinAt)}${currentDraft.slice(line.charStart)}`
        onDraftChangeRef.current(nextDraft, joinAt, false)
        return
      }

      if (
        event.key === 'Delete' &&
        localStart === line.text.length &&
        localEnd === line.text.length &&
        line.charEnd < currentDraft.length
      ) {
        event.preventDefault()
        const nextDraft = `${currentDraft.slice(0, line.charEnd)}${currentDraft.slice(line.charEnd + 1)}`
        onDraftChangeRef.current(nextDraft, line.charEnd, false)
        return
      }

      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault()
        const nextDraft = `${currentDraft.slice(0, globalStart)}\n${currentDraft.slice(globalEnd)}`
        onDraftChangeRef.current(nextDraft, globalStart + 1, false)
      }
    },
    [focusLineAt],
  )

  return (
    <div
      ref={sheetRef}
      className="formatted-page-sheet"
      data-ink={scriptInk}
      aria-label={copy.fountainScript}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          const lastIdx = linesRef.current.length - 1
          const last = linesRef.current[lastIdx]
          if (last) {
            preferredColRef.current = null
            focusLineAt(lastIdx, last.text.length, false)
          }
        }
      }}
      onBlur={(event) => {
        if (!sheetRef.current?.contains(event.relatedTarget as Node | null)) {
          onBlurCommit()
        }
      }}
    >
      {lines.map((line, i) => {
        const lineId = lineIds[i]!
        const changed = Boolean(changedLines?.has(line.sourceLine))
        const isActive = i === activeLineIndex
        const prevKind = i > 0 ? lines[i - 1]?.kind : undefined
        const displayKind: FormattedLine['kind'] =
          isActive &&
          forcedActiveKind === 'character' &&
          (line.kind === 'blank' || line.kind === 'action' || line.kind === 'character')
            ? 'character'
            : line.kind === 'blank' && isActive && (prevKind === 'character' || prevKind === 'parenthetical')
              ? 'dialogue'
              : line.kind
        const placeholder =
          lines.length === 1 && line.text.length === 0
            ? 'INT. LOCATION - DAY — start writing your screenplay...'
            : undefined
        const showAc = isActive && autocomplete !== null && autocomplete.items.length > 0

        return (
          <FormattedLineRow
            key={lineId}
            lineId={lineId}
            text={line.text}
            displayKind={displayKind}
            changed={changed}
            locked={locked}
            isActive={isActive}
            pageMarkerBefore={line.pageMarkerBefore}
            sceneIndex={line.sceneIndex}
            placeholder={placeholder}
            autocomplete={showAc ? autocomplete : null}
            activeAcIndex={showAc ? activeAcIndex : 0}
            onAcceptAutocomplete={onAcceptAutocomplete}
            registerRef={registerRowRef}
            onRowSelect={handleRowSelect}
            onRowChange={handleRowChange}
            onRowKeyDown={handleRowKeyDown}
            onRowMouseDown={handleRowMouseDown}
          />
        )
      })}
    </div>
  )
}

const FormattedLineRow = memo(function FormattedLineRow({
  lineId,
  text,
  displayKind,
  changed,
  locked,
  isActive,
  pageMarkerBefore,
  sceneIndex,
  placeholder,
  autocomplete,
  activeAcIndex,
  onAcceptAutocomplete,
  registerRef,
  onRowSelect,
  onRowChange,
  onRowKeyDown,
  onRowMouseDown,
}: {
  lineId: number
  text: string
  displayKind: FormattedLine['kind']
  changed: boolean
  locked: boolean
  isActive: boolean
  pageMarkerBefore: number | undefined
  sceneIndex: number | undefined
  placeholder: string | undefined
  autocomplete: AutocompleteState | null
  activeAcIndex: number
  onAcceptAutocomplete: (item: AutocompleteItem) => void
  registerRef: (lineId: number, el: HTMLTextAreaElement | null) => void
  onRowSelect: (lineId: number, start: number, end: number) => void
  onRowChange: (lineId: number, value: string, cursor: number) => void
  onRowKeyDown: (lineId: number, event: ReactKeyboardEvent<HTMLTextAreaElement>) => void
  onRowMouseDown: (lineId: number, event: ReactMouseEvent<HTMLDivElement>) => void
}) {
  const localRef = useRef<HTMLTextAreaElement | null>(null)
  const wasMultilineRef = useRef(false)

  useLayoutEffect(() => {
    if (SUPPORTS_FIELD_SIZING) return
    const el = localRef.current
    if (!el) return
    const mayWrap = text.length > 24 || text.includes('\n')
    if (!mayWrap && !wasMultilineRef.current) return
    el.style.height = 'auto'
    const nextH = el.scrollHeight
    el.style.height = `${nextH}px`
    wasMultilineRef.current = mayWrap
  }, [text, displayKind])

  const acAlign =
    displayKind === 'character' || displayKind === 'dialogue' || displayKind === 'parenthetical'
      ? 'center'
      : 'left'

  return (
    <div className="fe-block" data-active={isActive ? 'true' : undefined}>
      {pageMarkerBefore !== undefined ? (
        <div className="sp-page-marker" role="separator">
          <span>{`Page ${pageMarkerBefore}`}</span>
        </div>
      ) : null}
      <div
        id={sceneIndex !== undefined ? `preview-scene-${sceneIndex}` : undefined}
        className="fe-row"
        data-kind={displayKind}
        data-changed={changed ? 'true' : undefined}
        onMouseDown={(event) => onRowMouseDown(lineId, event)}
      >
        <textarea
          ref={(el) => {
            localRef.current = el
            registerRef(lineId, el)
          }}
          rows={1}
          className="fe-input"
          aria-label={lineAriaLabel(displayKind)}
          readOnly={locked}
          placeholder={placeholder}
          value={text}
          onFocus={(event) =>
            onRowSelect(lineId, event.currentTarget.selectionStart, event.currentTarget.selectionEnd)
          }
          onSelect={(event) => {
            if (document.activeElement === event.currentTarget) {
              onRowSelect(lineId, event.currentTarget.selectionStart, event.currentTarget.selectionEnd)
            }
          }}
          onChange={(event) => onRowChange(lineId, event.target.value, event.target.selectionStart)}
          onKeyDown={(event) => onRowKeyDown(lineId, event)}
        />
        {changed ? (
          <span className="sp-change-bar" aria-label="Revised">
            *
          </span>
        ) : null}
      </div>
      {autocomplete && autocomplete.items.length > 0 ? (
        <ul
          className="autocomplete-list fe-autocomplete"
          data-align={acAlign}
          role="listbox"
          aria-label={copy.autocompleteLabel}
        >
          {autocomplete.items.map((item, idx) => (
            <li
              key={`${item.label}-${idx}`}
              role="option"
              aria-selected={idx === activeAcIndex}
              className={idx === activeAcIndex ? 'autocomplete-item active' : 'autocomplete-item'}
              onMouseDown={(event) => {
                event.preventDefault()
                onAcceptAutocomplete(item)
              }}
            >
              <strong>{item.label}</strong>
              <span className="help">{item.detail}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
})
