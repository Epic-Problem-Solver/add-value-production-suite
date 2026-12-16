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
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  episodeLabel,
  episodesOnScenes,
  newId,
  nonShootDayKinds,
  projectBlocks,
  projectEpisodes,
  type AtomicCommand,
  type Command,
  type DayEpisodeBreakdown,
  type Element,
  type Location,
  type NonShootDayKind,
  type Project,
  type Scene,
  type Schedule,
  type Strip,
} from '../model'
import type { BannerType, IntExt } from '../model/types'
import { syncedStrips } from '../model/strips'
import { castByIds, castOnScene } from '../schedule/cast'
import { analyzeScheduleConflicts, type ScheduleConflict } from '../schedule/conflicts'
import {
  emptyStripFilter,
  hasActiveFilter,
  stripMatchesFilter,
  type FilterMode,
  type StripFilter,
} from '../schedule/filter'
import { formatAvgPages, scheduleMetrics } from '../schedule/metrics'
import {
  boardDropId,
  boneyardDropId,
  dismissStrip,
  moveStrip,
  placeOnBoard,
  sceneMove,
  transferStripBetweenSchedules,
} from '../schedule/move'
import { formatEighths, stripLabel, stripPaper } from '../schedule/paper'
import { sortScheduleStrips, type StripSortKey } from '../schedule/sort'
import { dayTotals, formatClock, type DayTotal } from '../schedule/totals'
import { SegmentedControl } from './controls'
import { copy, fill } from './copy'
import { contributeContextMenu, copyTextToClipboard } from './context-menu'
import { DayOutOfDays } from './DayOutOfDays'
import { GeoStripboard } from './GeoStripboard'
import { moduleLabels } from './modules'
import { ScenePanel } from './ScenePanel'

function restStrategy() {
  return null
}

const zoomSteps = [1, 1.25, 1.5, 1.75, 2]
const PANE_B_PREFIX = 'pane-b:'
const UNIT_PRESETS = ['Main Unit', '2nd Unit', 'Splinter Unit'] as const

type StripDensity = 'compact' | 'detailed'
type StripViewMode = 'board' | 'geo' | 'dood'

function stepZoom(current: number, direction: 1 | -1): number {
  const index = zoomSteps.indexOf(current)
  const next = zoomSteps[index + direction]
  return next ?? current
}

function scheduleOptionLabel(item: Schedule): string {
  return item.unit ? `${item.name} (${item.unit})` : item.name
}

function nonShootKindLabel(kind: NonShootDayKind): string {
  if (kind === 'off') return copy.nonShootOff
  if (kind === 'holiday') return copy.nonShootHoliday
  if (kind === 'prep') return copy.nonShootPrep
  if (kind === 'rehearsal') return copy.nonShootRehearsal
  return copy.nonShootTravel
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
  const strips = useMemo(() => schedule?.strips ?? [], [schedule?.strips])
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
  const [stripDensity, setStripDensity] = useState<StripDensity>('compact')
  const [viewMode, setViewMode] = useState<StripViewMode>('board')
  const [sortKey, setSortKey] = useState<StripSortKey>('set')
  const [sortKey2, setSortKey2] = useState<StripSortKey | ''>('')
  const [sortKey3, setSortKey3] = useState<StripSortKey | ''>('')
  const [filter, setFilter] = useState<StripFilter>(emptyStripFilter)
  const [episodeFilterValue, setEpisodeFilterValue] = useState('')
  const [filterMode, setFilterMode] = useState<FilterMode>('highlight')
  const [splitView, setSplitView] = useState(false)
  const [rightPane, setRightPane] = useState<string>('boneyard')
  const [nonShootDate, setNonShootDate] = useState('')
  const [nonShootKind, setNonShootKind] = useState<NonShootDayKind>('off')
  const [nonShootLabel, setNonShootLabel] = useState('')
  const [blackoutTarget, setBlackoutTarget] = useState('')
  const [blackoutDate, setBlackoutDate] = useState('')
  const [message, setMessage] = useState('')

  const scheduleKey = schedule ? `${schedule.id}:${schedule.name}:${schedule.unit ?? ''}` : ''
  const [nameEdit, setNameEdit] = useState<string | null>(null)
  const [unitEdit, setUnitEdit] = useState<string | null>(null)
  const [seenScheduleKey, setSeenScheduleKey] = useState(scheduleKey)
  let nameDraft = nameEdit
  let unitDraft = unitEdit
  if (scheduleKey !== seenScheduleKey) {
    setSeenScheduleKey(scheduleKey)
    setNameEdit(null)
    setUnitEdit(null)
    nameDraft = null
    unitDraft = null
  }
  const nameValue = nameDraft ?? schedule?.name ?? ''
  const unitValue = unitDraft ?? schedule?.unit ?? ''
  const nameReady = schedule !== undefined && nameValue.trim().length > 0 && nameValue.trim() !== schedule.name
  const [undoable, setUndoable] = useState(false)
  const filled = useRef<string | null>(null)
  const count = Number(eighths)
  const ready = title.trim().length > 0 && Number.isInteger(count) && count >= 0

  const otherSchedules = useMemo(
    () => (project?.schedules ?? []).filter((item) => item.id !== schedule?.id),
    [project?.schedules, schedule?.id],
  )
  const effectiveRightPane =
    rightPane === 'boneyard' || otherSchedules.some((item) => item.id === rightPane) ? rightPane : 'boneyard'
  const rightSchedule = useMemo(
    () => (effectiveRightPane === 'boneyard' ? null : (otherSchedules.find((item) => item.id === effectiveRightPane) ?? null)),
    [effectiveRightPane, otherSchedules],
  )

  const board = useMemo(
    () => strips.filter((strip) => !((strip.kind === 'scene' || strip.kind === 'manual') && strip.dayId === null)),
    [strips],
  )
  const boneyard = useMemo(
    () => strips.filter((strip) => (strip.kind === 'scene' || strip.kind === 'manual') && strip.dayId === null),
    [strips],
  )
  const rightStrips = useMemo(() => rightSchedule?.strips ?? [], [rightSchedule?.strips])
  const rightBoard = useMemo(
    () => rightStrips.filter((strip) => !((strip.kind === 'scene' || strip.kind === 'manual') && strip.dayId === null)),
    [rightStrips],
  )
  const rightBoneyard = useMemo(
    () => rightStrips.filter((strip) => (strip.kind === 'scene' || strip.kind === 'manual') && strip.dayId === null),
    [rightStrips],
  )

  const stripIds = useMemo(() => strips.map((strip) => strip.id), [strips])
  const rightStripDndIds = useMemo(
    () => rightStrips.map((strip) => `${PANE_B_PREFIX}${strip.id}`),
    [rightStrips],
  )
  const allSortableIds = useMemo(
    () => (splitView && rightSchedule ? [...stripIds, ...rightStripDndIds] : stripIds),
    [rightSchedule, rightStripDndIds, splitView, stripIds],
  )

  const selectedSet = useMemo(() => new Set(selected), [selected])
  const sceneById = useMemo(
    () => new Map((project?.scenes ?? []).map((scene) => [scene.id, scene])),
    [project?.scenes],
  )
  const locationById = useMemo(
    () => new Map((project?.locations ?? []).map((loc) => [loc.id, loc])),
    [project?.locations],
  )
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

  const commit = useCallback(
    (next: Strip[], live: string, withUndo: boolean) => {
      if (!schedule) return
      onCommand({ type: 'set-strips', scheduleId: schedule.id, strips: next })
      setMessage(live)
      setUndoable(withUndo)
    },
    [onCommand, schedule],
  )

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

  const addDay = useCallback(
    (afterId: string | null) => {
      if (!schedule) return
      const number = schedule.strips.filter((strip) => strip.kind === 'day').length + 1
      commit(
        placeOnBoard(schedule.strips, { kind: 'day', id: newId(), label: fill(copy.dayName, { n: String(number) }) }, afterId),
        '',
        false,
      )
    },
    [commit, schedule],
  )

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
    if (viewMode !== 'board') return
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
  }, [addDay, focusedId, project, schedule, viewMode])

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

  const remove = useCallback(
    (id: string) => {
      if (!schedule) return
      const result = dismissStrip(schedule.strips, id)
      if (!result) return
      if (result.kind === 'boneyard') commit(result.strips, copy.stripToBoneyardUndo, true)
      else if (result.kind === 'deleted') commit(result.strips, copy.stripDeletedUndo, true)
      else commit(result.strips, '', false)
    },
    [commit, schedule],
  )

  const removeFromRight = useCallback(
    (id: string) => {
      if (!rightSchedule) return
      const result = dismissStrip(rightSchedule.strips, id)
      if (!result) return
      onCommand({ type: 'set-strips', scheduleId: rightSchedule.id, strips: result.strips })
      if (result.kind === 'boneyard') {
        setMessage(copy.stripToBoneyardUndo)
        setUndoable(true)
      } else if (result.kind === 'deleted') {
        setMessage(copy.stripDeletedUndo)
        setUndoable(true)
      } else {
        setMessage('')
        setUndoable(false)
      }
    },
    [onCommand, rightSchedule],
  )

  const transferStrip = useCallback(
    (stripId: string, direction: 'to-right' | 'to-left', targetOverId: string | null = null) => {
      if (!project || !schedule) return
      if (effectiveRightPane === 'boneyard') {
        const over = direction === 'to-right' ? boneyardDropId : boardDropId
        let working = schedule.strips
        if (direction === 'to-left' && !working.some((item) => item.kind === 'day')) {
          working = placeOnBoard(working, { kind: 'day', id: newId(), label: fill(copy.dayName, { n: '1' }) }, null)
        }
        const result = moveStrip(working, stripId, over)
        if (result.rejected) {
          setMessage(copy.dayBreakBoneyard)
          setUndoable(false)
          return
        }
        if (!result.changed) return
        const place = sceneMove(result.strips, stripId, project.scenes)
        commit(
          result.strips,
          place
            ? fill(copy.sceneMoved, place)
            : fill(copy.stripTransferred, { target: direction === 'to-right' ? copy.paneBoneyard : schedule.name }),
          true,
        )
        return
      }
      if (!rightSchedule) return
      const source = direction === 'to-right' ? schedule : rightSchedule
      const target = direction === 'to-right' ? rightSchedule : schedule
      const result = transferStripBetweenSchedules(source.strips, target.strips, stripId, targetOverId, newId)
      if (!result.changed) return
      onCommand({
        type: 'batch',
        commands: [
          { type: 'set-strips', scheduleId: source.id, strips: result.sourceStrips },
          { type: 'set-strips', scheduleId: target.id, strips: result.targetStrips },
        ],
      })
      setMessage(fill(copy.stripTransferred, { target: scheduleOptionLabel(target) }))
      setUndoable(true)
    },
    [commit, effectiveRightPane, onCommand, project, rightSchedule, schedule],
  )

  function onDragEnd(event: DragEndEvent) {
    if (!project || !schedule || !event.over) return
    const activeRaw = String(event.active.id)
    const overRaw = String(event.over.id)
    const activeFromRight = activeRaw.startsWith(PANE_B_PREFIX)
    const overOnRight = overRaw.startsWith(PANE_B_PREFIX)

    if (rightSchedule && (activeFromRight || overOnRight)) {
      const activeId = activeFromRight ? activeRaw.slice(PANE_B_PREFIX.length) : activeRaw
      const overId = overOnRight ? overRaw.slice(PANE_B_PREFIX.length) : overRaw

      if (activeFromRight && overOnRight) {
        const result = moveStrip(rightSchedule.strips, activeId, overId)
        if (result.rejected) {
          setMessage(copy.dayBreakBoneyard)
          setUndoable(false)
          return
        }
        if (!result.changed) return
        onCommand({ type: 'set-strips', scheduleId: rightSchedule.id, strips: result.strips })
        const place = sceneMove(result.strips, activeId, project.scenes)
        setMessage(place ? fill(copy.sceneMoved, place) : '')
        setUndoable(false)
        return
      }

      transferStrip(activeId, activeFromRight ? 'to-left' : 'to-right', overId)
      return
    }

    const result = moveStrip(schedule.strips, activeRaw, overRaw)
    if (result.rejected) {
      setMessage(copy.dayBreakBoneyard)
      setUndoable(false)
      return
    }
    if (!result.changed) return
    const place = sceneMove(result.strips, activeRaw, project.scenes)
    commit(result.strips, place ? fill(copy.sceneMoved, place) : '', false)
  }

  const boneyardLabel = fill(copy.boneyardCount, { n: String(boneyard.length) })
  const rightBoneyardLabel = fill(copy.boneyardCount, { n: String(rightBoneyard.length) })
  const [dndSink, setDndSink] = useState<HTMLDivElement | null>(null)

  const totalByDayId = useMemo(() => {
    if (!project) return new Map<string, DayTotal>()
    const totals = dayTotals(strips, project.scenes, project.settings)
    return new Map(totals.map((item) => [item.dayId, item]))
  }, [project, strips])

  const rightTotalByDayId = useMemo(() => {
    if (!project || !rightSchedule) return new Map<string, DayTotal>()
    const totals = dayTotals(rightSchedule.strips, project.scenes, project.settings)
    return new Map(totals.map((item) => [item.dayId, item]))
  }, [project, rightSchedule])

  const analysis = useMemo(
    () => (project && schedule ? analyzeScheduleConflicts(project, schedule.id) : null),
    [project, schedule],
  )
  const rightAnalysis = useMemo(
    () => (project && rightSchedule ? analyzeScheduleConflicts(project, rightSchedule.id) : null),
    [project, rightSchedule],
  )
  const metrics = useMemo(
    () => (project && schedule ? scheduleMetrics(project, schedule.id) : null),
    [project, schedule],
  )
  const rightMetrics = useMemo(
    () => (project && rightSchedule ? scheduleMetrics(project, rightSchedule.id) : null),
    [project, rightSchedule],
  )

  const cast = useMemo(
    () => (project?.elements ?? []).filter((element) => element.categoryIds.includes('builtin-cast')),
    [project?.elements],
  )
  const storyDays = useMemo(() => {
    const seen = new Set<string>()
    for (const scene of project?.scenes ?? []) {
      const value = scene.storyDay?.trim()
      if (value) seen.add(value)
    }
    return [...seen].sort((a, b) => {
      const na = Number(a)
      const nb = Number(b)
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb
      return a.localeCompare(b)
    })
  }, [project?.scenes])

  const filterActive = hasActiveFilter(filter)
  const filterCounts = useMemo(() => {
    if (!filterActive) return { shown: 0, total: 0 }
    let shown = 0
    let total = 0
    for (const strip of strips) {
      if (strip.kind !== 'scene' && strip.kind !== 'manual') continue
      total += 1
      const scene = strip.kind === 'scene' ? (sceneById.get(strip.sceneId) ?? null) : null
      if (stripMatchesFilter(strip, scene, filter)) shown += 1
    }
    return { shown, total }
  }, [filter, filterActive, sceneById, strips])

  const editing = strips.find((strip) => strip.id === editorId)
  const editingScene = editing?.kind === 'scene' ? (sceneById.get(editing.sceneId) ?? null) : null
  const selectedStrips = useMemo(() => strips.filter((strip) => selectedSet.has(strip.id)), [selectedSet, strips])

  const toggleSelected = useCallback((id: string) => {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  }, [])

  function assignLocation() {
    if (!bulkLocation) return
    const commands: AtomicCommand[] = []
    for (const strip of selectedStrips) {
      if (strip.kind !== 'scene') continue
      commands.push({ type: 'update-scene', sceneId: strip.sceneId, patch: { locationId: bulkLocation } })
    }
    if (commands.length > 0) {
      onCommand(commands.length === 1 ? commands[0]! : { type: 'batch', commands })
    }
  }

  function assignCast() {
    if (!project || !bulkCast) return
    const commands: AtomicCommand[] = []
    const manuals = new Set(selectedStrips.filter((strip) => strip.kind === 'manual').map((strip) => strip.id))
    if (manuals.size > 0 && schedule) {
      commands.push({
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
      const scene = sceneById.get(strip.sceneId)
      if (!scene || scene.elementIds.includes(bulkCast)) continue
      commands.push({
        type: 'update-scene',
        sceneId: scene.id,
        patch: { elementIds: [...scene.elementIds, bulkCast] },
      })
    }
    if (commands.length > 0) {
      onCommand(commands.length === 1 ? commands[0]! : { type: 'batch', commands })
    }
  }

  function sortBoard() {
    if (!project || !schedule) return
    const keys: StripSortKey[] = [sortKey]
    if (sortKey2 && !keys.includes(sortKey2)) keys.push(sortKey2)
    if (sortKey3 && !keys.includes(sortKey3)) keys.push(sortKey3)
    commit(
      sortScheduleStrips(
        schedule.strips,
        project.scenes,
        project.elements,
        keys.length === 1 ? keys[0]! : keys,
        project.locations,
      ),
      copy.stripsSortedUndo,
      true,
    )
  }

  function renameSchedule(event: FormEvent) {
    event.preventDefault()
    if (!schedule || !nameReady) return
    onCommand({ type: 'update-schedule', scheduleId: schedule.id, patch: { name: nameValue.trim() } })
  }

  function commitUnit(raw: string) {
    if (!schedule) return
    const next = raw.trim()
    const current = schedule.unit ?? ''
    if (next === current) return
    onCommand({ type: 'update-schedule', scheduleId: schedule.id, patch: { unit: next.length > 0 ? next : null } })
  }

  function updateStartDate(raw: string) {
    if (!schedule) return
    const next = raw.trim()
    const current = schedule.startDate ?? ''
    if (next === current) return
    onCommand({
      type: 'update-schedule',
      scheduleId: schedule.id,
      patch: { startDate: next.length > 0 ? next : null },
    })
  }

  function duplicateBoard() {
    if (!schedule) return
    onCommand({ type: 'duplicate-schedule', scheduleId: schedule.id })
  }

  function addShootUnit() {
    if (!project || !schedule) return
    const existingUnits = new Set(project.schedules.map((item) => item.unit?.trim().toLowerCase()).filter(Boolean))
    let nextUnit: string = UNIT_PRESETS.find((preset) => !existingUnits.has(preset.toLowerCase())) ?? ''
    if (!nextUnit) {
      let n = project.schedules.length + 1
      while (existingUnits.has(`unit ${n}`)) n += 1
      nextUnit = `Unit ${n}`
    }
    const newSchedId = newId()
    const newSchedule: Schedule = {
      id: newSchedId,
      name: nextUnit,
      unit: nextUnit,
      strips: [{ kind: 'day', id: newId(), label: fill(copy.dayName, { n: '1' }) }],
      ...(schedule.startDate ? { startDate: schedule.startDate } : {}),
    }
    onCommand({ type: 'add-schedule', schedule: newSchedule })
    if (splitView) setRightPane(newSchedId)
  }

  function switchSchedule(scheduleId: string) {
    if (!project || scheduleId === project.activeScheduleId) return
    onCommand({ type: 'set-active-schedule', scheduleId })
  }

  function addNonShootDay(event: FormEvent) {
    event.preventDefault()
    if (!schedule || !/^\d{4}-\d{2}-\d{2}$/.test(nonShootDate)) return
    const existing = schedule.nonShootDays ?? []
    const label = nonShootLabel.trim()
    const next = [
      ...existing.filter((item) => item.date !== nonShootDate),
      label ? { date: nonShootDate, kind: nonShootKind, label } : { date: nonShootDate, kind: nonShootKind },
    ]
    onCommand({ type: 'update-schedule', scheduleId: schedule.id, patch: { nonShootDays: next } })
    setNonShootDate('')
    setNonShootLabel('')
  }

  function removeNonShootDay(date: string) {
    if (!schedule) return
    const remaining = (schedule.nonShootDays ?? []).filter((item) => item.date !== date)
    onCommand({
      type: 'update-schedule',
      scheduleId: schedule.id,
      patch: { nonShootDays: remaining.length > 0 ? remaining : null },
    })
  }

  function addQuickBlackout(event: FormEvent) {
    event.preventDefault()
    if (!project || !blackoutTarget || !/^\d{4}-\d{2}-\d{2}$/.test(blackoutDate)) return
    const [kind, id] = blackoutTarget.split(':')
    if (!id) return
    if (kind === 'el') {
      const elem = project.elements.find((item) => item.id === id)
      if (!elem) return
      const next = [...new Set([...(elem.blackoutDates ?? []), blackoutDate])].sort()
      onCommand({ type: 'update-element', elementId: elem.id, patch: { blackoutDates: next } })
    } else if (kind === 'loc') {
      const loc = project.locations.find((item) => item.id === id)
      if (!loc) return
      const next = [...new Set([...(loc.blackoutDates ?? []), blackoutDate])].sort()
      onCommand({ type: 'update-location', locationId: loc.id, patch: { blackoutDates: next } })
    }
    setBlackoutDate('')
  }

  function toggleCast(scene: Scene, elementId: string) {
    const elementIds = scene.elementIds.includes(elementId)
      ? scene.elementIds.filter((id) => id !== elementId)
      : [...scene.elementIds, elementId]
    onCommand({ type: 'update-scene', sceneId: scene.id, patch: { elementIds } })
  }

  const filterStripState = useCallback(
    (strip: Strip, scene: Scene | null): 'match' | 'dim' | null => {
      if (!filterActive || strip.kind === 'day' || strip.kind === 'banner') return null
      return stripMatchesFilter(strip, scene, filter) ? 'match' : 'dim'
    },
    [filter, filterActive],
  )

  const episodes = useMemo(() => projectEpisodes(project), [project])
  const blocks = useMemo(() => projectBlocks(project), [project])
  const episodeCodeById = useMemo(
    () => new Map(episodes.map((episode) => [episode.id, episode.code])),
    [episodes],
  )
  const dayEpisodesByDayId = useMemo(() => {
    const map = new Map<string, DayEpisodeBreakdown[]>()
    if (!project || episodes.length === 0) return map
    let currentDayId: string | null = null
    let bucket: Scene[] = []
    const flush = () => {
      if (!currentDayId) return
      map.set(currentDayId, episodesOnScenes(project, bucket))
    }
    for (const strip of strips) {
      if (strip.kind === 'day') {
        flush()
        currentDayId = strip.id
        bucket = []
        continue
      }
      if (!currentDayId || strip.kind !== 'scene' || strip.dayId !== currentDayId) continue
      const scene = project.scenes.find((item) => item.id === strip.sceneId)
      if (scene) bucket.push(scene)
    }
    flush()
    return map
  }, [episodes.length, project, strips])

  function onEpisodeFilterChange(value: string) {
    setEpisodeFilterValue(value)
    if (!value) {
      setFilter((current) => ({ ...current, episodeId: '', blockEpisodeIds: undefined }))
      return
    }
    if (value.startsWith('block:')) {
      const blockId = value.slice('block:'.length)
      const ids = episodes.filter((ep) => ep.blockId === blockId).map((ep) => ep.id)
      setFilter((current) => ({ ...current, episodeId: '', blockEpisodeIds: ids }))
      return
    }
    setFilter((current) => ({ ...current, episodeId: value, blockEpisodeIds: undefined }))
  }

  const visibleList = useCallback(
    (list: Strip[]): Strip[] => {
      if (!filterActive || filterMode !== 'isolate') return list
      return list.filter((strip) => {
        if (strip.kind === 'day' || strip.kind === 'banner') return true
        const scene = strip.kind === 'scene' ? (sceneById.get(strip.sceneId) ?? null) : null
        return stripMatchesFilter(strip, scene, filter)
      })
    },
    [filter, filterActive, filterMode, sceneById],
  )

  const castForStrip = useCallback(
    (strip: Strip, scene: Scene | null): (Element & { castId: number })[] => {
      if (!project) return []
      if (strip.kind === 'scene' && scene) return castOnScene(project, scene)
      if (strip.kind === 'manual') return castByIds(project, strip.castIds)
      return []
    },
    [project],
  )

  const visibleBoard = useMemo(() => visibleList(board), [board, visibleList])
  const visibleBoneyard = useMemo(() => visibleList(boneyard), [boneyard, visibleList])
  const visibleRightBoard = useMemo(() => visibleList(rightBoard), [rightBoard, visibleList])
  const visibleRightBoneyard = useMemo(() => visibleList(rightBoneyard), [rightBoneyard, visibleList])

  const blackoutEntities = useMemo(() => {
    if (!project) return []
    const items: { key: string; kind: 'el' | 'loc'; id: string; label: string; dates: string[] }[] = []
    for (const elem of cast) {
      items.push({
        key: `el:${elem.id}`,
        kind: 'el',
        id: elem.id,
        label: elem.castId ? `Cast #${elem.castId} ${elem.name}` : `Cast: ${elem.name}`,
        dates: elem.blackoutDates ?? [],
      })
    }
    for (const loc of project.locations) {
      items.push({
        key: `loc:${loc.id}`,
        kind: 'loc',
        id: loc.id,
        label: `Location: ${loc.name}`,
        dates: loc.blackoutDates ?? [],
      })
    }
    return items
  }, [cast, project])

  return (
    <div
      className="stripboard-root"
      onContextMenu={(event) => {
        if (!project || !schedule) return
        const sortQuick = (key: StripSortKey) => {
          commit(
            sortScheduleStrips(schedule.strips, project.scenes, project.elements, key, project.locations),
            copy.stripsSortedUndo,
            true,
          )
        }
        contributeContextMenu(event, {
          contextLabel: scheduleOptionLabel(schedule),
          contextDetail: 'Stripboard',
          phase: 'plan',
          groups: [
            {
              id: 'stripboard-board-actions',
              label: 'Schedule',
              items: [
                {
                  id: 'sb-add-day',
                  label: copy.addDayBreak,
                  icon: 'calendar',
                  shortcut: 'D',
                  onSelect: () => addDay(focusedId),
                },
                {
                  id: 'sb-view-mode',
                  label: 'View mode',
                  icon: 'grid',
                  submenu: [
                    {
                      id: 'sb-mode-board',
                      label: moduleLabels.stripboard,
                      checked: viewMode === 'board',
                      onSelect: () => setViewMode('board'),
                    },
                    {
                      id: 'sb-mode-geo',
                      label: 'Geo map',
                      checked: viewMode === 'geo',
                      onSelect: () => setViewMode('geo'),
                    },
                    {
                      id: 'sb-mode-dood',
                      label: moduleLabels.dood,
                      checked: viewMode === 'dood',
                      onSelect: () => setViewMode('dood'),
                    },
                  ],
                },
                {
                  id: 'sb-density',
                  label: stripDensity === 'compact' ? 'Detailed strips' : 'Compact strips',
                  icon: 'format',
                  checked: stripDensity === 'detailed',
                  onSelect: () => setStripDensity((mode) => (mode === 'compact' ? 'detailed' : 'compact')),
                },
                {
                  id: 'sb-split',
                  label: copy.splitView,
                  icon: 'split',
                  checked: splitView,
                  onSelect: () => setSplitView((open) => !open),
                },
                {
                  id: 'sb-sort-sub',
                  label: 'Sort strips by',
                  icon: 'sort',
                  disabled: strips.length === 0,
                  submenu: [
                    { id: 'sb-sort-set', label: copy.sortBySet, onSelect: () => sortQuick('set') },
                    { id: 'sb-sort-loc', label: copy.sortLocation, onSelect: () => sortQuick('location') },
                    { id: 'sb-sort-ie', label: copy.sortIntExt, onSelect: () => sortQuick('int-ext') },
                    { id: 'sb-sort-dn', label: copy.sortDayNight, onSelect: () => sortQuick('day-night') },
                    { id: 'sb-sort-cast', label: copy.sortCast, onSelect: () => sortQuick('cast') },
                    { id: 'sb-sort-story', label: copy.sortStoryDay, onSelect: () => sortQuick('story-day') },
                  ],
                },
                {
                  id: 'sb-zoom-sub',
                  label: `Zoom (${Math.round(zoom * 100)}%)`,
                  icon: 'zoom-in',
                  submenu: [
                    {
                      id: 'sb-zoom-in',
                      label: 'Zoom in',
                      icon: 'zoom-in',
                      shortcut: 'Ctrl+=',
                      disabled: zoom >= zoomSteps[zoomSteps.length - 1]!,
                      onSelect: () => setZoom((z) => stepZoom(z, 1)),
                    },
                    {
                      id: 'sb-zoom-out',
                      label: 'Zoom out',
                      icon: 'zoom-out',
                      shortcut: 'Ctrl+-',
                      disabled: zoom <= zoomSteps[0]!,
                      onSelect: () => setZoom((z) => stepZoom(z, -1)),
                    },
                    {
                      id: 'sb-zoom-reset',
                      label: 'Reset zoom (100%)',
                      disabled: zoom === 1,
                      onSelect: () => setZoom(1),
                    },
                  ],
                },
                ...(hasActiveFilter(filter)
                  ? [
                      {
                        id: 'sb-clear-filters',
                        label: copy.clearFilters,
                        icon: 'filter' as const,
                        onSelect: () => {
                          setFilter(emptyStripFilter)
                          setEpisodeFilterValue('')
                        },
                      },
                    ]
                  : []),
                {
                  id: 'sb-duplicate-schedule',
                  label: copy.duplicateSchedule,
                  icon: 'duplicate',
                  onSelect: duplicateBoard,
                },
              ],
            },
          ],
        })
      }}
    >
      <p className="strip-live" aria-live="polite" aria-atomic="true">
        {message}
      </p>
      {undoable ? (
        <button type="button" onClick={onUndo}>
          {copy.undo}
        </button>
      ) : null}
      {project && schedule && metrics ? (
        <section className="strip-metrics-bar" aria-label={copy.metricsBarLabel}>
          <div className="strip-metric">
            <span className="strip-metric-label">{copy.metricShootDays}</span>
            <strong className="strip-metric-value" data-metric="shoot-days">
              {metrics.shootDays}
            </strong>
          </div>
          <div className="strip-metric">
            <span className="strip-metric-label">{copy.metricTotalPages}</span>
            <strong className="strip-metric-value" data-metric="total-pages">
              {formatEighths(metrics.totalEighths)}
            </strong>
          </div>
          <div className="strip-metric">
            <span className="strip-metric-label">{copy.metricAvgPages}</span>
            <strong className="strip-metric-value" data-metric="avg-pages">
              {formatAvgPages(metrics.avgEighthsPerDay)}
            </strong>
          </div>
          <div className="strip-metric">
            <span className="strip-metric-label">{copy.metricHoldDays}</span>
            <strong className="strip-metric-value" data-metric="hold-days">
              {metrics.castHoldDays}
            </strong>
          </div>
          <div className="strip-metric">
            <span className="strip-metric-label">{copy.metricLocationMoves}</span>
            <strong className="strip-metric-value" data-metric="location-moves">
              {metrics.locationMoves}
            </strong>
          </div>
          <div className="strip-metric">
            <span className="strip-metric-label">{copy.metricConflicts}</span>
            <strong
              className={metrics.activeConflicts > 0 ? 'strip-metric-value strip-metric-alert' : 'strip-metric-value'}
              data-metric="active-conflicts"
            >
              {metrics.activeConflicts > 0 ? `! ${metrics.activeConflicts}` : '0'}
            </strong>
          </div>
        </section>
      ) : null}
      {project && schedule ? (
        <>
          <form className="element-form ui-row-flex" onSubmit={renameSchedule}>
            <label>
              <span className="ui-inline-label-muted">{copy.switchSchedule}</span>
              <select
                className="ui-select-pill"
                value={schedule.id}
                onChange={(event) => switchSchedule(event.target.value)}
              >
                {project.schedules.map((item) => (
                  <option key={item.id} value={item.id}>
                    {scheduleOptionLabel(item)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="ui-inline-label-muted">{copy.scheduleName}</span>
              <input
                type="text"
                className="ui-inline-input ui-inline-title"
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
            <label>
              <span className="ui-inline-label-muted">{copy.scheduleStartDate}</span>
              <input
                type="date"
                value={schedule.startDate ?? ''}
                onChange={(event) => updateStartDate(event.target.value)}
              />
            </label>
            <label>
              <span className="ui-inline-label-muted">{copy.shootUnit}</span>
              <input
                type="text"
                className="ui-inline-input"
                list="shoot-unit-presets"
                value={unitValue}
                placeholder="Main Unit"
                onChange={(event) => setUnitEdit(event.target.value)}
                onBlur={(event) => commitUnit(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    commitUnit(event.currentTarget.value)
                    event.currentTarget.blur()
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    setUnitEdit(null)
                    event.currentTarget.blur()
                  }
                }}
              />
            </label>
            <datalist id="shoot-unit-presets">
              {UNIT_PRESETS.map((preset) => (
                <option key={preset} value={preset} />
              ))}
            </datalist>
            <button type="button" onClick={addShootUnit}>
              {copy.addUnit}
            </button>
          </form>
          <div className="strip-view-switcher">
            <SegmentedControl
              ariaLabel={copy.stripViewLabel}
              value={viewMode}
              options={[
                { value: 'board', label: copy.stripViewBoard },
                { value: 'geo', label: copy.stripViewGeo },
                { value: 'dood', label: copy.stripViewDood },
              ]}
              onChange={setViewMode}
            />
          </div>
          {viewMode === 'geo' ? (
            <GeoStripboard
              project={project}
              schedule={schedule}
              onCommand={onCommand}
              onFilterLocation={(locationId) => {
                setFilter((current) => ({ ...current, locationId }))
                setViewMode('board')
              }}
            />
          ) : viewMode === 'dood' ? (
            <DayOutOfDays project={project} onCommand={onCommand} embedded />
          ) : (
            <>
          <form className="element-form ui-quick-add" onSubmit={addManual}>
            <label>
              <span className="ui-inline-label-muted">{copy.stripTitle}</span>
              <input
                type="text"
                value={title}
                placeholder={copy.stripTitle}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <label>
              <span className="ui-inline-label-muted">{copy.eighths}</span>
              <input
                type="number"
                className="ui-cell-num"
                min={0}
                step={1}
                value={eighths}
                onChange={(event) => setEighths(event.target.value)}
              />
            </label>
            <button type="submit" disabled={!ready}>
              {copy.addStrip}
            </button>
          </form>
          <div className="element-form ui-row-flex">
            <button
              type="button"
              aria-pressed={splitView}
              onClick={() => setSplitView((current) => !current)}
            >
              {copy.splitView}
            </button>
            {splitView ? (
              <label>
                <span className="ui-inline-label-muted">{copy.rightPaneLabel}</span>
                <select
                  className="ui-select-pill"
                  value={effectiveRightPane}
                  onChange={(event) => setRightPane(event.target.value)}
                >
                  <option value="boneyard">{copy.paneBoneyard}</option>
                  {otherSchedules.map((item) => (
                    <option key={item.id} value={item.id}>
                      {scheduleOptionLabel(item)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <SegmentedControl
              size="sm"
              ariaLabel={copy.stripDensityLabel}
              value={stripDensity}
              options={[
                { value: 'compact', label: copy.stripCompact },
                { value: 'detailed', label: copy.stripDetailed },
              ]}
              onChange={setStripDensity}
            />
            <button type="button" onClick={() => setZoom((current) => stepZoom(current, -1))} disabled={zoom === zoomSteps[0]}>
              {copy.zoomOut}
            </button>
            <button type="button" onClick={() => setZoom((current) => stepZoom(current, 1))} disabled={zoom === zoomSteps[zoomSteps.length - 1]}>
              {copy.zoomIn}
            </button>
            <label>
              <span className="ui-inline-label-muted">{copy.sortStrips}</span>
              <select
                className="ui-select-pill"
                value={sortKey}
                onChange={(event) => setSortKey(event.target.value as StripSortKey)}
              >
                <option value="set">{copy.sortBySet}</option>
                <option value="location">{copy.sortLocation}</option>
                <option value="int-ext">{copy.sortIntExt}</option>
                <option value="day-night">{copy.sortDayNight}</option>
                <option value="cast">{copy.sortCast}</option>
                <option value="story-day">{copy.sortStoryDay}</option>
              </select>
            </label>
            <label>
              <span className="ui-inline-label-muted">{copy.sortThenBy}</span>
              <select
                className="ui-select-pill"
                value={sortKey2}
                onChange={(event) => {
                  const next = event.target.value as StripSortKey | ''
                  setSortKey2(next)
                  if (!next) setSortKey3('')
                }}
              >
                <option value="">{copy.sortNone}</option>
                <option value="set">{copy.sortBySet}</option>
                <option value="location">{copy.sortLocation}</option>
                <option value="int-ext">{copy.sortIntExt}</option>
                <option value="day-night">{copy.sortDayNight}</option>
                <option value="cast">{copy.sortCast}</option>
                <option value="story-day">{copy.sortStoryDay}</option>
              </select>
            </label>
            {sortKey2 ? (
              <label>
                <span className="ui-inline-label-muted">{copy.sortAndBy}</span>
                <select
                  className="ui-select-pill"
                  value={sortKey3}
                  onChange={(event) => setSortKey3(event.target.value as StripSortKey | '')}
                >
                  <option value="">{copy.sortNone}</option>
                  <option value="set">{copy.sortBySet}</option>
                  <option value="location">{copy.sortLocation}</option>
                  <option value="int-ext">{copy.sortIntExt}</option>
                  <option value="day-night">{copy.sortDayNight}</option>
                  <option value="cast">{copy.sortCast}</option>
                  <option value="story-day">{copy.sortStoryDay}</option>
                </select>
              </label>
            ) : null}
            <button type="button" onClick={sortBoard} disabled={strips.length === 0}>
              {copy.sortStrips}
            </button>
            <button type="button" onClick={() => addDay(focusedId)}>
              {copy.addDayBreak}
            </button>
            <form className="element-form ui-quick-add" onSubmit={addBanner}>
              <label>
                <span className="ui-inline-label-muted">{copy.bannerText}</span>
                <input
                  type="text"
                  value={bannerText}
                  placeholder={copy.bannerText}
                  onChange={(event) => setBannerText(event.target.value)}
                />
              </label>
              <label>
                <span className="ui-inline-label-muted">{copy.bannerType}</span>
                <select
                  className="ui-select-pill"
                  value={bannerKind}
                  onChange={(event) => setBannerKind(event.target.value as BannerType)}
                >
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
            <section className="strip-filter-bar" aria-label={copy.filterBarHeading}>
              {episodes.length > 0 ? (
                <label>
                  <span className="ui-inline-label-muted">{copy.stripboardEpisodeFilter}</span>
                  <select
                    className="ui-select-pill"
                    aria-label={copy.stripboardEpisodeFilter}
                    value={episodeFilterValue}
                    onChange={(event) => onEpisodeFilterChange(event.target.value)}
                  >
                    <option value="">{copy.stripboardAllEpisodes}</option>
                    {blocks.map((block) => (
                      <option key={`block:${block.id}`} value={`block:${block.id}`}>
                        {block.name}
                      </option>
                    ))}
                    {episodes.map((episode) => (
                      <option key={episode.id} value={episode.id}>
                        {episodeLabel(episode)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label>
                <span className="ui-inline-label-muted">{copy.filterCast}</span>
                <select
                  className="ui-select-pill"
                  value={filter.castId}
                  onChange={(event) => setFilter((current) => ({ ...current, castId: event.target.value }))}
                >
                  <option value="">{copy.filterAll}</option>
                  {cast.map((element) => (
                    <option key={element.id} value={element.id}>
                      {element.castId ? `${element.castId} ${element.name}` : element.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="ui-inline-label-muted">{copy.filterLocation}</span>
                <select
                  className="ui-select-pill"
                  value={filter.locationId}
                  onChange={(event) => setFilter((current) => ({ ...current, locationId: event.target.value }))}
                >
                  <option value="">{copy.filterAll}</option>
                  {project.locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="ui-inline-label-muted">{copy.filterElement}</span>
                <select
                  className="ui-select-pill"
                  value={filter.elementId}
                  onChange={(event) => setFilter((current) => ({ ...current, elementId: event.target.value }))}
                >
                  <option value="">{copy.filterAll}</option>
                  {project.elements.map((elem) => (
                    <option key={elem.id} value={elem.id}>
                      {elem.name}
                    </option>
                  ))}
                </select>
              </label>
              <SegmentedControl<'' | IntExt>
                size="sm"
                ariaLabel={copy.filterIntExt}
                value={filter.intExt}
                options={[
                  { value: '', label: copy.filterAll },
                  { value: 'INT', label: 'INT' },
                  { value: 'EXT', label: 'EXT' },
                  { value: 'INT/EXT', label: 'INT/EXT' },
                ]}
                onChange={(intExt) => setFilter((current) => ({ ...current, intExt }))}
              />
              <label>
                <span className="ui-inline-label-muted">{copy.filterDayNight}</span>
                <select
                  className="ui-select-pill"
                  value={filter.dayNight}
                  onChange={(event) =>
                    setFilter((current) => ({ ...current, dayNight: event.target.value as '' | 'day' | 'night' }))
                  }
                >
                  <option value="">{copy.filterAll}</option>
                  <option value="day">{copy.filterDay}</option>
                  <option value="night">{copy.filterNight}</option>
                </select>
              </label>
              {storyDays.length > 0 ? (
                <label>
                  <span className="ui-inline-label-muted">{copy.filterStoryDay}</span>
                  <select
                    className="ui-select-pill"
                    value={filter.storyDay}
                    onChange={(event) => setFilter((current) => ({ ...current, storyDay: event.target.value }))}
                  >
                    <option value="">{copy.filterAll}</option>
                    {storyDays.map((dayVal) => (
                      <option key={dayVal} value={dayVal}>
                        {dayVal}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <SegmentedControl
                size="sm"
                ariaLabel={copy.filterModeLabel}
                value={filterMode}
                options={[
                  { value: 'highlight', label: copy.filterHighlight },
                  { value: 'isolate', label: copy.filterIsolate },
                ]}
                onChange={setFilterMode}
              />
              {filterActive ? (
                <>
                  <span className="help" role="status">
                    {fill(copy.filterMatchCount, {
                      shown: String(filterCounts.shown),
                      total: String(filterCounts.total),
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFilter(emptyStripFilter)
                      setEpisodeFilterValue('')
                    }}
                  >
                    {copy.clearFilters}
                  </button>
                </>
              ) : null}
            </section>
          ) : null}
          <details className="strip-drawer">
            <summary>{copy.calendarAndConstraints}</summary>
            <div className="strip-drawer-body">
              <section aria-label={copy.nonShootDaysHeading}>
                <h3>{copy.nonShootDaysHeading}</h3>
                <form className="element-form ui-quick-add" onSubmit={addNonShootDay}>
                  <label>
                    <span className="ui-inline-label-muted">{copy.nonShootDate}</span>
                    <input
                      type="date"
                      value={nonShootDate}
                      onChange={(event) => setNonShootDate(event.target.value)}
                    />
                  </label>
                  <label>
                    <span className="ui-inline-label-muted">{copy.nonShootKind}</span>
                    <select
                      className="ui-select-pill"
                      value={nonShootKind}
                      onChange={(event) => setNonShootKind(event.target.value as NonShootDayKind)}
                    >
                      {nonShootDayKinds.map((kind) => (
                        <option key={kind} value={kind}>
                          {nonShootKindLabel(kind)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="ui-inline-label-muted">{copy.nonShootLabel}</span>
                    <input
                      type="text"
                      value={nonShootLabel}
                      placeholder={copy.nonShootLabel}
                      onChange={(event) => setNonShootLabel(event.target.value)}
                    />
                  </label>
                  <button type="submit" disabled={!/^\d{4}-\d{2}-\d{2}$/.test(nonShootDate)}>
                    {copy.addNonShootDay}
                  </button>
                </form>
                {(schedule.nonShootDays?.length ?? 0) > 0 ? (
                  <ul className="date-pill-list">
                    {(schedule.nonShootDays ?? []).map((item) => (
                      <li key={item.date} className="date-pill">
                        <span>
                          {item.date} · {nonShootKindLabel(item.kind)}
                          {item.label ? ` (${item.label})` : ''}
                        </span>
                        <button
                          type="button"
                          aria-label={fill(copy.removeNonShootDay, { date: item.date })}
                          onClick={() => removeNonShootDay(item.date)}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
              {blackoutEntities.length > 0 ? (
                <section aria-label={copy.blackoutDates}>
                  <h3>{copy.blackoutDates}</h3>
                  <form className="element-form ui-quick-add" onSubmit={addQuickBlackout}>
                    <label>
                      <span className="ui-inline-label-muted">{copy.blackoutDates}</span>
                      <select
                        className="ui-select-pill"
                        value={blackoutTarget}
                        onChange={(event) => setBlackoutTarget(event.target.value)}
                      >
                        <option value="">{copy.filterAll}</option>
                        {blackoutEntities.map((item) => (
                          <option key={item.key} value={item.key}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span className="ui-inline-label-muted">{copy.blackoutDateInput}</span>
                      <input
                        type="date"
                        value={blackoutDate}
                        onChange={(event) => setBlackoutDate(event.target.value)}
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={!blackoutTarget || !/^\d{4}-\d{2}-\d{2}$/.test(blackoutDate)}
                    >
                      {copy.addBlackoutDate}
                    </button>
                  </form>
                  {blackoutEntities.some((item) => item.dates.length > 0) ? (
                    <ul className="date-pill-list">
                      {blackoutEntities
                        .filter((item) => item.dates.length > 0)
                        .flatMap((item) =>
                          item.dates.map((date) => (
                            <li key={`${item.key}:${date}`} className="date-pill">
                              <span>
                                {item.label}: {date}
                              </span>
                              <button
                                type="button"
                                aria-label={fill(copy.removeBlackoutDate, { date: `${item.label} ${date}` })}
                                onClick={() => {
                                  const remaining = item.dates.filter((d) => d !== date)
                                  if (item.kind === 'el') {
                                    onCommand({
                                      type: 'update-element',
                                      elementId: item.id,
                                      patch: { blackoutDates: remaining.length > 0 ? remaining : null },
                                    })
                                  } else {
                                    onCommand({
                                      type: 'update-location',
                                      locationId: item.id,
                                      patch: { blackoutDates: remaining.length > 0 ? remaining : null },
                                    })
                                  }
                                }}
                              >
                                ×
                              </button>
                            </li>
                          )),
                        )}
                    </ul>
                  ) : null}
                </section>
              ) : null}
              <section aria-label={copy.conflictsHeading}>
                <h3>{copy.conflictsHeading}</h3>
                {analysis && analysis.conflicts.length > 0 ? (
                  <ul className="conflict-summary-list">
                    {analysis.conflicts.map((conflict) => (
                      <li key={conflict.id} className="conflict-summary-item">
                        <span className="strip-conflict-badge" data-severity={conflict.severity}>
                          {conflict.severity === 'error' ? '!' : '⚠'} {conflict.summary}
                        </span>
                        <span>{conflict.detail}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="help">{copy.noConflicts}</p>
                )}
              </section>
            </div>
          </details>
          {strips.length > 0 && selectedStrips.length > 0 ? (
            <div className="element-form ui-floating-bar">
              <div className="ui-row-flex">
                <strong className="ui-inline-label-muted">
                  {selectedStrips.length} selected
                </strong>
                <label>
                  <span className="ui-inline-label-muted">{copy.shootLocation}</span>
                  <select
                    className="ui-select-pill"
                    value={bulkLocation}
                    onChange={(event) => setBulkLocation(event.target.value)}
                  >
                    <option value="">{copy.noShootLocation}</option>
                    {project.locations.map((location) => (
                      <option key={location.id} value={location.id}>
                        {location.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={bulkLocation.length === 0 || !selectedStrips.some((strip) => strip.kind === 'scene')}
                  onClick={assignLocation}
                >
                  {copy.assignLocation}
                </button>
                {cast.length > 0 ? (
                  <>
                    <label>
                      <span className="ui-inline-label-muted">{copy.sortCast}</span>
                      <select
                        className="ui-select-pill"
                        value={bulkCast}
                        onChange={(event) => setBulkCast(event.target.value)}
                      >
                        <option value="">{copy.sortCast}</option>
                        {cast.map((element) => (
                          <option key={element.id} value={element.id}>
                            {element.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={bulkCast.length === 0 || selectedStrips.length === 0}
                      onClick={assignCast}
                    >
                      {copy.assignCast}
                    </button>
                  </>
                ) : null}
              </div>
              <button
                type="button"
                className="ui-ghost-cue"
                onClick={() => setSelected([])}
              >
                {copy.clearFilters}
              </button>
            </div>
          ) : null}
          {project && editingScene ? (
            <>
              <ScenePanel project={project} scene={editingScene} onCommand={onCommand} />
              <fieldset className="ui-segmented-fieldset">
                <legend>{copy.sortCast}</legend>
                <div className="ui-chip-bar">
                  {cast.map((element) => (
                    <label key={element.id} className="choice-pill">
                      <input
                        type="checkbox"
                        checked={editingScene.elementIds.includes(element.id)}
                        onChange={() => toggleCast(editingScene, element.id)}
                      />
                      <span>{element.name}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          ) : null}
            </>
          )}
        </>
      ) : (
        <button type="button" disabled>
          {copy.addStrip}
        </button>
      )}
      {viewMode === 'board' && strips.length === 0 && !splitView ? <p>{copy.stripsEmpty}</p> : null}
      {viewMode === 'board' && project && schedule && (strips.length > 0 || splitView) ? (
        <>
          <div ref={setDndSink} hidden />
          {dndSink ? (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={onDragEnd}
              accessibility={{ container: dndSink }}
            >
              <div
                className="strip-scale"
                data-zoom={String(zoom)}
                data-strip-density={stripDensity}
                style={{ zoom }}
              >
                <SortableContext items={allSortableIds} strategy={restStrategy}>
                  {splitView ? (
                    <div
                      className="stripboard-split"
                      data-split-mode={effectiveRightPane === 'boneyard' ? 'boneyard' : 'schedule'}
                    >
                      <section className="stripboard-pane" aria-label={scheduleOptionLabel(schedule)}>
                        <div className="stripboard-pane-header">
                          <h2>{scheduleOptionLabel(schedule)}</h2>
                        </div>
                        {visibleBoard.length > 0 ? (
                          <ul aria-label={moduleLabels.stripboard} className="stripboard">
                            {visibleBoard.map((strip) => {
                              const scene = strip.kind === 'scene' ? (sceneById.get(strip.sceneId) ?? null) : null
                              const location = scene?.locationId ? (locationById.get(scene.locationId) ?? null) : null
                              return (
                                <SortableStrip
                                  key={strip.id}
                                  dndId={strip.id}
                                  strip={strip}
                                  scene={scene}
                                  episodeCode={scene?.episodeId ? episodeCodeById.get(scene.episodeId) : undefined}
                                  dayEpisodes={strip.kind === 'day' ? dayEpisodesByDayId.get(strip.id) : undefined}
                                  location={location}
                                  castMembers={castForStrip(strip, scene)}
                                  dayDate={strip.kind === 'day' ? analysis?.dateByDayId.get(strip.id) : undefined}
                                  conflicts={
                                    strip.kind === 'day'
                                      ? (analysis?.byDayId.get(strip.id) ?? [])
                                      : (analysis?.byStripId.get(strip.id) ?? [])
                                  }
                                  density={stripDensity}
                                  filterState={filterStripState(strip, scene)}
                                  total={strip.kind === 'day' ? totalByDayId.get(strip.id) : undefined}
                                  selected={selectedSet.has(strip.id)}
                                  editing={editorId === strip.id}
                                  onRemove={remove}
                                  onFocus={setFocusedId}
                                  onToggle={toggleSelected}
                                  onEdit={setEditorId}
                                  transferLabel={
                                    strip.kind === 'scene' || strip.kind === 'manual'
                                      ? effectiveRightPane === 'boneyard'
                                        ? copy.sendToBoneyard
                                        : copy.transferToRight
                                      : undefined
                                  }
                                  transferDirection="to-right"
                                  onTransfer={(id) => transferStrip(id, 'to-right')}
                                />
                              )
                            })}
                          </ul>
                        ) : (
                          <p className="help">{copy.stripsEmpty}</p>
                        )}
                        <DropZonePad id={boardDropId} />
                        {rightSchedule && visibleBoneyard.length > 0 ? (
                          <>
                            <h3 id="boneyard-label">{boneyardLabel}</h3>
                            <ul aria-labelledby="boneyard-label" className="stripboard">
                              {visibleBoneyard.map((strip) => {
                                const scene = strip.kind === 'scene' ? (sceneById.get(strip.sceneId) ?? null) : null
                                const location = scene?.locationId ? (locationById.get(scene.locationId) ?? null) : null
                                return (
                                  <SortableStrip
                                    key={strip.id}
                                    dndId={strip.id}
                                    strip={strip}
                                    scene={scene}
                                    episodeCode={scene?.episodeId ? episodeCodeById.get(scene.episodeId) : undefined}
                                    location={location}
                                    castMembers={castForStrip(strip, scene)}
                                    conflicts={[]}
                                    density={stripDensity}
                                    filterState={filterStripState(strip, scene)}
                                    selected={selectedSet.has(strip.id)}
                                    editing={editorId === strip.id}
                                    onRemove={remove}
                                    onFocus={setFocusedId}
                                    onToggle={toggleSelected}
                                    onEdit={setEditorId}
                                    transferLabel={copy.transferToRight}
                                    transferDirection="to-right"
                                    onTransfer={(id) => transferStrip(id, 'to-right')}
                                  />
                                )
                              })}
                            </ul>
                            <DropZonePad id={boneyardDropId} />
                          </>
                        ) : null}
                      </section>

                      <section
                        className="stripboard-pane"
                        aria-label={rightSchedule ? scheduleOptionLabel(rightSchedule) : copy.paneBoneyard}
                      >
                        {effectiveRightPane === 'boneyard' ? (
                          <>
                            <div className="stripboard-pane-header">
                              <h2 id="boneyard-label">{boneyardLabel}</h2>
                            </div>
                            {visibleBoneyard.length > 0 ? (
                              <ul aria-labelledby="boneyard-label" className="stripboard">
                                {visibleBoneyard.map((strip) => {
                                  const scene = strip.kind === 'scene' ? (sceneById.get(strip.sceneId) ?? null) : null
                                  const location = scene?.locationId ? (locationById.get(scene.locationId) ?? null) : null
                                  return (
                                    <SortableStrip
                                      key={strip.id}
                                      dndId={strip.id}
                                      strip={strip}
                                      scene={scene}
                                      episodeCode={scene?.episodeId ? episodeCodeById.get(scene.episodeId) : undefined}
                                      location={location}
                                      castMembers={castForStrip(strip, scene)}
                                      conflicts={[]}
                                      density={stripDensity}
                                      filterState={filterStripState(strip, scene)}
                                      selected={selectedSet.has(strip.id)}
                                      editing={editorId === strip.id}
                                      onRemove={remove}
                                      onFocus={setFocusedId}
                                      onToggle={toggleSelected}
                                      onEdit={setEditorId}
                                      transferLabel={copy.moveToBoard}
                                      transferDirection="to-left"
                                      onTransfer={(id) => transferStrip(id, 'to-left')}
                                    />
                                  )
                                })}
                              </ul>
                            ) : (
                              <p className="help">{copy.boneyardCount.replace('{n}', '0')}</p>
                            )}
                            <DropZonePad id={boneyardDropId} />
                          </>
                        ) : rightSchedule ? (
                          <>
                            <div className="stripboard-pane-header">
                              <h2>{scheduleOptionLabel(rightSchedule)}</h2>
                              {rightMetrics ? (
                                <span className="help">
                                  {rightMetrics.shootDays}d · {formatEighths(rightMetrics.totalEighths)} pp ·{' '}
                                  {rightMetrics.castHoldDays} H · {rightMetrics.activeConflicts} conflicts
                                </span>
                              ) : null}
                            </div>
                            {visibleRightBoard.length > 0 ? (
                              <ul aria-label={scheduleOptionLabel(rightSchedule)} className="stripboard">
                                {visibleRightBoard.map((strip) => {
                                  const scene = strip.kind === 'scene' ? (sceneById.get(strip.sceneId) ?? null) : null
                                  const location = scene?.locationId ? (locationById.get(scene.locationId) ?? null) : null
                                  return (
                                    <SortableStrip
                                      key={`${PANE_B_PREFIX}${strip.id}`}
                                      dndId={`${PANE_B_PREFIX}${strip.id}`}
                                      strip={strip}
                                      scene={scene}
                                      episodeCode={scene?.episodeId ? episodeCodeById.get(scene.episodeId) : undefined}
                                      location={location}
                                      castMembers={castForStrip(strip, scene)}
                                      dayDate={strip.kind === 'day' ? rightAnalysis?.dateByDayId.get(strip.id) : undefined}
                                      conflicts={
                                        strip.kind === 'day'
                                          ? (rightAnalysis?.byDayId.get(strip.id) ?? [])
                                          : (rightAnalysis?.byStripId.get(strip.id) ?? [])
                                      }
                                      density={stripDensity}
                                      filterState={filterStripState(strip, scene)}
                                      total={strip.kind === 'day' ? rightTotalByDayId.get(strip.id) : undefined}
                                      selected={false}
                                      editing={false}
                                      onRemove={removeFromRight}
                                      onFocus={setFocusedId}
                                      onToggle={() => {}}
                                      onEdit={() => {}}
                                      showCheckbox={false}
                                      showEdit={false}
                                      transferLabel={
                                        strip.kind === 'scene' || strip.kind === 'manual'
                                          ? copy.transferToLeft
                                          : undefined
                                      }
                                      transferDirection="to-left"
                                      onTransfer={(id) => transferStrip(id, 'to-left')}
                                    />
                                  )
                                })}
                              </ul>
                            ) : (
                              <p className="help">{copy.stripsEmpty}</p>
                            )}
                            <DropZonePad id={`${PANE_B_PREFIX}${boardDropId}`} />
                            {visibleRightBoneyard.length > 0 ? (
                              <>
                                <h3 id="right-boneyard-label">{rightBoneyardLabel}</h3>
                                <ul aria-labelledby="right-boneyard-label" className="stripboard">
                                  {visibleRightBoneyard.map((strip) => {
                                    const scene = strip.kind === 'scene' ? (sceneById.get(strip.sceneId) ?? null) : null
                                    const location = scene?.locationId ? (locationById.get(scene.locationId) ?? null) : null
                                    return (
                                      <SortableStrip
                                        key={`${PANE_B_PREFIX}${strip.id}`}
                                        dndId={`${PANE_B_PREFIX}${strip.id}`}
                                        strip={strip}
                                        scene={scene}
                                        episodeCode={scene?.episodeId ? episodeCodeById.get(scene.episodeId) : undefined}
                                        location={location}
                                        castMembers={castForStrip(strip, scene)}
                                        conflicts={[]}
                                        density={stripDensity}
                                        filterState={filterStripState(strip, scene)}
                                        selected={false}
                                        editing={false}
                                        onRemove={removeFromRight}
                                        onFocus={setFocusedId}
                                        onToggle={() => {}}
                                        onEdit={() => {}}
                                        showCheckbox={false}
                                        showEdit={false}
                                        transferLabel={copy.transferToLeft}
                                        transferDirection="to-left"
                                        onTransfer={(id) => transferStrip(id, 'to-left')}
                                      />
                                    )
                                  })}
                                </ul>
                              </>
                            ) : null}
                            <DropZonePad id={`${PANE_B_PREFIX}${boneyardDropId}`} />
                          </>
                        ) : null}
                      </section>
                    </div>
                  ) : (
                    <>
                      {visibleBoard.length > 0 ? (
                        <ul aria-label={moduleLabels.stripboard} className="stripboard">
                          {visibleBoard.map((strip) => {
                            const scene = strip.kind === 'scene' ? (sceneById.get(strip.sceneId) ?? null) : null
                            const location = scene?.locationId ? (locationById.get(scene.locationId) ?? null) : null
                            return (
                              <SortableStrip
                                key={strip.id}
                                dndId={strip.id}
                                strip={strip}
                                scene={scene}
                                episodeCode={scene?.episodeId ? episodeCodeById.get(scene.episodeId) : undefined}
                                dayEpisodes={strip.kind === 'day' ? dayEpisodesByDayId.get(strip.id) : undefined}
                                location={location}
                                castMembers={castForStrip(strip, scene)}
                                dayDate={strip.kind === 'day' ? analysis?.dateByDayId.get(strip.id) : undefined}
                                conflicts={
                                  strip.kind === 'day'
                                    ? (analysis?.byDayId.get(strip.id) ?? [])
                                    : (analysis?.byStripId.get(strip.id) ?? [])
                                }
                                density={stripDensity}
                                filterState={filterStripState(strip, scene)}
                                total={strip.kind === 'day' ? totalByDayId.get(strip.id) : undefined}
                                selected={selectedSet.has(strip.id)}
                                editing={editorId === strip.id}
                                onRemove={remove}
                                onFocus={setFocusedId}
                                onToggle={toggleSelected}
                                onEdit={setEditorId}
                                onAddDayAfter={addDay}
                              />
                            )
                          })}
                        </ul>
                      ) : null}
                      {visibleBoneyard.length > 0 ? <h2 id="boneyard-label">{boneyardLabel}</h2> : null}
                      {visibleBoneyard.length > 0 ? (
                        <ul aria-labelledby="boneyard-label" className="stripboard">
                          {visibleBoneyard.map((strip) => {
                            const scene = strip.kind === 'scene' ? (sceneById.get(strip.sceneId) ?? null) : null
                            const location = scene?.locationId ? (locationById.get(scene.locationId) ?? null) : null
                            return (
                              <SortableStrip
                                key={strip.id}
                                dndId={strip.id}
                                strip={strip}
                                scene={scene}
                                episodeCode={scene?.episodeId ? episodeCodeById.get(scene.episodeId) : undefined}
                                dayEpisodes={strip.kind === 'day' ? dayEpisodesByDayId.get(strip.id) : undefined}
                                location={location}
                                castMembers={castForStrip(strip, scene)}
                                conflicts={[]}
                                density={stripDensity}
                                filterState={filterStripState(strip, scene)}
                                selected={selectedSet.has(strip.id)}
                                editing={editorId === strip.id}
                                onRemove={remove}
                                onFocus={setFocusedId}
                                onToggle={toggleSelected}
                                onEdit={setEditorId}
                                onAddDayAfter={addDay}
                              />
                            )
                          })}
                        </ul>
                      ) : null}
                      <DropZonePad id={boneyardDropId} />
                    </>
                  )}
                </SortableContext>
              </div>
            </DndContext>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

function DropZonePad({ id }: { id: string }) {
  const { setNodeRef } = useDroppable({ id })
  return <div ref={setNodeRef} className="boneyard-pad" aria-hidden="true" />
}

const SortableStrip = memo(function SortableStrip({
  dndId,
  strip,
  scene,
  episodeCode,
  dayEpisodes,
  location,
  castMembers,
  dayDate,
  conflicts,
  density,
  filterState,
  total,
  selected,
  editing,
  showCheckbox = true,
  showEdit = true,
  transferLabel,
  transferDirection,
  onTransfer,
  onRemove,
  onFocus,
  onToggle,
  onEdit,
  onAddDayAfter,
}: {
  dndId: string
  strip: Strip
  scene: Scene | null
  episodeCode?: string
  dayEpisodes?: readonly DayEpisodeBreakdown[]
  location: Location | null
  castMembers: (Element & { castId: number })[]
  dayDate?: string
  conflicts: ScheduleConflict[]
  density: StripDensity
  filterState: 'match' | 'dim' | null
  total?: DayTotal
  selected: boolean
  editing: boolean
  showCheckbox?: boolean
  showEdit?: boolean
  transferLabel?: string
  transferDirection?: 'to-right' | 'to-left'
  onTransfer?: (stripId: string) => void
  onRemove: (id: string) => void
  onFocus: (id: string) => void
  onToggle: (id: string) => void
  onEdit: (id: string | null) => void
  onAddDayAfter?: (afterId: string) => void
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging, isOver } = useSortable({
    id: dndId,
  })
  if (strip.kind === 'scene' && !scene) return null
  const paper = strip.kind === 'scene' && scene ? stripPaper(scene.intExt, scene.timeOfDay) : null

  function onRowKeyDown(event: ReactKeyboardEvent<HTMLLIElement>) {
    if (!event.altKey || !onTransfer || !transferDirection) return
    if (transferDirection === 'to-right' && event.key === 'ArrowRight') {
      event.preventDefault()
      onTransfer(strip.id)
    } else if (transferDirection === 'to-left' && event.key === 'ArrowLeft') {
      event.preventDefault()
      onTransfer(strip.id)
    }
  }

  return (
    <li
      ref={setNodeRef}
      aria-roledescription="strip"
      className={paper ? 'strip' : 'strip strip-plain'}
      data-paper={paper ?? undefined}
      data-over={isOver ? 'true' : undefined}
      data-filter-state={filterState ?? undefined}
      data-density-view={density}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      onFocusCapture={() => onFocus(strip.id)}
      onKeyDown={onRowKeyDown}
      onContextMenu={(event) => {
        onFocus(strip.id)
        const titleText =
          strip.kind === 'scene'
            ? scene
              ? `Sc ${scene.number} · ${scene.heading}`
              : 'Scene strip'
            : strip.kind === 'manual'
              ? strip.title
              : strip.kind === 'day'
                ? strip.label
                : strip.text
        const detail =
          strip.kind === 'scene'
            ? 'Scene strip'
            : strip.kind === 'manual'
              ? 'Manual strip'
              : strip.kind === 'day'
                ? 'Shoot day'
                : 'Banner'
        contributeContextMenu(event, {
          contextLabel: titleText,
          contextDetail: detail,
          phase: 'plan',
          groups: [
            {
              id: `strip-item-${strip.id}`,
              items: [
                ...(showEdit && strip.kind === 'scene'
                  ? [
                      {
                        id: `strip-edit-${strip.id}`,
                        label: editing ? 'Close scene panel' : copy.editStrip,
                        icon: 'edit' as const,
                        onSelect: () => onEdit(editing ? null : strip.id),
                      },
                    ]
                  : []),
                ...(showCheckbox && (strip.kind === 'scene' || strip.kind === 'manual')
                  ? [
                      {
                        id: `strip-select-${strip.id}`,
                        label: selected ? 'Deselect strip' : 'Select strip',
                        icon: 'check' as const,
                        checked: selected,
                        onSelect: () => onToggle(strip.id),
                      },
                    ]
                  : []),
                ...(onAddDayAfter && strip.kind !== 'day'
                  ? [
                      {
                        id: `strip-day-after-${strip.id}`,
                        label: 'Insert day break after',
                        icon: 'calendar' as const,
                        shortcut: 'D',
                        onSelect: () => onAddDayAfter(strip.id),
                      },
                    ]
                  : []),
                ...(transferLabel && onTransfer
                  ? [
                      {
                        id: `strip-transfer-${strip.id}`,
                        label: transferLabel,
                        icon: 'nav' as const,
                        onSelect: () => onTransfer(strip.id),
                      },
                    ]
                  : []),
                {
                  id: `strip-copy-${strip.id}`,
                  label: 'Copy strip summary',
                  icon: 'copy',
                  onSelect: () => void copyTextToClipboard(titleText),
                },
                {
                  id: `strip-remove-${strip.id}`,
                  label:
                    (strip.kind === 'scene' || strip.kind === 'manual') && strip.dayId !== null
                      ? copy.sendToBoneyard
                      : copy.deleteStrip,
                  icon: 'trash',
                  danger: true,
                  onSelect: () => onRemove(strip.id),
                },
              ],
            },
          ],
        })
      }}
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
      {showCheckbox && (strip.kind === 'scene' || strip.kind === 'manual') ? (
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
          {episodeCode ? <span className="strip-episode-pill">{episodeCode}</span> : null}
          <span>{scene.number}</span>
          <span>{scene.heading}</span>
          {castMembers.length > 0 ? (
            <span className="strip-cast-pills" aria-label={copy.cast}>
              {castMembers.map((member) => (
                <span key={member.id} className="strip-cast-pill" title={member.name}>
                  {density === 'detailed' ? `${member.castId} ${member.name}` : String(member.castId)}
                </span>
              ))}
            </span>
          ) : null}
          {density === 'detailed' && location ? (
            <span className="strip-meta-pill">{location.name}</span>
          ) : null}
          {density === 'detailed' && scene.storyDay ? (
            <span className="strip-meta-pill">
              {copy.storyDay}: {scene.storyDay}
            </span>
          ) : null}
          {density === 'detailed' && scene.synopsis ? (
            <span className="strip-synopsis">{scene.synopsis}</span>
          ) : null}
          {conflicts.map((conflict) => (
            <span
              key={conflict.id}
              className="strip-conflict-badge"
              data-severity={conflict.severity}
              title={conflict.detail}
            >
              {conflict.severity === 'error' ? '!' : '⚠'} {conflict.summary}
            </span>
          ))}
          <span className="strip-eighths">{formatEighths(scene.eighths)}</span>
        </>
      ) : null}
      {strip.kind === 'manual' ? (
        <>
          <span className="strip-label">{strip.title}</span>
          {castMembers.length > 0 ? (
            <span className="strip-cast-pills" aria-label={copy.cast}>
              {castMembers.map((member) => (
                <span key={member.id} className="strip-cast-pill" title={member.name}>
                  {density === 'detailed' ? `${member.castId} ${member.name}` : String(member.castId)}
                </span>
              ))}
            </span>
          ) : null}
          {conflicts.map((conflict) => (
            <span
              key={conflict.id}
              className="strip-conflict-badge"
              data-severity={conflict.severity}
              title={conflict.detail}
            >
              {conflict.severity === 'error' ? '!' : '⚠'} {conflict.summary}
            </span>
          ))}
          <span className="strip-eighths">{formatEighths(strip.eighths)}</span>
        </>
      ) : null}
      {strip.kind === 'day' ? (
        <>
          <span className="strip-label">{strip.label}</span>
          {dayDate ? <span className="strip-day-date">{dayDate}</span> : null}
          {dayEpisodes && dayEpisodes.length > 0 ? (
            <span className="strip-day-episodes">
              {dayEpisodes.map((entry) => (
                <span key={entry.episodeId} className="strip-episode-pill" title={entry.title}>
                  Ep {entry.code}: {formatEighths(entry.eighths)}
                </span>
              ))}
            </span>
          ) : null}
          {conflicts.map((conflict) => (
            <span
              key={conflict.id}
              className="strip-conflict-badge"
              data-severity={conflict.severity}
              title={conflict.detail}
            >
              {conflict.severity === 'error' ? '!' : '⚠'} {conflict.summary}
            </span>
          ))}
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
      {transferLabel && onTransfer ? (
        <button type="button" onClick={() => onTransfer(strip.id)}>
          {transferLabel}
        </button>
      ) : null}
      {showEdit && strip.kind === 'scene' ? (
        <button type="button" aria-pressed={editing} onClick={() => onEdit(editing ? null : strip.id)}>
          {copy.editStrip}
        </button>
      ) : null}
      <button type="button" onClick={() => onRemove(strip.id)}>
        {copy.deleteStrip}
      </button>
    </li>
  )
})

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
