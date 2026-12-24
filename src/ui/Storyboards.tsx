import { lazy, Suspense, useId, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { saveVisualCsv, storyboardCsv } from '../export/visual-csv'
import {
  newId,
  shotSizes,
  type AtomicCommand,
  type Command,
  type Project,
  type Storyboard,
  type StoryboardFrame,
} from '../model'
import { sceneBody } from '../model/tag'
import { loadScriptFont } from '../pdf/script'
import { saveVisualPdf, storyboardPdf, type EmbeddedImage } from '../pdf/visual'
import { getMedia } from '../store/db'
import { copy } from './copy'
import { contributeContextMenu, copyTextToClipboard } from './context-menu'
import { InlineInput } from './controls'
import { AnimaticPlayer } from './AnimaticPlayer'
import { MediaThumb } from './media'
import { storeImageFile } from './media-store'
import { SketchCanvas } from './SketchCanvas'
import { setExporting as markExporting } from './update'

const ClientReviewPanel = __LIVE_SYNC_ENABLED__ ? lazy(() => import('./ClientReviewPanel')) : null

export function Storyboards({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  const boardNameId = useId()
  const [boardName, setBoardName] = useState('')
  const [activeId, setActiveId] = useState('')
  const [filterSceneId, setFilterSceneId] = useState('')
  const [mode, setMode] = useState<'frames' | 'animatic'>('frames')
  const [reviewOpen, setReviewOpen] = useState(false)
  const [sketchFrameId, setSketchFrameId] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [holding, setHolding] = useState(false)
  const busy = useRef(false)

  // Add frame form state
  const [frameNumber, setFrameNumber] = useState('')
  const [frameSceneId, setFrameSceneId] = useState('')
  const [frameTitle, setFrameTitle] = useState('')
  const [frameSize, setFrameSize] = useState<string>(shotSizes[0])
  const [frameNotes, setFrameNotes] = useState('')

  // Script frame tagger state
  const [taggerSceneId, setTaggerSceneId] = useState('')
  const [taggerSize, setTaggerSize] = useState<string>(shotSizes[0])

  const boards = useMemo(() => project?.storyboards ?? [], [project?.storyboards])
  const active: Storyboard | undefined = boards.find((item) => item.id === activeId) ?? boards[0]
  const scenes = useMemo(() => (project?.scenes ?? []).filter((scene) => !scene.omitted), [project?.scenes])
  const sceneById = useMemo(
    () => new Map((project?.scenes ?? []).map((scene) => [scene.id, scene])),
    [project?.scenes],
  )

  const fountain = project?.script?.fountain ?? null
  const pickedTaggerScene = scenes.find((scene) => scene.id === taggerSceneId) ?? scenes[0]
  const taggerLines = useMemo(() => {
    if (fountain === null || !pickedTaggerScene) return []
    return sceneBody(fountain, pickedTaggerScene)
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
  }, [fountain, pickedTaggerScene])

  const visibleFrames = useMemo(() => {
    if (!active) return []
    if (!filterSceneId) return active.frames
    return active.frames.filter((frame) => frame.sceneId === filterSceneId)
  }, [active, filterSceneId])

  if (!project) {
    return (
      <section className="visual-screen">
        <div className="guided-empty-card">
          <p>{copy.storyboardsEmpty}</p>
          <a className="button-link primary" href="#/home">
            {copy.openProjectsHome}
          </a>
        </div>
      </section>
    )
  }

  function createBoard() {
    const trimmed = boardName.trim() || `Storyboard ${boards.length + 1}`
    const id = newId()
    onCommand({ type: 'add-storyboard', storyboard: { id, name: trimmed, frames: [] } })
    setActiveId(id)
    setBoardName('')
  }

  function updateFrames(nextFrames: StoryboardFrame[]) {
    if (!active) return
    onCommand({ type: 'update-storyboard', storyboardId: active.id, patch: { frames: nextFrames } })
  }

  function addManualFrame() {
    if (!active) return
    const nextNumber = frameNumber.trim() || String(active.frames.length + 1)
    const created: StoryboardFrame = {
      id: newId(),
      number: nextNumber,
      title: frameTitle.trim() || `Frame ${nextNumber}`,
      notes: frameNotes.trim(),
      shotSize: frameSize,
    }
    if (frameSceneId) created.sceneId = frameSceneId
    updateFrames([...active.frames, created])
    setFrameNumber('')
    setFrameTitle('')
    setFrameNotes('')
  }

  function addFrameFromLine(line: string) {
    if (!active || !pickedTaggerScene) return
    const nextNumber = String(active.frames.length + 1)
    const created: StoryboardFrame = {
      id: newId(),
      number: nextNumber,
      sceneId: pickedTaggerScene.id,
      title: line.slice(0, 60),
      notes: '',
      shotSize: taggerSize,
      quote: line,
    }
    updateFrames([...active.frames, created])
  }

  async function onBulkUpload(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files ? [...event.target.files] : []
    event.target.value = ''
    if (!active || files.length === 0) return
    const commands: AtomicCommand[] = []
    const added: StoryboardFrame[] = []
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index]!
      const stored = await storeImageFile(file)
      commands.push({ type: 'add-media', hash: stored.hash, media: stored.media })
      const stem = file.name.replace(/\.[^.]+$/, '')
      const frame: StoryboardFrame = {
        id: newId(),
        number: String(active.frames.length + index + 1),
        title: stem,
        notes: '',
        shotSize: shotSizes[0],
        image: stored.hash,
      }
      if (filterSceneId) frame.sceneId = filterSceneId
      added.push(frame)
    }
    commands.push({
      type: 'update-storyboard',
      storyboardId: active.id,
      patch: { frames: [...active.frames, ...added] },
    })
    onCommand({ type: 'batch', commands })
  }

  async function onFrameImage(frameId: string, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!active || !file) return
    const stored = await storeImageFile(file)
    const nextFrames = active.frames.map((frame) => (frame.id === frameId ? { ...frame, image: stored.hash } : frame))
    onCommand({
      type: 'batch',
      commands: [
        { type: 'add-media', hash: stored.hash, media: stored.media },
        { type: 'update-storyboard', storyboardId: active.id, patch: { frames: nextFrames } },
      ],
    })
  }

  async function onFrameSketchSave(frameId: string, file: File) {
    if (!active) return
    const stored = await storeImageFile(file)
    const nextFrames = active.frames.map((frame) => (frame.id === frameId ? { ...frame, image: stored.hash } : frame))
    onCommand({
      type: 'batch',
      commands: [
        { type: 'add-media', hash: stored.hash, media: stored.media },
        { type: 'update-storyboard', storyboardId: active.id, patch: { frames: nextFrames } },
      ],
    })
    setStatus(copy.sketchSaved)
  }

  function moveFrame(frameId: string, delta: -1 | 1) {
    if (!active) return
    const index = active.frames.findIndex((item) => item.id === frameId)
    const target = index + delta
    if (index < 0 || target < 0 || target >= active.frames.length) return
    const next = active.frames.slice()
    const [moved] = next.splice(index, 1)
    if (!moved) return
    next.splice(target, 0, moved)
    updateFrames(next)
  }

  function duplicateFrame(frameId: string) {
    if (!active) return
    const index = active.frames.findIndex((item) => item.id === frameId)
    const source = active.frames[index]
    if (!source) return
    const copied: StoryboardFrame = {
      ...source,
      id: newId(),
      number: `${source.number}A`,
    }
    const next = active.frames.slice()
    next.splice(index + 1, 0, copied)
    updateFrames(next)
  }

  function patchFrame(frameId: string, updater: (frame: StoryboardFrame) => StoryboardFrame) {
    if (!active) return
    updateFrames(active.frames.map((frame) => (frame.id === frameId ? updater(frame) : frame)))
  }

  async function exportPdf() {
    if (!project || !active || busy.current) return
    busy.current = true
    setHolding(true)
    setStatus('')
    markExporting(true)
    const timer = window.setTimeout(() => setStatus(copy.buildingPdf), 1000)
    try {
      const images = new Map<string, EmbeddedImage>()
      for (const frame of active.frames) {
        if (!frame.image || images.has(frame.image)) continue
        const stored = await getMedia(frame.image)
        if (stored) {
          images.set(frame.image, { mime: stored.mime, bytes: new Uint8Array(stored.data) })
        }
      }
      const bytes = await storyboardPdf(project, active, await loadScriptFont(), images)
      const saved = await saveVisualPdf(bytes, project.title, `storyboard ${active.name}`)
      if (saved === 'saved') setStatus(copy.storyboardSaved)
    } catch {
      setStatus(copy.pdfFailed)
    } finally {
      window.clearTimeout(timer)
      busy.current = false
      setHolding(false)
      markExporting(false)
      setStatus((current) => (current === copy.buildingPdf ? '' : current))
    }
  }

  async function exportCsv() {
    if (!project || !active || busy.current) return
    busy.current = true
    setHolding(true)
    setStatus('')
    markExporting(true)
    try {
      const saved = await saveVisualCsv(storyboardCsv(project, active), project.title, `storyboard ${active.name}`)
      if (saved === 'saved') setStatus(copy.storyboardSaved)
    } finally {
      busy.current = false
      setHolding(false)
      markExporting(false)
    }
  }

  return (
    <section className="visual-screen">
      <form
        className={boards.length === 0 ? 'element-form ui-card visual-create-card' : 'ui-quick-add'}
        onSubmit={(event) => {
          event.preventDefault()
          createBoard()
        }}
      >
        <label htmlFor={boardNameId} className={boards.length === 0 ? undefined : 'sr-only'}>
          {copy.storyboardName}
        </label>
        <input
          id={boardNameId}
          type="text"
          value={boardName}
          placeholder={copy.storyboardPlaceholder}
          onChange={(event) => setBoardName(event.target.value)}
        />
        <button type="submit" className="primary">
          {copy.addStoryboard}
        </button>
      </form>

      {boards.length === 0 ? <p>{copy.storyboardsEmpty}</p> : null}

      {active ? (
        <>
          <div className="element-form ui-row-flex">
            <label>
              <span className="ui-inline-label-muted">{copy.selectStoryboard}</span>
              <select
                className="ui-select-pill"
                value={active.id}
                onChange={(event) => setActiveId(event.target.value)}
              >
                {boards.map((board) => (
                  <option key={board.id} value={board.id}>
                    {board.name}
                  </option>
                ))}
              </select>
            </label>
            {scenes.length > 0 ? (
              <label>
                <span className="ui-inline-label-muted">{copy.filterByScene}</span>
                <select
                  className="ui-select-pill"
                  value={filterSceneId}
                  onChange={(event) => setFilterSceneId(event.target.value)}
                >
                  <option value="">{copy.allScenes}</option>
                  {scenes.map((scene) => (
                    <option key={scene.id} value={scene.id}>
                      {`${scene.number} ${scene.heading}`}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <button type="button" disabled={holding} onClick={() => void exportPdf()}>
              {copy.exportStoryboardPdf}
            </button>
            <button type="button" disabled={holding} onClick={() => void exportCsv()}>
              {copy.exportStoryboardCsv}
            </button>
            {ClientReviewPanel ? (
              <button
                type="button"
                aria-pressed={reviewOpen}
                onClick={() => setReviewOpen((open) => !open)}
              >
                {copy.clientReviewButton}
              </button>
            ) : null}
            <button
              type="button"
              className="btn-danger"
              onClick={() => {
                onCommand({ type: 'remove-storyboard', storyboardId: active.id })
                setActiveId('')
              }}
            >
              {copy.deleteStoryboard}
            </button>
          </div>

          {ClientReviewPanel && reviewOpen && project ? (
            <Suspense fallback={null}>
              <ClientReviewPanel
                project={project}
                source={{ kind: 'storyboard', storyboard: active }}
                onClose={() => setReviewOpen(false)}
              />
            </Suspense>
          ) : null}

          <p role="status">{status}</p>

          <div className="call-sheet-tabs" role="tablist" aria-label={copy.selectStoryboard}>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'frames'}
              onClick={() => setMode('frames')}
            >
              {copy.storyboardModeFrames}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'animatic'}
              onClick={() => setMode('animatic')}
            >
              {copy.storyboardModeAnimatic}
            </button>
          </div>

          {mode === 'animatic' ? (
            <AnimaticPlayer project={project} board={active} onCommand={onCommand} onStatus={setStatus} />
          ) : (
            <>
              <form
                className="ui-quick-add"
                onSubmit={(event) => {
                  event.preventDefault()
                  addManualFrame()
                }}
              >
                <label>
                  <span className="sr-only">{copy.frameNumber}</span>
                  <input
                    type="text"
                    className="ui-cell-num"
                    placeholder={copy.frameNumber}
                    value={frameNumber}
                    onChange={(event) => setFrameNumber(event.target.value)}
                  />
                </label>
                {scenes.length > 0 ? (
                  <label>
                    <span className="sr-only">{copy.shotScene}</span>
                    <select
                      className="ui-select-pill"
                      value={frameSceneId}
                      onChange={(event) => setFrameSceneId(event.target.value)}
                    >
                      <option value="">{copy.noScene}</option>
                      {scenes.map((scene) => (
                        <option key={scene.id} value={scene.id}>
                          {`${scene.number} ${scene.heading}`}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label>
                  <span className="sr-only">{copy.frameTitle}</span>
                  <input
                    type="text"
                    placeholder={copy.frameTitle}
                    value={frameTitle}
                    onChange={(event) => setFrameTitle(event.target.value)}
                  />
                </label>
                <label>
                  <span className="sr-only">{copy.shotSize}</span>
                  <select
                    className="ui-select-pill"
                    value={frameSize}
                    onChange={(event) => setFrameSize(event.target.value)}
                  >
                    {shotSizes.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="sr-only">{copy.frameNotes}</span>
                  <input
                    type="text"
                    placeholder={copy.frameNotes}
                    value={frameNotes}
                    onChange={(event) => setFrameNotes(event.target.value)}
                  />
                </label>
                <button type="submit" className="primary">
                  {copy.addFrame}
                </button>
              </form>

              <div className="ui-row-flex">
                <label className="ui-drop-tile">
                  <span>{copy.bulkUploadFrames}</span>
                  <input type="file" accept="image/*" multiple onChange={(event) => void onBulkUpload(event)} />
                </label>
              </div>

              {project.script && scenes.length > 0 ? (
                <details className="editor-tools">
                  <summary>{copy.tagFrameHeading}</summary>
                  <div className="visual-tagger">
                    <div className="ui-row-flex">
                      <label>
                        <span className="ui-inline-label-muted">{copy.shotScene}</span>
                        <select
                          className="ui-select-pill"
                          value={pickedTaggerScene?.id ?? ''}
                          onChange={(event) => setTaggerSceneId(event.target.value)}
                        >
                          {scenes.map((scene) => (
                            <option key={scene.id} value={scene.id}>
                              {`${scene.number} ${scene.heading}`}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="ui-chip-bar" role="group" aria-label={copy.shotSize}>
                        {shotSizes.map((item) => (
                          <button
                            key={item}
                            type="button"
                            className="ui-chip-btn"
                            aria-pressed={taggerSize === item}
                            onClick={() => setTaggerSize(item)}
                          >
                            {item}
                          </button>
                        ))}
                      </div>
                    </div>
                <ul className="script-line-picker" aria-label={copy.pickScriptLine}>
                  {taggerLines.map((line, index) => (
                    <li key={`${pickedTaggerScene?.id}-${index}`} className="script-line-row">
                      <span className="script-line-sample">{line}</span>
                      <button type="button" onClick={() => addFrameFromLine(line)}>
                        {copy.addFrameFromLine}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          ) : null}

          <ol className="storyboard-grid">
            {visibleFrames.map((frame) => {
              const index = active.frames.findIndex((item) => item.id === frame.id)
              const scene = frame.sceneId ? sceneById.get(frame.sceneId) : undefined
              return (
                <li
                  key={frame.id}
                  className="frame-card"
                  onContextMenu={(event) => {
                    contributeContextMenu(event, {
                      contextLabel: `Frame #${frame.number}`,
                      contextDetail: frame.shotSize || 'Storyboard',
                      phase: 'visualize',
                      groups: [
                        {
                          id: `frame-card-${frame.id}`,
                          items: [
                            {
                              id: `frame-sketch-${frame.id}`,
                              label: copy.sketchFrame,
                              icon: 'edit',
                              onSelect: () => setSketchFrameId(frame.id),
                            },
                            {
                              id: `frame-dup-${frame.id}`,
                              label: copy.duplicateFrame,
                              icon: 'duplicate',
                              onSelect: () => duplicateFrame(frame.id),
                            },
                            {
                              id: `frame-up-${frame.id}`,
                              label: copy.moveUp,
                              icon: 'move-up',
                              disabled: index <= 0,
                              onSelect: () => moveFrame(frame.id, -1),
                            },
                            {
                              id: `frame-down-${frame.id}`,
                              label: copy.moveDown,
                              icon: 'move-down',
                              disabled: index >= active.frames.length - 1,
                              onSelect: () => moveFrame(frame.id, 1),
                            },
                            {
                              id: `frame-copy-${frame.id}`,
                              label: 'Copy frame title',
                              icon: 'copy',
                              onSelect: () =>
                                void copyTextToClipboard(
                                  [`#${frame.number}`, frame.title, frame.notes].filter(Boolean).join(' — '),
                                ),
                            },
                            {
                              id: `frame-del-${frame.id}`,
                              label: copy.deleteFrame,
                              icon: 'trash',
                              danger: true,
                              onSelect: () =>
                                updateFrames(active.frames.filter((entry) => entry.id !== frame.id)),
                            },
                          ],
                        },
                      ],
                    })
                  }}
                >
                  <div className="frame-image-box">
                    {frame.image ? (
                      <MediaThumb
                        hash={frame.image}
                        alt={frame.title || `Frame ${frame.number}`}
                        className="frame-thumb"
                      />
                    ) : (
                      <span className="help">{`#${frame.number}`}</span>
                    )}
                  </div>
                  <div className="frame-meta">
                    <div className="shot-card-header">
                      <span className="shot-badge">{frame.number}</span>
                      <select
                        className="ui-select-pill"
                        aria-label={`${copy.shotSize} ${frame.number}`}
                        value={frame.shotSize}
                        onChange={(event) =>
                          patchFrame(frame.id, (current) => ({ ...current, shotSize: event.target.value }))
                        }
                      >
                        {shotSizes.map((item) => (
                          <option key={item} value={item}>
                            {item}
                          </option>
                        ))}
                      </select>
                      {scene ? <span className="help">{`Sc ${scene.number}`}</span> : null}
                    </div>
                    <InlineInput
                      className="ui-inline-title"
                      ariaLabel={`Edit title for frame ${frame.number}`}
                      placeholder={copy.frameTitle}
                      value={frame.title}
                      onCommit={(next) => {
                        const trimmed = next.trim()
                        if (!trimmed) return
                        patchFrame(frame.id, (current) => ({ ...current, title: trimmed }))
                      }}
                    />
                    {frame.quote ? <p className="help">{`“${frame.quote}”`}</p> : null}
                    <label>
                      <span className="sr-only">{copy.frameNotes}</span>
                      <InlineInput
                        ariaLabel={`${copy.frameNotes} ${frame.number}`}
                        placeholder={copy.frameNotes}
                        value={frame.notes}
                        onCommit={(next) =>
                          patchFrame(frame.id, (current) => ({ ...current, notes: next }))
                        }
                      />
                    </label>
                    <label className="ui-drop-tile">
                      <span>{frame.image ? `Replace ${copy.frameImage.toLowerCase()}` : copy.frameImage}</span>
                      <input
                        type="file"
                        accept="image/*"
                        aria-label={`${copy.frameImage} ${frame.number}`}
                        onChange={(event) => void onFrameImage(frame.id, event)}
                      />
                    </label>
                  </div>
                  <div className="shot-card-actions">
                    <button
                      type="button"
                      aria-label={`${copy.sketchFrame} ${frame.number}`}
                      onClick={() => setSketchFrameId(frame.id)}
                    >
                      {copy.sketchFrame}
                    </button>
                    <button
                      type="button"
                      disabled={index <= 0}
                      aria-label={`${copy.moveUp} ${frame.number}`}
                      onClick={() => moveFrame(frame.id, -1)}
                    >
                      {copy.moveUp}
                    </button>
                    <button
                      type="button"
                      disabled={index < 0 || index >= active.frames.length - 1}
                      aria-label={`${copy.moveDown} ${frame.number}`}
                      onClick={() => moveFrame(frame.id, 1)}
                    >
                      {copy.moveDown}
                    </button>
                    <button
                      type="button"
                      aria-label={`${copy.duplicateFrame} ${frame.number}`}
                      onClick={() => duplicateFrame(frame.id)}
                    >
                      {copy.duplicateFrame}
                    </button>
                    <button
                      type="button"
                      aria-label={`${copy.deleteFrame} ${frame.number}`}
                      onClick={() => updateFrames(active.frames.filter((item) => item.id !== frame.id))}
                    >
                      {copy.deleteFrame}
                    </button>
                  </div>
                </li>
              )
            })}
          </ol>
            </>
          )}
        </>
      ) : null}
      {active && sketchFrameId
        ? (() => {
            const index = active.frames.findIndex((item) => item.id === sketchFrameId)
            const target = index >= 0 ? active.frames[index] : undefined
            if (!target) return null
            const previousHash = index > 0 ? active.frames[index - 1]?.image : undefined
            const nextHash = index < active.frames.length - 1 ? active.frames[index + 1]?.image : undefined
            return (
              <SketchCanvas
                key={target.id}
                frame={target}
                previousImageHash={previousHash}
                nextImageHash={nextHash}
                hasPrevFrame={index > 0}
                hasNextFrame={index < active.frames.length - 1}
                onStepFrame={(delta) => {
                  const nextTarget = active.frames[index + delta]
                  if (nextTarget) setSketchFrameId(nextTarget.id)
                }}
                onSave={(file) => onFrameSketchSave(target.id, file)}
                onClose={() => setSketchFrameId(null)}
              />
            )
          })()
        : null}
    </section>
  )
}
