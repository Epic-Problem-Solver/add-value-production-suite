import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  moodBoardScopes,
  newId,
  type AtomicCommand,
  type Command,
  type MoodBoard,
  type MoodBoardItem,
  type MoodBoardScope,
  type Project,
} from '../model'
import { moodBoardPdf } from '../pdf/moodboard'
import { loadScriptFont } from '../pdf/script'
import { saveVisualPdf, type EmbeddedImage } from '../pdf/visual'
import { getMedia } from '../store/db'
import {
  aggregatePalette,
  extractPaletteFromImageFile,
  formatSwatchLabel,
  swatchCssColor,
} from '../visual/palette'
import { copy } from './copy'
import { MediaThumb } from './media'
import { storeImageFile } from './media-store'
import { setExporting as markExporting } from './update'

function scopeLabel(scope: MoodBoardScope): string {
  switch (scope) {
    case 'overall':
      return copy.moodBoardScopeOverall
    case 'scene':
      return copy.moodBoardScopeScene
    case 'character':
      return copy.moodBoardScopeCharacter
    case 'location':
      return copy.moodBoardScopeLocation
  }
}

export function MoodBoards({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  const [boardName, setBoardName] = useState('')
  const [boardScope, setBoardScope] = useState<MoodBoardScope>('overall')
  const [boardTargetId, setBoardTargetId] = useState('')
  const [scopeFilter, setScopeFilter] = useState<'' | MoodBoardScope>('')
  const [activeId, setActiveId] = useState('')
  const [status, setStatus] = useState('')
  const [holding, setHolding] = useState(false)
  const busy = useRef(false)

  const boards = useMemo(() => project?.moodBoards ?? [], [project?.moodBoards])
  const filteredBoards = useMemo(
    () => (scopeFilter ? boards.filter((item) => item.scope === scopeFilter) : boards),
    [boards, scopeFilter],
  )
  const active: MoodBoard | undefined =
    filteredBoards.find((item) => item.id === activeId) ?? filteredBoards[0]

  const scenes = useMemo(() => (project?.scenes ?? []).filter((scene) => !scene.omitted), [project?.scenes])
  const elements = useMemo(() => project?.elements ?? [], [project?.elements])
  const locations = useMemo(() => project?.locations ?? [], [project?.locations])

  const boardPalette = useMemo(() => {
    if (!active) return []
    const allSwatches = active.items.flatMap((item) => item.palette ?? [])
    return aggregatePalette(allSwatches, 8)
  }, [active])

  if (!project) {
    return (
      <section className="visual-screen">
        <div className="guided-empty-card">
          <p>{copy.moodBoardsEmpty}</p>
          <a className="button-link primary" href="#/home">
            {copy.openProjectsHome}
          </a>
        </div>
      </section>
    )
  }

  function targetOptions(scope: MoodBoardScope): Array<{ id: string; label: string }> {
    if (scope === 'scene') {
      return scenes.map((scene) => ({ id: scene.id, label: `${scene.number} ${scene.heading}` }))
    }
    if (scope === 'character') {
      return elements.map((element) => ({ id: element.id, label: element.name }))
    }
    if (scope === 'location') {
      return locations.map((location) => ({ id: location.id, label: location.name }))
    }
    return []
  }

  function targetSummary(board: MoodBoard): string {
    const base = scopeLabel(board.scope)
    if (!board.targetId) return base
    const match = targetOptions(board.scope).find((option) => option.id === board.targetId)
    return match ? `${base} — ${match.label}` : base
  }

  function createBoard() {
    const trimmed = boardName.trim() || `Mood board ${boards.length + 1}`
    const id = newId()
    const moodBoard: MoodBoard = {
      id,
      name: trimmed,
      scope: boardScope,
      notes: '',
      items: [],
    }
    if (boardScope !== 'overall' && boardTargetId) {
      moodBoard.targetId = boardTargetId
    }
    onCommand({ type: 'add-mood-board', moodBoard })
    setActiveId(id)
    setBoardName('')
    setBoardTargetId('')
  }

  function updateItems(nextItems: MoodBoardItem[]) {
    if (!active) return
    onCommand({ type: 'update-mood-board', moodBoardId: active.id, patch: { items: nextItems } })
  }

  function patchItem(itemId: string, updater: (item: MoodBoardItem) => MoodBoardItem) {
    if (!active) return
    updateItems(active.items.map((item) => (item.id === itemId ? updater(item) : item)))
  }

  function moveItem(itemId: string, delta: -1 | 1) {
    if (!active) return
    const index = active.items.findIndex((item) => item.id === itemId)
    const target = index + delta
    if (index < 0 || target < 0 || target >= active.items.length) return
    const next = active.items.slice()
    const [moved] = next.splice(index, 1)
    if (!moved) return
    next.splice(target, 0, moved)
    updateItems(next)
  }

  async function onUploadImages(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files ? [...event.target.files] : []
    event.target.value = ''
    if (!active || files.length === 0) return
    const commands: AtomicCommand[] = []
    const added: MoodBoardItem[] = []
    for (const file of files) {
      const [stored, palette] = await Promise.all([storeImageFile(file), extractPaletteFromImageFile(file, 5)])
      commands.push({ type: 'add-media', hash: stored.hash, media: stored.media })
      const stem = file.name.replace(/\.[^.]+$/, '')
      const item: MoodBoardItem = {
        id: newId(),
        image: stored.hash,
        caption: stem,
        notes: '',
      }
      if (palette.length > 0) item.palette = palette
      added.push(item)
    }
    commands.push({
      type: 'update-mood-board',
      moodBoardId: active.id,
      patch: { items: [...active.items, ...added] },
    })
    onCommand({ type: 'batch', commands })
  }

  async function exportLookbook() {
    if (!project || !active || busy.current) return
    busy.current = true
    setHolding(true)
    setStatus('')
    markExporting(true)
    const timer = window.setTimeout(() => setStatus(copy.buildingPdf), 1000)
    try {
      const images = new Map<string, EmbeddedImage>()
      for (const item of active.items) {
        if (!item.image || images.has(item.image)) continue
        const stored = await getMedia(item.image)
        if (stored) {
          images.set(item.image, { mime: stored.mime, bytes: new Uint8Array(stored.data) })
        }
      }
      const bytes = await moodBoardPdf(project, active, await loadScriptFont(), images)
      const saved = await saveVisualPdf(bytes, project.title, `lookbook ${active.name}`)
      if (saved === 'saved') setStatus(copy.lookbookSaved)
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

  const createTargets = targetOptions(boardScope)

  return (
    <section className="visual-screen">
      <form
        className="element-form ui-card visual-create-card"
        onSubmit={(event) => {
          event.preventDefault()
          createBoard()
        }}
      >
        <label>
          {copy.moodBoardName}
          <input
            type="text"
            value={boardName}
            placeholder={copy.moodBoardPlaceholder}
            onChange={(event) => setBoardName(event.target.value)}
          />
        </label>
        <label>
          {copy.moodBoardScope}
          <select
            value={boardScope}
            onChange={(event) => {
              setBoardScope(event.target.value as MoodBoardScope)
              setBoardTargetId('')
            }}
          >
            {moodBoardScopes.map((scope) => (
              <option key={scope} value={scope}>
                {scopeLabel(scope)}
              </option>
            ))}
          </select>
        </label>
        {createTargets.length > 0 ? (
          <label>
            {copy.moodBoardTarget}
            <select value={boardTargetId} onChange={(event) => setBoardTargetId(event.target.value)}>
              <option value="">{copy.moodBoardNoTarget}</option>
              {createTargets.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button type="submit" className="primary">
          {copy.addMoodBoard}
        </button>
      </form>

      {boards.length === 0 ? <p>{copy.moodBoardsEmpty}</p> : null}

      {boards.length > 0 ? (
        <div className="element-form">
          <label>
            {copy.filterByScope}
            <select
              value={scopeFilter}
              onChange={(event) => setScopeFilter(event.target.value as '' | MoodBoardScope)}
            >
              <option value="">{copy.allScopes}</option>
              {moodBoardScopes.map((scope) => (
                <option key={scope} value={scope}>
                  {scopeLabel(scope)}
                </option>
              ))}
            </select>
          </label>
          {filteredBoards.length > 0 && active ? (
            <>
              <label>
                {copy.selectMoodBoard}
                <select value={active.id} onChange={(event) => setActiveId(event.target.value)}>
                  {filteredBoards.map((board) => (
                    <option key={board.id} value={board.id}>
                      {board.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" disabled={holding} onClick={() => void exportLookbook()}>
                {copy.exportLookbookPdf}
              </button>
              <button
                type="button"
                onClick={() => {
                  onCommand({ type: 'remove-mood-board', moodBoardId: active.id })
                  setActiveId('')
                }}
              >
                {copy.deleteMoodBoard}
              </button>
            </>
          ) : null}
        </div>
      ) : null}

      <p role="status">{status}</p>

      {active ? (
        <div className="moodboard-workspace">
          <div className="moodboard-header">
            <span className="project-group-badge">{targetSummary(active)}</span>
            <label className="moodboard-notes-field">
              {copy.moodBoardNotes}
              <input
                type="text"
                key={`${active.id}:notes:${active.notes}`}
                defaultValue={active.notes}
                onBlur={(event) => {
                  if (event.target.value === active.notes) return
                  onCommand({
                    type: 'update-mood-board',
                    moodBoardId: active.id,
                    patch: { notes: event.target.value },
                  })
                }}
              />
            </label>
            <label>
              {copy.uploadMoodImages}
              <input type="file" accept="image/*" multiple onChange={(event) => void onUploadImages(event)} />
            </label>
          </div>

          {boardPalette.length > 0 ? (
            <div className="palette-panel">
              <h2>{copy.boardPaletteHeading}</h2>
              <ul className="palette-strip" aria-label={copy.boardPaletteHeading}>
                {boardPalette.map((swatch, index) => (
                  <li key={`${swatch.r}-${swatch.g}-${swatch.b}-${index}`} className="palette-chip">
                    <span
                      className="palette-swatch"
                      style={{ backgroundColor: swatchCssColor(swatch) }}
                      aria-hidden="true"
                    />
                    <span className="palette-label">{formatSwatchLabel(swatch)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <ol className="moodboard-grid">
            {active.items.map((item, index) => (
              <li key={item.id} className="moodboard-card">
                <div className="moodboard-image-box">
                  <MediaThumb
                    hash={item.image}
                    alt={item.caption || `Reference ${index + 1}`}
                    className="moodboard-thumb"
                  />
                </div>
                {item.palette && item.palette.length > 0 ? (
                  <ul className="palette-strip" aria-label={`Palette for ${item.caption || `image ${index + 1}`}`}>
                    {item.palette.map((swatch, swatchIndex) => (
                      <li key={`${item.id}-sw-${swatchIndex}`} className="palette-chip">
                        <span
                          className="palette-swatch"
                          style={{ backgroundColor: swatchCssColor(swatch) }}
                          aria-hidden="true"
                        />
                        <span className="palette-label">{formatSwatchLabel(swatch)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="frame-meta">
                  <label>
                    {copy.moodItemCaption}
                    <input
                      type="text"
                      aria-label={`${copy.moodItemCaption} ${index + 1}`}
                      key={`${item.id}:caption:${item.caption}`}
                      defaultValue={item.caption}
                      onBlur={(event) => {
                        if (event.target.value === item.caption) return
                        patchItem(item.id, (current) => ({ ...current, caption: event.target.value }))
                      }}
                    />
                  </label>
                  <label>
                    {copy.moodItemNotes}
                    <input
                      type="text"
                      aria-label={`${copy.moodItemNotes} ${index + 1}`}
                      key={`${item.id}:notes:${item.notes}`}
                      defaultValue={item.notes}
                      onBlur={(event) => {
                        if (event.target.value === item.notes) return
                        patchItem(item.id, (current) => ({ ...current, notes: event.target.value }))
                      }}
                    />
                  </label>
                </div>
                <div className="shot-card-actions">
                  <button
                    type="button"
                    disabled={index <= 0}
                    aria-label={`${copy.moveUp} ${index + 1}`}
                    onClick={() => moveItem(item.id, -1)}
                  >
                    {copy.moveUp}
                  </button>
                  <button
                    type="button"
                    disabled={index >= active.items.length - 1}
                    aria-label={`${copy.moveDown} ${index + 1}`}
                    onClick={() => moveItem(item.id, 1)}
                  >
                    {copy.moveDown}
                  </button>
                  <button
                    type="button"
                    aria-label={`${copy.deleteMoodItem} ${index + 1}`}
                    onClick={() => updateItems(active.items.filter((entry) => entry.id !== item.id))}
                  >
                    {copy.deleteMoodItem}
                  </button>
                </div>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  )
}
