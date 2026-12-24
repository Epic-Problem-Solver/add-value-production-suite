import { lazy, Suspense, useId, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { saveVisualCsv, shotListCsv } from '../export/visual-csv'
import {
  newId,
  shotAngles,
  shotColors,
  shotLenses,
  shotMovements,
  shotSizes,
  type AtomicCommand,
  type Command,
  type Project,
  type Shot,
  type ShotList,
} from '../model'
import { sceneBody } from '../model/tag'
import { loadScriptFont } from '../pdf/script'
import { saveVisualPdf, shotListPdf } from '../pdf/visual'
import { copy } from './copy'
import { contributeContextMenu, copyTextToClipboard } from './context-menu'
import { MediaThumb } from './media'
import { storeImageFile } from './media-store'
import { setExporting as markExporting } from './update'

const colorLabels: Record<string, string> = {
  'chip-cast': 'Blue',
  'chip-props': 'Green',
  'chip-vehicles': 'Amber',
  'chip-stunts': 'Red',
  'chip-effects': 'Purple',
  'chip-wardrobe': 'Teal',
  'chip-sound': 'Indigo',
  'chip-notes': 'Slate',
}

const ClientReviewPanel = __LIVE_SYNC_ENABLED__ ? lazy(() => import('./ClientReviewPanel')) : null

export function ShotLists({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  const listNameId = useId()
  const listGroupId = useId()
  const [listName, setListName] = useState('')
  const [listGroup, setListGroup] = useState('')
  const [activeId, setActiveId] = useState('')
  const [status, setStatus] = useState('')
  const [holding, setHolding] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const busy = useRef(false)

  // Add shot form state
  const [number, setNumber] = useState('')
  const [sceneId, setSceneId] = useState('')
  const [description, setDescription] = useState('')
  const [size, setSize] = useState<string>(shotSizes[0])
  const [angle, setAngle] = useState<string>(shotAngles[0])
  const [movement, setMovement] = useState<string>(shotMovements[0])
  const [lens, setLens] = useState<string>(shotLenses[2])
  const [equipment, setEquipment] = useState('')
  const [group, setGroup] = useState('')
  const [color, setColor] = useState('')
  const [notes, setNotes] = useState('')

  // Script shot tagger state
  const [taggerSceneId, setTaggerSceneId] = useState('')
  const [taggerSize, setTaggerSize] = useState<string>(shotSizes[1])
  const [taggerAngle, setTaggerAngle] = useState<string>(shotAngles[0])
  const [taggerMovement, setTaggerMovement] = useState<string>(shotMovements[0])
  const [taggerLens, setTaggerLens] = useState<string>(shotLenses[2])

  const lists = useMemo(() => project?.shotLists ?? [], [project?.shotLists])
  const active: ShotList | undefined = lists.find((item) => item.id === activeId) ?? lists[0]
  const scenes = useMemo(() => (project?.scenes ?? []).filter((scene) => !scene.omitted), [project?.scenes])
  const sceneById = useMemo(() => new Map((project?.scenes ?? []).map((scene) => [scene.id, scene])), [project?.scenes])

  const fountain = project?.script?.fountain ?? null
  const pickedTaggerScene = scenes.find((scene) => scene.id === taggerSceneId) ?? scenes[0]
  const taggerLines = useMemo(() => {
    if (fountain === null || !pickedTaggerScene) return []
    return sceneBody(fountain, pickedTaggerScene)
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
  }, [fountain, pickedTaggerScene])

  const storyboardFrames = useMemo(() => {
    if (!project) return []
    return project.storyboards.flatMap((board) =>
      board.frames.map((frame) => ({ boardName: board.name, frame })),
    )
  }, [project])

  if (!project) {
    return (
      <section className="visual-screen">
        <div className="guided-empty-card">
          <p>{copy.shotListsEmpty}</p>
          <a className="button-link primary" href="#/home">
            {copy.openProjectsHome}
          </a>
        </div>
      </section>
    )
  }

  function createList() {
    const trimmed = listName.trim() || `Shot list ${lists.length + 1}`
    const id = newId()
    const created: ShotList = { id, name: trimmed, shots: [] }
    if (listGroup.trim()) created.group = listGroup.trim()
    onCommand({ type: 'add-shot-list', shotList: created })
    setActiveId(id)
    setListName('')
    setListGroup('')
  }

  function updateShots(nextShots: Shot[]) {
    if (!active) return
    onCommand({ type: 'update-shot-list', shotListId: active.id, patch: { shots: nextShots } })
  }

  function addManualShot() {
    if (!active) return
    const nextNumber = number.trim() || String(active.shots.length + 1)
    const created: Shot = {
      id: newId(),
      number: nextNumber,
      description: description.trim(),
      size,
      angle,
      movement,
      lens,
      equipment: equipment.trim(),
      notes: notes.trim(),
    }
    if (sceneId) created.sceneId = sceneId
    if (group.trim()) created.group = group.trim()
    if (color) created.color = color
    updateShots([...active.shots, created])
    setNumber('')
    setDescription('')
    setEquipment('')
    setNotes('')
  }

  function addShotFromLine(line: string) {
    if (!active || !pickedTaggerScene) return
    const created: Shot = {
      id: newId(),
      number: String(active.shots.length + 1),
      sceneId: pickedTaggerScene.id,
      description: line,
      size: taggerSize,
      angle: taggerAngle,
      movement: taggerMovement,
      lens: taggerLens,
      equipment: '',
      notes: '',
      quote: line,
    }
    updateShots([...active.shots, created])
  }

  async function onBulkUpload(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files ? [...event.target.files] : []
    event.target.value = ''
    if (!active || files.length === 0) return
    const commands: AtomicCommand[] = []
    const added: Shot[] = []
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index]!
      const stored = await storeImageFile(file)
      commands.push({ type: 'add-media', hash: stored.hash, media: stored.media })
      const stem = file.name.replace(/\.[^.]+$/, '')
      added.push({
        id: newId(),
        number: String(active.shots.length + index + 1),
        description: stem,
        size: shotSizes[0],
        angle: shotAngles[0],
        movement: shotMovements[0],
        lens: shotLenses[2],
        equipment: '',
        notes: '',
        image: stored.hash,
      })
    }
    commands.push({
      type: 'update-shot-list',
      shotListId: active.id,
      patch: { shots: [...active.shots, ...added] },
    })
    onCommand({ type: 'batch', commands })
  }

  async function onShotImage(shotId: string, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!active || !file) return
    const stored = await storeImageFile(file)
    const nextShots = active.shots.map((shot) => (shot.id === shotId ? { ...shot, image: stored.hash } : shot))
    onCommand({
      type: 'batch',
      commands: [
        { type: 'add-media', hash: stored.hash, media: stored.media },
        { type: 'update-shot-list', shotListId: active.id, patch: { shots: nextShots } },
      ],
    })
  }

  function transferFrame(frame: Project['storyboards'][number]['frames'][number]) {
    if (!active) return
    const created: Shot = {
      id: newId(),
      number: String(active.shots.length + 1),
      description: frame.title || frame.quote || `Frame ${frame.number}`,
      size: frame.shotSize || shotSizes[0],
      angle: shotAngles[0],
      movement: shotMovements[0],
      lens: shotLenses[2],
      equipment: '',
      notes: frame.notes,
    }
    if (frame.sceneId) created.sceneId = frame.sceneId
    if (frame.image) created.image = frame.image
    if (frame.quote) created.quote = frame.quote
    updateShots([...active.shots, created])
  }

  function moveShot(index: number, delta: -1 | 1) {
    if (!active) return
    const target = index + delta
    if (target < 0 || target >= active.shots.length) return
    const next = active.shots.slice()
    const [moved] = next.splice(index, 1)
    if (!moved) return
    next.splice(target, 0, moved)
    updateShots(next)
  }

  function duplicateShot(index: number) {
    if (!active) return
    const source = active.shots[index]
    if (!source) return
    const copied: Shot = {
      ...source,
      id: newId(),
      number: `${source.number}A`,
    }
    const next = active.shots.slice()
    next.splice(index + 1, 0, copied)
    updateShots(next)
  }

  function moveShotToList(shotId: string, destinationId: string) {
    if (!active || !destinationId || destinationId === active.id) return
    const shot = active.shots.find((item) => item.id === shotId)
    const destination = lists.find((item) => item.id === destinationId)
    if (!shot || !destination) return
    onCommand({
      type: 'batch',
      commands: [
        {
          type: 'update-shot-list',
          shotListId: active.id,
          patch: { shots: active.shots.filter((item) => item.id !== shotId) },
        },
        {
          type: 'update-shot-list',
          shotListId: destination.id,
          patch: { shots: [...destination.shots, shot] },
        },
      ],
    })
  }

  function patchShot(shotId: string, updater: (shot: Shot) => Shot) {
    if (!active) return
    updateShots(active.shots.map((shot) => (shot.id === shotId ? updater(shot) : shot)))
  }

  async function exportPdf() {
    if (!project || !active || busy.current) return
    busy.current = true
    setHolding(true)
    setStatus('')
    markExporting(true)
    const timer = window.setTimeout(() => setStatus(copy.buildingPdf), 1000)
    try {
      const bytes = await shotListPdf(project, active, await loadScriptFont())
      const saved = await saveVisualPdf(bytes, project.title, `shot list ${active.name}`)
      if (saved === 'saved') setStatus(copy.shotListSaved)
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
      const saved = await saveVisualCsv(shotListCsv(project, active), project.title, `shot list ${active.name}`)
      if (saved === 'saved') setStatus(copy.shotListSaved)
    } finally {
      busy.current = false
      setHolding(false)
      markExporting(false)
    }
  }

  return (
    <section className="visual-screen">
      <form
        className={lists.length === 0 ? 'element-form ui-card visual-create-card' : 'ui-quick-add'}
        onSubmit={(event) => {
          event.preventDefault()
          createList()
        }}
      >
        <label htmlFor={listNameId} className={lists.length === 0 ? undefined : 'sr-only'}>
          {copy.shotListName}
        </label>
        <input
          id={listNameId}
          type="text"
          value={listName}
          placeholder={copy.shotListPlaceholder}
          onChange={(event) => setListName(event.target.value)}
        />
        <label htmlFor={listGroupId} className={lists.length === 0 ? undefined : 'sr-only'}>
          {copy.shotListGroup}
        </label>
        <input
          id={listGroupId}
          type="text"
          value={listGroup}
          placeholder={copy.shotListGroup}
          onChange={(event) => setListGroup(event.target.value)}
        />
        <button type="submit" className="primary">
          {copy.addShotList}
        </button>
      </form>

      {lists.length === 0 ? <p>{copy.shotListsEmpty}</p> : null}

      {active ? (
        <>
          <div className="element-form ui-row-flex">
            <label>
              <span className="ui-inline-label-muted">{copy.selectShotList}</span>
              <select
                className="ui-select-pill"
                value={active.id}
                onChange={(event) => setActiveId(event.target.value)}
              >
                {lists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.group ? `${list.name} (${list.group})` : list.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" disabled={holding} onClick={() => void exportPdf()}>
              {copy.exportShotListPdf}
            </button>
            <button type="button" disabled={holding} onClick={() => void exportCsv()}>
              {copy.exportShotListCsv}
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
                onCommand({ type: 'remove-shot-list', shotListId: active.id })
                setActiveId('')
              }}
            >
              {copy.deleteShotList}
            </button>
          </div>

          {ClientReviewPanel && reviewOpen && project ? (
            <Suspense fallback={null}>
              <ClientReviewPanel
                project={project}
                source={{ kind: 'shot-list', shotList: active }}
                onClose={() => setReviewOpen(false)}
              />
            </Suspense>
          ) : null}

          <p role="status">{status}</p>

          <form
            className="ui-quick-add"
            onSubmit={(event) => {
              event.preventDefault()
              addManualShot()
            }}
          >
            <label>
              <span className="sr-only">{copy.shotNumber}</span>
              <input
                type="text"
                className="ui-cell-num"
                placeholder={copy.shotNumber}
                value={number}
                onChange={(event) => setNumber(event.target.value)}
              />
            </label>
            <label>
              <span className="sr-only">{copy.shotDescription}</span>
              <input
                type="text"
                placeholder={copy.shotDescription}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            {scenes.length > 0 ? (
              <label>
                <span className="sr-only">{copy.shotScene}</span>
                <select
                  className="ui-select-pill"
                  value={sceneId}
                  onChange={(event) => setSceneId(event.target.value)}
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
              <span className="sr-only">{copy.shotSize}</span>
              <select
                className="ui-select-pill"
                value={size}
                onChange={(event) => setSize(event.target.value)}
              >
                {shotSizes.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="sr-only">{copy.shotAngle}</span>
              <select
                className="ui-select-pill"
                value={angle}
                onChange={(event) => setAngle(event.target.value)}
              >
                {shotAngles.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="sr-only">{copy.shotMovement}</span>
              <select
                className="ui-select-pill"
                value={movement}
                onChange={(event) => setMovement(event.target.value)}
              >
                {shotMovements.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="sr-only">{copy.shotLens}</span>
              <select
                className="ui-select-pill"
                value={lens}
                onChange={(event) => setLens(event.target.value)}
              >
                {shotLenses.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="sr-only">{copy.shotColor}</span>
              <select
                className="ui-select-pill"
                value={color}
                onChange={(event) => setColor(event.target.value)}
              >
                <option value="">{copy.shotColorNone}</option>
                {shotColors.map((token) => (
                  <option key={token} value={token}>
                    {colorLabels[token] ?? token}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="sr-only">{copy.shotEquipment}</span>
              <input
                type="text"
                placeholder={copy.shotEquipment}
                value={equipment}
                onChange={(event) => setEquipment(event.target.value)}
              />
            </label>
            <label>
              <span className="sr-only">{copy.shotGroup}</span>
              <input
                type="text"
                placeholder={copy.shotGroup}
                value={group}
                onChange={(event) => setGroup(event.target.value)}
              />
            </label>
            <label>
              <span className="sr-only">{copy.shotNotes}</span>
              <input
                type="text"
                placeholder={copy.shotNotes}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>
            <button type="submit" className="primary">
              {copy.addShot}
            </button>
          </form>

          <div className="ui-row-flex">
            <label className="ui-drop-tile">
              <span>{copy.bulkUploadShots}</span>
              <input type="file" accept="image/*" multiple onChange={(event) => void onBulkUpload(event)} />
            </label>
          </div>

          {project.script && scenes.length > 0 ? (
            <details className="editor-tools">
              <summary>{copy.shotTaggerHeading}</summary>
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
                  <label>
                    <span className="sr-only">{copy.shotAngle}</span>
                    <select
                      className="ui-select-pill"
                      value={taggerAngle}
                      onChange={(event) => setTaggerAngle(event.target.value)}
                    >
                      {shotAngles.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="sr-only">{copy.shotMovement}</span>
                    <select
                      className="ui-select-pill"
                      value={taggerMovement}
                      onChange={(event) => setTaggerMovement(event.target.value)}
                    >
                      {shotMovements.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="sr-only">{copy.shotLens}</span>
                    <select
                      className="ui-select-pill"
                      value={taggerLens}
                      onChange={(event) => setTaggerLens(event.target.value)}
                    >
                      {shotLenses.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <ul className="script-line-picker" aria-label={copy.pickScriptLine}>
                  {taggerLines.map((line, index) => (
                    <li key={`${pickedTaggerScene?.id}-${index}`} className="script-line-row">
                      <span className="script-line-sample">{line}</span>
                      <button type="button" onClick={() => addShotFromLine(line)}>
                        {copy.addShotFromLine}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          ) : null}

          {storyboardFrames.length > 0 ? (
            <details className="editor-tools">
              <summary>{copy.transferFromStoryboard}</summary>
              <ul className="script-line-picker">
                {storyboardFrames.map(({ boardName, frame }) => (
                  <li key={frame.id} className="script-line-row">
                    {frame.image ? <MediaThumb hash={frame.image} alt={frame.title || `Frame ${frame.number}`} /> : null}
                    <span>{`${boardName} · #${frame.number} ${frame.title}`}</span>
                    <button type="button" onClick={() => transferFrame(frame)}>
                      {copy.transferFrame}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          <ol className="shot-list">
            {active.shots.map((shot, index) => {
              const scene = shot.sceneId ? sceneById.get(shot.sceneId) : undefined
              return (
                <li
                  key={shot.id}
                  className="shot-card"
                  onContextMenu={(event) => {
                    const summary = [
                      `Shot ${shot.number}`,
                      shot.size,
                      shot.angle,
                      shot.movement,
                      shot.lens,
                      shot.description,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                    contributeContextMenu(event, {
                      contextLabel: `Shot ${shot.number}`,
                      contextDetail: shot.size || 'Shot',
                      phase: 'visualize',
                      groups: [
                        {
                          id: `shot-card-${shot.id}`,
                          items: [
                            {
                              id: `shot-dup-${shot.id}`,
                              label: copy.duplicateShot,
                              icon: 'duplicate',
                              onSelect: () => duplicateShot(index),
                            },
                            {
                              id: `shot-up-${shot.id}`,
                              label: copy.moveUp,
                              icon: 'move-up',
                              disabled: index <= 0,
                              onSelect: () => moveShot(index, -1),
                            },
                            {
                              id: `shot-down-${shot.id}`,
                              label: copy.moveDown,
                              icon: 'move-down',
                              disabled: index >= active.shots.length - 1,
                              onSelect: () => moveShot(index, 1),
                            },
                            {
                              id: `shot-copy-${shot.id}`,
                              label: 'Copy shot details',
                              icon: 'copy',
                              onSelect: () => void copyTextToClipboard(summary),
                            },
                            {
                              id: `shot-delete-${shot.id}`,
                              label: copy.deleteShot,
                              icon: 'trash',
                              danger: true,
                              onSelect: () => updateShots(active.shots.filter((entry) => entry.id !== shot.id)),
                            },
                          ],
                        },
                      ],
                    })
                  }}
                >
                  <div className="shot-card-header">
                    <span className="shot-badge">{shot.number}</span>
                    {shot.color ? (
                      <span className="chip" data-color={shot.color}>
                        {colorLabels[shot.color] ?? shot.color}
                      </span>
                    ) : null}
                    {scene ? <span className="help">{`Sc ${scene.number}: ${scene.heading}`}</span> : null}
                    {shot.group ? <span className="help">{shot.group}</span> : null}
                    <span className="shot-specs">
                      {[shot.size, shot.angle, shot.movement, shot.lens, shot.equipment]
                        .filter((part) => part.trim().length > 0)
                        .join(' · ')}
                    </span>
                  </div>
                  <div className="shot-card-body">
                    {shot.image ? (
                      <MediaThumb hash={shot.image} alt={shot.description || `Shot ${shot.number}`} />
                    ) : null}
                    <div className="shot-card-details">
                      <p className="shot-desc">{shot.description}</p>
                      {shot.quote ? <p className="help">{`“${shot.quote}”`}</p> : null}
                      {shot.notes ? <p className="help">{shot.notes}</p> : null}
                    </div>
                  </div>
                  <div className="shot-card-actions">
                    <label>
                      <span className="sr-only">{copy.shotColor}</span>
                      <select
                        className="ui-select-pill"
                        aria-label={`${copy.shotColor} ${shot.number}`}
                        value={shot.color ?? ''}
                        onChange={(event) => {
                          const nextColor = event.target.value
                          patchShot(shot.id, (current) => {
                            const updated = { ...current }
                            if (nextColor) updated.color = nextColor
                            else delete updated.color
                            return updated
                          })
                        }}
                      >
                        <option value="">{copy.shotColorNone}</option>
                        {shotColors.map((token) => (
                          <option key={token} value={token}>
                            {colorLabels[token] ?? token}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="ui-drop-tile">
                      <span>{shot.image ? `Replace ${copy.shotImage.toLowerCase()}` : copy.shotImage}</span>
                      <input
                        type="file"
                        accept="image/*"
                        aria-label={`${copy.shotImage} ${shot.number}`}
                        onChange={(event) => void onShotImage(shot.id, event)}
                      />
                    </label>
                    {lists.length > 1 ? (
                      <label>
                        <span className="sr-only">{copy.moveToList}</span>
                        <select
                          className="ui-select-pill"
                          aria-label={`${copy.moveToList} ${shot.number}`}
                          value=""
                          onChange={(event) => moveShotToList(shot.id, event.target.value)}
                        >
                          <option value="">{copy.moveToList}</option>
                          {lists
                            .filter((list) => list.id !== active.id)
                            .map((list) => (
                              <option key={list.id} value={list.id}>
                                {list.name}
                              </option>
                            ))}
                        </select>
                      </label>
                    ) : null}
                    <button
                      type="button"
                      disabled={index === 0}
                      aria-label={`${copy.moveUp} ${shot.number}`}
                      onClick={() => moveShot(index, -1)}
                    >
                      {copy.moveUp}
                    </button>
                    <button
                      type="button"
                      disabled={index === active.shots.length - 1}
                      aria-label={`${copy.moveDown} ${shot.number}`}
                      onClick={() => moveShot(index, 1)}
                    >
                      {copy.moveDown}
                    </button>
                    <button
                      type="button"
                      aria-label={`${copy.duplicateShot} ${shot.number}`}
                      onClick={() => duplicateShot(index)}
                    >
                      {copy.duplicateShot}
                    </button>
                    <button
                      type="button"
                      aria-label={`${copy.deleteShot} ${shot.number}`}
                      onClick={() => updateShots(active.shots.filter((item) => item.id !== shot.id))}
                    >
                      {copy.deleteShot}
                    </button>
                  </div>
                </li>
              )
            })}
          </ol>
        </>
      ) : null}
    </section>
  )
}
