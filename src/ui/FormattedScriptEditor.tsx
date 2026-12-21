import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import { fountainRegex } from '../import/fountain'
import { storyTagColors, type StoryTag, type StoryTagColor } from '../model'
import type { PaginationOptions } from '../paginate/liner'
import {
  buildFormattedLines,
  type FocusRequest,
  type FormattedLine,
  type PageBreakDecoration,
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

function lineElementGlyph(kind: FormattedLine['kind']): string {
  switch (kind) {
    case 'scene-heading':
      return 'S'
    case 'character':
      return 'C'
    case 'parenthetical':
      return 'P'
    case 'dialogue':
      return 'D'
    case 'transition':
      return 'T'
    case 'note':
      return 'N'
    default:
      return 'A'
  }
}

const ELEMENT_MENU_ITEMS: ReadonlyArray<{ kind: ConvertibleElementKind; label: string }> = [
  { kind: 'scene-heading', label: copy.elementHeading },
  { kind: 'action', label: copy.elementAction },
  { kind: 'character', label: copy.elementCharacter },
  { kind: 'dialogue', label: copy.elementDialogue },
  { kind: 'parenthetical', label: copy.elementParenthetical },
  { kind: 'transition', label: copy.elementTransition },
]

export function FormattedScriptEditor({
  draft,
  paper,
  locked,
  scriptInk,
  cursorPos,
  focusRequest,
  forcedActiveKind,
  changedLines,
  pagination,
  storyTags,
  sceneStoryTags,
  autocomplete,
  activeAcIndex,
  onAcceptAutocomplete,
  onCursorChange,
  onDraftChange,
  onKeyCommand,
  onBlurCommit,
  onConvertLineElement,
  onToggleDualDialogue,
  onInsertNoteAt,
  onToggleSceneStoryTag,
  onCreateStoryTag,
}: {
  draft: string
  paper: 'letter' | 'a4'
  locked: boolean
  scriptInk: ScriptInkMode
  cursorPos: number
  focusRequest: FocusRequest | null
  forcedActiveKind?: ConvertibleElementKind | null
  changedLines?: ReadonlySet<number>
  pagination?: PaginationOptions
  storyTags?: readonly StoryTag[]
  sceneStoryTags?: ReadonlyMap<number, readonly StoryTag[]>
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
  onConvertLineElement?: (charStart: number, kind: ConvertibleElementKind) => void
  onToggleDualDialogue?: (charStart: number) => void
  onInsertNoteAt?: (charStart: number) => void
  onToggleSceneStoryTag?: (sceneIndex: number, tagId: string) => void
  onCreateStoryTag?: (name: string, color: StoryTagColor, attachToSceneIndex?: number) => void
}) {
  const mores = Boolean(pagination?.moresAndContinueds)
  const sceneCont = Boolean(pagination?.sceneContinueds)
  const lines = useMemo(
    () => buildFormattedLines(draft, paper, { moresAndContinueds: mores, sceneContinueds: sceneCont }),
    [draft, paper, mores, sceneCont],
  )
  const activeLineIndex = useMemo(() => findLineIndexForOffset(lines, cursorPos), [cursorPos, lines])
  const [openMenuLineId, setOpenMenuLineId] = useState<number | null>(null)
  const [newTagName, setNewTagName] = useState('')
  const [newTagColor, setNewTagColor] = useState<StoryTagColor>('amber')

  useEffect(() => {
    if (openMenuLineId === null) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('.fe-element-menu') || target?.closest('.fe-gutter-btn') || target?.closest('.fe-scene-tag-dot')) {
        return
      }
      setOpenMenuLineId(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpenMenuLineId(null)
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [openMenuLineId])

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
        const prevTrimmed = i > 0 ? (lines[i - 1]?.text.trim() ?? '') : ''
        const nextIsForcedDialogue =
          i + 1 === activeLineIndex &&
          forcedActiveKind === 'dialogue' &&
          line.kind === 'action' &&
          !prevTrimmed &&
          fountainRegex.character.test(line.text.trim())
        const displayKind: FormattedLine['kind'] = nextIsForcedDialogue
          ? 'character'
          : isActive &&
              forcedActiveKind === 'character' &&
              (line.kind === 'blank' || line.kind === 'action' || line.kind === 'character')
            ? 'character'
            : isActive && forcedActiveKind === 'dialogue' && line.kind === 'blank'
              ? 'dialogue'
              : line.kind === 'blank' && isActive && (prevKind === 'character' || prevKind === 'parenthetical')
                ? 'dialogue'
                : line.kind
        const placeholder =
          lines.length === 1 && line.text.length === 0
            ? 'INT. LOCATION - DAY — start writing your screenplay...'
            : undefined
        const showAc = isActive && autocomplete !== null && autocomplete.items.length > 0
        const sceneTags = line.sceneIndex !== undefined ? sceneStoryTags?.get(line.sceneIndex) : undefined
        const menuOpen = openMenuLineId === lineId

        return (
          <FormattedLineRow
            key={lineId}
            lineId={lineId}
            charStart={line.charStart}
            text={line.text}
            displayKind={displayKind}
            changed={changed}
            locked={locked}
            isActive={isActive}
            pageMarkerBefore={line.pageMarkerBefore}
            pageBreakBefore={line.pageBreakBefore}
            sceneIndex={line.sceneIndex}
            sceneTags={sceneTags}
            allStoryTags={storyTags}
            menuOpen={menuOpen}
            newTagName={menuOpen ? newTagName : ''}
            newTagColor={newTagColor}
            placeholder={placeholder}
            autocomplete={showAc ? autocomplete : null}
            activeAcIndex={showAc ? activeAcIndex : 0}
            onAcceptAutocomplete={onAcceptAutocomplete}
            registerRef={registerRowRef}
            onRowSelect={handleRowSelect}
            onRowChange={handleRowChange}
            onRowKeyDown={handleRowKeyDown}
            onRowMouseDown={handleRowMouseDown}
            onToggleMenu={(id) => setOpenMenuLineId((curr) => (curr === id ? null : id))}
            onCloseMenu={() => setOpenMenuLineId(null)}
            onConvertElement={onConvertLineElement}
            onToggleDualDialogue={onToggleDualDialogue}
            onInsertNote={onInsertNoteAt}
            onToggleSceneTag={onToggleSceneStoryTag}
            onNewTagNameChange={setNewTagName}
            onNewTagColorChange={setNewTagColor}
            onCreateTag={(name, color, attachSceneIndex) => {
              onCreateStoryTag?.(name, color, attachSceneIndex)
              setNewTagName('')
            }}
          />
        )
      })}
    </div>
  )
}

const FormattedLineRow = memo(function FormattedLineRow({
  lineId,
  charStart,
  text,
  displayKind,
  changed,
  locked,
  isActive,
  pageMarkerBefore,
  pageBreakBefore,
  sceneIndex,
  sceneTags,
  allStoryTags,
  menuOpen,
  newTagName,
  newTagColor,
  placeholder,
  autocomplete,
  activeAcIndex,
  onAcceptAutocomplete,
  registerRef,
  onRowSelect,
  onRowChange,
  onRowKeyDown,
  onRowMouseDown,
  onToggleMenu,
  onCloseMenu,
  onConvertElement,
  onToggleDualDialogue,
  onInsertNote,
  onToggleSceneTag,
  onNewTagNameChange,
  onNewTagColorChange,
  onCreateTag,
}: {
  lineId: number
  charStart: number
  text: string
  displayKind: FormattedLine['kind']
  changed: boolean
  locked: boolean
  isActive: boolean
  pageMarkerBefore: number | undefined
  pageBreakBefore: PageBreakDecoration | undefined
  sceneIndex: number | undefined
  sceneTags: readonly StoryTag[] | undefined
  allStoryTags: readonly StoryTag[] | undefined
  menuOpen: boolean
  newTagName: string
  newTagColor: StoryTagColor
  placeholder: string | undefined
  autocomplete: AutocompleteState | null
  activeAcIndex: number
  onAcceptAutocomplete: (item: AutocompleteItem) => void
  registerRef: (lineId: number, el: HTMLTextAreaElement | null) => void
  onRowSelect: (lineId: number, start: number, end: number) => void
  onRowChange: (lineId: number, value: string, cursor: number) => void
  onRowKeyDown: (lineId: number, event: ReactKeyboardEvent<HTMLTextAreaElement>) => void
  onRowMouseDown: (lineId: number, event: ReactMouseEvent<HTMLDivElement>) => void
  onToggleMenu: (lineId: number) => void
  onCloseMenu: () => void
  onConvertElement?: (charStart: number, kind: ConvertibleElementKind) => void
  onToggleDualDialogue?: (charStart: number) => void
  onInsertNote?: (charStart: number) => void
  onToggleSceneTag?: (sceneIndex: number, tagId: string) => void
  onNewTagNameChange: (value: string) => void
  onNewTagColorChange: (color: StoryTagColor) => void
  onCreateTag: (name: string, color: StoryTagColor, attachSceneIndex?: number) => void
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
  const showGutter = !locked && Boolean(onConvertElement)

  return (
    <div className="fe-block" data-active={isActive ? 'true' : undefined}>
      {pageBreakBefore?.moreBefore ? (
        <div className="fe-pagination-cue" data-align="center" aria-hidden="true">
          (MORE)
        </div>
      ) : null}
      {pageBreakBefore?.sceneContinuedBefore ? (
        <div className="fe-pagination-cue" data-align="right" aria-hidden="true">
          (CONTINUED)
        </div>
      ) : null}
      {pageMarkerBefore !== undefined ? (
        <div className="sp-page-marker" role="separator">
          <span>{`Page ${pageMarkerBefore}`}</span>
        </div>
      ) : null}
      {pageBreakBefore?.sceneContinuedAfter ? (
        <div className="fe-pagination-cue" data-align="left" aria-hidden="true">
          CONTINUED:
        </div>
      ) : null}
      {pageBreakBefore?.characterContinuedAfter ? (
        <div className="fe-pagination-cue" data-align="center" aria-hidden="true">
          {pageBreakBefore.characterContinuedAfter}
        </div>
      ) : null}
      <div
        id={sceneIndex !== undefined ? `preview-scene-${sceneIndex}` : undefined}
        className="fe-row"
        data-kind={displayKind}
        data-changed={changed ? 'true' : undefined}
        onMouseDown={(event) => onRowMouseDown(lineId, event)}
      >
        {showGutter ? (
          <button
            type="button"
            className="fe-gutter-btn"
            data-testid={isActive ? 'line-element-menu-btn' : undefined}
            aria-label={`Line element menu (${lineAriaLabel(displayKind)})`}
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            tabIndex={isActive ? 0 : -1}
            onMouseDown={(event) => {
              event.preventDefault()
              event.stopPropagation()
            }}
            onClick={(event) => {
              event.stopPropagation()
              onToggleMenu(lineId)
            }}
          >
            {lineElementGlyph(displayKind)}
          </button>
        ) : null}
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
        {displayKind === 'scene-heading' && sceneTags && sceneTags.length > 0 ? (
          <span className="fe-scene-tags" aria-label="Scene tags">
            {sceneTags.map((tag) => (
              <button
                key={tag.id}
                type="button"
                className="fe-scene-tag-dot"
                data-tag-color={tag.color}
                title={tag.name}
                aria-label={`Scene tag: ${tag.name}`}
                onMouseDown={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                }}
                onClick={(event) => {
                  event.stopPropagation()
                  onToggleMenu(lineId)
                }}
              />
            ))}
          </span>
        ) : null}
        {changed ? (
          <span className="sp-change-bar" aria-label="Revised">
            *
          </span>
        ) : null}
        {menuOpen ? (
          <div
            className="fe-element-menu"
            role="dialog"
            aria-label="Line element menu"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="fe-element-menu-section">
              <span className="fe-element-menu-heading">Element</span>
              <div className="fe-element-menu-grid">
                {ELEMENT_MENU_ITEMS.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    className={displayKind === item.kind ? 'fe-menu-item active' : 'fe-menu-item'}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onConvertElement?.(charStart, item.kind)
                      onCloseMenu()
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="fe-element-menu-section">
              <span className="fe-element-menu-heading">Actions</span>
              <div className="fe-element-menu-actions">
                {displayKind === 'character' && onToggleDualDialogue ? (
                  <button
                    type="button"
                    className="fe-menu-item"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onToggleDualDialogue(charStart)
                      onCloseMenu()
                    }}
                  >
                    {/\^\s*$/.test(text) ? 'Remove dual dialogue' : 'Make dual dialogue (^)'}
                  </button>
                ) : null}
                {onInsertNote ? (
                  <button
                    type="button"
                    className="fe-menu-item"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onInsertNote(charStart)
                      onCloseMenu()
                    }}
                  >
                    Insert inline note
                  </button>
                ) : null}
              </div>
            </div>
            {sceneIndex !== undefined && onToggleSceneTag ? (
              <div className="fe-element-menu-section">
                <span className="fe-element-menu-heading">Scene tags</span>
                {allStoryTags && allStoryTags.length > 0 ? (
                  <div className="fe-tag-toggle-list">
                    {allStoryTags.map((tag) => {
                      const active = Boolean(sceneTags?.some((t) => t.id === tag.id))
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          className={active ? 'fe-tag-chip active' : 'fe-tag-chip'}
                          aria-pressed={active}
                          onClick={() => onToggleSceneTag(sceneIndex, tag.id)}
                        >
                          <span className="fe-tag-swatch" data-tag-color={tag.color} aria-hidden="true" />
                          <span>{tag.name}</span>
                        </button>
                      )
                    })}
                  </div>
                ) : null}
                <form
                  className="fe-tag-create-form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    const trimmed = newTagName.trim()
                    if (!trimmed) return
                    onCreateTag(trimmed, newTagColor, sceneIndex)
                  }}
                >
                  <input
                    type="text"
                    className="ui-inline-input"
                    aria-label="New scene tag name"
                    placeholder="New tag (e.g. A-Plot)"
                    value={newTagName}
                    onChange={(event) => onNewTagNameChange(event.target.value)}
                  />
                  <div className="fe-tag-color-row" role="radiogroup" aria-label="Tag color">
                    {storyTagColors.map((color) => (
                      <button
                        key={color}
                        type="button"
                        role="radio"
                        aria-checked={newTagColor === color}
                        aria-label={color}
                        className={newTagColor === color ? 'fe-tag-color-pick active' : 'fe-tag-color-pick'}
                        data-tag-color={color}
                        onClick={() => onNewTagColorChange(color)}
                      />
                    ))}
                  </div>
                  <button type="submit" className="fe-menu-item">
                    Add tag
                  </button>
                </form>
              </div>
            ) : null}
          </div>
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
