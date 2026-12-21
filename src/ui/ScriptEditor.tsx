import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { parseFountain } from '../import/fountain'
import {
  activeEpisode,
  activeEpisodeScenes,
  episodeLabel,
  isEpisodicProject,
  isModuleVisible,
  newId,
  projectEpisodes,
  revisionColors,
  type Command,
  type Project,
  type RevisionColor,
  type Snapshot,
  type StoryTag,
  type StoryTagColor,
} from '../model'
import { reviseScript } from '../model/tag'
import {
  charOffsetForLine,
  diffScriptByScene,
  diffScriptLines,
  mergeScenesFromDrafts,
} from '../script/diff'
import {
  hasChangedLineInRange,
  nextRevisionStep,
  resolveProjectRevision,
  revisionColorLabel,
  type ActiveRevisionInfo,
} from '../script/revisions'
import {
  createStarterScript,
  findTextMatches,
  insertHelperSnippet,
  renameCharacterInFountain,
  replaceAllMatches,
  type HelperSnippetKind,
} from '../script/helpers'
import {
  computeScriptStats,
  extractInlineNotes,
  extractSceneOutline,
  formatEighths,
  insertInlineNote,
  reorderScenesInFountain,
  updateSceneSynopsisInFountain,
  type SceneOutlineItem,
} from '../script/outline'
import { buildPreviewBlocks, parseEmphasis, type DialogueBlock, type PreviewBlock } from '../script/preview'
import {
  applyAutocomplete,
  buildAutocompleteContext,
  classifyCursorLine,
  convertLineElement,
  getAutocompleteSuggestions,
  handleSmartEnter,
  handleSmartTab,
  wrapSelectionEmphasis,
  type AutocompleteItem,
  type ConvertibleElementKind,
} from '../script/smart-typing'
import { readTitlePage, writeTitlePage, type TitlePageFields } from '../script/title-page'
import type { FocusRequest } from '../script/formatted-lines'
import { SegmentedControl, StepperInput, ToggleSwitch } from './controls'
import { copy, fill } from './copy'
import { contributeContextMenu, copyTextToClipboard } from './context-menu'
import type { ScriptInkMode } from './editor-prefs'
import { FormattedScriptEditor } from './FormattedScriptEditor'
import { navItemLabel } from './modules'

type EditorTab = 'write' | 'cards' | 'title-page' | 'snapshots'
type LayoutMode = 'formatted' | 'split' | 'page' | 'preview' | 'focus'
type InspectorTab = 'format' | 'notes' | 'draft'

const elementButtons: ReadonlyArray<{ kind: ConvertibleElementKind; label: string; shortcut: string }> = [
  { kind: 'scene-heading', label: copy.elementHeading, shortcut: 'Alt+1' },
  { kind: 'action', label: copy.elementAction, shortcut: 'Alt+2' },
  { kind: 'character', label: copy.elementCharacter, shortcut: 'Alt+3' },
  { kind: 'dialogue', label: copy.elementDialogue, shortcut: 'Alt+4' },
  { kind: 'parenthetical', label: copy.elementParenthetical, shortcut: 'Alt+5' },
  { kind: 'transition', label: copy.elementTransition, shortcut: 'Alt+6' },
]

const layoutOptions: ReadonlyArray<{ mode: LayoutMode; label: string; detail: string }> = [
  { mode: 'formatted', label: copy.layoutFormatted, detail: 'Styled screenplay page' },
  { mode: 'split', label: copy.layoutSplit, detail: 'Fountain + live preview' },
  { mode: 'page', label: copy.layoutFountain, detail: 'Plain Fountain text' },
  { mode: 'preview', label: copy.layoutPreview, detail: 'Read-only preview' },
  { mode: 'focus', label: copy.layoutFocus, detail: 'Distraction-free fullscreen' },
]

function layoutLabel(mode: LayoutMode): string {
  return layoutOptions.find((item) => item.mode === mode)?.label ?? copy.layoutFormatted
}

export function ScriptEditor({
  project,
  scriptInk,
  titleHeading,
  onCommand,
  settingsMenu,
}: {
  project: Project
  scriptInk: ScriptInkMode
  titleHeading?: ReactNode
  onCommand: (command: Command) => void
  settingsMenu?: ReactNode
}) {
  const [tab, setTab] = useState<EditorTab>('write')
  const [layout, setLayout] = useState<LayoutMode>('formatted')
  const [showScenes, setShowScenes] = useState(false)
  const [showInspector, setShowInspector] = useState(false)
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('format')
  const [pendingJumpOffset, setPendingJumpOffset] = useState<number | null>(null)
  const script = project.script
  const activeRevision = useMemo(() => {
    if (!script?.revisionColor && !script?.revisionBaseSnapshotId) {
      return { baselineSnapshot: null, comparison: null } as ActiveRevisionInfo
    }
    return resolveProjectRevision(project)
  }, [project, script?.revisionBaseSnapshotId, script?.revisionColor])

  const episodic = isEpisodicProject(project)
  const episodes = projectEpisodes(project)
  const currentEpisode = activeEpisode(project)

  function startWriting() {
    const starterTitle = currentEpisode
      ? `${project.title} — ${episodeLabel(currentEpisode)}`
      : project.title
    const starter = createStarterScript(starterTitle, project.settings.paper)
    onCommand({
      type: 'batch',
      commands: [
        { type: 'set-script', script: starter.script, scenes: starter.scenes },
        { type: 'renumber-cast' },
      ],
    })
  }

  const episodeBar =
    episodic && episodes.length > 0 ? (
      <div className="episode-switcher-bar" role="region" aria-label={copy.episodeSwitcherLabel}>
        {episodes.length > 1 && episodes.length <= 5 ? (
          <SegmentedControl
            size="sm"
            value={currentEpisode?.id ?? episodes[0]!.id}
            ariaLabel={`${copy.episodeSwitcherLabel} pills`}
            options={episodes.map((episode) => ({
              value: episode.id,
              label: episodeLabel(episode),
            }))}
            onChange={(nextId) => {
              if (nextId && nextId !== currentEpisode?.id) {
                onCommand({ type: 'set-active-episode', episodeId: nextId })
              }
            }}
          />
        ) : null}
        <label className="episode-switcher-control">
          <span className="ui-inline-label-muted">{copy.episodeSwitcherLabel}</span>
          <select
            className="ui-select-pill"
            aria-label={copy.episodeSwitcherLabel}
            value={currentEpisode?.id ?? ''}
            onChange={(event) => {
              const nextId = event.target.value
              if (nextId && nextId !== currentEpisode?.id) {
                onCommand({ type: 'set-active-episode', episodeId: nextId })
              }
            }}
          >
            {episodes.map((episode) => (
              <option key={episode.id} value={episode.id}>
                {episodeLabel(episode)}
              </option>
            ))}
          </select>
        </label>
        <a className="button-link episode-manage-link" href="#/episodes">
          {copy.episodesHeading} ({episodes.length})
        </a>
      </div>
    ) : null

  if (!script) {
    const quickModules = (['ideas', 'mood-boards', 'storyboards', 'shot-lists', 'floor-plans'] as const).filter(
      (id) => isModuleVisible(project, id),
    )
    return (
      <section className="script-workspace script-start-hub">
        {episodeBar}
        <div className="ui-card script-start-card">
          <div className="ui-card-head">
            <h2>{copy.editorHeading}</h2>
            <span className="phase-pill" data-phase="write">
              {copy.scriptEditorTab}
            </span>
          </div>
          <p className="help">{copy.startWritingLead}</p>
          <div className="script-start-actions">
            <button type="button" className="primary" onClick={startWriting}>
              {copy.startWriting}
            </button>
          </div>
        </div>
        {quickModules.length > 0 ? (
          <div className="ui-card script-quick-jump">
            <p className="script-quick-label">{copy.scriptOrStartPlanning}</p>
            <div className="script-quick-links">
              {quickModules.map((id) => (
                <a key={id} className="button-link" href={`#/${id}`}>
                  {navItemLabel(id)}
                </a>
              ))}
            </div>
          </div>
        ) : null}
      </section>
    )
  }

  return (
    <section
      className="script-workspace"
      aria-label={copy.editorHeading}
      onContextMenu={(event) => {
        contributeContextMenu(event, {
          contextLabel: copy.editorHeading,
          contextDetail: layoutLabel(layout),
          phase: 'write',
          groups: [
            {
              id: 'script-workspace-view',
              label: 'Script Workspace',
              items: [
                {
                  id: 'script-tabs-sub',
                  label: 'Switch tab',
                  icon: 'nav',
                  submenu: [
                    {
                      id: 'script-tab-write',
                      label: copy.scriptEditorTab,
                      checked: tab === 'write',
                      onSelect: () => setTab('write'),
                    },
                    {
                      id: 'script-tab-cards',
                      label: copy.beatCardsTab,
                      checked: tab === 'cards',
                      onSelect: () => setTab('cards'),
                    },
                    {
                      id: 'script-tab-title',
                      label: copy.titlePageTab,
                      checked: tab === 'title-page',
                      onSelect: () => setTab('title-page'),
                    },
                    {
                      id: 'script-tab-snapshots',
                      label: copy.snapshotsTab,
                      checked: tab === 'snapshots',
                      onSelect: () => setTab('snapshots'),
                    },
                  ],
                },
                {
                  id: 'script-layout-sub',
                  label: 'Editor layout',
                  icon: 'split',
                  submenu: layoutOptions.map((option) => ({
                    id: `script-layout-${option.mode}`,
                    label: option.label,
                    checked: layout === option.mode,
                    onSelect: () => {
                      setTab('write')
                      setLayout(option.mode)
                    },
                  })),
                },
                {
                  id: 'script-toggle-scenes',
                  label: copy.sceneNavigatorToggle,
                  icon: 'film',
                  checked: showScenes,
                  disabled: layout === 'focus',
                  onSelect: () => {
                    setTab('write')
                    setShowScenes((open) => !open)
                  },
                },
                {
                  id: 'script-toggle-inspector',
                  label: copy.detailsDrawerToggle,
                  icon: 'info',
                  checked: showInspector,
                  disabled: layout === 'focus',
                  onSelect: () => {
                    setTab('write')
                    setShowInspector((open) => !open)
                  },
                },
              ],
            },
          ],
        })
      }}
    >
      <div className="editor-tabs-bar">
        {titleHeading}
        {episodeBar}
        <div className="editor-tabs" role="tablist" aria-label={copy.editorHeading}>
          <button
            type="button"
            role="tab"
            id="tab-write"
            aria-selected={tab === 'write'}
            aria-controls="panel-write"
            onClick={() => setTab('write')}
          >
            {copy.scriptEditorTab}
          </button>
          <button
            type="button"
            role="tab"
            id="tab-cards"
            aria-selected={tab === 'cards'}
            aria-controls="panel-cards"
            onClick={() => setTab('cards')}
          >
            {copy.beatCardsTab}
          </button>
          <button
            type="button"
            role="tab"
            id="tab-title-page"
            aria-selected={tab === 'title-page'}
            aria-controls="panel-title-page"
            onClick={() => setTab('title-page')}
          >
            {copy.titlePageTab}
          </button>
          <button
            type="button"
            role="tab"
            id="tab-snapshots"
            aria-selected={tab === 'snapshots'}
            aria-controls="panel-snapshots"
            onClick={() => setTab('snapshots')}
          >
            {`${copy.snapshotsTab} (${project.snapshots.filter((item) => !item.auto).length})`}
          </button>
        </div>
        <div className="editor-tabs-actions">
          {activeRevision.color || activeRevision.baselineSnapshot ? (
            <button
              type="button"
              className="revision-pill revision-header-pill"
              data-rev-color={activeRevision.color ?? 'white'}
              data-testid="editor-revision-pill"
              onClick={() => setTab('snapshots')}
            >
              {formatRevisionBadgeText(activeRevision)}
            </button>
          ) : null}
          {settingsMenu}
        </div>
      </div>
      {script.locked ? <p className="scene-note">{copy.scriptLocked}</p> : null}
      {tab === 'write' ? (
        <WritePane
          key={project.id}
          project={project}
          fountain={script.fountain}
          locked={script.locked}
          scriptInk={scriptInk}
          layout={layout}
          onLayout={setLayout}
          showScenes={showScenes}
          onShowScenes={setShowScenes}
          showInspector={showInspector}
          onShowInspector={setShowInspector}
          inspectorTab={inspectorTab}
          onInspectorTab={setInspectorTab}
          pendingJumpOffset={pendingJumpOffset}
          onJumpHandled={() => setPendingJumpOffset(null)}
          onCommand={onCommand}
        />
      ) : null}
      {tab === 'cards' ? (
        <BeatCardsPane
          project={project}
          fountain={script.fountain}
          locked={script.locked}
          onOpenScene={(charStart) => {
            setPendingJumpOffset(charStart)
            setTab('write')
          }}
          onCommand={onCommand}
        />
      ) : null}
      {tab === 'title-page' ? (
        <TitlePagePane
          project={project}
          fountain={script.fountain}
          locked={script.locked}
          onCommand={onCommand}
        />
      ) : null}
      {tab === 'snapshots' ? (
        <SnapshotsPane
          project={project}
          fountain={script.fountain}
          locked={script.locked}
          scriptInk={scriptInk}
          onJumpToLine={(lineNumber) => {
            setPendingJumpOffset(charOffsetForLine(script.fountain, lineNumber))
            setTab('write')
          }}
          onCommand={onCommand}
        />
      ) : null}
    </section>
  )
}

function WritePane({
  project,
  fountain,
  locked,
  scriptInk,
  layout,
  onLayout: setLayout,
  showScenes,
  onShowScenes: setShowScenes,
  showInspector,
  onShowInspector: setShowInspector,
  inspectorTab,
  onInspectorTab: setInspectorTab,
  pendingJumpOffset,
  onJumpHandled,
  onCommand,
}: {
  project: Project
  fountain: string
  locked: boolean
  scriptInk: ScriptInkMode
  layout: LayoutMode
  onLayout: (next: LayoutMode | ((prev: LayoutMode) => LayoutMode)) => void
  showScenes: boolean
  onShowScenes: (next: boolean | ((prev: boolean) => boolean)) => void
  showInspector: boolean
  onShowInspector: (next: boolean | ((prev: boolean) => boolean)) => void
  inspectorTab: InspectorTab
  onInspectorTab: (next: InspectorTab) => void
  pendingJumpOffset: number | null
  onJumpHandled: () => void
  onCommand: (command: Command) => void
}) {
  const [draft, setDraft] = useState(fountain)
  const [settledDraft, setSettledDraft] = useState(fountain)
  const [lastProp, setLastProp] = useState(fountain)
  const [committedRing, setCommittedRing] = useState<string[]>([fountain])
  if (fountain !== lastProp) {
    setLastProp(fountain)
    if (!committedRing.includes(fountain)) {
      setCommittedRing([fountain])
      setDraft(fountain)
      setSettledDraft(fountain)
    }
  }

  interface HistoryEntry {
    text: string
    start: number
    end: number
  }

  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const findInputRef = useRef<HTMLInputElement>(null)
  const timerRef = useRef<number | null>(null)
  const settleTimerRef = useRef<number | null>(null)
  const scrollLockRef = useRef<'editor' | 'preview' | null>(null)
  const scrollRafRef = useRef<number | null>(null)
  const latestDraftRef = useRef(draft)
  const latestProjectRef = useRef(project)
  const lastTypingStampRef = useRef(0)
  const caseMemoryRef = useRef<Map<string, string>>(new Map())

  useEffect(() => {
    latestDraftRef.current = draft
  }, [draft])

  useEffect(() => {
    latestProjectRef.current = project
  }, [project])

  const [undoStack, setUndoStack] = useState<HistoryEntry[]>([])
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([])
  const [cursorPos, setCursorPos] = useState(0)
  const cursorPosRef = useRef(0)
  const cursorEndRef = useRef(0)
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null)
  const focusSeqRef = useRef(0)
  const quickNoteId = useId()
  const findScriptId = useId()
  const replaceScriptId = useId()
  const charFromId = useId()
  const charToId = useId()
  const [findQuery, setFindQuery] = useState('')
  const [replaceText, setReplaceText] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [matchIndex, setMatchIndex] = useState(0)
  const [charFrom, setCharFrom] = useState('')
  const [charTo, setCharTo] = useState('')
  const [renameBody, setRenameBody] = useState(false)
  const [quickNote, setQuickNote] = useState('')
  const [notice, setNotice] = useState('')
  const [acDismissedAt, setAcDismissedAt] = useState<number | null>(null)
  const [acIndex, setAcIndex] = useState(0)
  const [dragSceneIdx, setDragSceneIdx] = useState<number | null>(null)
  const [navTagFilter, setNavTagFilter] = useState<string>('')
  const [stickyLineKind, setStickyLineKind] = useState<{
    lineIndex: number
    kind: ConvertibleElementKind
  } | null>(null)

  const setCursorRange = useCallback((start: number, end: number) => {
    cursorPosRef.current = start
    cursorEndRef.current = end
    setCursorPos(start)
  }, [])

  const commitText = useCallback(
    (nextText: string) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current)
        settleTimerRef.current = null
      }
      setSettledDraft(nextText)
      const current = latestProjectRef.current
      if (!current.script || current.script.locked) return
      if (nextText === current.script.fountain) return
      setCommittedRing((ring) => (ring.includes(nextText) ? ring : [...ring.slice(-9), nextText]))
      const revised = reviseScript(current, nextText)
      const previousFountain = current.script.fountain
      const todayKey = new Date().toISOString().slice(0, 10)
      const epId = activeEpisode(current)?.id
      const hasDailyAuto = current.snapshots.some(
        (snap) => snap.auto && snap.createdAt?.startsWith(todayKey) && (snap.episodeId ?? '') === (epId ?? ''),
      )
      if (!hasDailyAuto && previousFountain.trim().length > 0 && current.scenes.length > 0) {
        const autoSnap: Snapshot = {
          id: newId(),
          fountain: previousFountain,
          sceneIds: activeEpisodeScenes(current).map((scene) => scene.id),
          ...(epId ? { episodeId: epId } : {}),
          label: `Auto · ${todayKey}`,
          createdAt: new Date().toISOString(),
          auto: true,
        }
        const existingAuto = current.snapshots.filter((snap) => snap.auto)
        const pruneIds =
          existingAuto.length >= 14 ? existingAuto.slice(0, existingAuto.length - 13).map((snap) => snap.id) : []
        onCommand({
          type: 'batch',
          commands: [
            ...pruneIds.map((snapshotId) => ({ type: 'remove-snapshot' as const, snapshotId })),
            { type: 'add-snapshot', snapshot: autoSnap },
            { type: 'set-script', script: revised.script, scenes: revised.scenes },
          ],
        })
        return
      }
      onCommand({ type: 'set-script', script: revised.script, scenes: revised.scenes })
    },
    [onCommand],
  )

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current)
        settleTimerRef.current = null
      }
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current)
        scrollRafRef.current = null
      }
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
        commitText(latestDraftRef.current)
      }
    }
  }, [commitText])

  const scheduleCommit = useCallback(
    (nextText: string) => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        commitText(nextText)
      }, 550)
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current)
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null
        setSettledDraft(nextText)
      }, 180)
    },
    [commitText],
  )

  const lastAppliedRawSeqRef = useRef(0)

  const focusEditorAt = useCallback(
    (start: number, end = start, scrollToOffset = false) => {
      setCursorRange(start, end)
      focusSeqRef.current += 1
      setFocusRequest({ start, end, seq: focusSeqRef.current, scroll: scrollToOffset })
    },
    [setCursorRange],
  )

  useLayoutEffect(() => {
    if (!focusRequest || focusRequest.seq === lastAppliedRawSeqRef.current) return
    const el = textareaRef.current
    if (!el) return
    lastAppliedRawSeqRef.current = focusRequest.seq
    const savedScroll = el.scrollTop
    if (document.activeElement !== el) el.focus({ preventScroll: !focusRequest.scroll })
    el.setSelectionRange(focusRequest.start, focusRequest.end)
    if (focusRequest.scroll) {
      const total = Math.max(1, el.value.length)
      const ratio = focusRequest.start / total
      el.scrollTop = Math.max(0, ratio * el.scrollHeight - el.clientHeight * 0.25)
    } else {
      el.scrollTop = savedScroll
    }
  }, [focusRequest, layout])

  useEffect(() => {
    if (pendingJumpOffset === null) return
    const offset = pendingJumpOffset
    const id = window.requestAnimationFrame(() => {
      focusEditorAt(offset, offset, true)
    })
    onJumpHandled()
    return () => window.cancelAnimationFrame(id)
  }, [focusEditorAt, onJumpHandled, pendingJumpOffset])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        setShowInspector(true)
        setInspectorTab('notes')
        window.requestAnimationFrame(() => {
          findInputRef.current?.focus()
          findInputRef.current?.select()
        })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setInspectorTab, setShowInspector])

  function currentEntry(): HistoryEntry {
    const el = textareaRef.current
    const start = el ? el.selectionStart : cursorPosRef.current
    const end = el ? el.selectionEnd : cursorEndRef.current
    return { text: latestDraftRef.current, start, end }
  }

  function pushUndoCheckpoint(entry: HistoryEntry) {
    setUndoStack((prev) => {
      const last = prev[prev.length - 1]
      if (last && last.text === entry.text) return prev
      return prev.length >= 100 ? [...prev.slice(1), entry] : [...prev, entry]
    })
    setRedoStack([])
  }

  function updateDraft(nextText: string, immediate = false) {
    setDraft(nextText)
    latestDraftRef.current = nextText
    if (immediate) {
      setSettledDraft(nextText)
      commitText(nextText)
    } else {
      scheduleCommit(nextText)
    }
  }

  function rememberLineCase(text: string, pos: number) {
    const info = classifyCursorLine(text, pos)
    const trimmed = info.lineText.trim()
    if (trimmed && /\p{Ll}/u.test(trimmed)) {
      const key = trimmed.toUpperCase()
      caseMemoryRef.current.set(key, trimmed)
      if (caseMemoryRef.current.size > 100) {
        const firstKey = caseMemoryRef.current.keys().next().value
        if (firstKey !== undefined) caseMemoryRef.current.delete(firstKey)
      }
    }
  }

  function recalledLineCase(text: string, pos: number): string | undefined {
    const info = classifyCursorLine(text, pos)
    const cleaned = info.lineText
      .trim()
      .replace(/^\.(?!\.)/, '')
      .replace(/^@\s*/, '')
      .replace(/^>\s*/, '')
      .replace(/\s*<$/, '')
      .trim()
    return caseMemoryRef.current.get(cleaned.toUpperCase())
  }

  function applyEditResult(result: { text: string; cursor: number }, immediate = true) {
    if (result.text !== latestDraftRef.current) {
      pushUndoCheckpoint(currentEntry())
      lastTypingStampRef.current = 0
    }
    setAcDismissedAt(null)
    setAcIndex(0)
    updateDraft(result.text, immediate)
    focusEditorAt(result.cursor, result.cursor, false)
  }

  function editorUndo() {
    if (locked || undoStack.length === 0) return
    const previous = undoStack[undoStack.length - 1]!
    const current = currentEntry()
    setUndoStack((stack) => stack.slice(0, -1))
    setRedoStack((stack) => [...stack, current])
    lastTypingStampRef.current = 0
    setAcDismissedAt(null)
    setStickyLineKind(null)
    updateDraft(previous.text, false)
    focusEditorAt(previous.start, previous.end, false)
  }

  function editorRedo() {
    if (locked || redoStack.length === 0) return
    const next = redoStack[redoStack.length - 1]!
    const current = currentEntry()
    setRedoStack((stack) => stack.slice(0, -1))
    setUndoStack((stack) => [...stack, current])
    lastTypingStampRef.current = 0
    setAcDismissedAt(null)
    setStickyLineKind(null)
    updateDraft(next.text, false)
    focusEditorAt(next.start, next.end, false)
  }

  function insertSnippet(kind: HelperSnippetKind) {
    if (locked) return
    const el = textareaRef.current
    const start = el ? el.selectionStart : cursorPosRef.current || draft.length
    const end = el ? el.selectionEnd : cursorEndRef.current || start
    setStickyLineKind(null)
    applyEditResult(insertHelperSnippet(draft, start, end, kind), true)
  }

  function convertCurrent(kind: ConvertibleElementKind) {
    if (locked) return
    const el = textareaRef.current
    const pos = el ? el.selectionStart : cursorPosRef.current
    if (kind === 'character' || kind === 'scene-heading' || kind === 'transition') {
      rememberLineCase(draft, pos)
    }
    const recalled = kind === 'action' ? recalledLineCase(draft, pos) : undefined
    const result = convertLineElement(draft, pos, kind, recalled)
    const nextInfo = classifyCursorLine(result.text, result.cursor)
    if (kind === 'character') {
      setStickyLineKind({ lineIndex: nextInfo.lineIndex, kind: 'character' })
    } else {
      setStickyLineKind(null)
    }
    applyEditResult(result, false)
  }

  function convertLineAt(charStart: number, kind: ConvertibleElementKind) {
    if (locked) return
    const current = latestDraftRef.current
    if (kind === 'character' || kind === 'scene-heading' || kind === 'transition') {
      rememberLineCase(current, charStart)
    }
    const recalled = kind === 'action' ? recalledLineCase(current, charStart) : undefined
    const result = convertLineElement(current, charStart, kind, recalled)
    const nextInfo = classifyCursorLine(result.text, result.cursor)
    if (kind === 'character') {
      setStickyLineKind({ lineIndex: nextInfo.lineIndex, kind: 'character' })
    } else {
      setStickyLineKind(null)
    }
    applyEditResult(result, false)
  }

  function toggleDualDialogueAt(charStart: number) {
    if (locked) return
    const current = latestDraftRef.current
    const lineStart = current.lastIndexOf('\n', Math.max(0, charStart - 1)) + 1
    const rawEnd = current.indexOf('\n', charStart)
    const lineEnd = rawEnd < 0 ? current.length : rawEnd
    const lineText = current.slice(lineStart, lineEnd)
    const nextLine = /\s*\^\s*$/.test(lineText)
      ? lineText.replace(/\s*\^\s*$/, '')
      : `${lineText.trimEnd()} ^`
    const nextText = `${current.slice(0, lineStart)}${nextLine}${current.slice(lineEnd)}`
    applyEditResult({ text: nextText, cursor: lineStart + nextLine.length }, false)
  }

  function insertNoteAtOffset(charStart: number) {
    if (locked) return
    const current = latestDraftRef.current
    const rawEnd = current.indexOf('\n', charStart)
    const lineEnd = rawEnd < 0 ? current.length : rawEnd
    applyEditResult(insertInlineNote(current, lineEnd, lineEnd, ''), true)
  }

  function toggleSceneStoryTag(sceneIndex: number, tagId: string) {
    const scenes = activeEpisodeScenes(project)
    const scene = scenes[sceneIndex]
    if (!scene) return
    const existing = scene.storyTagIds ?? []
    const next = existing.includes(tagId) ? existing.filter((id) => id !== tagId) : [...existing, tagId]
    onCommand({ type: 'update-scene', sceneId: scene.id, patch: { storyTagIds: next } })
  }

  function createStoryTag(name: string, color: StoryTagColor, attachSceneIndex?: number) {
    const trimmed = name.trim()
    if (!trimmed) return
    const tag: StoryTag = { id: newId(), name: trimmed, color }
    const scenes = activeEpisodeScenes(project)
    const scene = attachSceneIndex !== undefined ? scenes[attachSceneIndex] : undefined
    if (scene) {
      const nextIds = [...(scene.storyTagIds ?? []), tag.id]
      onCommand({
        type: 'batch',
        commands: [
          { type: 'upsert-story-tag', tag },
          { type: 'update-scene', sceneId: scene.id, patch: { storyTagIds: nextIds } },
        ],
      })
    } else {
      onCommand({ type: 'upsert-story-tag', tag })
    }
  }

  const storyTags = useMemo(() => project.storyTags ?? [], [project.storyTags])
  const sceneStoryTags = useMemo(() => {
    const map = new Map<number, StoryTag[]>()
    if (storyTags.length === 0) return map
    const byId = new Map(storyTags.map((tag) => [tag.id, tag]))
    const scenes = activeEpisodeScenes(project)
    scenes.forEach((scene, index) => {
      if (!scene.storyTagIds || scene.storyTagIds.length === 0) return
      const resolved = scene.storyTagIds
        .map((id) => byId.get(id))
        .filter((item): item is StoryTag => item !== undefined)
      if (resolved.length > 0) map.set(index, resolved)
    })
    return map
  }, [project, storyTags])

  function applyEmphasis(kind: 'bold' | 'italic' | 'underline') {
    if (locked) return
    const el = textareaRef.current
    const start = el ? el.selectionStart : cursorPosRef.current
    const end = el ? el.selectionEnd : cursorEndRef.current
    applyEditResult(wrapSelectionEmphasis(draft, start, end, kind), false)
  }

  function addNoteAtCursor(noteText = '') {
    if (locked) return
    const el = textareaRef.current
    const start = el ? el.selectionStart : cursorPosRef.current || draft.length
    const end = el ? el.selectionEnd : cursorEndRef.current || start
    applyEditResult(insertInlineNote(draft, start, end, noteText), true)
    setQuickNote('')
  }

  function reorderScenes(fromIndex: number, toIndex: number) {
    if (locked || fromIndex === toIndex) return
    const reordered = reorderScenesInFountain(draft, fromIndex, toIndex)
    if (reordered !== draft) {
      pushUndoCheckpoint(currentEntry())
      updateDraft(reordered, true)
    }
  }

  const showFormattedEditor = layout === 'formatted' || layout === 'focus'
  const showSourceEditor = layout === 'split' || layout === 'page'
  const showPreview = layout === 'split' || layout === 'preview'
  const showSidebar = showScenes && layout !== 'focus'
  const showRightInspector = showInspector && layout !== 'focus'

  const paper = project.settings.paper
  const deferredDraft = useDeferredValue(draft)
  const parsedSettled = useMemo(() => parseFountain(settledDraft), [settledDraft])

  const matches = useMemo(
    () => (findQuery.length > 0 ? findTextMatches(draft, findQuery, matchCase) : []),
    [draft, findQuery, matchCase],
  )
  const previewBlocks = useMemo(
    () => (showPreview ? buildPreviewBlocks(deferredDraft, { paper, includePageMarkers: true }) : []),
    [deferredDraft, paper, showPreview],
  )
  const outline = useMemo(
    () => (showSidebar ? extractSceneOutline(settledDraft, paper, parsedSettled) : []),
    [paper, parsedSettled, settledDraft, showSidebar],
  )
  const notes = useMemo(() => extractInlineNotes(settledDraft, parsedSettled), [parsedSettled, settledDraft])
  const stats = useMemo(
    () => computeScriptStats(settledDraft, paper, parsedSettled),
    [paper, parsedSettled, settledDraft],
  )
  const cursorInfo = useMemo(() => classifyCursorLine(draft, cursorPos), [draft, cursorPos])
  const hasRevisionTracking = Boolean(project.script?.revisionColor || project.script?.revisionBaseSnapshotId)
  const liveRevision = useMemo(
    () =>
      hasRevisionTracking
        ? resolveProjectRevision(project, settledDraft)
        : ({ baselineSnapshot: null, comparison: null } as ActiveRevisionInfo),
    [hasRevisionTracking, project, settledDraft],
  )
  const changedLines = liveRevision.comparison?.changedLines

  const autocompleteContext = useMemo(
    () => buildAutocompleteContext(settledDraft, project, parsedSettled),
    [parsedSettled, project, settledDraft],
  )

  const autocomplete = useMemo(() => {
    if (locked || acDismissedAt === cursorPos) return null
    return getAutocompleteSuggestions(draft, cursorPos, project, autocompleteContext)
  }, [acDismissedAt, autocompleteContext, cursorPos, draft, locked, project])

  const activeAcIndex = autocomplete ? Math.min(acIndex, autocomplete.items.length - 1) : 0
  const activeStickyKind =
    stickyLineKind && stickyLineKind.lineIndex === cursorInfo.lineIndex ? stickyLineKind.kind : null

  const activeElementKind: ConvertibleElementKind =
    activeStickyKind ??
    (cursorInfo.kind === 'blank'
      ? cursorInfo.inDialogue
        ? 'dialogue'
        : 'action'
      : elementButtons.some((item) => item.kind === cursorInfo.kind)
        ? (cursorInfo.kind as ConvertibleElementKind)
        : 'action')

  function acceptAutocomplete(item: AutocompleteItem) {
    if (locked) return
    applyEditResult(applyAutocomplete(draft, item), false)
  }

  function handleEditorKeyCommand(
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
    start: number,
    end: number,
  ): boolean {
    if (autocomplete && autocomplete.items.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setAcIndex((current) => (current + 1) % autocomplete.items.length)
        return true
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setAcIndex((current) => (current - 1 + autocomplete.items.length) % autocomplete.items.length)
        return true
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        setAcDismissedAt(cursorPos)
        return true
      }
      if (event.key === 'Tab' || event.key === 'Enter') {
        const chosen = autocomplete.items[activeAcIndex]
        if (chosen) {
          event.preventDefault()
          acceptAutocomplete(chosen)
          return true
        }
      }
    }

    if (event.key === 'Escape' && layout === 'focus') {
      event.preventDefault()
      setLayout('formatted')
      return true
    }

    if (locked) return false

    if (event.ctrlKey || event.metaKey) {
      const lower = event.key.toLowerCase()
      if (lower === 'z' && !event.shiftKey) {
        if (undoStack.length > 0) {
          event.preventDefault()
          editorUndo()
          return true
        }
        return false
      }
      if (lower === 'y' || (lower === 'z' && event.shiftKey)) {
        if (redoStack.length > 0) {
          event.preventDefault()
          editorRedo()
          return true
        }
        return false
      }
      if (lower === 'b') {
        event.preventDefault()
        applyEditResult(wrapSelectionEmphasis(draft, start, end, 'bold'), false)
        return true
      }
      if (lower === 'i') {
        event.preventDefault()
        applyEditResult(wrapSelectionEmphasis(draft, start, end, 'italic'), false)
        return true
      }
      if (lower === 'u') {
        event.preventDefault()
        applyEditResult(wrapSelectionEmphasis(draft, start, end, 'underline'), false)
        return true
      }
    }

    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const idx = Number.parseInt(event.key, 10) - 1
      const targetBtn = idx >= 0 && idx < elementButtons.length ? elementButtons[idx] : undefined
      if (targetBtn) {
        event.preventDefault()
        if (
          targetBtn.kind === 'character' ||
          targetBtn.kind === 'scene-heading' ||
          targetBtn.kind === 'transition'
        ) {
          rememberLineCase(draft, start)
        }
        const recalled = targetBtn.kind === 'action' ? recalledLineCase(draft, start) : undefined
        const result = convertLineElement(draft, start, targetBtn.kind, recalled)
        const nextInfo = classifyCursorLine(result.text, result.cursor)
        setStickyLineKind(
          targetBtn.kind === 'character' ? { lineIndex: nextInfo.lineIndex, kind: 'character' } : null,
        )
        applyEditResult(result, false)
        return true
      }
    }

    if (event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      if (activeStickyKind === 'character' && cursorInfo.kind === 'blank') {
        setStickyLineKind(null)
        return true
      }
      rememberLineCase(draft, start)
      const recalled = recalledLineCase(draft, start)
      const result = handleSmartTab(draft, start, end, event.shiftKey, recalled)
      const nextInfo = classifyCursorLine(result.text, result.cursor)
      setStickyLineKind(
        nextInfo.kind === 'character' ? { lineIndex: nextInfo.lineIndex, kind: 'character' } : null,
      )
      applyEditResult(result, false)
      return true
    }

    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      const currentDraft = latestDraftRef.current
      const currentInfo = classifyCursorLine(currentDraft, start)
      const isStickyChar =
        stickyLineKind !== null &&
        stickyLineKind.lineIndex === currentInfo.lineIndex &&
        stickyLineKind.kind === 'character'

      if (isStickyChar && currentInfo.lineText.trim().length === 0 && start === end) {
        event.preventDefault()
        const nextText = `${currentDraft.slice(0, start)}\n${currentDraft.slice(end)}`
        setStickyLineKind({ lineIndex: currentInfo.lineIndex + 1, kind: 'character' })
        applyEditResult({ text: nextText, cursor: start + 1 }, false)
        return true
      }

      if (
        (currentInfo.kind === 'character' || isStickyChar) &&
        start === end &&
        currentInfo.lineText.trim().length > 0 &&
        start >= currentInfo.lineStart + currentInfo.lineText.trimEnd().length
      ) {
        event.preventDefault()
        const trimmedLine = currentInfo.lineText.trim()
        const prevLineEnd = currentInfo.lineStart - 1
        const prevLineStart = prevLineEnd <= 0 ? 0 : currentDraft.lastIndexOf('\n', prevLineEnd - 1) + 1
        const prevTrimmed = prevLineEnd >= 0 ? currentDraft.slice(prevLineStart, prevLineEnd).trim() : ''
        const needsBlankBefore = prevTrimmed.length > 0
        const normalizedCue = trimmedLine.startsWith('@') ? trimmedLine : trimmedLine.toUpperCase()
        const prefix = needsBlankBefore ? '\n' : ''
        const nextText = `${currentDraft.slice(0, currentInfo.lineStart)}${prefix}${normalizedCue}\n${currentDraft.slice(currentInfo.lineEnd)}`
        const nextCursor = currentInfo.lineStart + prefix.length + normalizedCue.length + 1
        const nextLineIdx = currentInfo.lineIndex + (needsBlankBefore ? 2 : 1)
        setStickyLineKind({ lineIndex: nextLineIdx, kind: 'dialogue' })
        applyEditResult({ text: nextText, cursor: nextCursor }, false)
        return true
      }

      setStickyLineKind(null)
      const next = handleSmartEnter(currentDraft, start, end)
      if (next) {
        event.preventDefault()
        applyEditResult(next, false)
        return true
      }
    }
    return false
  }

  function onTextareaKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    const el = event.currentTarget
    handleEditorKeyCommand(event, el.selectionStart, el.selectionEnd)
  }

  function syncScrollFromEditor() {
    if (layout !== 'split' || scrollLockRef.current === 'preview') return
    if (scrollRafRef.current !== null) return
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null
      const editor = textareaRef.current
      const preview = previewRef.current
      if (!editor || !preview) return
      const maxEditor = editor.scrollHeight - editor.clientHeight
      const maxPreview = preview.scrollHeight - preview.clientHeight
      if (maxEditor <= 0 || maxPreview <= 0) return
      scrollLockRef.current = 'editor'
      preview.scrollTop = (editor.scrollTop / maxEditor) * maxPreview
      window.requestAnimationFrame(() => {
        if (scrollLockRef.current === 'editor') scrollLockRef.current = null
      })
    })
  }

  function syncScrollFromPreview() {
    if (layout !== 'split' || scrollLockRef.current === 'editor') return
    if (scrollRafRef.current !== null) return
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null
      const editor = textareaRef.current
      const preview = previewRef.current
      if (!editor || !preview) return
      const maxEditor = editor.scrollHeight - editor.clientHeight
      const maxPreview = preview.scrollHeight - preview.clientHeight
      if (maxEditor <= 0 || maxPreview <= 0) return
      scrollLockRef.current = 'preview'
      editor.scrollTop = (preview.scrollTop / maxPreview) * maxEditor
      window.requestAnimationFrame(() => {
        if (scrollLockRef.current === 'preview') scrollLockRef.current = null
      })
    })
  }

  function jumpToScene(scene: SceneOutlineItem) {
    if (layout === 'preview') {
      document.getElementById(`preview-scene-${scene.index}`)?.scrollIntoView({ block: 'start' })
      return
    }
    focusEditorAt(scene.charStart, scene.charStart, true)
    document.getElementById(`preview-scene-${scene.index}`)?.scrollIntoView({ block: 'nearest' })
  }

  function jumpToMatch(index: number) {
    if (matches.length === 0) return
    const safe = ((index % matches.length) + matches.length) % matches.length
    setMatchIndex(safe)
    const target = matches[safe]
    if (!target) return
    if (layout === 'preview') setLayout('split')
    focusEditorAt(target.start, target.end, true)
  }

  function replaceCurrent() {
    if (locked || matches.length === 0) return
    const safe = ((matchIndex % matches.length) + matches.length) % matches.length
    const target = matches[safe]
    if (!target) return
    pushUndoCheckpoint(currentEntry())
    const nextText = `${draft.slice(0, target.start)}${replaceText}${draft.slice(target.end)}`
    updateDraft(nextText, true)
    setNotice(fill(copy.replacedCount, { count: '1' }))
  }

  function replaceAll() {
    if (locked || !findQuery) return
    const result = replaceAllMatches(draft, findQuery, replaceText, matchCase)
    if (result.count > 0) {
      pushUndoCheckpoint(currentEntry())
      updateDraft(result.text, true)
    }
    setNotice(fill(copy.replacedCount, { count: String(result.count) }))
  }

  function renameCharacter() {
    if (locked) return
    const result = renameCharacterInFountain(draft, charFrom, charTo, renameBody)
    if (result.count > 0) {
      pushUndoCheckpoint(currentEntry())
      updateDraft(result.fountain, true)
    }
    setNotice(fill(copy.renamedCount, { count: String(result.count) }))
  }

  return (
    <div
      id="panel-write"
      role="tabpanel"
      aria-labelledby="tab-write"
      className={layout === 'focus' ? 'editor-pane editor-focus-mode' : 'editor-pane'}
    >
      <div className="editor-toolbar editor-toolbar-slim" role="toolbar" aria-label={copy.editorHeading}>
        <div className="editor-toolbar-slot editor-toolbar-left">
          {layout !== 'focus' ? (
            <button
              type="button"
              className="editor-ghost-btn"
              aria-pressed={showScenes}
              onClick={() => setShowScenes((open) => !open)}
            >
              {copy.sceneNavigatorToggle}
            </button>
          ) : (
            <button type="button" className="editor-ghost-btn" onClick={() => setLayout('formatted')}>
              {copy.exitFocus}
            </button>
          )}
        </div>

        <div className="editor-toolbar-slot editor-toolbar-center">
          <div className="editor-history-pair" role="group" aria-label="History">
            <button
              type="button"
              className="editor-icon-btn"
              aria-label={copy.undo}
              title={`${copy.undo} (Ctrl+Z)`}
              disabled={locked || undoStack.length === 0}
              onMouseDown={(event) => event.preventDefault()}
              onClick={editorUndo}
            >
              <UndoIcon />
            </button>
            <button
              type="button"
              className="editor-icon-btn"
              aria-label={copy.redo}
              title={`${copy.redo} (Ctrl+Y)`}
              disabled={locked || redoStack.length === 0}
              onMouseDown={(event) => event.preventDefault()}
              onClick={editorRedo}
            >
              <RedoIcon />
            </button>
          </div>

          <div className="element-segmented" role="group" aria-label="Element type">
            {elementButtons.map((item) => (
              <button
                key={item.kind}
                type="button"
                className="element-seg-btn"
                title={`${item.label} (${item.shortcut})`}
                disabled={locked}
                aria-pressed={activeElementKind === item.kind}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => convertCurrent(item.kind)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <label className="toolbar-element-select toolbar-element-mobile">
            <span className="visually-hidden">Element type</span>
            <select
              aria-label="Element type"
              data-testid="cursor-element"
              disabled={locked}
              value={activeElementKind}
              onChange={(event) => convertCurrent(event.target.value as ConvertibleElementKind)}
            >
              {elementButtons.map((item) => (
                <option key={item.kind} value={item.kind}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="editor-toolbar-slot editor-toolbar-right">
          {layout !== 'focus' ? (
            <>
              <ViewModeMenu layout={layout} onSelect={setLayout} />
              <button
                type="button"
                className="editor-ghost-btn"
                aria-pressed={showInspector}
                onClick={() => setShowInspector((open) => !open)}
              >
                {copy.detailsDrawerToggle}
                {notes.length > 0 ? (
                  <span className="toolbar-count-badge" aria-hidden="true">
                    {notes.length}
                  </span>
                ) : null}
              </button>
            </>
          ) : (
            <span className="editor-stats">{formatStats(stats)}</span>
          )}
        </div>
      </div>

      {notice ? (
        <p className="scene-note" role="status">
          {notice}
        </p>
      ) : null}

      <div
        className="editor-stage"
        data-layout={layout}
        data-sidebar={showSidebar ? 'on' : 'off'}
        data-notes={showRightInspector ? 'on' : 'off'}
      >
        {showSidebar ? (
          <aside className="scene-navigator" aria-label={copy.sceneNavigatorHeading}>
            <h3>{`${copy.sceneNavigatorHeading} (${outline.length})`}</h3>
            {storyTags.length > 0 ? (
              <div className="scene-nav-tag-filters" role="group" aria-label="Filter scenes by tag">
                <button
                  type="button"
                  className={navTagFilter === '' ? 'fe-tag-chip active' : 'fe-tag-chip'}
                  aria-pressed={navTagFilter === ''}
                  onClick={() => setNavTagFilter('')}
                >
                  All
                </button>
                {storyTags.map((tag) => (
                  <button
                    key={tag.id}
                    type="button"
                    className={navTagFilter === tag.id ? 'fe-tag-chip active' : 'fe-tag-chip'}
                    aria-pressed={navTagFilter === tag.id}
                    onClick={() => setNavTagFilter((curr) => (curr === tag.id ? '' : tag.id))}
                  >
                    <span className="fe-tag-swatch" data-tag-color={tag.color} aria-hidden="true" />
                    <span>{tag.name}</span>
                  </button>
                ))}
              </div>
            ) : null}
            {outline.length === 0 ? (
              <p className="help">{copy.cardsEmpty}</p>
            ) : (
              <ol className="scene-nav-list">
                {outline
                  .filter((scene) => {
                    if (!navTagFilter) return true
                    const tags = sceneStoryTags.get(scene.index)
                    return Boolean(tags?.some((t) => t.id === navTagFilter))
                  })
                  .map((scene) => {
                    const navTags = sceneStoryTags.get(scene.index)
                    return (
                  <li
                    key={`${scene.index}-${scene.heading}`}
                    className="scene-nav-item"
                    draggable={!locked}
                    onContextMenu={(event) => {
                      contributeContextMenu(event, {
                        contextLabel: `Scene ${scene.number}`,
                        contextDetail: `p.${scene.pageStart}`,
                        phase: 'write',
                        groups: [
                          {
                            id: `script-scene-nav-${scene.index}`,
                            items: [
                              {
                                id: `script-scene-jump-${scene.index}`,
                                label: 'Jump to scene',
                                icon: 'open',
                                onSelect: () => jumpToScene(scene),
                              },
                              {
                                id: `script-scene-copy-${scene.index}`,
                                label: 'Copy scene heading',
                                icon: 'copy',
                                onSelect: () => void copyTextToClipboard(`${scene.number}. ${scene.heading}`),
                              },
                              ...(!locked && outline.length > 1
                                ? [
                                    {
                                      id: `script-scene-up-${scene.index}`,
                                      label: copy.moveSceneEarlier,
                                      icon: 'move-up' as const,
                                      disabled: scene.index === 0,
                                      onSelect: () => reorderScenes(scene.index, scene.index - 1),
                                    },
                                    {
                                      id: `script-scene-down-${scene.index}`,
                                      label: copy.moveSceneLater,
                                      icon: 'move-down' as const,
                                      disabled: scene.index === outline.length - 1,
                                      onSelect: () => reorderScenes(scene.index, scene.index + 1),
                                    },
                                  ]
                                : []),
                            ],
                          },
                        ],
                      })
                    }}
                    onDragStart={() => setDragSceneIdx(scene.index)}
                    onDragOver={(event) => {
                      if (!locked) event.preventDefault()
                    }}
                    onDrop={(event) => {
                      event.preventDefault()
                      if (dragSceneIdx !== null && dragSceneIdx !== scene.index) {
                        reorderScenes(dragSceneIdx, scene.index)
                      }
                      setDragSceneIdx(null)
                    }}
                    onDragEnd={() => setDragSceneIdx(null)}
                  >
                    <button
                      type="button"
                      className="scene-nav-jump"
                      onClick={() => jumpToScene(scene)}
                    >
                      <span className="scene-nav-title">
                        <strong>{scene.number}</strong> {scene.heading}
                      </span>
                      <span className="scene-nav-meta">
                        {`p.${scene.pageStart} · ${formatEighths(scene.eighths)} pg`}
                        {scene.noteCount > 0 ? ` · ${scene.noteCount} note${scene.noteCount === 1 ? '' : 's'}` : ''}
                      </span>
                      {navTags && navTags.length > 0 ? (
                        <span className="scene-nav-tags">
                          {navTags.map((tag) => (
                            <span key={tag.id} className="scene-nav-tag-pill">
                              <span className="fe-tag-swatch" data-tag-color={tag.color} aria-hidden="true" />
                              <span>{tag.name}</span>
                            </span>
                          ))}
                        </span>
                      ) : null}
                    </button>
                    {outline.length > 1 && !locked ? (
                      <div className="scene-nav-move">
                        <button
                          type="button"
                          aria-label={`${copy.moveSceneEarlier}: ${scene.heading}`}
                          disabled={scene.index === 0}
                          onClick={() => reorderScenes(scene.index, scene.index - 1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label={`${copy.moveSceneLater}: ${scene.heading}`}
                          disabled={scene.index === outline.length - 1}
                          onClick={() => reorderScenes(scene.index, scene.index + 1)}
                        >
                          ↓
                        </button>
                      </div>
                    ) : null}
                  </li>
                    )
                  })}
              </ol>
            )}
          </aside>
        ) : null}

        <div
          className="editor-split"
          data-layout={layout}
          onContextMenu={(event) => {
            if (layout === 'preview') return
            contributeContextMenu(event, {
              contextLabel: elementKindLabel(activeElementKind),
              contextDetail: 'Script line',
              phase: 'write',
              groups: [
                {
                  id: 'script-editor-writing',
                  label: 'Screenplay',
                  items: [
                    {
                      id: 'script-format-element',
                      label: 'Convert element',
                      icon: 'format',
                      disabled: locked,
                      submenu: elementButtons.map((item) => ({
                        id: `script-el-${item.kind}`,
                        label: item.label,
                        shortcut: item.shortcut,
                        checked: activeElementKind === item.kind,
                        disabled: locked,
                        onSelect: () => convertCurrent(item.kind),
                      })),
                    },
                    {
                      id: 'script-emphasis',
                      label: 'Emphasis',
                      icon: 'edit',
                      disabled: locked,
                      submenu: [
                        {
                          id: 'script-bold',
                          label: 'Bold',
                          shortcut: 'Ctrl+B',
                          disabled: locked,
                          onSelect: () => applyEmphasis('bold'),
                        },
                        {
                          id: 'script-italic',
                          label: 'Italic',
                          shortcut: 'Ctrl+I',
                          disabled: locked,
                          onSelect: () => applyEmphasis('italic'),
                        },
                        {
                          id: 'script-underline',
                          label: 'Underline',
                          shortcut: 'Ctrl+U',
                          disabled: locked,
                          onSelect: () => applyEmphasis('underline'),
                        },
                      ],
                    },
                    {
                      id: 'script-insert',
                      label: 'Insert',
                      icon: 'add',
                      disabled: locked,
                      submenu: [
                        {
                          id: 'script-ins-scene',
                          label: 'Scene heading',
                          icon: 'film',
                          disabled: locked,
                          onSelect: () => insertSnippet('scene-heading'),
                        },
                        {
                          id: 'script-ins-note',
                          label: 'Inline note',
                          icon: 'note',
                          disabled: locked,
                          onSelect: () => addNoteAtCursor(),
                        },
                        {
                          id: 'script-ins-dual',
                          label: 'Dual dialogue',
                          icon: 'split',
                          disabled: locked,
                          onSelect: () => insertSnippet('dual-dialogue'),
                        },
                        {
                          id: 'script-ins-intercut',
                          label: 'Intercut',
                          icon: 'format',
                          disabled: locked,
                          onSelect: () => insertSnippet('intercut'),
                        },
                        {
                          id: 'script-ins-montage',
                          label: 'Montage',
                          icon: 'frame',
                          disabled: locked,
                          onSelect: () => insertSnippet('montage'),
                        },
                        {
                          id: 'script-ins-transition',
                          label: 'Transition',
                          icon: 'nav',
                          disabled: locked,
                          onSelect: () => insertSnippet('transition'),
                        },
                      ],
                    },
                    {
                      id: 'script-find-replace',
                      label: 'Find & replace',
                      icon: 'search',
                      shortcut: 'Ctrl+F',
                      onSelect: () => {
                        setShowInspector(true)
                        setInspectorTab('notes')
                        requestAnimationFrame(() => findInputRef.current?.focus())
                      },
                    },
                  ],
                },
              ],
            })
          }}
        >
          {showFormattedEditor ? (
            <div className="formatted-editor-wrap">
              <FormattedScriptEditor
                draft={draft}
                paper={paper}
                locked={locked}
                scriptInk={scriptInk}
                cursorPos={cursorPos}
                focusRequest={focusRequest}
                forcedActiveKind={activeStickyKind}
                changedLines={changedLines}
                pagination={{
                  moresAndContinueds: project.settings.moresAndContinueds,
                  sceneContinueds: project.settings.sceneContinueds,
                }}
                storyTags={storyTags}
                sceneStoryTags={sceneStoryTags}
                autocomplete={autocomplete}
                activeAcIndex={activeAcIndex}
                onAcceptAutocomplete={acceptAutocomplete}
                onCursorChange={setCursorRange}
                onConvertLineElement={convertLineAt}
                onToggleDualDialogue={toggleDualDialogueAt}
                onInsertNoteAt={insertNoteAtOffset}
                onToggleSceneStoryTag={toggleSceneStoryTag}
                onCreateStoryTag={createStoryTag}
                onDraftChange={(nextDraft, nextCursor, isTyping, editedKind) => {
                  const now = Date.now()
                  const prevText = latestDraftRef.current
                  const delta = Math.abs(nextDraft.length - prevText.length)
                  if (!isTyping || now - lastTypingStampRef.current > 600 || delta > 1 || nextDraft.endsWith('\n')) {
                    pushUndoCheckpoint({
                      text: prevText,
                      start: Math.min(cursorPosRef.current, prevText.length),
                      end: Math.min(cursorEndRef.current, prevText.length),
                    })
                  }
                  lastTypingStampRef.current = isTyping ? now : 0
                  if (editedKind === 'character' && isTyping) {
                    const editedInfo = classifyCursorLine(nextDraft, nextCursor)
                    setStickyLineKind({ lineIndex: editedInfo.lineIndex, kind: 'character' })
                  } else if (!isTyping) {
                    setStickyLineKind(null)
                  }
                  setAcDismissedAt(null)
                  setAcIndex(0)
                  updateDraft(nextDraft, false)
                  if (!isTyping) {
                    focusEditorAt(nextCursor, nextCursor, false)
                  } else {
                    setCursorRange(nextCursor, nextCursor)
                  }
                }}
                onKeyCommand={handleEditorKeyCommand}
                onBlurCommit={() => commitText(latestDraftRef.current)}
              />
            </div>
          ) : null}

          {showSourceEditor ? (
            <div className="editor-source">
              <div className="editor-source-header">
                <label htmlFor="fountain-editor">{copy.fountainScript}</label>
                <span className="element-indicator">
                  {elementKindLabel(activeStickyKind ?? cursorInfo.kind)}
                </span>
              </div>

              {autocomplete && autocomplete.items.length > 0 ? (
                <ul
                  className="autocomplete-list"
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
                        acceptAutocomplete(item)
                      }}
                    >
                      <strong>{item.label}</strong>
                      <span className="help">{item.detail}</span>
                    </li>
                  ))}
                </ul>
              ) : null}

              <textarea
                id="fountain-editor"
                ref={textareaRef}
                className="fountain-textarea"
                data-ink={scriptInk}
                readOnly={locked}
                rows={26}
                value={draft}
                onKeyDown={onTextareaKeyDown}
                onSelect={(event) => {
                  setCursorRange(event.currentTarget.selectionStart, event.currentTarget.selectionEnd)
                }}
                onScroll={syncScrollFromEditor}
                onChange={(event) => {
                  const now = Date.now()
                  const prevText = latestDraftRef.current
                  let nextText = event.target.value
                  let selStart = event.target.selectionStart
                  let selEnd = event.target.selectionEnd
                  let transformedCaret = false

                  const prevInfo = classifyCursorLine(prevText, cursorPosRef.current)
                  const wasCharLine =
                    prevInfo.kind === 'character' ||
                    (stickyLineKind?.lineIndex === prevInfo.lineIndex && stickyLineKind.kind === 'character')
                  if (wasCharLine && countNewlines(nextText) === countNewlines(prevText)) {
                    const lineStart = selStart <= 0 ? 0 : nextText.lastIndexOf('\n', selStart - 1) + 1
                    const nextNl = nextText.indexOf('\n', selStart)
                    const lineEnd = nextNl < 0 ? nextText.length : nextNl
                    const lineSlice = nextText.slice(lineStart, lineEnd)
                    if (!lineSlice.trimStart().startsWith('@')) {
                      setStickyLineKind({ lineIndex: prevInfo.lineIndex, kind: 'character' })
                      if (/\p{Ll}/u.test(lineSlice)) {
                        const before = nextText.slice(lineStart, selStart).toUpperCase()
                        const after = nextText.slice(selStart, lineEnd).toUpperCase()
                        nextText = `${nextText.slice(0, lineStart)}${before}${after}${nextText.slice(lineEnd)}`
                        selStart = lineStart + before.length
                        selEnd = selStart
                        transformedCaret = true
                      }
                    }
                  } else if (countNewlines(nextText) !== countNewlines(prevText)) {
                    setStickyLineKind(null)
                  }

                  const delta = Math.abs(nextText.length - prevText.length)
                  if (now - lastTypingStampRef.current > 600 || delta > 1 || nextText.endsWith('\n')) {
                    pushUndoCheckpoint({
                      text: prevText,
                      start: Math.min(cursorPosRef.current, prevText.length),
                      end: Math.min(cursorEndRef.current, prevText.length),
                    })
                  }
                  lastTypingStampRef.current = now
                  setAcDismissedAt(null)
                  setAcIndex(0)
                  updateDraft(nextText)
                  if (transformedCaret) {
                    focusEditorAt(selStart, selEnd, false)
                  } else {
                    setCursorRange(selStart, selEnd)
                  }
                }}
                onBlur={() => commitText(latestDraftRef.current)}
              />
            </div>
          ) : null}

          {showPreview ? (
            <section
              ref={previewRef}
              className="editor-preview-panel"
              aria-label={copy.livePreview}
              tabIndex={0}
              onScroll={syncScrollFromPreview}
            >
              <div className="preview-panel-header">
                <h3>{copy.livePreview}</h3>
                {liveRevision.color || liveRevision.baselineSnapshot ? (
                  <span
                    className="revision-pill"
                    data-rev-color={liveRevision.color ?? 'white'}
                    data-testid="preview-revision-badge"
                  >
                    {formatRevisionBadgeText(liveRevision)}
                  </span>
                ) : null}
              </div>
              <ScreenplayPreview blocks={previewBlocks} ink={scriptInk} changedLines={changedLines} />
            </section>
          ) : null}
        </div>

        {showRightInspector ? (
          <section className="editor-inspector" aria-label={copy.detailsDrawerToggle}>
            <div className="inspector-tabs" role="tablist" aria-label={copy.detailsDrawerToggle}>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'format'}
                onClick={() => setInspectorTab('format')}
              >
                {copy.inspectorTabFormat}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'notes'}
                onClick={() => setInspectorTab('notes')}
              >
                {`${copy.inspectorTabNotes} (${notes.length})`}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'draft'}
                onClick={() => setInspectorTab('draft')}
              >
                {copy.inspectorTabDraft}
              </button>
            </div>

            {inspectorTab === 'format' ? (
              <div className="inspector-body">
                <div className="inspector-group" role="group" aria-label="Emphasis">
                  <span className="inspector-label">Style</span>
                  <div className="inspector-row">
                    <button
                      type="button"
                      disabled={locked}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => applyEmphasis('bold')}
                    >
                      {copy.emphasisBold}
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => applyEmphasis('italic')}
                    >
                      {copy.emphasisItalic}
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => applyEmphasis('underline')}
                    >
                      {copy.emphasisUnderline}
                    </button>
                  </div>
                </div>

                <div className="inspector-group">
                  <label className="ui-prop-item">
                    <span className="inspector-label">{copy.inspectorInsertLabel}</span>
                    <select
                      className="ui-select-pill"
                      disabled={locked}
                      value=""
                      onChange={(event) => {
                        const value = event.target.value
                        if (!value) return
                        if (value === 'note') addNoteAtCursor()
                        else insertSnippet(value as HelperSnippetKind)
                      }}
                    >
                      <option value="">{copy.inspectorInsertPlaceholder}</option>
                      <option value="scene-heading">{copy.insertSceneHeading}</option>
                      <option value="dual-dialogue">{copy.insertDualDialogue}</option>
                      <option value="intercut">{copy.insertIntercut}</option>
                      <option value="montage">{copy.insertMontage}</option>
                      <option value="transition">{copy.insertTransition}</option>
                      <option value="note">{copy.insertInlineNote}</option>
                    </select>
                  </label>
                  <div className="field-grid-2">
                    <button
                      type="button"
                      className="ui-chip-btn"
                      disabled={locked}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => insertSnippet('scene-heading')}
                    >
                      {copy.insertSceneHeading}
                    </button>
                    <button
                      type="button"
                      className="ui-chip-btn"
                      disabled={locked}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => insertSnippet('dual-dialogue')}
                    >
                      {copy.insertDualDialogue}
                    </button>
                    <button
                      type="button"
                      className="ui-chip-btn"
                      disabled={locked}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => insertSnippet('intercut')}
                    >
                      {copy.insertIntercut}
                    </button>
                    <button
                      type="button"
                      className="ui-chip-btn"
                      disabled={locked}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => insertSnippet('montage')}
                    >
                      {copy.insertMontage}
                    </button>
                    <button
                      type="button"
                      className="ui-chip-btn"
                      disabled={locked}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => insertSnippet('transition')}
                    >
                      {copy.insertTransition}
                    </button>
                    <button
                      type="button"
                      className="ui-chip-btn"
                      disabled={locked}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => addNoteAtCursor()}
                    >
                      {copy.insertInlineNote}
                    </button>
                  </div>
                </div>

                <div className="inspector-group">
                  <span className="inspector-label">Quick keys</span>
                  <dl className="inspector-shortcuts">
                    <div>
                      <dt>Tab</dt>
                      <dd>Cycle element / paren</dd>
                    </div>
                    <div>
                      <dt>Alt+1–6</dt>
                      <dd>Set line element</dd>
                    </div>
                    <div>
                      <dt>Ctrl+B / I / U</dt>
                      <dd>Bold, italic, underline</dd>
                    </div>
                    <div>
                      <dt>Ctrl+F</dt>
                      <dd>Find &amp; replace</dd>
                    </div>
                  </dl>
                </div>
              </div>
            ) : null}

            {inspectorTab === 'notes' ? (
              <div className="inspector-body">
                <aside className="inline-notes-panel" aria-label={copy.inlineNotesHeading}>
                  <h3>{`${copy.inlineNotesHeading} (${notes.length})`}</h3>
                  <form
                    className="inline-note-form ui-quick-add"
                    onSubmit={(event) => {
                      event.preventDefault()
                      if (!quickNote.trim()) return
                      addNoteAtCursor(quickNote)
                    }}
                  >
                    <label htmlFor={quickNoteId} className="sr-only">
                      {copy.insertInlineNote}
                    </label>
                    <input
                      id={quickNoteId}
                      type="text"
                      className="ui-inline-input"
                      disabled={locked}
                      value={quickNote}
                      placeholder="Fix transition timing..."
                      onChange={(event) => setQuickNote(event.target.value)}
                    />
                    <button type="submit" disabled={locked || quickNote.trim().length === 0}>
                      {copy.insertInlineNote}
                    </button>
                  </form>

                  {notes.length === 0 ? (
                    <p className="help">{copy.notesEmpty}</p>
                  ) : (
                    <ul className="inline-notes-list">
                      {notes.map((note) => (
                        <li key={note.id}>
                          <button
                            type="button"
                            className="inline-note-jump"
                            onClick={() => {
                              if (layout === 'preview') setLayout('split')
                              focusEditorAt(note.charStart, note.charEnd, true)
                            }}
                          >
                            <span className="inline-note-text">{note.text}</span>
                            <span className="help">
                              {note.sceneNumber ? `Sc ${note.sceneNumber} · ` : ''}
                              {`Line ${note.line}`}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </aside>

                <section className="inspector-find-panel" aria-label={copy.findInScript}>
                  <h3>{copy.findInScript}</h3>
                  <div className="inspector-stack">
                    <div className="ui-search-pill">
                      <label htmlFor={findScriptId} className="sr-only">
                        {copy.findInScript}
                      </label>
                      <input
                        id={findScriptId}
                        ref={findInputRef}
                        type="text"
                        placeholder={copy.findInScript}
                        value={findQuery}
                        onChange={(event) => {
                          setFindQuery(event.target.value)
                          setMatchIndex(0)
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            jumpToMatch(event.shiftKey ? matchIndex - 1 : matchIndex + 1)
                          }
                        }}
                      />
                      {findQuery ? (
                        <button
                          type="button"
                          className="ui-ghost-cue"
                          aria-label={copy.clearSearch}
                          onClick={() => {
                            setFindQuery('')
                            setMatchIndex(0)
                            findInputRef.current?.focus()
                          }}
                        >
                          ×
                        </button>
                      ) : null}
                    </div>
                    <div className="ui-prop-item">
                      <label htmlFor={replaceScriptId} className="ui-prop-label">
                        {copy.replaceWith}
                      </label>
                      <input
                        id={replaceScriptId}
                        type="text"
                        className="ui-inline-input"
                        placeholder={copy.replaceWith}
                        value={replaceText}
                        onChange={(event) => setReplaceText(event.target.value)}
                      />
                    </div>
                    <ToggleSwitch checked={matchCase} onChange={setMatchCase} label={copy.matchCase} />
                    <div className="inspector-row">
                      <button type="button" disabled={matches.length === 0} onClick={() => jumpToMatch(matchIndex - 1)}>
                        {copy.findPrevious}
                      </button>
                      <button type="button" disabled={matches.length === 0} onClick={() => jumpToMatch(matchIndex + 1)}>
                        {copy.findNext}
                      </button>
                    </div>
                    <div className="inspector-row">
                      <button type="button" disabled={locked || matches.length === 0} onClick={replaceCurrent}>
                        {copy.replaceOne}
                      </button>
                      <button type="button" disabled={locked || matches.length === 0} onClick={replaceAll}>
                        {copy.replaceAll}
                      </button>
                    </div>
                    {findQuery ? (
                      <span className="help">
                        {matches.length === 0
                          ? '0 matches'
                          : `${((matchIndex % matches.length) + matches.length) % matches.length + 1} / ${matches.length} matches`}
                      </span>
                    ) : null}
                  </div>

                  {findQuery && matches.length > 0 ? (
                    <div className="find-match-list" role="group" aria-label={copy.findResults}>
                      {matches.slice(0, 6).map((match, idx) => (
                        <button
                          key={`${match.start}-${idx}`}
                          type="button"
                          className="find-match-chip"
                          onClick={() => jumpToMatch(idx)}
                        >
                          {formatMatchSnippet(draft, match.start, match.end)}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </section>

                <details className="inspector-rename">
                  <summary>{copy.renameCharacterHeading}</summary>
                  <form
                    className="inspector-stack"
                    onSubmit={(event) => {
                      event.preventDefault()
                      if (locked || charFrom.trim().length === 0 || charTo.trim().length === 0) return
                      renameCharacter()
                    }}
                  >
                    <div className="ui-prop-item">
                      <label htmlFor={charFromId} className="ui-prop-label">
                        {copy.characterFrom}
                      </label>
                      <input
                        id={charFromId}
                        type="text"
                        className="ui-inline-input"
                        placeholder={copy.characterFrom}
                        value={charFrom}
                        onChange={(event) => setCharFrom(event.target.value)}
                      />
                      {autocompleteContext.knownCharacters.length > 0 ? (
                        <div className="ui-chip-bar">
                          {autocompleteContext.knownCharacters.slice(0, 8).map((name) => (
                            <button
                              key={name}
                              type="button"
                              className="ui-chip-btn"
                              aria-pressed={charFrom.trim().toUpperCase() === name.toUpperCase()}
                              onClick={() => setCharFrom(name)}
                            >
                              {name}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div className="ui-prop-item">
                      <label htmlFor={charToId} className="ui-prop-label">
                        {copy.characterTo}
                      </label>
                      <input
                        id={charToId}
                        type="text"
                        className="ui-inline-input"
                        placeholder={copy.characterTo}
                        value={charTo}
                        onChange={(event) => setCharTo(event.target.value)}
                      />
                    </div>
                    <ToggleSwitch checked={renameBody} onChange={setRenameBody} label={copy.renameInBody} />
                    <button
                      type="submit"
                      disabled={locked || charFrom.trim().length === 0 || charTo.trim().length === 0}
                    >
                      {copy.renameCharacterAction}
                    </button>
                  </form>
                </details>
              </div>
            ) : null}

            {inspectorTab === 'draft' ? (
              <div className="inspector-body">
                <div className="inspector-group">
                  <span className="inspector-label">Draft summary</span>
                  <p className="help">{formatStats(stats)}</p>
                  {liveRevision.color || liveRevision.baselineSnapshot ? (
                    <p className="help">{formatRevisionBadgeText(liveRevision)}</p>
                  ) : (
                    <p className="help">No active revision baseline yet.</p>
                  )}
                  <p className="help">{locked ? copy.scriptLocked : 'Script is unlocked for editing.'}</p>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}
      </div>

      {layout !== 'focus' ? (
        <div className="editor-statusbar">
          <span className="editor-status-hint">
            {`${elementKindLabel(activeStickyKind ?? cursorInfo.kind)} · Tab to cycle · Ctrl+F to find`}
          </span>
          <span className="editor-stats">{formatStats(stats)}</span>
          <button
            type="button"
            className="editor-status-btn"
            onClick={() => setLayout('focus')}
          >
            {copy.layoutFocus}
          </button>
        </div>
      ) : null}
    </div>
  )
}

function ViewModeMenu({
  layout,
  onSelect,
}: {
  layout: LayoutMode
  onSelect: (next: LayoutMode) => void
}) {
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && event.target instanceof Node && !menuRef.current.contains(event.target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])

  return (
    <div className="editor-view-menu" ref={menuRef}>
      <button
        ref={triggerRef}
        type="button"
        className="editor-ghost-btn editor-view-trigger"
        aria-label={`${copy.inspectorLayoutLabel}: ${layoutLabel(layout)}`}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="editor-view-trigger"
        onClick={() => setOpen((current) => !current)}
      >
        <span>{layoutLabel(layout)}</span>
        <ChevronDownIcon />
      </button>
      {open ? (
        <div className="editor-view-popover" role="menu" aria-label={copy.inspectorLayoutLabel}>
          {layoutOptions.map((option) => (
            <button
              key={option.mode}
              type="button"
              role="menuitemradio"
              aria-checked={layout === option.mode}
              className="editor-view-option"
              onClick={() => {
                setOpen(false)
                onSelect(option.mode)
              }}
            >
              <span className="editor-view-option-label">{option.label}</span>
              <span className="editor-view-option-detail">{option.detail}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function UndoIcon() {
  return (
    <svg className="editor-btn-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M5.5 4.5 2.5 7.5l3 3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 7.5h6.5a3.5 3.5 0 1 1 0 7H7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function RedoIcon() {
  return (
    <svg className="editor-btn-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="m10.5 4.5 3 3-3 3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 7.5H6.5a3.5 3.5 0 1 0 0 7H9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ChevronDownIcon() {
  return (
    <svg className="editor-btn-chevron" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="m2.5 4.5 3.5 3.5 3.5-3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function BeatCardsPane({
  project,
  fountain,
  locked,
  onOpenScene,
  onCommand,
}: {
  project: Project
  fountain: string
  locked: boolean
  onOpenScene: (charStart: number) => void
  onCommand: (command: Command) => void
}) {
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const outline = useMemo(
    () => extractSceneOutline(fountain, project.settings.paper),
    [fountain, project.settings.paper],
  )

  function applyFountainChange(nextFountain: string) {
    if (locked || !project.script || nextFountain === project.script.fountain) return
    const revised = reviseScript(project, nextFountain)
    onCommand({ type: 'set-script', script: revised.script, scenes: revised.scenes })
  }

  return (
    <div id="panel-cards" role="tabpanel" aria-labelledby="tab-cards" className="beat-cards-pane">
      {outline.length === 0 ? (
        <p>{copy.cardsEmpty}</p>
      ) : (
        <ol className="beat-cards-grid">
          {outline.map((scene) => (
            <li
              key={`${scene.index}-${scene.heading}`}
              className="beat-card"
              draggable={!locked}
              onDragStart={() => setDragIdx(scene.index)}
              onDragOver={(event) => {
                if (!locked) event.preventDefault()
              }}
              onDrop={(event) => {
                event.preventDefault()
                if (dragIdx !== null && dragIdx !== scene.index) {
                  applyFountainChange(reorderScenesInFountain(fountain, dragIdx, scene.index))
                }
                setDragIdx(null)
              }}
              onDragEnd={() => setDragIdx(null)}
            >
              <div className="beat-card-header" data-paper={paperTone(scene.intExt, scene.timeOfDay)}>
                <span className="beat-card-num">{`Scene ${scene.number}`}</span>
                <span className="beat-card-len">{`p.${scene.pageStart} · ${formatEighths(scene.eighths)} pg`}</span>
              </div>
              <p className="beat-card-heading">{scene.heading}</p>
              <label className="beat-card-synopsis">
                <span className="sr-only">{copy.beatSynopsisLabel}</span>
                <textarea
                  key={`${scene.index}-${scene.synopsis}`}
                  className="ui-inline-textarea"
                  rows={3}
                  readOnly={locked}
                  defaultValue={scene.synopsis}
                  placeholder="Write beat summary (saved as = synopsis in Fountain)..."
                  onBlur={(event) => {
                    const next = event.target.value
                    if (next.trim() === scene.synopsis.trim()) return
                    applyFountainChange(updateSceneSynopsisInFountain(fountain, scene.index, next))
                  }}
                />
              </label>
              <div className="beat-card-actions">
                <button type="button" onClick={() => onOpenScene(scene.charStart)}>
                  {copy.openSceneInEditor}
                </button>
                {!locked && outline.length > 1 ? (
                  <>
                    <button
                      type="button"
                      disabled={scene.index === 0}
                      aria-label={`${copy.moveSceneEarlier}: ${scene.heading}`}
                      onClick={() => applyFountainChange(reorderScenesInFountain(fountain, scene.index, scene.index - 1))}
                    >
                      {copy.moveSceneEarlier}
                    </button>
                    <button
                      type="button"
                      disabled={scene.index === outline.length - 1}
                      aria-label={`${copy.moveSceneLater}: ${scene.heading}`}
                      onClick={() => applyFountainChange(reorderScenesInFountain(fountain, scene.index, scene.index + 1))}
                    >
                      {copy.moveSceneLater}
                    </button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function TitlePagePane({
  project,
  fountain,
  locked,
  onCommand,
}: {
  project: Project
  fountain: string
  locked: boolean
  onCommand: (command: Command) => void
}) {
  const parsed = useMemo(() => readTitlePage(fountain), [fountain])
  const [fields, setFields] = useState<TitlePageFields>(parsed.fields)
  const [seenFountain, setSeenFountain] = useState(fountain)
  const [notesOpen, setNotesOpen] = useState(() => parsed.fields.notes.trim().length > 0)
  const creditRef = useRef<HTMLInputElement>(null)
  const authorRef = useRef<HTMLInputElement>(null)
  const sourceRef = useRef<HTMLInputElement>(null)
  const contactRef = useRef<HTMLTextAreaElement>(null)
  const draftDateRef = useRef<HTMLInputElement>(null)
  if (fountain !== seenFountain) {
    setSeenFountain(fountain)
    setFields(parsed.fields)
  }

  function updateField(key: keyof TitlePageFields, value: string) {
    setFields((current) => ({ ...current, [key]: value }))
  }

  function commitFields(nextFields: TitlePageFields) {
    if (locked || !project.script) return
    const nextFountain = writeTitlePage(project.script.fountain, nextFields)
    if (nextFountain === project.script.fountain) return
    const revised = reviseScript(project, nextFountain)
    onCommand({ type: 'set-script', script: revised.script, scenes: revised.scenes })
  }

  function advanceOnEnter(
    event: ReactKeyboardEvent<HTMLInputElement>,
    nextTarget: HTMLInputElement | HTMLTextAreaElement | null,
  ) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    commitFields(fields)
    if (nextTarget) nextTarget.focus()
    else event.currentTarget.blur()
  }

  function fillTodayDate() {
    if (locked) return
    const formatted = new Date().toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
    const nextFields = { ...fields, draftDate: formatted }
    setFields(nextFields)
    commitFields(nextFields)
  }

  return (
    <div id="panel-title-page" role="tabpanel" aria-labelledby="tab-title-page" className="title-page-workspace">
      <div className="title-page-toolbar">
        <button
          type="button"
          aria-pressed={notesOpen}
          onClick={() => setNotesOpen((open) => !open)}
        >
          {copy.titlePageNotesToggle}
        </button>
      </div>

      <div className="title-page-layout" data-notes={notesOpen ? 'on' : 'off'}>
        <section className="title-page-sheet" aria-label={copy.titlePagePreview}>
          <div className="title-page-center">
            <input
              type="text"
              className="tp-inline-input tp-title-input"
              aria-label={copy.titlePageTitle}
              placeholder={project.title || 'UNTITLED SCREENPLAY'}
              readOnly={locked}
              value={fields.title}
              onChange={(event) => updateField('title', event.target.value)}
              onKeyDown={(event) => advanceOnEnter(event, creditRef.current)}
              onBlur={() => commitFields(fields)}
            />
            <input
              ref={creditRef}
              type="text"
              className="tp-inline-input tp-centered-input"
              aria-label={copy.titlePageCredit}
              placeholder="Written by"
              readOnly={locked}
              value={fields.credit}
              onChange={(event) => updateField('credit', event.target.value)}
              onKeyDown={(event) => advanceOnEnter(event, authorRef.current)}
              onBlur={() => commitFields(fields)}
            />
            <input
              ref={authorRef}
              type="text"
              className="tp-inline-input tp-centered-input"
              aria-label={copy.titlePageAuthor}
              placeholder="Author name"
              readOnly={locked}
              value={fields.author}
              onChange={(event) => updateField('author', event.target.value)}
              onKeyDown={(event) => advanceOnEnter(event, sourceRef.current)}
              onBlur={() => commitFields(fields)}
            />
            <input
              ref={sourceRef}
              type="text"
              className="tp-inline-input tp-centered-input tp-muted-input"
              aria-label={copy.titlePageSource}
              placeholder="Based on (optional)"
              readOnly={locked}
              value={fields.source}
              onChange={(event) => updateField('source', event.target.value)}
              onKeyDown={(event) => advanceOnEnter(event, contactRef.current)}
              onBlur={() => commitFields(fields)}
            />
          </div>
          <div className="title-page-footer">
            <textarea
              ref={contactRef}
              className="tp-inline-input tp-contact-input"
              aria-label={copy.titlePageContact}
              placeholder="Contact details&#10;Production company&#10;Email / Phone"
              rows={3}
              readOnly={locked}
              value={fields.contact}
              onChange={(event) => updateField('contact', event.target.value)}
              onBlur={() => commitFields(fields)}
            />
            <div className="title-page-meta ui-row-flex">
              <input
                ref={draftDateRef}
                type="text"
                className="tp-inline-input tp-date-input"
                aria-label={copy.titlePageDraftDate}
                placeholder="Draft date"
                readOnly={locked}
                value={fields.draftDate}
                onChange={(event) => updateField('draftDate', event.target.value)}
                onKeyDown={(event) => advanceOnEnter(event, null)}
                onBlur={() => commitFields(fields)}
              />
              {!locked ? (
                <button type="button" className="ui-chip-btn" onClick={fillTodayDate}>
                  Today
                </button>
              ) : null}
            </div>
          </div>
        </section>

        {notesOpen ? (
          <aside className="title-page-notes-panel" aria-label={copy.titlePageNotes}>
            <label className="ui-prop-item">
              <span className="ui-prop-label">{copy.titlePageNotes}</span>
              <textarea
                className="ui-inline-textarea"
                rows={8}
                readOnly={locked}
                placeholder="Copyright, registration, or title page notes..."
                value={fields.notes}
                onChange={(event) => updateField('notes', event.target.value)}
                onBlur={() => commitFields(fields)}
              />
            </label>
          </aside>
        ) : null}
      </div>
    </div>
  )
}

function SnapshotsPane({
  project,
  fountain,
  locked,
  scriptInk,
  onJumpToLine,
  onCommand,
}: {
  project: Project
  fountain: string
  locked: boolean
  scriptInk: ScriptInkMode
  onJumpToLine: (lineNumber: number) => void
  onCommand: (command: Command) => void
}) {
  const revColorId = useId()
  const revRoundId = useId()
  const revDateId = useId()
  const revBaseId = useId()
  const snapLabelId = useId()
  const snapColorId = useId()
  const snapRoundId = useId()
  const [label, setLabel] = useState('')
  const [snapshotColor, setSnapshotColor] = useState<RevisionColor | ''>(project.script?.revisionColor ?? '')
  const [snapshotRound, setSnapshotRound] = useState<number>(project.script?.revisionRound ?? 1)
  const [mode, setMode] = useState<'preview' | 'compare' | 'merge' | null>(null)
  const [compareLayout, setCompareLayout] = useState<'unified' | 'side-by-side'>('unified')
  const [mergeChoices, setMergeChoices] = useState<Record<number, 'current' | 'snapshot'>>({})
  const [activeId, setActiveId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')

  const snapshots = useMemo(() => [...project.snapshots].reverse(), [project.snapshots])
  const manualSnapshots = useMemo(() => snapshots.filter((item) => !item.auto), [snapshots])
  const autoSnapshots = useMemo(() => snapshots.filter((item) => item.auto), [snapshots])
  const active = snapshots.find((item) => item.id === activeId) ?? null
  const activeRevision = useMemo(() => resolveProjectRevision(project, fountain), [project, fountain])
  const previewBlocks = useMemo(
    () => (active && mode === 'preview' ? buildPreviewBlocks(active.fountain) : []),
    [active, mode],
  )
  const diff = useMemo(
    () => (active && mode === 'compare' ? diffScriptLines(active.fountain, fountain) : null),
    [active, fountain, mode],
  )
  const sceneComparison = useMemo(
    () => (active && mode === 'merge' ? diffScriptByScene(active.fountain, fountain) : null),
    [active, fountain, mode],
  )

  function applyCherryPickMerge() {
    if (locked || !project.script || !active || !sceneComparison) return
    const merged = mergeScenesFromDrafts(sceneComparison, mergeChoices)
    const revised = reviseScript(project, merged)
    onCommand({ type: 'set-script', script: revised.script, scenes: revised.scenes })
    setMode(null)
    setNotice(`Merged selected scenes from "${active.label ?? active.id}".`)
  }

  function saveSnapshot() {
    const trimmed =
      label.trim() ||
      (snapshotColor
        ? `${revisionColorLabel(snapshotColor, snapshotRound)} Draft`
        : `Draft ${project.snapshots.length + 1}`)
    const snapshot: Snapshot = {
      id: newId(),
      fountain,
      sceneIds: activeEpisodeScenes(project).map((scene) => scene.id),
      ...(activeEpisode(project)?.id ? { episodeId: activeEpisode(project)!.id } : {}),
      label: trimmed,
      createdAt: new Date().toISOString(),
    }
    if (snapshotColor) {
      snapshot.revisionColor = snapshotColor
      if (snapshotRound > 1) snapshot.revisionRound = snapshotRound
    }
    if (project.script?.revisionDate) snapshot.revisionDate = project.script.revisionDate
    onCommand({ type: 'add-snapshot', snapshot })
    setLabel('')
    setNotice(fill(copy.snapshotSaved, { label: trimmed }))
  }

  function advanceRevision() {
    const next = nextRevisionStep(project.script?.revisionColor, project.script?.revisionRound)
    onCommand({
      type: 'set-script-revision',
      revisionColor: next.color,
      revisionRound: next.round,
    })
    setSnapshotColor(next.color)
    setSnapshotRound(next.round)
  }

  function restoreSnapshot(snapshot: Snapshot) {
    if (locked || !project.script) return
    const revised = reviseScript(project, snapshot.fountain)
    onCommand({ type: 'set-script', script: revised.script, scenes: revised.scenes })
    setNotice(fill(copy.snapshotRestored, { label: snapshot.label ?? snapshot.id }))
  }

  const currentColor = project.script?.revisionColor ?? ''
  const currentRound = project.script?.revisionRound ?? 1
  const currentDate = project.script?.revisionDate ?? ''
  const currentBaselineId = project.script?.revisionBaseSnapshotId ?? ''

  return (
    <div id="panel-snapshots" role="tabpanel" aria-labelledby="tab-snapshots" className="snapshots-pane">
      <section className="revision-controls ui-card" aria-label={copy.revisionSettingsHeading}>
        <h3>{copy.revisionSettingsHeading}</h3>
        <div className="ui-prop-item">
          <div className="ui-row-between">
            <label className="ui-prop-label" htmlFor={revColorId}>
              {copy.revisionColorLabel}
            </label>
            <select
              id={revColorId}
              className="ui-select-pill"
              value={currentColor}
              onChange={(event) => {
                const value = event.target.value as RevisionColor | ''
                onCommand({ type: 'set-script-revision', revisionColor: value || null })
              }}
            >
              <option value="">{copy.revisionColorNone}</option>
              {revisionColors.map((color) => (
                <option key={color} value={color}>
                  {revisionColorLabel(color)}
                </option>
              ))}
            </select>
          </div>
          <div className="ui-swatch-row" role="group" aria-label={`${copy.revisionColorLabel} swatches`}>
            <button
              type="button"
              className="ui-chip-btn"
              aria-pressed={currentColor === ''}
              onClick={() => onCommand({ type: 'set-script-revision', revisionColor: null })}
            >
              {copy.revisionColorNone}
            </button>
            {revisionColors.map((color) => (
              <button
                key={color}
                type="button"
                className="ui-swatch-dot ui-rev-dot"
                data-rev={color}
                aria-label={revisionColorLabel(color)}
                aria-pressed={currentColor === color}
                title={revisionColorLabel(color)}
                onClick={() => onCommand({ type: 'set-script-revision', revisionColor: color })}
              />
            ))}
          </div>
        </div>
        <div className="element-form ui-row-flex">
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={revRoundId}>
              {copy.revisionRoundLabel}
            </label>
            <StepperInput
              id={revRoundId}
              value={currentRound}
              min={1}
              step={1}
              ariaLabel={copy.revisionRoundLabel}
              onChange={(next) => {
                const parsedNum = Math.max(1, Math.round(next))
                if (parsedNum === currentRound) return
                onCommand({ type: 'set-script-revision', revisionRound: parsedNum })
              }}
            />
          </div>
          <button type="button" onClick={advanceRevision}>
            {copy.nextRevisionAction}
          </button>
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={revDateId}>
              {copy.revisionDateLabel}
            </label>
            <input
              id={revDateId}
              type="date"
              className="ui-inline-input"
              value={currentDate}
              onChange={(event) => {
                const value = event.target.value
                onCommand({ type: 'set-script-revision', revisionDate: value || null })
              }}
            />
          </div>
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={revBaseId}>
              {copy.revisionBaselineLabel}
            </label>
            <select
              id={revBaseId}
              className="ui-select-pill"
              value={currentBaselineId}
              onChange={(event) => {
                const value = event.target.value
                onCommand({ type: 'set-script-revision', revisionBaseSnapshotId: value || null })
              }}
            >
              <option value="">{copy.revisionBaselineNone}</option>
              {snapshots.map((snapshot, index) => (
                <option key={snapshot.id} value={snapshot.id}>
                  {snapshot.label ?? `Draft ${snapshots.length - index}`}
                </option>
              ))}
            </select>
          </div>
        </div>
        {activeRevision.comparison ? (
          <p className="help" data-testid="revision-pages-summary">
            {activeRevision.comparison.changedPages.length > 0
              ? `${fill(copy.revisionChangedPagesSummary, {
                  count: String(activeRevision.comparison.changedPages.length),
                  pages: activeRevision.comparison.changedPages.length === 1 ? 'page' : 'pages',
                })} (p. ${activeRevision.comparison.changedPages.join(', ')})`
              : copy.revisionNoChangedPages}
          </p>
        ) : null}
      </section>

      <form
        className="element-form ui-quick-add"
        onSubmit={(event) => {
          event.preventDefault()
          saveSnapshot()
        }}
      >
        <label htmlFor={snapLabelId} className="sr-only">
          {copy.snapshotLabel}
        </label>
        <input
          id={snapLabelId}
          type="text"
          className="ui-inline-input"
          placeholder={copy.snapshotLabel}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <label htmlFor={snapColorId} className="sr-only">
          {copy.snapshotRevisionColorLabel}
        </label>
        <select
          id={snapColorId}
          className="ui-select-pill"
          aria-label={copy.snapshotRevisionColorLabel}
          value={snapshotColor}
          onChange={(event) => setSnapshotColor(event.target.value as RevisionColor | '')}
        >
          <option value="">{copy.revisionColorNone}</option>
          {revisionColors.map((color) => (
            <option key={color} value={color}>
              {revisionColorLabel(color)}
            </option>
          ))}
        </select>
        <StepperInput
          id={snapRoundId}
          value={snapshotRound}
          min={1}
          step={1}
          ariaLabel={`${copy.snapshotRevisionColorLabel} ${copy.revisionRoundLabel}`}
          onChange={(next) => {
            const parsedNum = Math.max(1, Math.round(next))
            setSnapshotRound(parsedNum)
          }}
        />
        <button type="submit" className="primary">
          {copy.saveSnapshot}
        </button>
      </form>

      {notice ? (
        <p className="scene-note" role="status">
          {notice}
        </p>
      ) : null}

      {manualSnapshots.length === 0 ? (
        <p>{copy.snapshotsEmpty}</p>
      ) : (
        <ul className="snapshot-list">
          {manualSnapshots.map((snapshot, index) => {
            const title = snapshot.label ?? `Draft ${manualSnapshots.length - index}`
            const isBaseline = currentBaselineId === snapshot.id
            return (
              <li key={snapshot.id} className="snapshot-row">
                <span className="snapshot-title">{title}</span>
                {snapshot.revisionColor ? (
                  <span className="revision-pill" data-rev-color={snapshot.revisionColor}>
                    {revisionColorLabel(snapshot.revisionColor, snapshot.revisionRound)}
                  </span>
                ) : null}
                {snapshot.createdAt ? (
                  <time dateTime={snapshot.createdAt}>
                    {formatSnapshotTime(snapshot.createdAt, project.settings.timeZone)}
                  </time>
                ) : null}
                <button
                  type="button"
                  aria-pressed={isBaseline}
                  onClick={() =>
                    onCommand({
                      type: 'set-script-revision',
                      revisionBaseSnapshotId: isBaseline ? null : snapshot.id,
                    })
                  }
                >
                  {isBaseline ? copy.activeBaselineBadge : copy.useAsBaseline}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveId(snapshot.id)
                    setMode('preview')
                  }}
                >
                  {copy.previewSnapshot}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveId(snapshot.id)
                    setMode('compare')
                  }}
                >
                  {copy.compareSnapshot}
                </button>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => {
                    setActiveId(snapshot.id)
                    setMergeChoices({})
                    setMode('merge')
                  }}
                >
                  Merge scenes
                </button>
                <button type="button" disabled={locked} onClick={() => restoreSnapshot(snapshot)}>
                  {copy.restoreSnapshot}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (activeId === snapshot.id) setActiveId(null)
                    onCommand({ type: 'remove-snapshot', snapshotId: snapshot.id })
                  }}
                >
                  {copy.deleteSnapshot}
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {autoSnapshots.length > 0 ? (
        <details className="time-machine-panel">
          <summary>{`Time Machine — daily auto-checkpoints (${autoSnapshots.length})`}</summary>
          <ul className="snapshot-list">
            {autoSnapshots.map((snapshot) => (
              <li key={snapshot.id} className="snapshot-row">
                <span className="snapshot-title">{snapshot.label ?? 'Auto checkpoint'}</span>
                {snapshot.createdAt ? (
                  <time dateTime={snapshot.createdAt}>
                    {formatSnapshotTime(snapshot.createdAt, project.settings.timeZone)}
                  </time>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setActiveId(snapshot.id)
                    setMode('preview')
                  }}
                >
                  {copy.previewSnapshot}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveId(snapshot.id)
                    setMode('compare')
                  }}
                >
                  {copy.compareSnapshot}
                </button>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => {
                    setActiveId(snapshot.id)
                    setMergeChoices({})
                    setMode('merge')
                  }}
                >
                  Merge scenes
                </button>
                <button type="button" disabled={locked} onClick={() => restoreSnapshot(snapshot)}>
                  {copy.restoreSnapshot}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (activeId === snapshot.id) setActiveId(null)
                    onCommand({ type: 'remove-snapshot', snapshotId: snapshot.id })
                  }}
                >
                  {copy.deleteSnapshot}
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {active && mode === 'preview' ? (
        <section className="editor-preview-panel" aria-label={copy.previewSnapshot}>
          <h3>{active.label ?? copy.previewSnapshot}</h3>
          <ScreenplayPreview blocks={previewBlocks} ink={scriptInk} />
        </section>
      ) : null}

      {active && mode === 'compare' && diff ? (
        <section className="snapshot-diff" aria-label={copy.compareSnapshot}>
          <div className="snapshot-diff-head">
            <h3>{`${active.label ?? copy.snapshotsTab}: ${fill(copy.diffSummary, { added: String(diff.added), removed: String(diff.removed) })}`}</h3>
            <div className="snapshot-diff-controls" role="group" aria-label="Compare layout">
              <button
                type="button"
                aria-pressed={compareLayout === 'side-by-side'}
                onClick={() => setCompareLayout('side-by-side')}
              >
                Side-by-side
              </button>
              <button
                type="button"
                aria-pressed={compareLayout === 'unified'}
                onClick={() => setCompareLayout('unified')}
              >
                Unified
              </button>
            </div>
          </div>
          {diff.added === 0 && diff.removed === 0 ? (
            <p>{copy.diffNoChanges}</p>
          ) : compareLayout === 'side-by-side' ? (
            <div className="diff-side-by-side">
              <div className="diff-side-col">
                <div className="diff-side-col-head">{active.label ?? 'Snapshot'}</div>
                <div className="diff-view">
                  {diff.lines.map((line, index) => (
                    <div
                      key={`old-${index}`}
                      className={`diff-line ${line.kind === 'remove' ? 'diff-remove' : line.kind === 'add' ? 'diff-blank' : 'diff-same'}`}
                    >
                      {line.kind === 'add' ? '\u00A0' : line.text || '\u00A0'}
                    </div>
                  ))}
                </div>
              </div>
              <div className="diff-side-col">
                <div className="diff-side-col-head">Current draft (click line to jump)</div>
                <div className="diff-view">
                  {diff.lines.map((line, index) =>
                    line.kind === 'remove' ? (
                      <div key={`new-${index}`} className="diff-line diff-blank">
                        {'\u00A0'}
                      </div>
                    ) : line.newLine && line.text.trim().length > 0 ? (
                      <button
                        key={`new-${index}`}
                        type="button"
                        className={`diff-line diff-jump-line diff-${line.kind}`}
                        aria-label={`Jump to line ${line.newLine}: ${line.text.trim()}`}
                        onClick={() => onJumpToLine(line.newLine!)}
                      >
                        {line.text}
                      </button>
                    ) : (
                      <div key={`new-${index}`} className={`diff-line diff-${line.kind}`}>
                        {'\u00A0'}
                      </div>
                    ),
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="diff-view">
              {diff.lines.map((line, index) => {
                const prefix = line.kind === 'add' ? '+ ' : line.kind === 'remove' ? '- ' : '  '
                if (line.newLine && line.text.trim().length > 0) {
                  return (
                    <button
                      key={index}
                      type="button"
                      className={`diff-line diff-jump-line diff-${line.kind}`}
                      aria-label={`Jump to line ${line.newLine}: ${line.text.trim()}`}
                      onClick={() => onJumpToLine(line.newLine!)}
                    >
                      {`${prefix}${line.text}`}
                    </button>
                  )
                }
                return (
                  <div key={index} className={`diff-line diff-${line.kind}`}>
                    {`${prefix}${line.text}` || '\u00A0'}
                  </div>
                )
              })}
            </div>
          )}
        </section>
      ) : null}

      {active && mode === 'merge' && sceneComparison ? (
        <section className="snapshot-merge" aria-label="Merge scenes">
          <div className="snapshot-diff-head">
            <h3>{`Cherry-pick merge with "${active.label ?? copy.snapshotsTab}"`}</h3>
            <div className="snapshot-diff-controls">
              <button type="button" className="primary" disabled={locked} onClick={applyCherryPickMerge}>
                Apply merged draft
              </button>
              <button type="button" onClick={() => setMode(null)}>
                Cancel
              </button>
            </div>
          </div>
          {sceneComparison.items.length === 0 ? (
            <p>{copy.cardsEmpty}</p>
          ) : (
            <ul className="merge-scene-list">
              {sceneComparison.items.map((item) => {
                const choice = mergeChoices[item.index] ?? 'current'
                return (
                  <li key={`${item.index}-${item.heading}`} className="merge-scene-row" data-status={item.status}>
                    <div className="merge-scene-info">
                      <strong>{item.heading}</strong>
                      <span className="merge-status-badge" data-status={item.status}>
                        {item.status === 'same'
                          ? 'Unchanged'
                          : item.status === 'modified'
                            ? 'Modified'
                            : item.status === 'current-only'
                              ? 'Current only'
                              : 'Snapshot only'}
                      </span>
                    </div>
                    {item.status !== 'same' ? (
                      <div className="merge-scene-picks" role="group" aria-label={`Version for ${item.heading}`}>
                        <button
                          type="button"
                          aria-pressed={choice === 'current'}
                          onClick={() => setMergeChoices((prev) => ({ ...prev, [item.index]: 'current' }))}
                        >
                          {item.status === 'snapshot-only' ? 'Omit scene' : 'Keep current'}
                        </button>
                        <button
                          type="button"
                          aria-pressed={choice === 'snapshot'}
                          onClick={() => setMergeChoices((prev) => ({ ...prev, [item.index]: 'snapshot' }))}
                        >
                          {item.status === 'current-only' ? 'Drop scene' : 'Use snapshot'}
                        </button>
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  )
}

const ScreenplayPreview = memo(function ScreenplayPreview({
  blocks,
  ink,
  changedLines,
}: {
  blocks: PreviewBlock[]
  ink: ScriptInkMode
  changedLines?: ReadonlySet<number>
}) {
  return (
    <div className="screenplay-preview" data-ink={ink}>
      {blocks.map((block, index) => {
        const changed =
          block.kind !== 'page_marker' && hasChangedLineInRange(changedLines, block.lineStart, block.lineEnd)
        switch (block.kind) {
          case 'scene_heading':
            return (
              <p
                key={index}
                id={`preview-scene-${block.sceneIndex}`}
                className="sp-heading sp-line"
                data-changed={changed ? 'true' : undefined}
              >
                {block.number ? <span className="sp-scene-num">{block.number} </span> : null}
                {block.text}
                {changed ? <ChangeBar /> : null}
              </p>
            )
          case 'action':
            return (
              <p key={index} className="sp-action sp-line" data-changed={changed ? 'true' : undefined}>
                <EmphasisText text={block.text} />
                {changed ? <ChangeBar /> : null}
              </p>
            )
          case 'dialogue':
            return <DialogueView key={index} block={block.block} changedLines={changedLines} />
          case 'dual_dialogue':
            return (
              <div key={index} className="sp-dual" data-changed={changed ? 'true' : undefined}>
                <DialogueView block={block.left} changedLines={changedLines} />
                <DialogueView block={block.right} changedLines={changedLines} />
              </div>
            )
          case 'transition':
            return (
              <p key={index} className="sp-transition sp-line" data-changed={changed ? 'true' : undefined}>
                {block.text}
                {changed ? <ChangeBar /> : null}
              </p>
            )
          case 'centered':
            return (
              <p key={index} className="sp-centered sp-line" data-changed={changed ? 'true' : undefined}>
                <EmphasisText text={block.text} />
                {changed ? <ChangeBar /> : null}
              </p>
            )
          case 'section':
            return (
              <p
                key={index}
                className="sp-section sp-line"
                data-depth={String(block.depth)}
                data-changed={changed ? 'true' : undefined}
              >
                {block.text}
                {changed ? <ChangeBar /> : null}
              </p>
            )
          case 'synopsis':
            return (
              <p key={index} className="sp-synopsis sp-line" data-changed={changed ? 'true' : undefined}>
                {block.text}
                {changed ? <ChangeBar /> : null}
              </p>
            )
          case 'page_break':
            return <hr key={index} className="sp-page-break" />
          case 'page_marker':
            return (
              <div key={index} className="sp-page-marker" role="separator">
                <span>{`Page ${block.page}`}</span>
              </div>
            )
        }
      })}
    </div>
  )
})

function ChangeBar() {
  return (
    <span className="sp-change-bar" aria-label="Revised">
      *
    </span>
  )
}

function DialogueView({
  block,
  changedLines,
}: {
  block: DialogueBlock
  changedLines?: ReadonlySet<number>
}) {
  const charChanged = hasChangedLineInRange(changedLines, block.characterLine)
  return (
    <div className="sp-dialogue-group">
      <p className="sp-character sp-line" data-changed={charChanged ? 'true' : undefined}>
        {block.character}
        {charChanged ? <ChangeBar /> : null}
      </p>
      {block.items.map((item, index) => {
        const lineChanged = hasChangedLineInRange(changedLines, item.line)
        return (
          <p
            key={index}
            className={
              item.kind === 'parenthetical' ? 'sp-parenthetical sp-line' : 'sp-dialogue sp-line'
            }
            data-changed={lineChanged ? 'true' : undefined}
          >
            <EmphasisText text={item.text} />
            {lineChanged ? <ChangeBar /> : null}
          </p>
        )
      })}
    </div>
  )
}

function formatRevisionBadgeText(info: ActiveRevisionInfo): string {
  const colorName = info.color ? revisionColorLabel(info.color, info.round) : ''
  const count = info.comparison?.changedPages.length ?? 0
  const detail = info.comparison
    ? count > 0
      ? fill(copy.revisionChangedPagesSummary, {
          count: String(count),
          pages: count === 1 ? 'page' : 'pages',
        })
      : copy.revisionNoChangedPages
    : ''
  if (colorName && detail) return fill(copy.revisionHeaderSummary, { color: colorName, detail })
  if (colorName) return `${colorName} Revision`
  return detail || 'Revision'
}

function EmphasisText({ text }: { text: string }) {
  const runs = parseEmphasis(text)
  return (
    <>
      {runs.map((run, index) => {
        if (run.bold && run.italic) return <strong key={index}><em>{run.text}</em></strong>
        if (run.bold) return <strong key={index}>{run.text}</strong>
        if (run.italic) return <em key={index}>{run.text}</em>
        if (run.underline) return <u key={index}>{run.text}</u>
        return <span key={index}>{run.text}</span>
      })}
    </>
  )
}

function countNewlines(text: string): number {
  let count = 0
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) count += 1
  }
  return count
}

function elementKindLabel(kind: ReturnType<typeof classifyCursorLine>['kind']): string {
  switch (kind) {
    case 'scene-heading':
      return 'Scene Heading'
    case 'action':
      return 'Action'
    case 'character':
      return 'Character'
    case 'parenthetical':
      return 'Parenthetical'
    case 'dialogue':
      return 'Dialogue'
    case 'transition':
      return 'Transition'
    case 'note':
      return 'Inline Note'
    case 'title-page':
      return 'Title Page'
    case 'blank':
      return 'Blank Line'
  }
}

function formatStats(stats: ReturnType<typeof computeScriptStats>): string {
  const pages = `${stats.pages} ${stats.pages === 1 ? 'page' : 'pages'}`
  const mins = `~${stats.estimatedMinutes} min`
  const words = `${stats.words} words`
  const scenes = `${stats.scenes} ${stats.scenes === 1 ? 'scene' : 'scenes'}`
  const chars = `${stats.characters} ${stats.characters === 1 ? 'character' : 'characters'}`
  return `${pages} · ${mins} · ${words} · ${scenes} · ${chars}`
}

function formatMatchSnippet(text: string, start: number, end: number): string {
  const from = Math.max(0, start - 14)
  const to = Math.min(text.length, end + 14)
  const raw = text.slice(from, to).replace(/\s+/g, ' ').trim()
  return `${from > 0 ? '…' : ''}${raw}${to < text.length ? '…' : ''}`
}

function paperTone(intExt: 'INT' | 'EXT' | 'INT/EXT', timeOfDay: string): string {
  const night = /NIGHT|EVENING|DUSK|MIDNIGHT/i.test(timeOfDay)
  if (intExt === 'EXT') return night ? 'ext-night' : 'ext-day'
  return night ? 'int-night' : 'int-day'
}

function formatSnapshotTime(iso: string, timeZone: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }
  try {
    return new Intl.DateTimeFormat(undefined, { ...options, timeZone }).format(date)
  } catch {
    return new Intl.DateTimeFormat(undefined, options).format(date)
  }
}
