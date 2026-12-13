import {
  useLayoutEffect,
  useMemo,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  buildFormattedLines,
  type FocusRequest,
  type FormattedLine,
} from '../script/formatted-lines'
import type { AutocompleteItem, AutocompleteState } from '../script/smart-typing'
import { copy } from './copy'
import type { ScriptInkMode } from './editor-prefs'

export function FormattedScriptEditor({
  draft,
  paper,
  locked,
  scriptInk,
  cursorPos,
  focusRequest,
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
  changedLines?: ReadonlySet<number>
  autocomplete: AutocompleteState | null
  activeAcIndex: number
  onAcceptAutocomplete: (item: AutocompleteItem) => void
  onCursorChange: (start: number, end: number) => void
  onDraftChange: (nextDraft: string, nextCursor: number, isTyping: boolean) => void
  onKeyCommand: (
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
    globalStart: number,
    globalEnd: number,
  ) => boolean
  onBlurCommit: () => void
}) {
  const lines = useMemo(() => buildFormattedLines(draft, paper), [draft, paper])
  const sheetRef = useRef<HTMLDivElement>(null)
  const inputRefs = useRef<Map<number, HTMLTextAreaElement>>(new Map())
  const lastAppliedSeqRef = useRef(focusRequest?.seq ?? 0)
  const applyingFocusRef = useRef(false)

  const activeLineIndex = useMemo(() => {
    for (const line of lines) {
      if (cursorPos >= line.charStart && cursorPos <= line.charEnd) return line.index
    }
    return Math.max(0, lines.length - 1)
  }, [cursorPos, lines])

  useLayoutEffect(() => {
    if (!focusRequest || focusRequest.seq === lastAppliedSeqRef.current) return
    const target =
      lines.find((line) => focusRequest.start >= line.charStart && focusRequest.start <= line.charEnd) ??
      lines[lines.length - 1]
    if (!target) return
    const el = inputRefs.current.get(target.index)
    if (!el) return
    lastAppliedSeqRef.current = focusRequest.seq
    const localStart = Math.max(0, Math.min(target.text.length, focusRequest.start - target.charStart))
    const localEnd = Math.max(localStart, Math.min(target.text.length, focusRequest.end - target.charStart))
    applyingFocusRef.current = true
    try {
      if (document.activeElement !== el) el.focus({ preventScroll: !focusRequest.scroll })
      el.setSelectionRange(localStart, localEnd)
      if (focusRequest.scroll) {
        el.scrollIntoView({ block: 'center' })
      }
    } finally {
      applyingFocusRef.current = false
    }
  }, [focusRequest, lines])

  function focusLineAt(lineIndex: number, column: number) {
    const target = lines[lineIndex]
    if (!target) return
    const el = inputRefs.current.get(target.index)
    if (!el) return
    const safeCol = Math.max(0, Math.min(target.text.length, column))
    applyingFocusRef.current = true
    try {
      el.focus({ preventScroll: true })
      el.setSelectionRange(safeCol, safeCol)
    } finally {
      applyingFocusRef.current = false
    }
    onCursorChange(target.charStart + safeCol, target.charStart + safeCol)
  }

  return (
    <div
      ref={sheetRef}
      className="formatted-page-sheet"
      data-ink={scriptInk}
      aria-label={copy.fountainScript}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          const last = lines[lines.length - 1]
          if (last) focusLineAt(last.index, last.text.length)
        }
      }}
      onBlur={(event) => {
        if (!sheetRef.current?.contains(event.relatedTarget as Node | null)) {
          onBlurCommit()
        }
      }}
    >
      {lines.map((line) => {
        const changed = Boolean(changedLines?.has(line.sourceLine))
        const isActive = line.index === activeLineIndex
        const prevKind = line.index > 0 ? lines[line.index - 1]?.kind : undefined
        const displayKind =
          line.kind === 'blank' && isActive && (prevKind === 'character' || prevKind === 'parenthetical')
            ? 'dialogue'
            : line.kind
        return (
          <div key={line.index} className="fe-block">
            {line.pageMarkerBefore !== undefined ? (
              <div className="sp-page-marker" role="separator">
                <span>{`Page ${line.pageMarkerBefore}`}</span>
              </div>
            ) : null}
            <div
              id={line.sceneIndex !== undefined ? `preview-scene-${line.sceneIndex}` : undefined}
              className="fe-row"
              data-kind={displayKind}
              data-changed={changed ? 'true' : undefined}
            >
              <AutoSizeLine
                line={line}
                displayKind={displayKind}
                locked={locked}
                placeholder={
                  lines.length === 1 && line.text.length === 0
                    ? 'INT. LOCATION - DAY — start writing your screenplay...'
                    : undefined
                }
                registerRef={(el) => {
                  if (el) inputRefs.current.set(line.index, el)
                  else inputRefs.current.delete(line.index)
                }}
                onSelect={(localStart, localEnd) => {
                  if (applyingFocusRef.current) return
                  onCursorChange(line.charStart + localStart, line.charStart + localEnd)
                }}
                onChange={(nextValue, localCursor) => {
                  const nextDraft = `${draft.slice(0, line.charStart)}${nextValue}${draft.slice(line.charEnd)}`
                  const multilinePaste = nextValue.includes('\n')
                  onDraftChange(nextDraft, line.charStart + localCursor, !multilinePaste)
                }}
                onKeyDown={(event) => {
                  const el = event.currentTarget
                  const localStart = el.selectionStart
                  const localEnd = el.selectionEnd
                  const globalStart = line.charStart + localStart
                  const globalEnd = line.charStart + localEnd

                  if (onKeyCommand(event, globalStart, globalEnd)) return

                  if (event.key === 'ArrowUp' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
                    const beforeCursor = line.text.slice(0, localStart)
                    if (!beforeCursor.includes('\n') && localStart <= 62 && line.index > 0) {
                      event.preventDefault()
                      const prev = lines[line.index - 1]!
                      focusLineAt(prev.index, Math.min(localStart, prev.text.length))
                      return
                    }
                  }

                  if (event.key === 'ArrowDown' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
                    const afterCursor = line.text.slice(localEnd)
                    if (!afterCursor.includes('\n') && afterCursor.length <= 62 && line.index < lines.length - 1) {
                      event.preventDefault()
                      const next = lines[line.index + 1]!
                      focusLineAt(next.index, Math.min(localStart, next.text.length))
                      return
                    }
                  }

                  if (locked) return

                  if (event.key === 'Backspace' && localStart === 0 && localEnd === 0 && line.index > 0 && line.charStart > 0) {
                    event.preventDefault()
                    const joinAt = line.charStart - 1
                    const nextDraft = `${draft.slice(0, joinAt)}${draft.slice(line.charStart)}`
                    onDraftChange(nextDraft, joinAt, false)
                    return
                  }

                  if (
                    event.key === 'Delete' &&
                    localStart === line.text.length &&
                    localEnd === line.text.length &&
                    line.charEnd < draft.length
                  ) {
                    event.preventDefault()
                    const nextDraft = `${draft.slice(0, line.charEnd)}${draft.slice(line.charEnd + 1)}`
                    onDraftChange(nextDraft, line.charEnd, false)
                    return
                  }

                  if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey) {
                    event.preventDefault()
                    const nextDraft = `${draft.slice(0, globalStart)}\n${draft.slice(globalEnd)}`
                    onDraftChange(nextDraft, globalStart + 1, false)
                  }
                }}
              />
              {changed ? (
                <span className="sp-change-bar" aria-label="Revised">
                  *
                </span>
              ) : null}
            </div>
            {isActive && autocomplete && autocomplete.items.length > 0 ? (
              <ul className="autocomplete-list fe-autocomplete" role="listbox" aria-label={copy.autocompleteLabel}>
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
      })}
    </div>
  )
}

function AutoSizeLine({
  line,
  displayKind,
  locked,
  placeholder,
  registerRef,
  onSelect,
  onChange,
  onKeyDown,
}: {
  line: FormattedLine
  displayKind: FormattedLine['kind']
  locked: boolean
  placeholder?: string
  registerRef: (el: HTMLTextAreaElement | null) => void
  onSelect: (start: number, end: number) => void
  onChange: (value: string, cursor: number) => void
  onKeyDown: (event: ReactKeyboardEvent<HTMLTextAreaElement>) => void
}) {
  const localRef = useRef<HTMLTextAreaElement | null>(null)

  useLayoutEffect(() => {
    const el = localRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [line.text, displayKind])

  return (
    <textarea
      ref={(el) => {
        localRef.current = el
        registerRef(el)
      }}
      rows={1}
      className="fe-input"
      aria-label={`Line ${line.sourceLine} (${line.kind})`}
      readOnly={locked}
      placeholder={placeholder}
      value={line.text}
      onFocus={(event) => onSelect(event.currentTarget.selectionStart, event.currentTarget.selectionEnd)}
      onSelect={(event) => {
        if (document.activeElement === event.currentTarget) {
          onSelect(event.currentTarget.selectionStart, event.currentTarget.selectionEnd)
        }
      }}
      onClick={(event) => onSelect(event.currentTarget.selectionStart, event.currentTarget.selectionEnd)}
      onKeyUp={(event) => {
        if (
          event.key === 'Enter' ||
          event.key === 'Tab' ||
          event.key === 'Backspace' ||
          event.key === 'Delete'
        ) {
          return
        }
        if (document.activeElement === event.currentTarget) {
          onSelect(event.currentTarget.selectionStart, event.currentTarget.selectionEnd)
        }
      }}
      onChange={(event) => onChange(event.target.value, event.target.selectionStart)}
      onKeyDown={onKeyDown}
    />
  )
}
