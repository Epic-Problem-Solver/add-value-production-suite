import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  newId,
  type AtomicCommand,
  type Command,
  type FieldIdea,
  type FieldIdeaKind,
  type FieldVoiceMemo,
  type Project,
} from '../model'
import { copy } from './copy'
import { contributeContextMenu, copyTextToClipboard } from './context-menu'
import {
  deriveIdeaTitle,
  extractInlineTags,
  formatShortTimestamp,
  formatVoiceDuration,
  insertVoiceEmbedAt,
  parseIdeaBodySegments,
  removeVoiceEmbedFromText,
  replaceIdeaTextSegment,
  stripVoiceTokensForPreview,
} from './idea-helpers'
import { MediaPlayer } from './media'
import { storeMediaFile } from './media-store'

function nowMs(): number {
  return Date.now()
}

type RecordingTarget = 'inline' | 'doc'

interface DraftState {
  id: string
  existsInProject: boolean
  kind: FieldIdeaKind
  title: string
  text: string
  sceneId: string
  mediaHash: string | undefined
  voiceMemos: FieldVoiceMemo[]
  dirty: boolean
}

function blankDraft(): DraftState {
  return {
    id: newId(),
    existsInProject: false,
    kind: 'note',
    title: '',
    text: '',
    sceneId: '',
    mediaHash: undefined,
    voiceMemos: [],
    dirty: false,
  }
}

function draftFromIdea(idea: FieldIdea): DraftState {
  return {
    id: idea.id,
    existsInProject: true,
    kind: idea.kind,
    title: idea.title,
    text: idea.text,
    sceneId: idea.sceneId ?? '',
    mediaHash: idea.mediaHash,
    voiceMemos: idea.voiceMemos ? idea.voiceMemos.map((memo) => ({ ...memo })) : [],
    dirty: false,
  }
}

function AutoGrowTextarea({
  value,
  placeholder,
  ariaLabel,
  minRows,
  textareaRef,
  onChange,
  onSelectOffset,
  onBlur,
  onKeyDown,
}: {
  value: string
  placeholder?: string
  ariaLabel: string
  minRows: number
  textareaRef?: (node: HTMLTextAreaElement | null) => void
  onChange: (next: string, cursor: number) => void
  onSelectOffset: (cursor: number) => void
  onBlur: () => void
  onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void
}) {
  const localRef = useRef<HTMLTextAreaElement | null>(null)

  useLayoutEffect(() => {
    const el = localRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value])

  return (
    <textarea
      ref={(node) => {
        localRef.current = node
        textareaRef?.(node)
      }}
      className="idea-body-textarea"
      rows={minRows}
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onChange={(event) => onChange(event.target.value, event.target.selectionStart ?? event.target.value.length)}
      onSelect={(event) => onSelectOffset(event.currentTarget.selectionStart ?? value.length)}
      onClick={(event) => onSelectOffset(event.currentTarget.selectionStart ?? value.length)}
      onKeyUp={(event) => onSelectOffset(event.currentTarget.selectionStart ?? value.length)}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    />
  )
}

export function IdeaCapture({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  const [draft, setDraft] = useState<DraftState>(() => blankDraft())
  const draftRef = useRef<DraftState>(draft)

  useEffect(() => {
    draftRef.current = draft
  }, [draft])

  const [docsOpenDesktop, setDocsOpenDesktop] = useState(true)
  const [docsOpenMobile, setDocsOpenMobile] = useState(false)
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false)
  const [sceneMenuOpen, setSceneMenuOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')

  const [recordingTarget, setRecordingTarget] = useState<RecordingTarget | null>(null)
  const [recordingSeconds, setRecordingSeconds] = useState(0)

  const headerInputRef = useRef<HTMLInputElement | null>(null)
  const bodyRefs = useRef<Map<number, HTMLTextAreaElement>>(new Map())
  const cursorOffsetRef = useRef<number>(0)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const recordingStartRef = useRef<number>(0)
  const recordingCancelledRef = useRef<boolean>(false)
  const recordingTargetRef = useRef<RecordingTarget>('inline')
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const fileImportTargetRef = useRef<RecordingTarget>('inline')
  const saveTimerRef = useRef<number | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)

  const ideas = useMemo(() => {
    const list = (project?.ideas ?? []).filter((idea) => idea.kind === 'note' || idea.kind === 'voice')
    return [...list].sort((a, b) => (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt))
  }, [project?.ideas])

  const standaloneVoiceDocs = useMemo(
    () => ideas.filter((idea) => idea.kind === 'voice' && Boolean(idea.mediaHash)),
    [ideas],
  )

  const sceneById = useMemo(
    () => new Map((project?.scenes ?? []).map((scene) => [scene.id, scene])),
    [project?.scenes],
  )

  const ideaById = useMemo(() => new Map(ideas.map((idea) => [idea.id, idea])), [ideas])

  // Close popovers when clicking outside or pressing Escape
  useEffect(() => {
    if (!voiceMenuOpen && !sceneMenuOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (popoverRef.current && popoverRef.current.contains(event.target as Node)) return
      setVoiceMenuOpen(false)
      setSceneMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setVoiceMenuOpen(false)
        setSceneMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [voiceMenuOpen, sceneMenuOpen])

  // Sync external updates (e.g. undo/redo or delete) when local draft isn't dirty
  useEffect(() => {
    const current = draftRef.current
    if (!current.existsInProject) return
    const remote = ideaById.get(current.id)
    if (!remote) {
      setDraft(blankDraft())
      setSaveState('idle')
      return
    }
    if (!current.dirty) {
      const remoteMemos = JSON.stringify(remote.voiceMemos ?? [])
      const localMemos = JSON.stringify(current.voiceMemos)
      if (
        remote.title !== current.title ||
        remote.text !== current.text ||
        (remote.sceneId ?? '') !== current.sceneId ||
        remote.mediaHash !== current.mediaHash ||
        remote.kind !== current.kind ||
        remoteMemos !== localMemos
      ) {
        setDraft(draftFromIdea(remote))
      }
    }
  }, [ideaById])

  const commitDraft = useCallback(
    (candidate: DraftState, extraCommands: AtomicCommand[] = []): DraftState => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }
      const hasVoice = Boolean(candidate.mediaHash) || candidate.voiceMemos.length > 0
      const resolvedTitle = deriveIdeaTitle(candidate.title, candidate.text, candidate.kind, hasVoice)
      if (!resolvedTitle && candidate.text.trim().length === 0 && !hasVoice) {
        return candidate
      }

      const now = new Date().toISOString()
      const tags = extractInlineTags(candidate.text)
      const commands: AtomicCommand[] = [...extraCommands]

      if (!candidate.existsInProject) {
        const titleToSave = resolvedTitle || 'Untitled idea'
        commands.push({
          type: 'add-idea',
          idea: {
            id: candidate.id,
            kind: candidate.kind,
            title: titleToSave,
            text: candidate.text,
            ...(candidate.sceneId ? { sceneId: candidate.sceneId } : {}),
            ...(candidate.mediaHash ? { mediaHash: candidate.mediaHash } : {}),
            ...(candidate.voiceMemos.length > 0 ? { voiceMemos: candidate.voiceMemos } : {}),
            tags,
            createdAt: now,
            updatedAt: now,
          },
        })
      } else {
        const titleToSave = resolvedTitle || 'Untitled idea'
        commands.push({
          type: 'update-idea',
          ideaId: candidate.id,
          patch: {
            kind: candidate.kind,
            title: titleToSave,
            text: candidate.text,
            sceneId: candidate.sceneId ? candidate.sceneId : null,
            mediaHash: candidate.mediaHash ?? null,
            voiceMemos: candidate.voiceMemos.length > 0 ? candidate.voiceMemos : null,
            tags,
            updatedAt: now,
          },
        })
      }

      if (commands.length > 0) {
        onCommand(commands.length === 1 ? commands[0]! : { type: 'batch', commands })
      }
      setSaveState('saved')
      return {
        ...candidate,
        existsInProject: true,
        dirty: false,
      }
    },
    [onCommand],
  )

  const scheduleSave = useCallback(
    (next: DraftState) => {
      setSaveState('saving')
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null
        const committed = commitDraft(draftRef.current)
        draftRef.current = committed
        setDraft(committed)
      }, 600)
      void next
    },
    [commitDraft],
  )

  const flushSave = useCallback(() => {
    if (!draftRef.current.dirty) return
    const committed = commitDraft(draftRef.current)
    draftRef.current = committed
    setDraft(committed)
  }, [commitDraft])

  // Flush unsaved edits on unmount and stop any active recorder
  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }
      if (draftRef.current.dirty) {
        commitDraft(draftRef.current)
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recordingCancelledRef.current = true
        recorderRef.current.stop()
      }
    }
  }, [commitDraft])

  // Live recording timer
  useEffect(() => {
    if (!recordingTarget) return
    const interval = window.setInterval(() => {
      setRecordingSeconds(Math.max(0, Math.round((nowMs() - recordingStartRef.current) / 1000)))
    }, 500)
    return () => window.clearInterval(interval)
  }, [recordingTarget])

  if (!project) {
    return (
      <div className="guided-empty-card">
        <p>{copy.ideasEmptyProject}</p>
        <a className="button-link primary" href="#/home">
          {copy.openProjectsHome}
        </a>
      </div>
    )
  }

  function updateDraft(updater: (prev: DraftState) => DraftState, immediate = false) {
    const next = { ...updater(draftRef.current), dirty: true }
    draftRef.current = next
    if (immediate) {
      const committed = commitDraft(next)
      draftRef.current = committed
      setDraft(committed)
    } else {
      setDraft(next)
      scheduleSave(next)
    }
  }

  function startNewNote() {
    flushSave()
    const fresh = blankDraft()
    draftRef.current = fresh
    setDraft(fresh)
    cursorOffsetRef.current = 0
    setSaveState('idle')
    setDocsOpenMobile(false)
    setNotice('')
    window.requestAnimationFrame(() => headerInputRef.current?.focus())
  }

  function openIdea(idea: FieldIdea) {
    if (idea.id === draftRef.current.id && draftRef.current.existsInProject) {
      setDocsOpenMobile(false)
      return
    }
    flushSave()
    const loaded = draftFromIdea(idea)
    draftRef.current = loaded
    setDraft(loaded)
    cursorOffsetRef.current = loaded.text.length
    setSaveState('saved')
    setDocsOpenMobile(false)
    setNotice('')
  }

  function deleteActiveIdea() {
    const current = draftRef.current
    if (!current.existsInProject) {
      startNewNote()
      return
    }
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    onCommand({ type: 'remove-idea', ideaId: current.id })
    const remaining = ideas.filter((item) => item.id !== current.id)
    const next = remaining[0] ? draftFromIdea(remaining[0]) : blankDraft()
    draftRef.current = next
    setDraft(next)
    setSaveState(remaining[0] ? 'saved' : 'idle')
    setNotice('Note removed.')
  }

  async function persistAudioAsVoice(
    file: File,
    target: RecordingTarget,
    durationSec?: number,
    explicitLabel?: string,
  ) {
    const stored = await storeMediaFile(file, 'voice.webm')
    const mediaCmd: AtomicCommand = { type: 'add-media', hash: stored.hash, media: stored.media }
    const now = new Date().toISOString()

    if (target === 'doc') {
      flushSave()
      const docId = newId()
      const docTitle = explicitLabel?.trim() || `Voice memo · ${formatShortTimestamp(now) || 'clip'}`
      const nextDraft: DraftState = {
        id: docId,
        existsInProject: false,
        kind: 'voice',
        title: docTitle,
        text: '',
        sceneId: '',
        mediaHash: stored.hash,
        voiceMemos: [],
        dirty: true,
      }
      const committed = commitDraft(nextDraft, [mediaCmd])
      draftRef.current = committed
      setDraft(committed)
      setDocsOpenMobile(false)
      setNotice('Voice memo saved as separate doc.')
      return
    }

    // Implant into current text doc at cursor offset
    const memoId = newId()
    const memo: FieldVoiceMemo = {
      id: memoId,
      mediaHash: stored.hash,
      label: explicitLabel?.trim() || `Voice memo · ${formatShortTimestamp(now) || 'clip'}`,
      ...(durationSec !== undefined && durationSec > 0 ? { durationSec } : {}),
      createdAt: now,
    }
    const current = draftRef.current
    const { text: nextText, nextCursor } = insertVoiceEmbedAt(current.text, cursorOffsetRef.current, memoId)
    cursorOffsetRef.current = nextCursor
    const nextDraft: DraftState = {
      ...current,
      text: nextText,
      voiceMemos: [...current.voiceMemos, memo],
      dirty: true,
    }
    const committed = commitDraft(nextDraft, [mediaCmd])
    draftRef.current = committed
    setDraft(committed)
    setNotice('Voice memo implanted in note.')
  }

  function implantExistingVoiceDoc(voiceDoc: FieldIdea) {
    if (!voiceDoc.mediaHash) return
    setVoiceMenuOpen(false)
    const now = new Date().toISOString()
    const memoId = newId()
    const memo: FieldVoiceMemo = {
      id: memoId,
      mediaHash: voiceDoc.mediaHash,
      label: voiceDoc.title,
      createdAt: voiceDoc.createdAt || now,
    }
    const current = draftRef.current
    const { text: nextText, nextCursor } = insertVoiceEmbedAt(current.text, cursorOffsetRef.current, memoId)
    cursorOffsetRef.current = nextCursor
    updateDraft(
      (prev) => ({
        ...prev,
        text: nextText,
        voiceMemos: [...prev.voiceMemos, memo],
      }),
      true,
    )
    setNotice(`Implanted "${voiceDoc.title}".`)
  }

  function promoteMemoToSeparateDoc(memo: FieldVoiceMemo) {
    flushSave()
    const docId = newId()
    const title = memo.label?.trim() || `Voice memo · ${formatShortTimestamp(memo.createdAt) || 'clip'}`
    const nextDraft: DraftState = {
      id: docId,
      existsInProject: false,
      kind: 'voice',
      title,
      text: '',
      sceneId: draftRef.current.sceneId,
      mediaHash: memo.mediaHash,
      voiceMemos: [],
      dirty: true,
    }
    const committed = commitDraft(nextDraft)
    draftRef.current = committed
    setDraft(committed)
    setNotice('Opened voice memo as separate doc.')
  }

  function removeImplantedMemo(memoId: string) {
    updateDraft(
      (prev) => ({
        ...prev,
        text: removeVoiceEmbedFromText(prev.text, memoId),
        voiceMemos: prev.voiceMemos.filter((memo) => memo.id !== memoId),
      }),
      true,
    )
    setNotice('Voice clip removed from note.')
  }

  async function startRecording(target: RecordingTarget) {
    setVoiceMenuOpen(false)
    if (recordingTarget) {
      stopRecording(false)
      return
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setNotice('Microphone recording is unavailable in this browser. You can still import an audio file.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      chunksRef.current = []
      recordingCancelledRef.current = false
      recordingTargetRef.current = target
      recordingStartRef.current = nowMs()

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        if (recordingCancelledRef.current) {
          setNotice('Recording cancelled.')
          return
        }
        const durationSec = Math.max(1, Math.round((nowMs() - recordingStartRef.current) / 1000))
        const mime = recorder.mimeType && recorder.mimeType.startsWith('audio/') ? recorder.mimeType : 'audio/webm'
        const blob = new Blob(chunksRef.current, { type: mime })
        const file = new File([blob], `voice-${nowMs()}.webm`, { type: mime })
        void persistAudioAsVoice(file, recordingTargetRef.current, durationSec)
      }

      recorderRef.current = recorder
      recorder.start()
      setRecordingTarget(target)
      setRecordingSeconds(0)
      setNotice('')
    } catch {
      setNotice('Microphone permission was declined.')
    }
  }

  function stopRecording(cancel: boolean) {
    recordingCancelledRef.current = cancel
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
    setRecordingTarget(null)
    setRecordingSeconds(0)
  }

  function triggerAudioImport(target: RecordingTarget) {
    setVoiceMenuOpen(false)
    fileImportTargetRef.current = target
    fileInputRef.current?.click()
  }

  function insertLinePrefix(prefix: string) {
    const current = draftRef.current
    const offset = Math.max(0, Math.min(cursorOffsetRef.current, current.text.length))
    const lineStart = current.text.lastIndexOf('\n', Math.max(0, offset - 1)) + 1
    const nextText = `${current.text.slice(0, lineStart)}${prefix}${current.text.slice(lineStart)}`
    cursorOffsetRef.current = offset + prefix.length
    updateDraft((prev) => ({ ...prev, text: nextText }))
  }

  const segments = parseIdeaBodySegments(draft.text, draft.voiceMemos)
  const linkedScene = draft.sceneId ? sceneById.get(draft.sceneId) : undefined

  const toolbarContent = (
    <div
      className="idea-toolbar"
      role="toolbar"
      aria-label={copy.captureToolbarLabel}
      ref={popoverRef}
    >
      {recordingTarget ? (
        <div className="idea-recording-bar" role="status" aria-live="polite">
          <span className="idea-rec-dot" aria-hidden="true" />
          <span className="idea-rec-label">
            {recordingTarget === 'doc' ? copy.captureRecordingDoc : copy.captureRecordingInline}
          </span>
          <span className="idea-rec-timer">{formatVoiceDuration(recordingSeconds)}</span>
          <div className="idea-rec-actions">
            <button type="button" className="idea-tool-btn" onClick={() => stopRecording(true)}>
              {copy.captureCancelRecording}
            </button>
            <button type="button" className="idea-tool-btn primary" onClick={() => stopRecording(false)}>
              {copy.captureStopVoice}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="idea-toolbar-group">
            <button
              type="button"
              className="idea-tool-btn idea-docs-toggle-desktop"
              aria-pressed={docsOpenDesktop}
              onClick={() => setDocsOpenDesktop((open) => !open)}
              title={`${copy.captureDocsLabel} (${ideas.length})`}
            >
              <svg className="idea-tool-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <rect x="3" y="3.5" width="14" height="13" rx="2" />
                <line x1="8" y1="3.5" x2="8" y2="16.5" />
              </svg>
              <span>{`${copy.captureDocsLabel} (${ideas.length})`}</span>
            </button>

            <button
              type="button"
              className="idea-tool-btn idea-docs-toggle-mobile"
              aria-pressed={docsOpenMobile}
              onClick={() => {
                flushSave()
                setDocsOpenMobile((open) => !open)
              }}
            >
              <svg className="idea-tool-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <line x1="4" y1="6" x2="16" y2="6" />
                <line x1="4" y1="10" x2="16" y2="10" />
                <line x1="4" y1="14" x2="12" y2="14" />
              </svg>
              <span>{`${copy.captureDocsLabel} (${ideas.length})`}</span>
            </button>

            <button type="button" className="idea-tool-btn" onClick={startNewNote} title={copy.captureNewNote}>
              <svg className="idea-tool-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <line x1="10" y1="4.5" x2="10" y2="15.5" />
                <line x1="4.5" y1="10" x2="15.5" y2="10" />
              </svg>
              <span>{copy.captureNewNote}</span>
            </button>
          </div>

          <div className="idea-toolbar-group idea-toolbar-voice">
            <button
              type="button"
              className="idea-tool-btn"
              onClick={() => void startRecording('inline')}
              title={copy.captureImplantVoice}
            >
              <svg className="idea-tool-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <rect x="7.5" y="3" width="5" height="9" rx="2.5" />
                <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0" />
                <line x1="10" y1="15" x2="10" y2="17.5" />
              </svg>
              <span>{copy.captureImplantVoice}</span>
            </button>

            <button
              type="button"
              className="idea-tool-btn"
              onClick={() => void startRecording('doc')}
              title={copy.captureNewVoiceDoc}
            >
              <svg className="idea-tool-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="M5 3.5h7l3 3v10H5z" />
                <path d="M8.5 11.5v-3" />
                <path d="M10.5 12.5v-5" />
                <path d="M12.5 11v-2" />
              </svg>
              <span>{copy.captureNewVoiceDoc}</span>
            </button>

            <div className="idea-popover-wrap">
              <button
                type="button"
                className="idea-tool-btn idea-tool-btn-icon"
                aria-label={copy.captureVoiceMenuLabel}
                aria-expanded={voiceMenuOpen}
                onClick={() => {
                  setSceneMenuOpen(false)
                  setVoiceMenuOpen((open) => !open)
                }}
              >
                <svg className="idea-tool-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <circle cx="5" cy="10" r="1.2" fill="currentColor" />
                  <circle cx="10" cy="10" r="1.2" fill="currentColor" />
                  <circle cx="15" cy="10" r="1.2" fill="currentColor" />
                </svg>
              </button>
              {voiceMenuOpen ? (
                <div className="idea-popover" role="menu" aria-label={copy.captureVoiceMenuLabel}>
                  <button
                    type="button"
                    role="menuitem"
                    className="idea-popover-item"
                    onClick={() => void startRecording('inline')}
                  >
                    {copy.captureImplantVoice}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="idea-popover-item"
                    onClick={() => void startRecording('doc')}
                  >
                    {copy.captureNewVoiceDoc}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="idea-popover-item"
                    onClick={() => triggerAudioImport('inline')}
                  >
                    {copy.captureImportVoiceInline}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="idea-popover-item"
                    onClick={() => triggerAudioImport('doc')}
                  >
                    {copy.captureImportVoiceDoc}
                  </button>
                  {standaloneVoiceDocs.length > 0 ? (
                    <>
                      <div className="idea-popover-divider">{copy.captureImplantExistingVoice}</div>
                      {standaloneVoiceDocs.slice(0, 6).map((voiceDoc) => (
                        <button
                          key={voiceDoc.id}
                          type="button"
                          role="menuitem"
                          className="idea-popover-item"
                          onClick={() => implantExistingVoiceDoc(voiceDoc)}
                        >
                          {voiceDoc.title}
                        </button>
                      ))}
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          <div className="idea-toolbar-group idea-toolbar-format">
            <button
              type="button"
              className="idea-tool-btn idea-tool-btn-icon"
              aria-label="Insert heading"
              title="Heading"
              onClick={() => insertLinePrefix('## ')}
            >
              H
            </button>
            <button
              type="button"
              className="idea-tool-btn idea-tool-btn-icon"
              aria-label="Insert bullet"
              title="Bullet list"
              onClick={() => insertLinePrefix('- ')}
            >
              •
            </button>
            <button
              type="button"
              className="idea-tool-btn idea-tool-btn-icon"
              aria-label="Insert checklist"
              title="Checklist"
              onClick={() => insertLinePrefix('- [ ] ')}
            >
              ☐
            </button>

            {project.scenes.length > 0 ? (
              <div className="idea-popover-wrap">
                <button
                  type="button"
                  className={linkedScene ? 'idea-tool-btn active' : 'idea-tool-btn'}
                  aria-expanded={sceneMenuOpen}
                  onClick={() => {
                    setVoiceMenuOpen(false)
                    setSceneMenuOpen((open) => !open)
                  }}
                  title={copy.captureAttachScene}
                >
                  <span>{linkedScene ? `Sc. ${linkedScene.number}` : 'Scene'}</span>
                </button>
                {sceneMenuOpen ? (
                  <div className="idea-popover" role="menu" aria-label={copy.captureAttachScene}>
                    <button
                      type="button"
                      role="menuitem"
                      className={!draft.sceneId ? 'idea-popover-item active' : 'idea-popover-item'}
                      onClick={() => {
                        setSceneMenuOpen(false)
                        updateDraft((prev) => ({ ...prev, sceneId: '' }), true)
                      }}
                    >
                      {copy.captureNoScene}
                    </button>
                    {project.scenes.map((scene) => (
                      <button
                        key={scene.id}
                        type="button"
                        role="menuitem"
                        className={draft.sceneId === scene.id ? 'idea-popover-item active' : 'idea-popover-item'}
                        onClick={() => {
                          setSceneMenuOpen(false)
                          updateDraft((prev) => ({ ...prev, sceneId: scene.id }), true)
                        }}
                      >
                        {`${scene.number} · ${scene.heading}`}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="idea-toolbar-group idea-toolbar-right">
            {saveState === 'saved' && draft.existsInProject ? (
              <span className="idea-save-pill" aria-live="polite">
                {copy.captureSavedStatus}
              </span>
            ) : null}
            {draft.existsInProject ? (
              <button
                type="button"
                className="idea-tool-btn idea-tool-btn-danger"
                aria-label={copy.captureDeleteDoc}
                title={copy.captureDeleteDoc}
                onClick={deleteActiveIdea}
              >
                <svg className="idea-tool-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M4.5 6h11" />
                  <path d="M7.5 6V4.5h5V6" />
                  <path d="M6.5 6l.7 10h5.6l.7-10" />
                </svg>
              </button>
            ) : null}
          </div>
        </>
      )}
    </div>
  )

  const docsListContent = (
    <aside
      className={docsOpenMobile ? 'idea-sidebar open' : 'idea-sidebar'}
      data-desktop-open={docsOpenDesktop ? 'true' : 'false'}
      aria-label="Captured docs"
    >
      <div className="idea-sidebar-head">
        <div className="idea-sidebar-title-row">
          <h2>{copy.captureDocsLabel}</h2>
          <span className="idea-count-badge">{ideas.length}</span>
        </div>
        <div className="idea-sidebar-actions">
          <button type="button" className="idea-sidebar-new" onClick={startNewNote}>
            +
          </button>
          <button
            type="button"
            className="idea-sidebar-close-mobile"
            onClick={() => setDocsOpenMobile(false)}
          >
            {copy.close}
          </button>
        </div>
      </div>

      {ideas.length === 0 ? (
        <p className="idea-sidebar-empty">{copy.captureEmpty}</p>
      ) : (
        <ul className="idea-doc-list capture-list">
          {ideas.map((idea) => {
            const isSelected = draft.existsInProject && draft.id === idea.id
            const preview = stripVoiceTokensForPreview(idea.text)
            const implantedCount = idea.voiceMemos?.length ?? 0
            const scene = idea.sceneId ? sceneById.get(idea.sceneId) : undefined
            return (
              <li
                key={idea.id}
                className={isSelected ? 'idea-doc-item active' : 'idea-doc-item'}
                onContextMenu={(event) => {
                  contributeContextMenu(event, {
                    contextLabel: idea.title,
                    contextDetail: idea.kind,
                    phase: 'write',
                    groups: [
                      {
                        id: `capture-card-${idea.id}`,
                        items: [
                          {
                            id: `capture-copy-${idea.id}`,
                            label: 'Copy note',
                            icon: 'copy',
                            onSelect: () =>
                              void copyTextToClipboard(
                                [idea.title, stripVoiceTokensForPreview(idea.text)].filter(Boolean).join('\n'),
                              ),
                          },
                          {
                            id: `capture-del-${idea.id}`,
                            label: 'Remove note',
                            icon: 'trash',
                            danger: true,
                            onSelect: () => {
                              if (draftRef.current.id === idea.id) deleteActiveIdea()
                              else onCommand({ type: 'remove-idea', ideaId: idea.id })
                            },
                          },
                        ],
                      },
                    ],
                  })
                }}
              >
                <button
                  type="button"
                  className="idea-doc-btn"
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={() => openIdea(idea)}
                >
                  <div className="idea-doc-row">
                    <strong className="idea-doc-title">{idea.title}</strong>
                    {idea.kind === 'voice' ? (
                      <span className="capture-kind-badge">{copy.captureVoiceDocBadge}</span>
                    ) : implantedCount > 0 ? (
                      <span className="capture-kind-badge">{`${implantedCount} voice`}</span>
                    ) : null}
                  </div>
                  {preview ? <p className="idea-doc-snippet">{preview}</p> : null}
                  {scene || idea.tags.length > 0 ? (
                    <div className="idea-doc-meta">
                      {scene ? <span>{`Sc. ${scene.number}`}</span> : null}
                      {idea.tags.slice(0, 3).map((tag) => (
                        <span key={tag} className="idea-doc-tag">{`#${tag}`}</span>
                      ))}
                    </div>
                  ) : null}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </aside>
  )

  return (
    <div className="idea-workspace">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        className="idea-hidden-file"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          const label = file.name.replace(/\.[^.]+$/, '')
          void persistAudioAsVoice(file, fileImportTargetRef.current, undefined, label)
        }}
      />

      {docsOpenMobile ? (
        <div
          className="idea-mobile-backdrop"
          aria-hidden="true"
          onClick={() => setDocsOpenMobile(false)}
        />
      ) : null}

      {docsListContent}

      <section className="idea-editor-shell" aria-label="Idea editor">
        {toolbarContent}

        {notice ? (
          <p className="idea-notice" role="status">
            {notice}
          </p>
        ) : null}

        <div className="idea-canvas-scroll">
          <article className="idea-page">
            <input
              ref={headerInputRef}
              type="text"
              className="idea-header-input"
              value={draft.title}
              placeholder={copy.captureUntitledPlaceholder}
              aria-label={copy.captureIdeaTitle}
              onChange={(event) => updateDraft((prev) => ({ ...prev, title: event.target.value }))}
              onBlur={flushSave}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === 'ArrowDown') {
                  event.preventDefault()
                  const firstBody = bodyRefs.current.get(0)
                  if (firstBody) {
                    firstBody.focus()
                    firstBody.setSelectionRange(0, 0)
                  }
                }
              }}
            />

            {draft.kind === 'voice' && draft.mediaHash ? (
              <div className="idea-voice-card idea-voice-doc-card" data-voice-doc="true">
                <div className="idea-voice-card-head">
                  <span className="capture-kind-badge">{copy.captureVoiceDocBadge}</span>
                  <span className="idea-voice-card-meta">
                    {formatShortTimestamp(ideaById.get(draft.id)?.createdAt ?? new Date().toISOString())}
                  </span>
                </div>
                <MediaPlayer
                  hash={draft.mediaHash}
                  title={draft.title || copy.captureVoiceDocBadge}
                  className="idea-voice-audio"
                />
              </div>
            ) : null}

            <div className="idea-body-flow">
              {segments.map((segment) => {
                if (segment.kind === 'text') {
                  const isFirst = segment.index === 0
                  const isOnly = segments.length === 1
                  return (
                    <AutoGrowTextarea
                      key={`text-${segment.index}`}
                      value={segment.value}
                      ariaLabel={isFirst ? copy.captureIdeaText : `${copy.captureIdeaText} ${segment.index + 1}`}
                      placeholder={
                        isFirst
                          ? draft.kind === 'voice'
                            ? 'Add transcript or notes for this voice memo…'
                            : copy.captureBodyPlaceholder
                          : ''
                      }
                      minRows={isOnly ? 12 : 2}
                      textareaRef={(node) => {
                        if (node) bodyRefs.current.set(segment.index, node)
                        else bodyRefs.current.delete(segment.index)
                      }}
                      onChange={(nextSegmentValue, localCursor) => {
                        const nextText = replaceIdeaTextSegment(
                          draftRef.current.text,
                          segment.start,
                          segment.end,
                          nextSegmentValue,
                        )
                        cursorOffsetRef.current = segment.start + localCursor
                        updateDraft((prev) => ({ ...prev, text: nextText }))
                      }}
                      onSelectOffset={(localCursor) => {
                        cursorOffsetRef.current = segment.start + localCursor
                      }}
                      onBlur={flushSave}
                      onKeyDown={(event) => {
                        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
                          event.preventDefault()
                          flushSave()
                        } else if (
                          isFirst &&
                          (event.key === 'ArrowUp' || event.key === 'Backspace') &&
                          event.currentTarget.selectionStart === 0 &&
                          event.currentTarget.selectionEnd === 0
                        ) {
                          if (event.key === 'ArrowUp' || event.currentTarget.value.length === 0) {
                            event.preventDefault()
                            const header = headerInputRef.current
                            if (header) {
                              header.focus()
                              header.setSelectionRange(header.value.length, header.value.length)
                            }
                          }
                        }
                      }}
                    />
                  )
                }

                const memo = segment.memo
                if (!memo) return null
                const duration = formatVoiceDuration(memo.durationSec)
                return (
                  <div
                    key={`voice-${memo.id}`}
                    className="idea-voice-card idea-voice-embed"
                    data-voice-memo-id={memo.id}
                  >
                    <div className="idea-voice-card-head">
                      <div className="idea-voice-card-title-group">
                        <span className="capture-kind-badge">{copy.captureImplantedVoiceBadge}</span>
                        <strong className="idea-voice-card-label">
                          {memo.label || copy.captureImplantedVoiceBadge}
                        </strong>
                        {duration ? <span className="idea-voice-card-meta">{duration}</span> : null}
                      </div>
                      <div className="idea-voice-card-actions">
                        <button
                          type="button"
                          className="idea-voice-action-btn"
                          onClick={() => promoteMemoToSeparateDoc(memo)}
                        >
                          {copy.captureOpenAsVoiceDoc}
                        </button>
                        <button
                          type="button"
                          className="idea-voice-action-btn"
                          aria-label={`Remove ${memo.label || 'voice clip'}`}
                          onClick={() => removeImplantedMemo(memo.id)}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                    <MediaPlayer
                      hash={memo.mediaHash}
                      title={memo.label || copy.captureImplantedVoiceBadge}
                      className="idea-voice-audio"
                    />
                  </div>
                )
              })}
            </div>
          </article>
        </div>
      </section>
    </div>
  )
}
