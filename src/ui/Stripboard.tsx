import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { newId, type Command, type Project, type Scene, type Strip } from '../model'
import type { BannerType } from '../model/types'
import { syncedStrips } from '../model/strips'
import { dismissStrip, moveStrip, placeOnBoard, sceneMove, boneyardDropId } from '../schedule/move'
import { formatEighths, stripLabel, stripPaper } from '../schedule/paper'
import { sortScheduleStrips, type StripSortKey } from '../schedule/sort'
import { dayTotals, formatClock, type DayTotal } from '../schedule/totals'
import { copy, fill } from './copy'
import { moduleLabels } from './modules'
import { ScenePanel } from './ScenePanel'

function restStrategy() {
  return null
}

const zoomSteps = [1, 1.25, 1.5, 1.75, 2]

function stepZoom(current: number, direction: 1 | -1): number {
  const index = zoomSteps.indexOf(current)
  const next = zoomSteps[index + direction]
  return next ?? current
}

export function Stripboard({
  project,
  onCommand,
  onUndo,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
  onUndo: () => void
}) {
  const schedule = project?.schedules.find((item) => item.id === project.activeScheduleId)
  const strips = schedule?.strips ?? []
  const [title, setTitle] = useState('')
  const [eighths, setEighths] = useState('8')
  const [bannerText, setBannerText] = useState('')
  const [bannerKind, setBannerKind] = useState<BannerType>('meal')
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [editorId, setEditorId] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [bulkLocation, setBulkLocation] = useState('')
  const [bulkCast, setBulkCast] = useState('')
  const [zoom, setZoom] = useState(1)
  const [sortKey, setSortKey] = useState<StripSortKey>('set')
  const [message, setMessage] = useState('')
  const scheduleKey = schedule ? `${schedule.id}:${schedule.name}` : ''
  const [nameEdit, setNameEdit] = useState<string | null>(null)
  const [seenScheduleKey, setSeenScheduleKey] = useState(scheduleKey)
  let nameDraft = nameEdit
  if (scheduleKey !== seenScheduleKey) {
    setSeenScheduleKey(scheduleKey)
    setNameEdit(null)
    nameDraft = null
  }
  const nameValue = nameDraft ?? schedule?.name ?? ''
  const nameReady = schedule !== undefined && nameValue.trim().length > 0 && nameValue.trim() !== schedule.name
  const [undoable, setUndoable] = useState(false)
  const filled = useRef<string | null>(null)
  const count = Number(eighths)
  const ready = title.trim().length > 0 && Number.isInteger(count) && count >= 0
  const board = strips.filter((strip) => !((strip.kind === 'scene' || strip.kind === 'manual') && strip.dayId === null))
  const boneyard = strips.filter((strip) => (strip.kind === 'scene' || strip.kind === 'manual') && strip.dayId === null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] },
    }),
  )

  useEffect(() => {
    if (!project || !schedule) return
    if (filled.current === schedule.id) return
    const live = project.scenes.some((scene) => !scene.omitted)
    const hasSceneStrip = schedule.strips.some((strip) => strip.kind === 'scene')
    if (!live || hasSceneStrip) return
    filled.current = schedule.id
    onCommand({
      type: 'set-strips',
      scheduleId: schedule.id,
      strips: syncedStrips(schedule.strips, project.scenes, newId),
    })
  }, [onCommand, project, schedule])

  function commit(next: Strip[], live: string, withUndo: boolean) {
    if (!schedule) return
    onCommand({ type: 'set-strips', scheduleId: schedule.id, strips: next })
    setMessage(live)
    setUndoable(withUndo)
  }

  function addManual(event: FormEvent) {
    event.preventDefault()
    if (!schedule || !ready) return
    commit(
      [
        ...schedule.strips,
        { kind: 'manual', id: newId(), title: title.trim(), eighths: count, dayId: null, castIds: [] },
      ],
      '',
      false,
    )
    setTitle('')
  }

  function addDay(afterId: string | null) {
    if (!schedule) return
    const number = schedule.strips.filter((strip) => strip.kind === 'day').length + 1
    commit(
      placeOnBoard(schedule.strips, { kind: 'day', id: newId(), label: fill(copy.dayName, { n: String(number) }) }, afterId),
      '',
      false,
    )
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const closer = event.key === '-' || event.key === '_'
      const wider = event.key === '=' || event.key === '+'
      if (!closer && !wider) return
      event.preventDefault()
      setZoom((current) => stepZoom(current, wider ? 1 : -1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key.toLowerCase() !== 'd') return
      const target = event.target
      if (target instanceof HTMLElement) {
        const name = target.tagName
        if (name === 'INPUT' || name === 'TEXTAREA' || name === 'SELECT' || target.isContentEditable) return
      }
      if (!project || !schedule) return
      event.preventDefault()
      addDay(focusedId)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  function addBanner(event: FormEvent) {
    event.preventDefault()
    if (!schedule) return
    const text = bannerText.trim()
    if (!text) return
    commit(
      placeOnBoard(schedule.strips, { kind: 'banner', id: newId(), text, type: bannerKind }, focusedId),
      '',
      false,
    )
    setBannerText('')
  }

  function remove(id: string) {
    if (!schedule) return
    const result = dismissStrip(schedule.strips, id)
    if (!result) return
    if (result.kind === 'boneyard') commit(result.strips, copy.stripToBoneyardUndo, true)
    else if (result.kind === 'deleted') commit(result.strips, copy.stripDeletedUndo, true)
    else commit(result.strips, '', false)
  }

  function onDragEnd(event: DragEndEvent) {
    if (!project || !schedule || !event.over) return
    const activeId = String(event.active.id)
    const result = moveStrip(schedule.strips, activeId, String(event.over.id))
    if (result.rejected) {
      setMessage(copy.dayBreakBoneyard)
      setUndoable(false)
      return
    }
    if (!result.changed) return
    const place = sceneMove(result.strips, activeId, project.scenes)
    commit(result.strips, place ? fill(copy.sceneMoved, place) : '', false)
  }

  const boneyardLabel = fill(copy.boneyardCount, { n: String(boneyard.length) })
  const [dndSink, setDndSink] = useState<HTMLDivElement | null>(null)
  const totals = project ? dayTotals(strips, project.scenes, project.settings) : []
  const cast = (project?.elements ?? []).filter((element) => element.categoryIds.includes('builtin-cast'))
  const editing = strips.find((strip) => strip.id === editorId)
  const editingScene = editing?.kind === 'scene' ? (project?.scenes.find((scene) => scene.id === editing.sceneId) ?? null) : null
  const selectedStrips = strips.filter((strip) => selected.includes(strip.id))

  function toggleSelected(id: string) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  }

  function assignLocation() {
    if (!bulkLocation) return
    for (const strip of selectedStrips) {
      if (strip.kind !== 'scene') continue
      onCommand({ type: 'update-scene', sceneId: strip.sceneId, patch: { locationId: bulkLocation } })
    }
  }

  function assignCast() {
    if (!project || !bulkCast) return
    const manuals = new Set(selectedStrips.filter((strip) => strip.kind === 'manual').map((strip) => strip.id))
    if (manuals.size > 0 && schedule) {
      onCommand({
        type: 'set-strips',
        scheduleId: schedule.id,
        strips: schedule.strips.map((strip) => {
          if (strip.kind !== 'manual' || !manuals.has(strip.id) || strip.castIds.includes(bulkCast)) return strip
          return { ...strip, castIds: [...strip.castIds, bulkCast] }
        }),
      })
    }
    for (const strip of selectedStrips) {
      if (strip.kind !== 'scene') continue
      const scene = project.scenes.find((item) => item.id === strip.sceneId)
      if (!scene || scene.elementIds.includes(bulkCast)) continue
      onCommand({ type: 'update-scene', sceneId: scene.id, patch: { elementIds: [...scene.elementIds, bulkCast] } })
    }
  }

  function sortBoard() {
    if (!project || !schedule) return
    commit(sortScheduleStrips(schedule.strips, project.scenes, project.elements, sortKey), copy.stripsSortedUndo, true)
  }

  function renameSchedule(event: FormEvent) {
    event.preventDefault()
    if (!schedule || !nameReady) return
    onCommand({ type: 'update-schedule', scheduleId: schedule.id, patch: { name: nameValue.trim() } })
  }

  function duplicateBoard() {
    if (!schedule) return
    onCommand({ type: 'duplicate-schedule', scheduleId: schedule.id })
  }

  function switchSchedule(scheduleId: string) {
    if (!project || scheduleId === project.activeScheduleId) return
    onCommand({ type: 'set-active-schedule', scheduleId })
  }

  function toggleCast(scene: Scene, elementId: string) {
    const elementIds = scene.elementIds.includes(elementId)
      ? scene.elementIds.filter((id) => id !== elementId)
      : [...scene.elementIds, elementId]
    onCommand({ type: 'update-scene', sceneId: scene.id, patch: { elementIds } })
  }

  return (
    <>
      <p className="strip-live" aria-live="polite" aria-atomic="true">
        {message}
      </p>
      {undoable ? (
        <button type="button" onClick={onUndo}>
          {copy.undo}
        </button>
      ) : null}
      {project && schedule ? (
        <>
          <form className="element-form" onSubmit={renameSchedule}>
            <label>
              {copy.switchSchedule}
              <select value={schedule.id} onChange={(event) => switchSchedule(event.target.value)}>
                {project.schedules.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {copy.scheduleName}
              <input
                type="text"
                value={nameValue}
                onChange={(event) => setNameEdit(event.target.value)}
              />
            </label>
            <button type="submit" disabled={!nameReady}>
              {copy.renameSchedule}
            </button>
            <button type="button" onClick={duplicateBoard}>
              {copy.duplicateSchedule}
            </button>
          </form>
          <form className="element-form" onSubmit={addManual}>
            <label>
              {copy.stripTitle}
              <input type="text" value={title} onChange={(event) => setTitle(event.target.value)} />
            </label>
            <label>
              {copy.eighths}
              <input type="number" min={0} step={1} value={eighths} onChange={(event) => setEighths(event.target.value)} />
            </label>
            <button type="submit" disabled={!ready}>
              {copy.addStrip}
            </button>
          </form>
          <div className="element-form">
            <button type="button" onClick={() => setZoom((current) => stepZoom(current, -1))} disabled={zoom === zoomSteps[0]}>
              {copy.zoomOut}
            </button>
            <button type="button" onClick={() => setZoom((current) => stepZoom(current, 1))} disabled={zoom === zoomSteps[zoomSteps.length - 1]}>
              {copy.zoomIn}
            </button>
            <label>
              {copy.sortStrips}
              <select value={sortKey} onChange={(event) => setSortKey(event.target.value as StripSortKey)}>
                <option value="set">{copy.sortBySet}</option>
                <option value="int-ext">{copy.sortIntExt}</option>
                <option value="day-night">{copy.sortDayNight}</option>
                <option value="cast">{copy.sortCast}</option>
              </select>
            </label>
            <button type="button" onClick={sortBoard} disabled={strips.length === 0}>
              {copy.sortStrips}
            </button>
            <button type="button" onClick={() => addDay(focusedId)}>
              {copy.addDayBreak}
            </button>
            <form className="element-form" onSubmit={addBanner}>
              <label>
                {copy.bannerText}
                <input type="text" value={bannerText} onChange={(event) => setBannerText(event.target.value)} />
              </label>
              <label>
                {copy.bannerType}
                <select value={bannerKind} onChange={(event) => setBannerKind(event.target.value as BannerType)}>
                  <option value="meal">{copy.bannerMeal}</option>
                  <option value="move">{copy.bannerMove}</option>
                  <option value="note">{copy.bannerNote}</option>
                </select>
              </label>
              <button type="submit" disabled={bannerText.trim().length === 0}>
                {copy.addBanner}
              </button>
            </form>
          </div>
          {strips.length > 0 ? (
            <div className="element-form">
              <label>
                {copy.shootLocation}
                <select value={bulkLocation} onChange={(event) => setBulkLocation(event.target.value)}>
                  <option value="">{copy.noShootLocation}</option>
                  {project.locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" disabled={bulkLocation.length === 0 || !selectedStrips.some((strip) => strip.kind === 'scene')} onClick={assignLocation}>
                {copy.assignLocation}
              </button>
              {cast.length > 0 ? (
                <>
                  <label>
                    {copy.sortCast}
                    <select value={bulkCast} onChange={(event) => setBulkCast(event.target.value)}>
                      <option value="">{copy.sortCast}</option>
                      {cast.map((element) => (
                        <option key={element.id} value={element.id}>
                          {element.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" disabled={bulkCast.length === 0 || selectedStrips.length === 0} onClick={assignCast}>
                    {copy.assignCast}
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
          {project && editingScene ? (
            <>
              <ScenePanel project={project} scene={editingScene} onCommand={onCommand} />
              <fieldset>
                <legend>{copy.sortCast}</legend>
                {cast.map((element) => (
                  <label key={element.id}>
                    <input
                      type="checkbox"
                      checked={editingScene.elementIds.includes(element.id)}
                      onChange={() => toggleCast(editingScene, element.id)}
                    />
                    {element.name}
                  </label>
                ))}
              </fieldset>
            </>
          ) : null}
        </>
      ) : (
        <button type="button" disabled>
          {copy.addStrip}
        </button>
      )}
      {strips.length === 0 ? <p>{copy.stripsEmpty}</p> : null}
      {project && schedule && strips.length > 0 ? (
        <>
          <div ref={setDndSink} hidden />
          {dndSink ? (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={onDragEnd}
              accessibility={{ container: dndSink }}
            >
              <div className="strip-scale" data-zoom={String(zoom)} style={{ zoom }}>
              <SortableContext items={strips.map((strip) => strip.id)} strategy={restStrategy}>
                {board.length > 0 ? (
                  <ul aria-label={moduleLabels.stripboard} className="stripboard">
                    {board.map((strip) => (
                      <SortableStrip
                        key={strip.id}
                        strip={strip}
                        scene={strip.kind === 'scene' ? (project.scenes.find((item) => item.id === strip.sceneId) ?? null) : null}
                        total={strip.kind === 'day' ? totals.find((item) => item.dayId === strip.id) : undefined}
                        selected={selected.includes(strip.id)}
                        editing={editorId === strip.id}
                        onRemove={remove}
                        onFocus={setFocusedId}
                        onToggle={toggleSelected}
                        onEdit={setEditorId}
                      />
                    ))}
                  </ul>
                ) : null}
                {boneyard.length > 0 ? <h2 id="boneyard-label">{boneyardLabel}</h2> : null}
                {boneyard.length > 0 ? (
                  <ul aria-labelledby="boneyard-label" className="stripboard">
                    {boneyard.map((strip) => (
                      <SortableStrip
                        key={strip.id}
                        strip={strip}
                        scene={strip.kind === 'scene' ? (project.scenes.find((item) => item.id === strip.sceneId) ?? null) : null}
                        selected={selected.includes(strip.id)}
                        editing={editorId === strip.id}
                        onRemove={remove}
                        onFocus={setFocusedId}
                        onToggle={toggleSelected}
                        onEdit={setEditorId}
                      />
                    ))}
                  </ul>
                ) : null}
              </SortableContext>
              <BoneyardPad />
              </div>
            </DndContext>
          ) : null}
        </>
      ) : null}
    </>
  )
}

function BoneyardPad() {
  const { setNodeRef } = useDroppable({ id: boneyardDropId })
  return <div ref={setNodeRef} className="boneyard-pad" aria-hidden="true" />
}

function SortableStrip({
  strip,
  scene,
  total,
  selected,
  editing,
  onRemove,
  onFocus,
  onToggle,
  onEdit,
}: {
  strip: Strip
  scene: Scene | null
  total?: DayTotal
  selected: boolean
  editing: boolean
  onRemove: (id: string) => void
  onFocus: (id: string) => void
  onToggle: (id: string) => void
  onEdit: (id: string | null) => void
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging, isOver } = useSortable({
    id: strip.id,
  })
  if (strip.kind === 'scene' && !scene) return null
  const paper = strip.kind === 'scene' && scene ? stripPaper(scene.intExt, scene.timeOfDay) : null
  return (
    <li
      ref={setNodeRef}
      aria-roledescription="strip"
      className={paper ? 'strip' : 'strip strip-plain'}
      data-paper={paper ?? undefined}
      data-over={isOver ? 'true' : undefined}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      onFocusCapture={() => onFocus(strip.id)}
    >
      <button
        type="button"
        className={isDragging ? 'strip-handle is-dragging' : 'strip-handle'}
        ref={setActivatorNodeRef}
        aria-label={moveName(strip, scene)}
        aria-disabled={attributes['aria-disabled']}
        aria-pressed={attributes['aria-pressed']}
        aria-describedby={attributes['aria-describedby']}
        {...listeners}
      >
        <span aria-hidden="true">⋮⋮</span>
      </button>
      {strip.kind === 'scene' || strip.kind === 'manual' ? (
        <input
          type="checkbox"
          checked={selected}
          aria-label={strip.kind === 'scene' ? (scene?.heading ?? strip.id) : strip.title}
          onChange={() => onToggle(strip.id)}
        />
      ) : null}
      {strip.kind === 'scene' && scene ? (
        <>
          <span className="strip-label">{stripLabel(scene.intExt, scene.timeOfDay)}</span>
          <span>{scene.number}</span>
          <span>{scene.heading}</span>
          <span className="strip-eighths">{formatEighths(scene.eighths)}</span>
        </>
      ) : null}
      {strip.kind === 'manual' ? (
        <>
          <span className="strip-label">{strip.title}</span>
          <span className="strip-eighths">{formatEighths(strip.eighths)}</span>
        </>
      ) : null}
      {strip.kind === 'day' ? (
        <>
          <span className="strip-label">{strip.label}</span>
          <span className="strip-eighths">{formatEighths(total?.eighths ?? 0)}</span>
          <span>{formatClock(total?.minutes ?? 0)}</span>
          {total && total.scenes === 0 ? <span>{copy.noScenesDay}</span> : null}
        </>
      ) : null}
      {strip.kind === 'banner' ? (
        <>
          <span className="strip-label">{bannerLabel(strip.type)}</span>
          <span>{strip.text}</span>
        </>
      ) : null}
      {strip.kind === 'scene' ? (
        <button type="button" aria-pressed={editing} onClick={() => onEdit(editing ? null : strip.id)}>
          {copy.editStrip}
        </button>
      ) : null}
      <button type="button" onClick={() => onRemove(strip.id)}>
        {copy.deleteStrip}
      </button>
    </li>
  )
}

function moveName(strip: Strip, scene: Scene | null): string {
  if (strip.kind === 'scene') return fill(copy.moveStrip, { name: `scene ${scene?.number ?? ''}` })
  if (strip.kind === 'manual') return fill(copy.moveStrip, { name: strip.title })
  if (strip.kind === 'day') return fill(copy.moveStrip, { name: strip.label })
  return fill(copy.moveStrip, { name: strip.text })
}

function bannerLabel(type: BannerType): string {
  if (type === 'meal') return copy.bannerMeal
  if (type === 'move') return copy.bannerMove
  return copy.bannerNote
}
