import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  actorStances,
  cameraRigKinds,
  floorPlanItemKinds,
  lightColorTemps,
  lightFixtureKinds,
  newId,
  propShapeKinds,
  shotDesignerColors,
  shotSizes,
  type ActorStance,
  type CameraRigKind,
  type Command,
  type FloorPlan,
  type FloorPlanItem,
  type FloorPlanItemKind,
  type FloorPlanLayers,
  type FloorPlanSnapshot,
  type LightColorTemp,
  type LightFixtureKind,
  type MotionWaypoint,
  type Project,
  type PropShapeKind,
  type ShotDesignerColor,
} from '../model'
import { floorPlanPdf } from '../pdf/floorplan'
import { loadScriptFont } from '../pdf/script'
import { saveVisualPdf } from '../pdf/visual'
import {
  addWaypointToItem,
  angleBetween,
  applyMoveWithFollowers,
  beamFromDragPoint,
  buildPullFromShotListPatch,
  buildSyncToShotListCommands,
  clampToPlan,
  computeAxis180,
  COVERAGE_TEMPLATES,
  createFloorPlanItem,
  createRoomWalls,
  createTemplateItems,
  DEFAULT_DURATION_SEC,
  DEFAULT_FLOOR_PLAN_HEIGHT,
  DEFAULT_FLOOR_PLAN_WIDTH,
  DEFAULT_GRID_STEP,
  DESIGNER_LENSES,
  endpointsToSegment,
  evaluatePlanPoses,
  floorPlanToSvg,
  formatLightKindLabel,
  formatPropShapeLabel,
  formatRigLabel,
  fovFromDragPoint,
  isCameraAcrossAxis,
  isItemVisibleInLayers,
  LAYER_PRESETS,
  lensToFovDeg,
  normalizeAngle,
  rebalanceWaypointTimes,
  resolveLayers,
  saveFloorPlanPng,
  saveFloorPlanSvg,
  segmentEndpoints,
  snapToGrid,
  snapToWallEndpoints,
  zoomViewportAroundPoint,
  type CoverageTemplateId,
  type LayerPresetId,
} from '../visual/floorplan'
import { copy } from './copy'
import { contributeContextMenu } from './context-menu'
import { InlineInput, StepperInput } from './controls'
import { storeImageFile } from './media-store'
import {
  Axis180Overlay,
  BlueprintSvgImage,
  ConeResizeHandles,
  ItemBadgesOverlay,
  LiveHudOverlay,
  MarqueeRectOverlay,
  MotionPathOverlay,
  RotationHandle,
  SegmentEndpointHandles,
  ShotDesignerItemGraphic,
  WallDraftOverlay,
} from './ShotDesignerCanvas'
import { setExporting as markExporting } from './update'

const QUICK_LENSES = ['18mm', '24mm', '35mm', '50mm', '85mm', '135mm'] as const
const SPEED_OPTIONS = [0.5, 1, 2] as const
const PATH_CAPABLE_KINDS = new Set<FloorPlanItemKind>(['actor', 'camera', 'light', 'prop'])

const KIND_SHORTCUTS: Partial<Record<FloorPlanItemKind, string>> = {
  camera: 'C',
  actor: 'A',
  light: 'L',
  wall: 'W',
}

type InteractionMode = 'select' | 'place' | 'pan' | 'mark'
type InspectorTab = 'inspector' | 'shots' | 'setups' | 'layers'

function kindLabel(kind: FloorPlanItemKind): string {
  switch (kind) {
    case 'wall':
      return copy.floorPlanKindWall
    case 'door':
      return copy.floorPlanKindDoor
    case 'window':
      return copy.floorPlanKindWindow
    case 'actor':
      return copy.floorPlanKindActor
    case 'camera':
      return copy.floorPlanKindCamera
    case 'light':
      return copy.floorPlanKindLight
    case 'prop':
      return copy.floorPlanKindProp
    case 'arrow':
      return copy.floorPlanKindArrow
    case 'note':
      return copy.floorPlanKindNote
  }
}

function colorLabel(color: ShotDesignerColor): string {
  return color.charAt(0).toUpperCase() + color.slice(1)
}

function colorTempLabel(temp: LightColorTemp): string {
  switch (temp) {
    case 'daylight':
      return 'Daylight (5600K)'
    case 'tungsten':
      return 'Tungsten (3200K)'
    case 'neutral':
      return 'Neutral'
    case 'warm':
      return 'Warm gel'
    case 'cool':
      return 'Cool gel'
    case 'negative':
      return 'Negative fill'
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

export function FloorPlans({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  const planNameId = useId()
  const playheadId = useId()
  const freezeNameId = useId()
  const blueprintInputRef = useRef<HTMLInputElement>(null)

  const [planName, setPlanName] = useState('')
  const [planSceneId, setPlanSceneId] = useState('')
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [freezeName, setFreezeName] = useState('')
  const [activeId, setActiveId] = useState('')

  // Calm Select default; clicking a placement tool enters single-shot place mode
  const [tool, setTool] = useState<FloorPlanItemKind>('camera')
  const [mode, setMode] = useState<InteractionMode>('select')
  const [spacePanning, setSpacePanning] = useState(false)
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('inspector')
  const [mobilePanelOpen, setMobilePanelOpen] = useState(true)

  // Single + multi-selection state
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [snapEnabled, setSnapEnabled] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 })

  // Playback state
  const [playing, setPlaying] = useState(false)
  const [loop, setLoop] = useState(true)
  const [speed, setSpeed] = useState<(typeof SPEED_OPTIONS)[number]>(1)
  const [progress, setProgress] = useState(0)

  // Direct canvas manipulation states
  const [dragMoveDelta, setDragMoveDelta] = useState<{ ids: Set<string>; dx: number; dy: number } | null>(null)
  const [dragRotState, setDragRotState] = useState<{ itemId: string; rotation: number } | null>(null)
  const [dragSegmentState, setDragSegmentState] = useState<{
    itemId: string
    x: number
    y: number
    rotation: number
    length: number
  } | null>(null)
  const [dragConeState, setDragConeState] = useState<{
    itemId: string
    fovDeg?: number
    fovRange?: number
    lens?: string
    beamDeg?: number
    beamRange?: number
  } | null>(null)
  const [dragWaypoint, setDragWaypoint] = useState<{
    itemId: string
    waypointId: string
    x: number
    y: number
  } | null>(null)
  const [wallDraft, setWallDraft] = useState<{ start: { x: number; y: number }; end: { x: number; y: number } } | null>(
    null,
  )
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null)
  const [liveHud, setLiveHud] = useState<{ x: number; y: number; text: string } | null>(null)

  const [status, setStatus] = useState('')
  const [holding, setHolding] = useState(false)

  const busy = useRef(false)
  const svgRef = useRef<SVGSVGElement>(null)
  const dragOriginRef = useRef<{
    primaryId: string
    ids: Set<string>
    startPlanX: number
    startPlanY: number
    moved: boolean
  } | null>(null)
  const rotOriginRef = useRef<{ itemId: string; cx: number; cy: number; moved: boolean } | null>(null)
  const segOriginRef = useRef<{
    itemId: string
    fixed: { x: number; y: number }
    dragEnd: 'start' | 'end'
    moved: boolean
  } | null>(null)
  const coneOriginRef = useRef<{ itemId: string; kind: 'camera' | 'light'; moved: boolean } | null>(null)
  const wpOriginRef = useRef<{ itemId: string; waypointId: string; moved: boolean } | null>(null)
  const panOriginRef = useRef<{
    startClientX: number
    startClientY: number
    startPanX: number
    startPanY: number
  } | null>(null)
  const marqueeOriginRef = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const wallDraftRef = useRef<{ start: { x: number; y: number }; end: { x: number; y: number }; moved: boolean } | null>(
    null,
  )
  const spaceUsedPanRef = useRef(false)
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map())
  const pinchStartRef = useRef<{
    dist: number
    midClientX: number
    midClientY: number
    startZoom: number
    startPan: { x: number; y: number }
  } | null>(null)

  const plans = useMemo(() => project?.floorPlans ?? [], [project?.floorPlans])
  const active: FloorPlan | undefined = plans.find((plan) => plan.id === activeId) ?? plans[0]
  const scenes = useMemo(() => (project?.scenes ?? []).filter((scene) => !scene.omitted), [project?.scenes])
  const castElements = useMemo(
    () => (project?.elements ?? []).filter((el) => el.castId !== undefined || el.categoryIds.includes('cast')),
    [project?.elements],
  )
  const castById = useMemo(() => new Map(castElements.map((el) => [el.id, el])), [castElements])
  const shotLists = useMemo(() => project?.shotLists ?? [], [project?.shotLists])
  const activeShotListId = active?.shotListId
  const linkedShotList = useMemo(
    () => (activeShotListId ? shotLists.find((list) => list.id === activeShotListId) : undefined) ?? shotLists[0],
    [activeShotListId, shotLists],
  )

  const layers = useMemo(() => resolveLayers(active?.layers), [active?.layers])
  const durationSec = active?.durationSec ?? DEFAULT_DURATION_SEC
  const primarySelectedId = selectedIds.length > 0 ? selectedIds[selectedIds.length - 1]! : null
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const poses = useMemo(() => {
    if (!active) return new Map()
    return evaluatePlanPoses(active, progress)
  }, [active, progress])

  const axis180 = useMemo(() => {
    if (!active || !layers.axis180) return null
    return computeAxis180(active, poses)
  }, [active, layers.axis180, poses])

  const cameras = useMemo(
    () => (active?.items ?? []).filter((item) => item.kind === 'camera'),
    [active?.items],
  )
  const actors = useMemo(
    () => (active?.items ?? []).filter((item) => item.kind === 'actor'),
    [active?.items],
  )

  const selectedItem = useMemo(
    () => (primarySelectedId ? active?.items.find((item) => item.id === primarySelectedId) ?? null : null),
    [active, primarySelectedId],
  )

  const animatedCount = useMemo(
    () => (active?.items ?? []).filter((item) => (item.path?.length ?? 0) > 0).length,
    [active?.items],
  )
  const trackingCount = useMemo(
    () => cameras.filter((cam) => Boolean(cam.trackTargetId)).length,
    [cameras],
  )

  // Animation loop via requestAnimationFrame
  useEffect(() => {
    if (!playing || !active) return
    let rafId = 0
    let lastTs = performance.now()
    const dur = Math.max(0.5, active.durationSec ?? DEFAULT_DURATION_SEC)

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastTs) / 1000)
      lastTs = now
      let finished = false
      setProgress((prev) => {
        const next = prev + (dtSec * speed) / dur
        if (next >= 1) {
          if (loop) return next % 1
          finished = true
          return 1
        }
        return next
      })
      if (finished) {
        setPlaying(false)
        return
      }
      rafId = window.requestAnimationFrame(tick)
    }
    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [playing, loop, speed, active])

  // Cursor-centered mouse wheel / trackpad pinch zoom on the SVG canvas
  useEffect(() => {
    const svg = svgRef.current
    if (!svg || !active) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey && Math.abs(event.deltaY) < 4) return
      event.preventDefault()
      const rect = svg.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const fx = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
      const fy = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12
      setZoom((curZoom) => {
        const next = Math.max(0.5, Math.min(3.5, curZoom * factor))
        setPan((curPan) => zoomViewportAroundPoint(curPan, curZoom, next, { fx, fy }, active.width, active.height).pan)
        return Math.round(next * 100) / 100
      })
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [active])

  // Desktop keyboard shortcuts (V, H, C, A, L, W, M, R, Space, Ctrl+D, Escape)
  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return
      const key = event.key.toLowerCase()

      if (event.code === 'Space') {
        event.preventDefault()
        if (!event.repeat) {
          spaceUsedPanRef.current = false
          setSpacePanning(true)
        }
        return
      }

      if (key === 'escape') {
        setMode('select')
        setSelectedIds([])
        setWallDraft(null)
        setMarquee(null)
        setLiveHud(null)
        return
      }

      if ((event.ctrlKey || event.metaKey) && key === 'd' && selectedIds.length > 0) {
        event.preventDefault()
        const clones: FloorPlanItem[] = []
        for (const id of selectedIds) {
          const src = active.items.find((entry) => entry.id === id)
          if (!src) continue
          const { shotId: _omitShotId, ...rest } = src
          void _omitShotId
          const pos = clampToPlan(src.x + 28, src.y + 28, active.width, active.height)
          clones.push({ ...rest, id: newId(), x: pos.x, y: pos.y })
        }
        if (clones.length > 0) {
          onCommand({
            type: 'update-floor-plan',
            floorPlanId: active.id,
            patch: { items: [...active.items, ...clones] },
          })
          setSelectedIds(clones.map((c) => c.id))
        }
        return
      }

      if (event.ctrlKey || event.metaKey || event.altKey) return

      if (key === 'v') {
        setMode('select')
      } else if (key === 'h') {
        setMode('pan')
      } else if (key === 'c') {
        setTool('camera')
        setMode('place')
      } else if (key === 'a') {
        setTool('actor')
        setMode('place')
      } else if (key === 'l') {
        setTool('light')
        setMode('place')
      } else if (key === 'w') {
        setTool('wall')
        setMode('place')
      } else if (key === 'm' && selectedItem && PATH_CAPABLE_KINDS.has(selectedItem.kind)) {
        setMode((cur) => (cur === 'mark' ? 'select' : 'mark'))
      } else if (key === 'r' && selectedIds.length > 0) {
        const delta = event.shiftKey ? -15 : 15
        onCommand({
          type: 'update-floor-plan',
          floorPlanId: active.id,
          patch: {
            items: active.items.map((entry) =>
              selectedIds.includes(entry.id) && !entry.locked
                ? { ...entry, rotation: normalizeAngle(entry.rotation + delta) }
                : entry,
            ),
          },
        })
      }
    }

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        setSpacePanning(false)
        if (!spaceUsedPanRef.current && !isEditableTarget(event.target)) {
          setPlaying((cur) => !cur)
        }
        spaceUsedPanRef.current = false
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [active, selectedIds, selectedItem, onCommand])

  if (!project) {
    return (
      <section className="visual-screen">
        <div className="guided-empty-card">
          <p>{copy.floorPlansEmpty}</p>
          <a className="button-link primary" href="#/home">
            {copy.openProjectsHome}
          </a>
        </div>
      </section>
    )
  }

  const viewWidth = active ? active.width / zoom : DEFAULT_FLOOR_PLAN_WIDTH
  const viewHeight = active ? active.height / zoom : DEFAULT_FLOOR_PLAN_HEIGHT
  const viewBox = active
    ? `${pan.x} ${pan.y} ${viewWidth} ${viewHeight}`
    : `0 0 ${DEFAULT_FLOOR_PLAN_WIDTH} ${DEFAULT_FLOOR_PLAN_HEIGHT}`
  const effectiveMode: InteractionMode = spacePanning ? 'pan' : mode

  function createPlan() {
    const trimmed = planName.trim() || `Diagram ${plans.length + 1}`
    const id = newId()
    const floorPlan: FloorPlan = {
      id,
      name: trimmed,
      notes: '',
      width: DEFAULT_FLOOR_PLAN_WIDTH,
      height: DEFAULT_FLOOR_PLAN_HEIGHT,
      items: [],
      durationSec: DEFAULT_DURATION_SEC,
      unit: 'ft',
    }
    if (planSceneId) floorPlan.sceneId = planSceneId
    onCommand({ type: 'add-floor-plan', floorPlan })
    setActiveId(id)
    setSelectedIds([])
    setPlanName('')
    setPlanSceneId('')
    setShowCreateForm(false)
    setProgress(0)
    setPlaying(false)
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setMode('select')
  }

  function updatePlan(
    patch: Extract<Command, { type: 'update-floor-plan' }>['patch'],
  ) {
    if (!active) return
    onCommand({ type: 'update-floor-plan', floorPlanId: active.id, patch })
  }

  function updateItems(nextItems: FloorPlanItem[]) {
    updatePlan({ items: nextItems })
  }

  function patchItem(itemId: string, updater: (item: FloorPlanItem) => FloorPlanItem) {
    if (!active) return
    updateItems(active.items.map((item) => (item.id === itemId ? updater(item) : item)))
  }

  function maybeSnap(x: number, y: number): { x: number; y: number } {
    if (!snapEnabled) return { x, y }
    return { x: snapToGrid(x, DEFAULT_GRID_STEP), y: snapToGrid(y, DEFAULT_GRID_STEP) }
  }

  function addItemAt(kind: FloorPlanItemKind, rawX: number, rawY: number, stayInPlace = false) {
    if (!active) return
    const snapped = maybeSnap(rawX, rawY)
    const pos = clampToPlan(snapped.x, snapped.y, active.width, active.height)
    const countOfKind = active.items.filter((item) => item.kind === kind).length
    const created = createFloorPlanItem(kind, countOfKind, pos.x, pos.y, newId())
    updateItems([...active.items, created])
    setSelectedIds([created.id])
    setInspectorTab('inspector')
    if (!stayInPlace) setMode('select')
  }

  function addItemCenter() {
    if (!active) return
    const centerX = pan.x + viewWidth / 2
    const centerY = pan.y + viewHeight / 2
    const offset = (active.items.length % 5) * 28 - 56
    addItemAt(tool, centerX + offset, centerY + offset / 2, false)
  }

  function insertRoomBox() {
    if (!active) return
    const existingWalls = active.items.filter((item) => item.kind === 'wall').length
    const existingDoors = active.items.filter((item) => item.kind === 'door').length
    const roomItems = createRoomWalls(
      active.width / 2,
      active.height / 2,
      Math.min(540, active.width - 140),
      Math.min(340, active.height - 140),
      newId,
      existingWalls,
      existingDoors,
    )
    updateItems([...active.items, ...roomItems])
    setStatus('Inserted room walls & door.')
  }

  function insertCoverageTemplate(templateId: CoverageTemplateId) {
    if (!active) return
    const centerX = pan.x + viewWidth / 2
    const centerY = pan.y + viewHeight / 2
    const created = createTemplateItems(templateId, centerX, centerY, newId, active.items)
    updateItems([...active.items, ...created])
    setSelectedIds(created.map((item) => item.id))
    const def = COVERAGE_TEMPLATES.find((t) => t.id === templateId)
    setStatus(`Inserted template: ${def?.name ?? templateId}.`)
  }

  function saveFreezeSnapshot() {
    if (!active) return
    const existing = active.snapshots ?? []
    const label = freezeName.trim() || `Setup ${existing.length + 1}`
    const snap: FloorPlanSnapshot = {
      id: newId(),
      name: label,
      createdAt: new Date().toISOString(),
      items: active.items.map((item) => ({
        ...item,
        ...(item.path ? { path: item.path.map((wp) => ({ ...wp })) } : {}),
      })),
    }
    updatePlan({ snapshots: [snap, ...existing] })
    setFreezeName('')
    setStatus(`Saved snapshot "${label}".`)
  }

  function restoreFreezeSnapshot(snap: FloorPlanSnapshot) {
    if (!active) return
    updatePlan({
      items: snap.items.map((item) => ({
        ...item,
        ...(item.path ? { path: item.path.map((wp) => ({ ...wp })) } : {}),
      })),
    })
    setSelectedIds([])
    setPlaying(false)
    setProgress(0)
    setStatus(`Restored snapshot "${snap.name}".`)
  }

  function deleteFreezeSnapshot(snapId: string) {
    if (!active) return
    updatePlan({ snapshots: (active.snapshots ?? []).filter((s) => s.id !== snapId) })
  }

  function duplicateSelected() {
    if (!active || selectedIds.length === 0) return
    const clones: FloorPlanItem[] = []
    for (const id of selectedIds) {
      const src = active.items.find((entry) => entry.id === id)
      if (!src) continue
      const { shotId: _omitShotId, ...rest } = src
      void _omitShotId
      const pos = clampToPlan(src.x + 28, src.y + 28, active.width, active.height)
      clones.push({ ...rest, id: newId(), x: pos.x, y: pos.y })
    }
    if (clones.length > 0) {
      updateItems([...active.items, ...clones])
      setSelectedIds(clones.map((c) => c.id))
    }
  }

  function deleteSelected() {
    if (!active || selectedIds.length === 0) return
    updateItems(active.items.filter((entry) => !selectedIdSet.has(entry.id)))
    setSelectedIds([])
  }

  function clientToPlan(clientX: number, clientY: number): { x: number; y: number } {
    const svg = svgRef.current
    if (!svg || !active) return { x: 0, y: 0 }
    const rect = svg.getBoundingClientRect()
    const scaleX = rect.width > 0 ? viewWidth / rect.width : 1
    const scaleY = rect.height > 0 ? viewHeight / rect.height : 1
    return clampToPlan(
      pan.x + (clientX - rect.left) * scaleX,
      pan.y + (clientY - rect.top) * scaleY,
      active.width,
      active.height,
    )
  }

  function onCanvasDrop(event: ReactDragEvent<SVGSVGElement>) {
    event.preventDefault()
    const kind = event.dataTransfer.getData('application/x-avps-sd-kind') as FloorPlanItemKind
    if (!kind || !floorPlanItemKinds.includes(kind)) return
    const pt = clientToPlan(event.clientX, event.clientY)
    addItemAt(kind, pt.x, pt.y, false)
  }

  function onCanvasClick(event: ReactMouseEvent<SVGSVGElement>) {
    if (!active) return
    if (
      event.target !== event.currentTarget &&
      !(event.target instanceof SVGRectElement && event.target.dataset.canvasBg === 'true')
    ) {
      return
    }
    if (effectiveMode === 'pan') return
    const pt = clientToPlan(event.clientX, event.clientY)
    if (effectiveMode === 'mark' && selectedItem && PATH_CAPABLE_KINDS.has(selectedItem.kind)) {
      const snapped = maybeSnap(pt.x, pt.y)
      const clamped = clampToPlan(snapped.x, snapped.y, active.width, active.height)
      patchItem(selectedItem.id, (cur) => addWaypointToItem(cur, clamped.x, clamped.y, newId()))
      return
    }
    if (effectiveMode === 'place') {
      // Wall clicks with drag are handled in pointerUp; single clicks drop a standard wall/item
      if (tool === 'wall' && wallDraftRef.current?.moved) return
      addItemAt(tool, pt.x, pt.y, event.shiftKey)
      return
    }
    // Calm Select default: clicking empty canvas deselects cleanly
    if (!marqueeOriginRef.current?.moved) {
      setSelectedIds([])
    }
  }

  function onSvgPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (!active) return
    activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })

    // Two-finger pinch-to-zoom & pan on touchscreens
    if (activePointersRef.current.size === 2) {
      const pts = [...activePointersRef.current.values()]
      const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y)
      pinchStartRef.current = {
        dist: Math.max(10, dist),
        midClientX: (pts[0]!.x + pts[1]!.x) / 2,
        midClientY: (pts[0]!.y + pts[1]!.y) / 2,
        startZoom: zoom,
        startPan: { ...pan },
      }
      dragOriginRef.current = null
      marqueeOriginRef.current = null
      wallDraftRef.current = null
      setDragMoveDelta(null)
      setMarquee(null)
      setWallDraft(null)
      return
    }

    const isBgTarget =
      event.target === event.currentTarget ||
      (event.target instanceof SVGRectElement && event.target.dataset.canvasBg === 'true')

    if (effectiveMode === 'pan' || event.button === 1) {
      event.preventDefault()
      if (spacePanning) spaceUsedPanRef.current = true
      event.currentTarget.setPointerCapture(event.pointerId)
      panOriginRef.current = {
        startClientX: event.clientX,
        startClientY: event.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
      }
      return
    }

    if (isBgTarget && effectiveMode === 'place' && tool === 'wall') {
      event.currentTarget.setPointerCapture(event.pointerId)
      const pt = clientToPlan(event.clientX, event.clientY)
      const snappedGrid = maybeSnap(pt.x, pt.y)
      const start = snapToWallEndpoints(snappedGrid, active.items)
      wallDraftRef.current = { start, end: start, moved: false }
      return
    }

    if (isBgTarget && effectiveMode === 'select' && event.button === 0) {
      event.currentTarget.setPointerCapture(event.pointerId)
      const pt = clientToPlan(event.clientX, event.clientY)
      marqueeOriginRef.current = { x: pt.x, y: pt.y, moved: false }
    }
  }

  function onSvgPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!active) return
    if (activePointersRef.current.has(event.pointerId)) {
      activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    }

    // Active two-finger pinch-zoom + pan
    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = [...activePointersRef.current.values()]
      const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y)
      const midX = (pts[0]!.x + pts[1]!.x) / 2
      const midY = (pts[0]!.y + pts[1]!.y) / 2
      const rect = event.currentTarget.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const ratio = dist / pinchStartRef.current.dist
      const nextZoom = Math.max(0.5, Math.min(3.5, pinchStartRef.current.startZoom * ratio))
      const fx = Math.max(0, Math.min(1, (pinchStartRef.current.midClientX - rect.left) / rect.width))
      const fy = Math.max(0, Math.min(1, (pinchStartRef.current.midClientY - rect.top) / rect.height))
      const zoomed = zoomViewportAroundPoint(
        pinchStartRef.current.startPan,
        pinchStartRef.current.startZoom,
        nextZoom,
        { fx, fy },
        active.width,
        active.height,
      )
      const newW = active.width / zoomed.zoom
      const newH = active.height / zoomed.zoom
      const panDx = ((midX - pinchStartRef.current.midClientX) / rect.width) * newW
      const panDy = ((midY - pinchStartRef.current.midClientY) / rect.height) * newH
      setZoom(zoomed.zoom)
      setPan({ x: zoomed.pan.x - panDx, y: zoomed.pan.y - panDy })
      return
    }

    if (panOriginRef.current) {
      const rect = event.currentTarget.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const dx = ((event.clientX - panOriginRef.current.startClientX) / rect.width) * viewWidth
      const dy = ((event.clientY - panOriginRef.current.startClientY) / rect.height) * viewHeight
      setPan({
        x: Math.max(-active.width * 0.45, Math.min(active.width * 0.85, panOriginRef.current.startPanX - dx)),
        y: Math.max(-active.height * 0.45, Math.min(active.height * 0.85, panOriginRef.current.startPanY - dy)),
      })
      return
    }

    if (wallDraftRef.current) {
      const pt = clientToPlan(event.clientX, event.clientY)
      const snappedGrid = maybeSnap(pt.x, pt.y)
      const end = snapToWallEndpoints(snappedGrid, active.items)
      if (Math.hypot(end.x - wallDraftRef.current.start.x, end.y - wallDraftRef.current.start.y) > 12) {
        wallDraftRef.current.moved = true
        wallDraftRef.current.end = end
        setWallDraft({ start: wallDraftRef.current.start, end })
      }
      return
    }

    if (marqueeOriginRef.current) {
      const pt = clientToPlan(event.clientX, event.clientY)
      if (Math.hypot(pt.x - marqueeOriginRef.current.x, pt.y - marqueeOriginRef.current.y) > 6) {
        marqueeOriginRef.current.moved = true
        setMarquee({ x1: marqueeOriginRef.current.x, y1: marqueeOriginRef.current.y, x2: pt.x, y2: pt.y })
      }
      return
    }

    if (rotOriginRef.current) {
      const pt = clientToPlan(event.clientX, event.clientY)
      let deg = angleBetween({ x: rotOriginRef.current.cx, y: rotOriginRef.current.cy }, pt)
      if (event.shiftKey) deg = normalizeAngle(Math.round(deg / 15) * 15)
      rotOriginRef.current.moved = true
      const rounded = Math.round(deg)
      setDragRotState({ itemId: rotOriginRef.current.itemId, rotation: rounded })
      setLiveHud({ x: rotOriginRef.current.cx, y: rotOriginRef.current.cy, text: `${rounded}°` })
      return
    }

    if (segOriginRef.current) {
      const pt = clientToPlan(event.clientX, event.clientY)
      const snappedGrid = maybeSnap(pt.x, pt.y)
      const movedPt = snapToWallEndpoints(snappedGrid, active.items, segOriginRef.current.itemId)
      const startPt = segOriginRef.current.dragEnd === 'start' ? movedPt : segOriginRef.current.fixed
      const endPt = segOriginRef.current.dragEnd === 'end' ? movedPt : segOriginRef.current.fixed
      const seg = endpointsToSegment(startPt, endPt)
      segOriginRef.current.moved = true
      setDragSegmentState({ itemId: segOriginRef.current.itemId, ...seg })
      const unitDist = (seg.length / DEFAULT_GRID_STEP).toFixed(1)
      setLiveHud({ x: seg.x, y: seg.y, text: `${unitDist} ${active.unit ?? 'ft'} · ${seg.rotation}°` })
      return
    }

    if (coneOriginRef.current) {
      const item = active.items.find((entry) => entry.id === coneOriginRef.current!.itemId)
      if (!item) return
      const pt = clientToPlan(event.clientX, event.clientY)
      coneOriginRef.current.moved = true
      if (coneOriginRef.current.kind === 'camera') {
        const res = fovFromDragPoint(item, pt)
        setDragConeState({ itemId: item.id, fovDeg: res.fovDeg, fovRange: res.fovRange, lens: res.lens })
        setLiveHud({ x: item.x, y: item.y, text: `${res.lens} · ${res.fovDeg}°` })
      } else {
        const res = beamFromDragPoint(item, pt)
        setDragConeState({ itemId: item.id, beamDeg: res.beamDeg, beamRange: res.beamRange })
        setLiveHud({ x: item.x, y: item.y, text: `Beam ${res.beamDeg}°` })
      }
      return
    }

    if (wpOriginRef.current) {
      const pt = clientToPlan(event.clientX, event.clientY)
      const snapped = maybeSnap(pt.x, pt.y)
      const clamped = clampToPlan(snapped.x, snapped.y, active.width, active.height)
      wpOriginRef.current.moved = true
      setDragWaypoint({
        itemId: wpOriginRef.current.itemId,
        waypointId: wpOriginRef.current.waypointId,
        x: clamped.x,
        y: clamped.y,
      })
    }
  }

  function onSvgPointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    activePointersRef.current.delete(event.pointerId)
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null
    }

    if (panOriginRef.current) {
      panOriginRef.current = null
    }

    if (wallDraftRef.current && active) {
      const draft = wallDraftRef.current
      wallDraftRef.current = null
      setWallDraft(null)
      if (draft.moved) {
        const seg = endpointsToSegment(draft.start, draft.end)
        const existingWalls = active.items.filter((item) => item.kind === 'wall').length
        const created: FloorPlanItem = {
          id: newId(),
          kind: 'wall',
          label: `Wall ${existingWalls + 1}`,
          x: seg.x,
          y: seg.y,
          rotation: seg.rotation,
          length: seg.length,
        }
        updateItems([...active.items, created])
        setSelectedIds([created.id])
        if (!event.shiftKey) setMode('select')
      }
    }

    if (marqueeOriginRef.current && active) {
      const mq = marquee
      const moved = marqueeOriginRef.current.moved
      marqueeOriginRef.current = null
      setMarquee(null)
      if (moved && mq) {
        const minX = Math.min(mq.x1, mq.x2)
        const maxX = Math.max(mq.x1, mq.x2)
        const minY = Math.min(mq.y1, mq.y2)
        const maxY = Math.max(mq.y1, mq.y2)
        const enclosed = active.items
          .filter(
            (item) =>
              isItemVisibleInLayers(item, layers) &&
              item.x >= minX &&
              item.x <= maxX &&
              item.y >= minY &&
              item.y <= maxY,
          )
          .map((item) => item.id)
        setSelectedIds(enclosed)
      }
    }

    if (rotOriginRef.current) {
      const origin = rotOriginRef.current
      const curRot = dragRotState
      rotOriginRef.current = null
      setDragRotState(null)
      setLiveHud(null)
      if (origin.moved && curRot) {
        patchItem(origin.itemId, (item) => ({ ...item, rotation: normalizeAngle(curRot.rotation) }))
      }
    }

    if (segOriginRef.current) {
      const origin = segOriginRef.current
      const curSeg = dragSegmentState
      segOriginRef.current = null
      setDragSegmentState(null)
      setLiveHud(null)
      if (origin.moved && curSeg) {
        patchItem(origin.itemId, (item) => ({
          ...item,
          x: curSeg.x,
          y: curSeg.y,
          rotation: curSeg.rotation,
          length: curSeg.length,
        }))
      }
    }

    if (coneOriginRef.current) {
      const origin = coneOriginRef.current
      const curCone = dragConeState
      coneOriginRef.current = null
      setDragConeState(null)
      setLiveHud(null)
      if (origin.moved && curCone) {
        patchItem(origin.itemId, (item) =>
          origin.kind === 'camera'
            ? {
                ...item,
                fovDeg: curCone.fovDeg ?? item.fovDeg,
                fovRange: curCone.fovRange ?? item.fovRange,
                lens: curCone.lens ?? item.lens,
              }
            : {
                ...item,
                beamDeg: curCone.beamDeg ?? item.beamDeg,
                beamRange: curCone.beamRange ?? item.beamRange,
              },
        )
      }
    }

    if (wpOriginRef.current) {
      const origin = wpOriginRef.current
      const curWp = dragWaypoint
      wpOriginRef.current = null
      setDragWaypoint(null)
      if (origin.moved && curWp) {
        patchItem(origin.itemId, (item) => ({
          ...item,
          path: (item.path ?? []).map((wp) =>
            wp.id === origin.waypointId ? { ...wp, x: curWp.x, y: curWp.y } : wp,
          ),
        }))
      }
    }
  }

  function onItemPointerDown(item: FloorPlanItem, event: ReactPointerEvent<SVGGElement>) {
    if (effectiveMode === 'pan' || activePointersRef.current.size >= 2) return
    event.stopPropagation()

    let nextIds: string[]
    if (event.shiftKey) {
      nextIds = selectedIdSet.has(item.id)
        ? selectedIds.filter((id) => id !== item.id)
        : [...selectedIds, item.id]
    } else if (selectedIdSet.has(item.id)) {
      nextIds = selectedIds
    } else {
      nextIds = [item.id]
    }
    setSelectedIds(nextIds)

    if (item.locked || nextIds.length === 0) return
    if (playing) setPlaying(false)
    event.currentTarget.setPointerCapture(event.pointerId)
    const pt = clientToPlan(event.clientX, event.clientY)
    const ids = new Set(nextIds)
    dragOriginRef.current = {
      primaryId: item.id,
      ids,
      startPlanX: pt.x,
      startPlanY: pt.y,
      moved: false,
    }
    setDragMoveDelta({ ids, dx: 0, dy: 0 })
  }

  function onItemPointerMove(event: ReactPointerEvent<SVGGElement>) {
    const origin = dragOriginRef.current
    if (!origin || !active) return
    const pt = clientToPlan(event.clientX, event.clientY)
    let dx = pt.x - origin.startPlanX
    let dy = pt.y - origin.startPlanY
    if (snapEnabled) {
      dx = snapToGrid(dx, DEFAULT_GRID_STEP)
      dy = snapToGrid(dy, DEFAULT_GRID_STEP)
    }
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) origin.moved = true
    setDragMoveDelta({ ids: origin.ids, dx, dy })
  }

  function onItemPointerUp() {
    const origin = dragOriginRef.current
    const currentDelta = dragMoveDelta
    dragOriginRef.current = null
    setDragMoveDelta(null)
    if (!origin || !origin.moved || !currentDelta || !active) return
    const nextItems = applyMoveWithFollowers(
      active.items,
      origin.ids,
      currentDelta.dx,
      currentDelta.dy,
      active.width,
      active.height,
    )
    updateItems(nextItems)
  }

  function onRotHandlePointerDown(item: FloorPlanItem, cx: number, cy: number, event: ReactPointerEvent<SVGGElement>) {
    event.stopPropagation()
    svgRef.current?.setPointerCapture(event.pointerId)
    rotOriginRef.current = { itemId: item.id, cx, cy, moved: false }
    setDragRotState({ itemId: item.id, rotation: item.rotation })
  }

  function onSegmentEndPointerDown(
    item: FloorPlanItem,
    dragEnd: 'start' | 'end',
    event: ReactPointerEvent<SVGGElement>,
  ) {
    event.stopPropagation()
    svgRef.current?.setPointerCapture(event.pointerId)
    const len = item.length ?? (item.kind === 'wall' ? 160 : item.kind === 'door' ? 64 : 90)
    const { start, end } = segmentEndpoints(item.x, item.y, item.rotation, len)
    segOriginRef.current = {
      itemId: item.id,
      fixed: dragEnd === 'start' ? end : start,
      dragEnd,
      moved: false,
    }
    setDragSegmentState({ itemId: item.id, x: item.x, y: item.y, rotation: item.rotation, length: len })
  }

  function onConeHandlePointerDown(item: FloorPlanItem, event: ReactPointerEvent<SVGGElement>) {
    if (item.kind !== 'camera' && item.kind !== 'light') return
    event.stopPropagation()
    svgRef.current?.setPointerCapture(event.pointerId)
    coneOriginRef.current = { itemId: item.id, kind: item.kind, moved: false }
    setDragConeState({
      itemId: item.id,
      fovDeg: item.fovDeg,
      fovRange: item.fovRange,
      lens: item.lens,
      beamDeg: item.beamDeg,
      beamRange: item.beamRange,
    })
  }

  function onWaypointPointerDown(item: FloorPlanItem, wp: MotionWaypoint, event: ReactPointerEvent<SVGGElement>) {
    event.stopPropagation()
    setSelectedIds([item.id])
    svgRef.current?.setPointerCapture(event.pointerId)
    wpOriginRef.current = { itemId: item.id, waypointId: wp.id, moved: false }
    setDragWaypoint({ itemId: item.id, waypointId: wp.id, x: wp.x, y: wp.y })
  }

  function onItemKeyDown(item: FloorPlanItem, event: ReactKeyboardEvent<SVGGElement>) {
    if (!active || item.locked) return
    const step = event.shiftKey ? 25 : 10
    const ids = new Set([item.id])
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      updateItems(applyMoveWithFollowers(active.items, ids, -step, 0, active.width, active.height))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      updateItems(applyMoveWithFollowers(active.items, ids, step, 0, active.width, active.height))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      updateItems(applyMoveWithFollowers(active.items, ids, 0, -step, active.width, active.height))
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      updateItems(applyMoveWithFollowers(active.items, ids, 0, step, active.width, active.height))
    } else if (event.key === '[') {
      event.preventDefault()
      patchItem(item.id, (cur) => ({ ...cur, rotation: normalizeAngle(cur.rotation - 15) }))
    } else if (event.key === ']') {
      event.preventDefault()
      patchItem(item.id, (cur) => ({ ...cur, rotation: normalizeAngle(cur.rotation + 15) }))
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      updateItems(active.items.filter((entry) => entry.id !== item.id))
      setSelectedIds((prev) => prev.filter((id) => id !== item.id))
    }
  }

  async function onBlueprintUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!active || !file) return
    const stored = await storeImageFile(file)
    onCommand({
      type: 'batch',
      commands: [
        { type: 'add-media', hash: stored.hash, media: stored.media },
        {
          type: 'update-floor-plan',
          floorPlanId: active.id,
          patch: {
            backgroundImage: stored.hash,
            backgroundOpacity: active.backgroundOpacity ?? 0.45,
          },
        },
      ],
    })
    setStatus('Blueprint image loaded.')
  }

  function applyLayerPreset(preset: LayerPresetId) {
    updatePlan({ layers: { ...LAYER_PRESETS[preset] } })
  }

  function toggleLayer(key: keyof FloorPlanLayers) {
    updatePlan({ layers: { ...layers, [key]: !layers[key] } })
  }

  function syncCamerasToShotList() {
    if (!project || !active) return
    const result = buildSyncToShotListCommands(project, active, newId)
    if (result.syncedCount === 0) {
      setStatus('Place at least one camera before syncing to a shot list.')
      return
    }
    onCommand({ type: 'batch', commands: result.commands })
    setStatus(copy.shotDesignerSyncedStatus)
  }

  function pullShotsFromShotList() {
    if (!active || !linkedShotList) {
      setStatus('No shot list available to import from.')
      return
    }
    const result = buildPullFromShotListPatch(active, linkedShotList, newId)
    if (result.addedCount === 0) {
      setStatus('All matching shots from the linked shot list are already on this diagram.')
      return
    }
    updatePlan({ shotListId: linkedShotList.id, items: result.items })
    setStatus(copy.shotDesignerPulledStatus)
  }

  async function exportPdf() {
    if (!project || !active || busy.current) return
    busy.current = true
    setHolding(true)
    setStatus('')
    markExporting(true)
    const timer = window.setTimeout(() => setStatus(copy.buildingPdf), 1000)
    try {
      const bytes = await floorPlanPdf(project, active, await loadScriptFont(), { layers, progress })
      const saved = await saveVisualPdf(bytes, project.title, `shot diagram ${active.name}`)
      if (saved === 'saved') setStatus(copy.floorPlanSaved)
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

  async function exportSvg() {
    if (!project || !active || busy.current) return
    busy.current = true
    setHolding(true)
    setStatus('')
    markExporting(true)
    try {
      const scene = active.sceneId ? scenes.find((item) => item.id === active.sceneId) : undefined
      const heading = [project.title, active.name, scene ? `Sc ${scene.number}` : ''].filter(Boolean).join(' — ')
      const svg = floorPlanToSvg(active, heading, { layers, progress })
      const saved = await saveFloorPlanSvg(svg, project.title, active.name)
      if (saved === 'saved') setStatus(copy.floorPlanSaved)
    } finally {
      busy.current = false
      setHolding(false)
      markExporting(false)
    }
  }

  async function exportPng() {
    if (!project || !active || busy.current) return
    busy.current = true
    setHolding(true)
    setStatus('')
    markExporting(true)
    try {
      const scene = active.sceneId ? scenes.find((item) => item.id === active.sceneId) : undefined
      const heading = [project.title, active.name, scene ? `Sc ${scene.number}` : ''].filter(Boolean).join(' — ')
      const svg = floorPlanToSvg(active, heading, { layers, progress })
      const saved = await saveFloorPlanPng(svg, active.width, active.height + 36, project.title, active.name)
      if (saved === 'saved') setStatus(copy.floorPlanSaved)
    } finally {
      busy.current = false
      setHolding(false)
      markExporting(false)
    }
  }

  function adjustZoom(nextZoom: number) {
    if (!active) return
    if (nextZoom === 1) {
      setZoom(1)
      setPan({ x: 0, y: 0 })
      return
    }
    const res = zoomViewportAroundPoint(pan, zoom, nextZoom, { fx: 0.5, fy: 0.5 }, active.width, active.height)
    setZoom(res.zoom)
    setPan(res.pan)
  }

  const gridLinesX: number[] = []
  const gridLinesY: number[] = []
  if (active && layers.grid) {
    for (let x = DEFAULT_GRID_STEP; x < active.width; x += DEFAULT_GRID_STEP) gridLinesX.push(x)
    for (let y = DEFAULT_GRID_STEP; y < active.height; y += DEFAULT_GRID_STEP) gridLinesY.push(y)
  }

  const referenceCam = cameras[0]
  const referenceCamPose = referenceCam ? poses.get(referenceCam.id) : undefined

  const modeHintText = spacePanning
    ? 'Space: Panning canvas'
    : effectiveMode === 'place'
      ? tool === 'wall'
        ? 'Wall: Click-drag corner to corner (Esc to exit)'
        : `Place ${kindLabel(tool)}: Click canvas (Shift for multiple, Esc to cancel)`
      : effectiveMode === 'mark'
        ? 'Add Mark: Click canvas to drop motion waypoints (Esc to finish)'
        : effectiveMode === 'pan'
          ? 'Pan: Drag canvas or two-finger pinch to zoom'
          : null

  return (
    <section className="visual-screen">
      {/* Create diagram form: always shown when empty, or toggled via "+ New diagram" */}
      {plans.length === 0 || showCreateForm ? (
        <form
          className={plans.length === 0 ? 'element-form ui-card visual-create-card' : 'ui-quick-add'}
          onSubmit={(event) => {
            event.preventDefault()
            createPlan()
          }}
        >
          <label htmlFor={planNameId} className={plans.length === 0 ? undefined : 'sr-only'}>
            {copy.floorPlanName}
          </label>
          <input
            id={planNameId}
            type="text"
            value={planName}
            placeholder={copy.floorPlanPlaceholder}
            onChange={(event) => setPlanName(event.target.value)}
          />
          {scenes.length > 0 ? (
            <label>
              <span className={plans.length === 0 ? 'ui-inline-label-muted' : 'sr-only'}>{copy.shotScene}</span>
              <select
                className="ui-select-pill"
                value={planSceneId}
                onChange={(event) => setPlanSceneId(event.target.value)}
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
          <button type="submit" className="primary">
            {copy.addFloorPlan}
          </button>
          {plans.length > 0 ? (
            <button type="button" onClick={() => setShowCreateForm(false)}>
              Cancel
            </button>
          ) : null}
        </form>
      ) : null}

      {plans.length === 0 ? <p>{copy.floorPlansEmpty}</p> : null}

      {active ? (
        <>
          {/* Single slim studio header bar */}
          <div className="sd-header-bar">
            <div className="sd-header-group">
              <label>
                <span className="sr-only">{copy.selectFloorPlan}</span>
                <select
                  className="ui-select-pill"
                  aria-label={copy.selectFloorPlan}
                  value={active.id}
                  onChange={(event) => {
                    setActiveId(event.target.value)
                    setSelectedIds([])
                    setPlaying(false)
                    setProgress(0)
                    setZoom(1)
                    setPan({ x: 0, y: 0 })
                    setMode('select')
                  }}
                >
                  {plans.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                aria-expanded={showCreateForm}
                onClick={() => setShowCreateForm((cur) => !cur)}
              >
                {`+ ${copy.shotDesignerNewDiagram}`}
              </button>
              {scenes.length > 0 ? (
                <label>
                  <span className="sr-only">{copy.shotScene}</span>
                  <select
                    className="ui-select-pill"
                    aria-label={`${copy.shotScene} (${active.name})`}
                    value={active.sceneId ?? ''}
                    onChange={(event) => updatePlan({ sceneId: event.target.value || null })}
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
              <InlineInput
                key={active.id}
                className="sd-header-notes"
                ariaLabel={copy.floorPlanNotes}
                placeholder={copy.floorPlanNotes}
                value={active.notes}
                onCommit={(next) => updatePlan({ notes: next })}
              />
            </div>

            <div className="sd-header-group">
              <div className="strip-toggle-group" role="group" aria-label="View presets">
                <button type="button" onClick={() => applyLayerPreset('all')}>
                  {copy.shotDesignerPresetAll}
                </button>
                <button type="button" onClick={() => applyLayerPreset('blocking')}>
                  {copy.shotDesignerPresetBlocking}
                </button>
                <button type="button" onClick={() => applyLayerPreset('camera')}>
                  {copy.shotDesignerPresetCamera}
                </button>
                <button type="button" onClick={() => applyLayerPreset('lighting')}>
                  {copy.shotDesignerPresetLighting}
                </button>
              </div>
              <button type="button" aria-pressed={layers.axis180} onClick={() => toggleLayer('axis180')}>
                {copy.shotDesignerAxis180}
              </button>
              <button type="button" aria-pressed={snapEnabled} onClick={() => setSnapEnabled((cur) => !cur)}>
                {copy.shotDesignerSnapGrid}
              </button>
              <button type="button" disabled={holding} onClick={() => void exportPdf()}>
                {copy.exportFloorPlanPdf}
              </button>
              <button type="button" disabled={holding} onClick={() => void exportSvg()}>
                {copy.exportFloorPlanSvg}
              </button>
              <button type="button" disabled={holding} onClick={() => void exportPng()}>
                {copy.exportFloorPlanPng}
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => {
                  onCommand({ type: 'remove-floor-plan', floorPlanId: active.id })
                  setActiveId('')
                  setSelectedIds([])
                  setPlaying(false)
                  setProgress(0)
                }}
              >
                {copy.deleteFloorPlan}
              </button>
            </div>
          </div>

          <p role="status">{status}</p>

          {/* 3-Column Studio Workspace: Left Tool Dock | Canvas + Transport | Right Inspector */}
          <div className="floorplan-workspace" data-panel-open={mobilePanelOpen ? 'true' : 'false'}>
            <div
              className="sd-tool-dock"
              data-swipe-ignore="true"
              role="toolbar"
              aria-label={copy.floorPlanAddTool}
            >
              <span className="sd-dock-section-label">Mode</span>
              <button
                type="button"
                className="sd-dock-btn"
                aria-pressed={effectiveMode === 'select'}
                onClick={() => setMode('select')}
              >
                <span>{copy.shotDesignerSelectTool}</span>
                <span className="sd-dock-kbd" aria-hidden="true">V</span>
              </button>
              <button
                type="button"
                className="sd-dock-btn"
                aria-pressed={effectiveMode === 'pan'}
                onClick={() => setMode('pan')}
              >
                <span>{copy.shotDesignerPanTool}</span>
                <span className="sd-dock-kbd" aria-hidden="true">H</span>
              </button>

              <div className="sd-dock-divider" />
              <span className="sd-dock-section-label">Place / Drag</span>
              {floorPlanItemKinds.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className="sd-dock-btn"
                  draggable
                  aria-pressed={effectiveMode === 'place' && tool === kind}
                  onDragStart={(event) => {
                    event.dataTransfer.setData('application/x-avps-sd-kind', kind)
                    event.dataTransfer.effectAllowed = 'copy'
                    setTool(kind)
                  }}
                  onClick={() => {
                    setTool(kind)
                    setMode('place')
                  }}
                >
                  <span>{kindLabel(kind)}</span>
                  {KIND_SHORTCUTS[kind] ? (
                    <span className="sd-dock-kbd" aria-hidden="true">
                      {KIND_SHORTCUTS[kind]}
                    </span>
                  ) : null}
                </button>
              ))}
              <button type="button" className="primary sd-dock-btn" onClick={addItemCenter}>
                <span>{copy.floorPlanAddCenter}</span>
              </button>

              <div className="sd-dock-divider" />
              <span className="sd-dock-section-label">Quick</span>
              <button type="button" className="sd-dock-btn" onClick={insertRoomBox}>
                <span>{copy.shotDesignerInsertRoom}</span>
              </button>
              <button
                type="button"
                className="sd-dock-btn"
                onClick={() => {
                  setInspectorTab('setups')
                  setMobilePanelOpen(true)
                }}
              >
                <span>{copy.shotDesignerTemplates}</span>
              </button>
            </div>

            <div className="sd-stage-col">
              <div className="floorplan-canvas-wrap">
                <svg
                  ref={svgRef}
                  className="floorplan-svg"
                  data-mode={effectiveMode}
                  viewBox={viewBox}
                  role="group"
                  aria-label={copy.floorPlanCanvasLabel}
                  onDragOver={(event) => {
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'copy'
                  }}
                  onDrop={onCanvasDrop}
                  onClick={onCanvasClick}
                  onPointerDown={onSvgPointerDown}
                  onPointerMove={onSvgPointerMove}
                  onPointerUp={onSvgPointerUp}
                  onPointerCancel={onSvgPointerUp}
                  onContextMenu={(event) => {
                    const pt = clientToPlan(event.clientX, event.clientY)
                    contributeContextMenu(event, {
                      contextLabel: active.name,
                      contextDetail: 'Shot designer',
                      phase: 'visualize',
                      groups: [
                        {
                          id: 'floorplan-place-here',
                          label: 'Place at cursor',
                          items: [
                            {
                              id: 'fp-place-camera',
                              label: `Add ${copy.floorPlanKindCamera} here`,
                              icon: 'camera',
                              onSelect: () => addItemAt('camera', pt.x, pt.y),
                            },
                            {
                              id: 'fp-place-actor',
                              label: `Add ${copy.floorPlanKindActor} here`,
                              icon: 'add',
                              onSelect: () => addItemAt('actor', pt.x, pt.y),
                            },
                            {
                              id: 'fp-place-light',
                              label: `Add ${copy.floorPlanKindLight} here`,
                              icon: 'sun',
                              onSelect: () => addItemAt('light', pt.x, pt.y),
                            },
                            {
                              id: 'fp-place-more',
                              label: 'More markers here',
                              icon: 'grid',
                              submenu: (['wall', 'door', 'window', 'prop', 'arrow', 'note'] as const).map((kind) => ({
                                id: `fp-place-${kind}`,
                                label: `Add ${kindLabel(kind)}`,
                                onSelect: () => addItemAt(kind, pt.x, pt.y),
                              })),
                            },
                          ],
                        },
                        {
                          id: 'floorplan-export',
                          label: 'Export',
                          items: [
                            {
                              id: 'fp-export-pdf',
                              label: copy.exportFloorPlanPdf,
                              icon: 'export',
                              disabled: holding,
                              onSelect: () => void exportPdf(),
                            },
                            {
                              id: 'fp-export-svg',
                              label: copy.exportFloorPlanSvg,
                              icon: 'export',
                              disabled: holding,
                              onSelect: () => void exportSvg(),
                            },
                            {
                              id: 'fp-export-png',
                              label: copy.exportFloorPlanPng,
                              icon: 'export',
                              disabled: holding,
                              onSelect: () => void exportPng(),
                            },
                          ],
                        },
                      ],
                    })
                  }}
                >
                  <rect
                    x={0}
                    y={0}
                    width={active.width}
                    height={active.height}
                    className="floorplan-bg"
                    data-canvas-bg="true"
                  />

                  {layers.background && active.backgroundImage ? (
                    <BlueprintSvgImage
                      hash={active.backgroundImage}
                      width={active.width}
                      height={active.height}
                      opacity={active.backgroundOpacity ?? 0.45}
                    />
                  ) : null}

                  {layers.grid
                    ? gridLinesX.map((gx) => (
                        <line
                          key={`gx-${gx}`}
                          x1={gx}
                          y1={0}
                          x2={gx}
                          y2={active.height}
                          className={gx % 100 === 0 ? 'floorplan-grid-line-major' : 'floorplan-grid-line'}
                        />
                      ))
                    : null}
                  {layers.grid
                    ? gridLinesY.map((gy) => (
                        <line
                          key={`gy-${gy}`}
                          x1={0}
                          y1={gy}
                          x2={active.width}
                          y2={gy}
                          className={gy % 100 === 0 ? 'floorplan-grid-line-major' : 'floorplan-grid-line'}
                        />
                      ))
                    : null}

                  {/* 180-degree line of action */}
                  {axis180 ? <Axis180Overlay axis={axis180} /> : null}

                  {/* Motion paths underneath items */}
                  {layers.paths
                    ? active.items.map((item) =>
                        isItemVisibleInLayers(item, layers) ? (
                          <MotionPathOverlay
                            key={`path-${item.id}`}
                            item={item}
                            isSelected={selectedIdSet.has(item.id)}
                            dragWaypoint={dragWaypoint}
                            onWaypointPointerDown={onWaypointPointerDown}
                          />
                        ) : null,
                      )
                    : null}

                  {/* Main placed items */}
                  {active.items.map((item) => {
                    if (!isItemVisibleInLayers(item, layers)) return null
                    const pose = poses.get(item.id)
                    let posX = pose ? pose.x : item.x
                    let posY = pose ? pose.y : item.y
                    let rot = pose ? pose.rotation : item.rotation
                    let len = item.length
                    let fovDeg = item.fovDeg
                    let fovRange = item.fovRange
                    let lens = item.lens
                    let beamDeg = item.beamDeg
                    let beamRange = item.beamRange

                    if (
                      dragMoveDelta &&
                      (dragMoveDelta.ids.has(item.id) ||
                        (item.followTargetId && dragMoveDelta.ids.has(item.followTargetId) && !item.locked))
                    ) {
                      const moved = clampToPlan(posX + dragMoveDelta.dx, posY + dragMoveDelta.dy, active.width, active.height)
                      posX = moved.x
                      posY = moved.y
                    }
                    if (dragRotState?.itemId === item.id) {
                      rot = dragRotState.rotation
                    }
                    if (dragSegmentState?.itemId === item.id) {
                      posX = dragSegmentState.x
                      posY = dragSegmentState.y
                      rot = dragSegmentState.rotation
                      len = dragSegmentState.length
                    }
                    if (dragConeState?.itemId === item.id) {
                      fovDeg = dragConeState.fovDeg ?? fovDeg
                      fovRange = dragConeState.fovRange ?? fovRange
                      lens = dragConeState.lens ?? lens
                      beamDeg = dragConeState.beamDeg ?? beamDeg
                      beamRange = dragConeState.beamRange ?? beamRange
                    }

                    const displayItem: FloorPlanItem = {
                      ...item,
                      x: posX,
                      y: posY,
                      rotation: rot,
                      ...(len !== undefined ? { length: len } : {}),
                      ...(fovDeg !== undefined ? { fovDeg } : {}),
                      ...(fovRange !== undefined ? { fovRange } : {}),
                      ...(lens !== undefined ? { lens } : {}),
                      ...(beamDeg !== undefined ? { beamDeg } : {}),
                      ...(beamRange !== undefined ? { beamRange } : {}),
                    }
                    const isSelected = selectedIdSet.has(item.id)
                    const isPrimary = primarySelectedId === item.id && selectedIds.length === 1
                    const trackTargetPose =
                      item.kind === 'camera' && item.trackTargetId ? poses.get(item.trackTargetId) : undefined
                    const itemAriaLabel = `${kindLabel(item.kind)}: ${item.kind === 'camera' && displayItem.lens ? `${item.label} (${displayItem.lens})` : item.label}`

                    return (
                      <g
                        key={item.id}
                        className="floorplan-item"
                        data-kind={item.kind}
                        data-selected={isSelected ? 'true' : 'false'}
                        data-locked={item.locked ? 'true' : 'false'}
                        tabIndex={0}
                        role="button"
                        aria-label={itemAriaLabel}
                        onClick={(event) => {
                          event.stopPropagation()
                          if (event.shiftKey) {
                            setSelectedIds((prev) =>
                              prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id],
                            )
                          } else {
                            setSelectedIds([item.id])
                          }
                        }}
                        onPointerDown={(event) => onItemPointerDown(item, event)}
                        onPointerMove={onItemPointerMove}
                        onPointerUp={onItemPointerUp}
                        onPointerCancel={onItemPointerUp}
                        onKeyDown={(event) => onItemKeyDown(item, event)}
                        onContextMenu={(event) => {
                          setSelectedIds([item.id])
                          contributeContextMenu(event, {
                            contextLabel: item.label || kindLabel(item.kind),
                            contextDetail: kindLabel(item.kind),
                            phase: 'visualize',
                            groups: [
                              {
                                id: `fp-item-${item.id}`,
                                items: [
                                  {
                                    id: `fp-rot-cw-${item.id}`,
                                    label: 'Rotate +45°',
                                    icon: 'rotate-cw',
                                    onSelect: () =>
                                      patchItem(item.id, (cur) => ({
                                        ...cur,
                                        rotation: normalizeAngle(cur.rotation + 45),
                                      })),
                                  },
                                  {
                                    id: `fp-rot-ccw-${item.id}`,
                                    label: 'Rotate −45°',
                                    icon: 'rotate-ccw',
                                    onSelect: () =>
                                      patchItem(item.id, (cur) => ({
                                        ...cur,
                                        rotation: normalizeAngle(cur.rotation - 45),
                                      })),
                                  },
                                  ...(PATH_CAPABLE_KINDS.has(item.kind)
                                    ? [
                                        {
                                          id: `fp-add-mark-${item.id}`,
                                          label: 'Add motion mark',
                                          icon: 'add' as const,
                                          onSelect: () => {
                                            const target = clampToPlan(
                                              item.x + 80,
                                              item.y,
                                              active.width,
                                              active.height,
                                            )
                                            patchItem(item.id, (cur) =>
                                              addWaypointToItem(cur, target.x, target.y, newId()),
                                            )
                                          },
                                        },
                                      ]
                                    : []),
                                  {
                                    id: `fp-dup-${item.id}`,
                                    label: 'Duplicate marker',
                                    icon: 'duplicate',
                                    onSelect: () => {
                                      const pos = clampToPlan(item.x + 24, item.y + 24, active.width, active.height)
                                      const { shotId: _omitShotId, ...rest } = item
                                      void _omitShotId
                                      const cloned: FloorPlanItem = {
                                        ...rest,
                                        id: newId(),
                                        x: pos.x,
                                        y: pos.y,
                                      }
                                      updateItems([...active.items, cloned])
                                      setSelectedIds([cloned.id])
                                    },
                                  },
                                  {
                                    id: `fp-del-${item.id}`,
                                    label: 'Delete marker',
                                    icon: 'trash',
                                    danger: true,
                                    onSelect: () => {
                                      updateItems(active.items.filter((entry) => entry.id !== item.id))
                                      setSelectedIds([])
                                    },
                                  },
                                ],
                              },
                            ],
                          })
                        }}
                      >
                        <ShotDesignerItemGraphic
                          item={displayItem}
                          layers={layers}
                          trackTargetPose={trackTargetPose}
                        />
                        {isPrimary && !item.locked && progress === 0 ? (
                          <>
                            <RotationHandle
                              x={posX}
                              y={posY}
                              rotation={rot}
                              onPointerDown={(event) => onRotHandlePointerDown(item, posX, posY, event)}
                            />
                            <SegmentEndpointHandles
                              item={displayItem}
                              onEndPointerDown={(end, event) => onSegmentEndPointerDown(item, end, event)}
                            />
                            {(item.kind === 'camera' && layers.fov) || item.kind === 'light' ? (
                              <ConeResizeHandles
                                item={displayItem}
                                onConePointerDown={(event) => onConeHandlePointerDown(item, event)}
                              />
                            ) : null}
                          </>
                        ) : null}
                      </g>
                    )
                  })}

                  {/* Floating badges layer (shot # pills, cast #, 180-deg cross-axis indicators) */}
                  {active.items.map((item) => {
                    if (!isItemVisibleInLayers(item, layers)) return null
                    const pose = poses.get(item.id)
                    let posX = pose ? pose.x : item.x
                    let posY = pose ? pose.y : item.y
                    if (
                      dragMoveDelta &&
                      (dragMoveDelta.ids.has(item.id) ||
                        (item.followTargetId && dragMoveDelta.ids.has(item.followTargetId) && !item.locked))
                    ) {
                      const moved = clampToPlan(posX + dragMoveDelta.dx, posY + dragMoveDelta.dy, active.width, active.height)
                      posX = moved.x
                      posY = moved.y
                    }
                    const linkedCast = item.elementId ? castById.get(item.elementId) : undefined
                    const crossesAxis =
                      Boolean(axis180) &&
                      item.kind === 'camera' &&
                      referenceCam &&
                      item.id !== referenceCam.id &&
                      referenceCamPose &&
                      isCameraAcrossAxis({ x: posX, y: posY }, axis180!, referenceCamPose)
                    return (
                      <ItemBadgesOverlay
                        key={`badge-${item.id}`}
                        item={{ ...item, x: posX, y: posY }}
                        castNumber={linkedCast?.castId}
                        crossesAxis={Boolean(crossesAxis)}
                      />
                    )
                  })}

                  {/* Wall draft preview, marquee box, and live numeric HUD */}
                  {wallDraft ? (
                    <WallDraftOverlay
                      start={wallDraft.start}
                      end={wallDraft.end}
                      label={`${(Math.hypot(wallDraft.end.x - wallDraft.start.x, wallDraft.end.y - wallDraft.start.y) / DEFAULT_GRID_STEP).toFixed(1)} ${active.unit ?? 'ft'}`}
                    />
                  ) : null}
                  {marquee ? <MarqueeRectOverlay {...marquee} /> : null}
                  {liveHud ? <LiveHudOverlay x={liveHud.x} y={liveHud.y} text={liveHud.text} /> : null}
                </svg>

                <div className="sd-canvas-controls" data-swipe-ignore="true">
                  {modeHintText ? <div className="sd-mode-hint">{modeHintText}</div> : null}

                  {/* Canvas zoom controls: floating corner pill on desktop, docked footer on mobile */}
                  <div className="sd-zoom-pill" role="group" aria-label="Canvas zoom controls">
                    <button
                      type="button"
                      aria-label={copy.shotDesignerZoomOut}
                      onClick={() => adjustZoom(zoom - 0.25)}
                    >
                      −
                    </button>
                    <span className="sd-timecode">{`${Math.round(zoom * 100)}%`}</span>
                    <button
                      type="button"
                      aria-label={copy.shotDesignerZoomIn}
                      onClick={() => adjustZoom(zoom + 0.25)}
                    >
                      +
                    </button>
                    <button type="button" onClick={() => adjustZoom(1)}>
                      {copy.shotDesignerZoomFit}
                    </button>
                  </div>
                </div>
              </div>

              {/* Docked quick-action toolbar below the canvas so it never obscures elements */}
              {selectedIds.length > 0 ? (
                <div
                  className="sd-float-actions"
                  data-swipe-ignore="true"
                  role="toolbar"
                  aria-label="Selection quick actions"
                >
                  <span className="sd-float-badge">
                    {selectedIds.length > 1
                      ? `${selectedIds.length} selected`
                      : selectedItem?.label || 'Selected'}
                  </span>
                  <div className="sd-float-actions-buttons">
                    <button
                      type="button"
                      title="Rotate selection clockwise 15°"
                      onClick={() => {
                        updateItems(
                          active.items.map((entry) =>
                            selectedIdSet.has(entry.id) && !entry.locked
                              ? { ...entry, rotation: normalizeAngle(entry.rotation + 15) }
                              : entry,
                          ),
                        )
                      }}
                    >
                      +15°
                    </button>
                    {selectedIds.length === 1 && selectedItem && PATH_CAPABLE_KINDS.has(selectedItem.kind) ? (
                      <button
                        type="button"
                        title="Add motion waypoint"
                        onClick={() => {
                          const lastPt =
                            selectedItem.path && selectedItem.path.length > 0
                              ? selectedItem.path[selectedItem.path.length - 1]!
                              : selectedItem
                          const pos = clampToPlan(lastPt.x + 80, lastPt.y, active.width, active.height)
                          patchItem(selectedItem.id, (cur) => addWaypointToItem(cur, pos.x, pos.y, newId()))
                        }}
                      >
                        + Mark
                      </button>
                    ) : null}
                    <button type="button" title="Duplicate selection" onClick={duplicateSelected}>
                      Copy
                    </button>
                    <button
                      type="button"
                      className="btn-danger"
                      title="Remove selected items"
                      onClick={deleteSelected}
                    >
                      Remove
                    </button>
                    <button
                      type="button"
                      aria-label="Clear selection"
                      onClick={() => setSelectedIds([])}
                    >
                      ×
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Animated blocking & camera playback transport bar */}
              <div className="sd-transport" role="region" aria-label="Blocking playback transport">
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    if (!playing && progress >= 1) setProgress(0)
                    setPlaying((cur) => !cur)
                  }}
                >
                  {playing ? copy.shotDesignerPause : copy.shotDesignerPlay}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlaying(false)
                    setProgress(0)
                  }}
                >
                  {copy.shotDesignerReset}
                </button>
                <button type="button" aria-pressed={loop} onClick={() => setLoop((cur) => !cur)}>
                  {copy.shotDesignerLoop}
                </button>
                <div className="sd-transport-scrubber">
                  <label className="sr-only" htmlFor={playheadId}>
                    {copy.shotDesignerTime}
                  </label>
                  <input
                    id={playheadId}
                    type="range"
                    min={0}
                    max={1000}
                    value={Math.round(progress * 1000)}
                    aria-label={copy.shotDesignerTime}
                    onChange={(event) => {
                      setPlaying(false)
                      setProgress(Number(event.target.value) / 1000)
                    }}
                  />
                  <span className="sd-timecode">
                    {`${(progress * durationSec).toFixed(1)}s / ${durationSec.toFixed(1)}s`}
                  </span>
                </div>
                <label className="ui-row-flex">
                  <span className="sr-only">Playback speed</span>
                  <select
                    className="ui-select-pill"
                    aria-label="Playback speed"
                    value={String(speed)}
                    onChange={(event) => setSpeed(Number(event.target.value) as (typeof SPEED_OPTIONS)[number])}
                  >
                    {SPEED_OPTIONS.map((sp) => (
                      <option key={sp} value={String(sp)}>
                        {`${sp}×`}
                      </option>
                    ))}
                  </select>
                </label>
                <span className="sd-shot-meta">
                  {animatedCount > 0
                    ? `${animatedCount} path${animatedCount === 1 ? '' : 's'}${trackingCount > 0 ? ` · ${trackingCount} tracking` : ''}`
                    : 'Space: hold to pan, tap to play'}
                </span>
              </div>

              {/* Mobile collapsible inspector drawer toggle */}
              <div className="sd-mobile-sheet-toggle">
                <button
                  type="button"
                  aria-expanded={mobilePanelOpen}
                  onClick={() => setMobilePanelOpen((cur) => !cur)}
                >
                  {mobilePanelOpen ? 'Hide studio panel' : 'Open studio panel'}
                </button>
                <span className="sd-shot-meta">Two-finger pinch to zoom & pan</span>
              </div>
            </div>

            {/* Right Studio Inspector (4 clean tabs: Edit, Shots, Setups, Layers) */}
            {mobilePanelOpen ? (
              <aside className="floorplan-inspector" aria-label={copy.floorPlanInspector}>
                <div className="sd-inspector-tabs" role="tablist" aria-label="Shot Designer panels">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inspectorTab === 'inspector'}
                    onClick={() => setInspectorTab('inspector')}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inspectorTab === 'shots'}
                    onClick={() => setInspectorTab('shots')}
                  >
                    {`Shots (${cameras.length})`}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inspectorTab === 'setups'}
                    onClick={() => setInspectorTab('setups')}
                  >
                    Setups
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inspectorTab === 'layers'}
                    onClick={() => setInspectorTab('layers')}
                  >
                    {copy.shotDesignerLayers}
                  </button>
                </div>

                {inspectorTab === 'inspector' ? (
                  <>
                    {selectedItem ? (
                      <div className="floorplan-inspector-fields">
                        <div className="ui-row-between">
                          <span className="project-group-badge">{kindLabel(selectedItem.kind)}</span>
                          <label className="sd-check-row">
                            <input
                              type="checkbox"
                              checked={Boolean(selectedItem.locked)}
                              onChange={(event) =>
                                patchItem(selectedItem.id, (cur) => ({ ...cur, locked: event.target.checked }))
                              }
                            />
                            <span>{copy.shotDesignerLocked}</span>
                          </label>
                        </div>

                        <div className="ui-prop-item">
                          <span className="ui-prop-label">{copy.floorPlanItemLabel}</span>
                          <InlineInput
                            key={selectedItem.id}
                            className="ui-inline-title"
                            ariaLabel={copy.floorPlanItemLabel}
                            placeholder={copy.floorPlanItemLabel}
                            value={selectedItem.label}
                            onCommit={(next) => patchItem(selectedItem.id, (cur) => ({ ...cur, label: next }))}
                          />
                        </div>

                        {selectedItem.kind === 'camera' || selectedItem.kind === 'actor' ? (
                          <div className="ui-prop-item">
                            <span className="ui-prop-label">{copy.shotDesignerColor}</span>
                            <div className="sd-color-swatches" role="group" aria-label={copy.shotDesignerColor}>
                              {shotDesignerColors.map((swatch) => (
                                <button
                                  key={swatch}
                                  type="button"
                                  className={`sd-swatch-btn sd-swatch-${swatch}`}
                                  aria-label={colorLabel(swatch)}
                                  aria-pressed={(selectedItem.color ?? 'blue') === swatch}
                                  onClick={() => patchItem(selectedItem.id, (cur) => ({ ...cur, color: swatch }))}
                                />
                              ))}
                            </div>
                          </div>
                        ) : null}

                        <div className="floorplan-rotate-row">
                          <div className="ui-prop-item">
                            <span className="ui-prop-label">{copy.floorPlanItemRotation}</span>
                            <FloorPlanStepper
                              value={Math.round(selectedItem.rotation)}
                              min={-360}
                              max={720}
                              step={5}
                              unit="°"
                              ariaLabel={copy.floorPlanItemRotation}
                              decreaseLabel="Step angle counter-clockwise"
                              increaseLabel="Step angle clockwise"
                              onChange={(next) =>
                                patchItem(selectedItem.id, (cur) => ({ ...cur, rotation: normalizeAngle(next) }))
                              }
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              patchItem(selectedItem.id, (cur) => ({
                                ...cur,
                                rotation: normalizeAngle(cur.rotation - 15),
                              }))
                            }
                          >
                            {copy.floorPlanRotateLeft}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              patchItem(selectedItem.id, (cur) => ({
                                ...cur,
                                rotation: normalizeAngle(cur.rotation + 15),
                              }))
                            }
                          >
                            {copy.floorPlanRotateRight}
                          </button>
                        </div>

                        <div className="floorplan-coord-row">
                          <div className="ui-prop-item">
                            <span className="ui-prop-label">{copy.floorPlanItemX}</span>
                            <StepperInput
                              value={Math.round(selectedItem.x)}
                              min={0}
                              max={active.width}
                              step={10}
                              ariaLabel={copy.floorPlanItemX}
                              onChange={(next) => {
                                const pos = clampToPlan(next, selectedItem.y, active.width, active.height)
                                patchItem(selectedItem.id, (cur) => ({ ...cur, x: pos.x }))
                              }}
                            />
                          </div>
                          <div className="ui-prop-item">
                            <span className="ui-prop-label">{copy.floorPlanItemY}</span>
                            <StepperInput
                              value={Math.round(selectedItem.y)}
                              min={0}
                              max={active.height}
                              step={10}
                              ariaLabel={copy.floorPlanItemY}
                              onChange={(next) => {
                                const pos = clampToPlan(selectedItem.x, next, active.width, active.height)
                                patchItem(selectedItem.id, (cur) => ({ ...cur, y: pos.y }))
                              }}
                            />
                          </div>
                        </div>

                        {/* Camera-specific inspector */}
                        {selectedItem.kind === 'camera' ? (
                          <>
                            <div className="floorplan-coord-row">
                              <label>
                                <span>{copy.shotDesignerShotNumber}</span>
                                <InlineInput
                                  key={`${selectedItem.id}-shotnum`}
                                  ariaLabel={copy.shotDesignerShotNumber}
                                  placeholder="1A"
                                  value={selectedItem.shotNumber ?? ''}
                                  onCommit={(next) =>
                                    patchItem(selectedItem.id, (cur) => ({
                                      ...cur,
                                      shotNumber: next.trim() || undefined,
                                    }))
                                  }
                                />
                              </label>
                              <label>
                                <span>{copy.shotDesignerShotSize}</span>
                                <select
                                  className="ui-select-pill"
                                  aria-label={copy.shotDesignerShotSize}
                                  value={selectedItem.shotSize ?? 'Medium'}
                                  onChange={(event) =>
                                    patchItem(selectedItem.id, (cur) => ({ ...cur, shotSize: event.target.value }))
                                  }
                                >
                                  {shotSizes.map((sz) => (
                                    <option key={sz} value={sz}>
                                      {sz}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </div>

                            <label>
                              <span>{copy.shotDesignerCameraRig}</span>
                              <select
                                className="ui-select-pill"
                                aria-label={copy.shotDesignerCameraRig}
                                value={selectedItem.cameraRig ?? 'tripod'}
                                onChange={(event) =>
                                  patchItem(selectedItem.id, (cur) => ({
                                    ...cur,
                                    cameraRig: event.target.value as CameraRigKind,
                                  }))
                                }
                              >
                                {cameraRigKinds.map((rig) => (
                                  <option key={rig} value={rig}>
                                    {formatRigLabel(rig)}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <div className="ui-prop-item">
                              <div className="ui-row-between">
                                <span className="ui-prop-label">{copy.floorPlanItemLens}</span>
                                <select
                                  className="ui-select-pill"
                                  aria-label={copy.floorPlanItemLens}
                                  value={selectedItem.lens ?? '35mm'}
                                  onChange={(event) => {
                                    const lens = event.target.value
                                    patchItem(selectedItem.id, (cur) => ({
                                      ...cur,
                                      lens,
                                      fovDeg: lensToFovDeg(lens),
                                    }))
                                  }}
                                >
                                  {DESIGNER_LENSES.map((lens) => (
                                    <option key={lens} value={lens}>
                                      {lens}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="ui-chip-bar" role="group" aria-label="Focal length presets">
                                {QUICK_LENSES.map((lens) => (
                                  <button
                                    key={lens}
                                    type="button"
                                    className="ui-chip-btn"
                                    aria-pressed={(selectedItem.lens ?? '35mm') === lens}
                                    onClick={() =>
                                      patchItem(selectedItem.id, (cur) => ({
                                        ...cur,
                                        lens,
                                        fovDeg: lensToFovDeg(lens),
                                      }))
                                    }
                                  >
                                    {lens}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="floorplan-coord-row">
                              <div className="ui-prop-item">
                                <span className="ui-prop-label">{copy.floorPlanItemFov}</span>
                                <FloorPlanStepper
                                  value={Math.round(selectedItem.fovDeg ?? 54)}
                                  min={5}
                                  max={160}
                                  step={1}
                                  unit="°"
                                  ariaLabel={copy.floorPlanItemFov}
                                  decreaseLabel="Narrow field of view"
                                  increaseLabel="Widen field of view"
                                  onChange={(next) => patchItem(selectedItem.id, (cur) => ({ ...cur, fovDeg: next }))}
                                />
                              </div>
                              <div className="ui-prop-item">
                                <span className="ui-prop-label">{copy.floorPlanItemFovRange}</span>
                                <StepperInput
                                  value={Math.round(selectedItem.fovRange ?? 145)}
                                  min={40}
                                  max={500}
                                  step={15}
                                  ariaLabel={copy.floorPlanItemFovRange}
                                  onChange={(next) => patchItem(selectedItem.id, (cur) => ({ ...cur, fovRange: next }))}
                                />
                              </div>
                            </div>

                            <label>
                              <span>{copy.shotDesignerTrackActor}</span>
                              <select
                                className="ui-select-pill"
                                aria-label={copy.shotDesignerTrackActor}
                                value={selectedItem.trackTargetId ?? ''}
                                onChange={(event) =>
                                  patchItem(selectedItem.id, (cur) => ({
                                    ...cur,
                                    trackTargetId: event.target.value || undefined,
                                  }))
                                }
                              >
                                <option value="">{copy.shotDesignerTrackNone}</option>
                                {actors.map((actor) => (
                                  <option key={actor.id} value={actor.id}>
                                    {actor.label}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <label>
                              <span>{copy.shotDesignerFollowActor}</span>
                              <select
                                className="ui-select-pill"
                                aria-label={copy.shotDesignerFollowActor}
                                value={selectedItem.followTargetId ?? ''}
                                onChange={(event) =>
                                  patchItem(selectedItem.id, (cur) => ({
                                    ...cur,
                                    followTargetId: event.target.value || undefined,
                                  }))
                                }
                              >
                                <option value="">{copy.shotDesignerFollowNone}</option>
                                {actors.map((actor) => (
                                  <option key={actor.id} value={actor.id}>
                                    {actor.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </>
                        ) : null}

                        {/* Actor-specific inspector */}
                        {selectedItem.kind === 'actor' ? (
                          <>
                            {castElements.length > 0 ? (
                              <label>
                                <span>{copy.shotDesignerCastLink}</span>
                                <select
                                  className="ui-select-pill"
                                  aria-label={copy.shotDesignerCastLink}
                                  value={selectedItem.elementId ?? ''}
                                  onChange={(event) => {
                                    const elId = event.target.value || undefined
                                    const found = elId ? castById.get(elId) : undefined
                                    patchItem(selectedItem.id, (cur) => ({
                                      ...cur,
                                      elementId: elId,
                                      label: found ? found.name : cur.label,
                                    }))
                                  }}
                                >
                                  <option value="">{copy.shotDesignerCastNone}</option>
                                  {castElements.map((el) => (
                                    <option key={el.id} value={el.id}>
                                      {el.castId !== undefined ? `#${el.castId} ${el.name}` : el.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            ) : null}
                            <label>
                              <span>{copy.shotDesignerStance}</span>
                              <select
                                className="ui-select-pill"
                                aria-label={copy.shotDesignerStance}
                                value={selectedItem.stance ?? 'standing'}
                                onChange={(event) =>
                                  patchItem(selectedItem.id, (cur) => ({
                                    ...cur,
                                    stance: event.target.value as ActorStance,
                                  }))
                                }
                              >
                                {actorStances.map((st) => (
                                  <option key={st} value={st}>
                                    {st === 'standing' ? 'Standing' : 'Seated'}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </>
                        ) : null}

                        {/* Lighting & Grip inspector */}
                        {selectedItem.kind === 'light' ? (
                          <>
                            <label>
                              <span>{copy.shotDesignerLightKind}</span>
                              <select
                                className="ui-select-pill"
                                aria-label={copy.shotDesignerLightKind}
                                value={selectedItem.lightKind ?? 'fresnel'}
                                onChange={(event) =>
                                  patchItem(selectedItem.id, (cur) => ({
                                    ...cur,
                                    lightKind: event.target.value as LightFixtureKind,
                                  }))
                                }
                              >
                                {lightFixtureKinds.map((lk) => (
                                  <option key={lk} value={lk}>
                                    {formatLightKindLabel(lk)}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              <span>{copy.shotDesignerColorTemp}</span>
                              <select
                                className="ui-select-pill"
                                aria-label={copy.shotDesignerColorTemp}
                                value={selectedItem.colorTemp ?? 'daylight'}
                                onChange={(event) =>
                                  patchItem(selectedItem.id, (cur) => ({
                                    ...cur,
                                    colorTemp: event.target.value as LightColorTemp,
                                  }))
                                }
                              >
                                {lightColorTemps.map((ct) => (
                                  <option key={ct} value={ct}>
                                    {colorTempLabel(ct)}
                                  </option>
                                ))}
                              </select>
                            </label>
                            {selectedItem.lightKind === 'flag' ||
                            selectedItem.lightKind === 'bounce' ||
                            selectedItem.lightKind === 'silk' ||
                            selectedItem.lightKind === 'tube' ? (
                              <div className="ui-prop-item">
                                <span className="ui-prop-label">{copy.floorPlanItemLength}</span>
                                <StepperInput
                                  value={Math.round(selectedItem.length ?? 56)}
                                  min={20}
                                  max={240}
                                  step={8}
                                  ariaLabel={copy.floorPlanItemLength}
                                  onChange={(next) => patchItem(selectedItem.id, (cur) => ({ ...cur, length: next }))}
                                />
                              </div>
                            ) : (
                              <div className="floorplan-coord-row">
                                <div className="ui-prop-item">
                                  <span className="ui-prop-label">{copy.shotDesignerBeamDeg}</span>
                                  <FloorPlanStepper
                                    value={Math.round(selectedItem.beamDeg ?? 46)}
                                    min={10}
                                    max={160}
                                    step={5}
                                    unit="°"
                                    ariaLabel={copy.shotDesignerBeamDeg}
                                    decreaseLabel="Narrow light beam"
                                    increaseLabel="Widen light beam"
                                    onChange={(next) =>
                                      patchItem(selectedItem.id, (cur) => ({ ...cur, beamDeg: next }))
                                    }
                                  />
                                </div>
                                <div className="ui-prop-item">
                                  <span className="ui-prop-label">{copy.shotDesignerBeamRange}</span>
                                  <StepperInput
                                    value={Math.round(selectedItem.beamRange ?? 125)}
                                    min={30}
                                    max={400}
                                    step={15}
                                    ariaLabel={copy.shotDesignerBeamRange}
                                    onChange={(next) =>
                                      patchItem(selectedItem.id, (cur) => ({ ...cur, beamRange: next }))
                                    }
                                  />
                                </div>
                              </div>
                            )}
                          </>
                        ) : null}

                        {/* Prop shape & dimensions */}
                        {selectedItem.kind === 'prop' ? (
                          <>
                            <label>
                              <span>{copy.shotDesignerPropShape}</span>
                              <select
                                className="ui-select-pill"
                                aria-label={copy.shotDesignerPropShape}
                                value={selectedItem.propShape ?? 'box'}
                                onChange={(event) =>
                                  patchItem(selectedItem.id, (cur) => ({
                                    ...cur,
                                    propShape: event.target.value as PropShapeKind,
                                  }))
                                }
                              >
                                {propShapeKinds.map((shape) => (
                                  <option key={shape} value={shape}>
                                    {formatPropShapeLabel(shape)}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <div className="floorplan-coord-row">
                              <div className="ui-prop-item">
                                <span className="ui-prop-label">{copy.floorPlanItemWidth}</span>
                                <StepperInput
                                  value={Math.round(selectedItem.width ?? 32)}
                                  min={16}
                                  max={320}
                                  step={8}
                                  ariaLabel={copy.floorPlanItemWidth}
                                  onChange={(next) => patchItem(selectedItem.id, (cur) => ({ ...cur, width: next }))}
                                />
                              </div>
                              <div className="ui-prop-item">
                                <span className="ui-prop-label">{copy.floorPlanItemHeight}</span>
                                <StepperInput
                                  value={Math.round(selectedItem.height ?? 32)}
                                  min={16}
                                  max={320}
                                  step={8}
                                  ariaLabel={copy.floorPlanItemHeight}
                                  onChange={(next) => patchItem(selectedItem.id, (cur) => ({ ...cur, height: next }))}
                                />
                              </div>
                            </div>
                          </>
                        ) : null}

                        {/* Length for wall, door, window, arrow */}
                        {selectedItem.kind === 'wall' ||
                        selectedItem.kind === 'door' ||
                        selectedItem.kind === 'window' ||
                        selectedItem.kind === 'arrow' ? (
                          <div className="floorplan-coord-row">
                            <div className="ui-prop-item">
                              <span className="ui-prop-label">{copy.floorPlanItemLength}</span>
                              <StepperInput
                                value={Math.round(selectedItem.length ?? 100)}
                                min={20}
                                max={600}
                                step={10}
                                ariaLabel={copy.floorPlanItemLength}
                                onChange={(next) => patchItem(selectedItem.id, (cur) => ({ ...cur, length: next }))}
                              />
                            </div>
                            {selectedItem.kind === 'door' ? (
                              <button
                                type="button"
                                onClick={() =>
                                  patchItem(selectedItem.id, (cur) => ({
                                    ...cur,
                                    swingDir: cur.swingDir === -1 ? 1 : -1,
                                  }))
                                }
                              >
                                Flip swing
                              </button>
                            ) : null}
                          </div>
                        ) : null}

                        {/* Motion Path Editor */}
                        {PATH_CAPABLE_KINDS.has(selectedItem.kind) ? (
                          <div className="sd-path-panel">
                            <div className="ui-row-between">
                              <h3>{copy.shotDesignerMotionPath}</h3>
                              <span className="sd-shot-meta">{`${selectedItem.path?.length ?? 0} marks`}</span>
                            </div>
                            <div className="ui-row-flex">
                              <button
                                type="button"
                                aria-pressed={mode === 'mark'}
                                onClick={() => setMode((cur) => (cur === 'mark' ? 'select' : 'mark'))}
                              >
                                {copy.shotDesignerAddMarkMode}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const lastPt =
                                    selectedItem.path && selectedItem.path.length > 0
                                      ? selectedItem.path[selectedItem.path.length - 1]!
                                      : selectedItem
                                  const pos = clampToPlan(lastPt.x + 80, lastPt.y, active.width, active.height)
                                  patchItem(selectedItem.id, (cur) =>
                                    addWaypointToItem(cur, pos.x, pos.y, newId()),
                                  )
                                }}
                              >
                                {copy.shotDesignerAddMark}
                              </button>
                            </div>
                            {selectedItem.path && selectedItem.path.length > 0 ? (
                              <>
                                <ul className="sd-mark-list">
                                  {selectedItem.path.map((wp, idx) => (
                                    <li key={wp.id} className="sd-mark-row">
                                      <span>{`${wp.label || `M${idx + 1}`} (${Math.round(wp.x)}, ${Math.round(wp.y)}) · ${(wp.t * durationSec).toFixed(1)}s`}</span>
                                      <button
                                        type="button"
                                        aria-label={`Remove mark ${wp.label || `M${idx + 1}`}`}
                                        onClick={() =>
                                          patchItem(selectedItem.id, (cur) => {
                                            const remaining = (cur.path ?? []).filter((entry) => entry.id !== wp.id)
                                            return {
                                              ...cur,
                                              path: remaining.length > 0 ? rebalanceWaypointTimes(remaining) : undefined,
                                            }
                                          })
                                        }
                                      >
                                        ×
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                                <button
                                  type="button"
                                  onClick={() => patchItem(selectedItem.id, (cur) => ({ ...cur, path: undefined }))}
                                >
                                  {copy.shotDesignerClearPath}
                                </button>
                              </>
                            ) : null}
                          </div>
                        ) : null}

                        <div className="ui-prop-item">
                          <span className="ui-prop-label">{copy.shotDesignerItemNotes}</span>
                          <InlineInput
                            key={`${selectedItem.id}-notes`}
                            ariaLabel={copy.shotDesignerItemNotes}
                            placeholder="Blocking or camera note…"
                            value={selectedItem.notes ?? ''}
                            onCommit={(next) =>
                              patchItem(selectedItem.id, (cur) => ({ ...cur, notes: next.trim() || undefined }))
                            }
                          />
                        </div>

                        <button type="button" className="btn-danger" onClick={deleteSelected}>
                          {copy.floorPlanDeleteItem}
                        </button>
                      </div>
                    ) : (
                      <p className="help">{copy.floorPlanNoSelection}</p>
                    )}

                    {active.items.length > 0 ? (
                      <div className="floorplan-list-wrap">
                        <h3>{copy.floorPlanItemsList}</h3>
                        <ul className="floorplan-item-list">
                          {active.items.map((item) => (
                            <li key={item.id}>
                              <button
                                type="button"
                                aria-pressed={selectedIdSet.has(item.id)}
                                onClick={() => setSelectedIds([item.id])}
                              >
                                {`${kindLabel(item.kind)} — ${item.label}${item.lens ? ` (${item.lens})` : ''}`}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </>
                ) : null}

                {inspectorTab === 'shots' ? (
                  <div className="floorplan-inspector-fields">
                    <label>
                      <span>{copy.shotDesignerLinkedList}</span>
                      <select
                        className="ui-select-pill"
                        aria-label={copy.shotDesignerLinkedList}
                        value={active.shotListId ?? linkedShotList?.id ?? ''}
                        onChange={(event) => updatePlan({ shotListId: event.target.value || null })}
                      >
                        {shotLists.length === 0 ? <option value="">{copy.shotDesignerNoShotList}</option> : null}
                        {shotLists.map((list) => (
                          <option key={list.id} value={list.id}>
                            {`${list.name} (${list.shots.length})`}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="ui-row-flex">
                      <button type="button" className="primary" onClick={syncCamerasToShotList}>
                        {copy.shotDesignerSyncToList}
                      </button>
                      <button
                        type="button"
                        disabled={!linkedShotList || linkedShotList.shots.length === 0}
                        onClick={pullShotsFromShotList}
                      >
                        {copy.shotDesignerPullFromList}
                      </button>
                    </div>

                    <h3>Camera setups on diagram</h3>
                    {cameras.length === 0 ? (
                      <p className="help">Add cameras to the diagram or import them from a shot list.</p>
                    ) : (
                      <ul className="floorplan-item-list">
                        {cameras.map((cam) => {
                          const camPose = poses.get(cam.id)
                          const crosses =
                            Boolean(axis180) &&
                            referenceCam &&
                            cam.id !== referenceCam.id &&
                            referenceCamPose &&
                            camPose &&
                            isCameraAcrossAxis(camPose, axis180!, referenceCamPose)
                          return (
                            <li key={cam.id}>
                              <button
                                type="button"
                                className="sd-shot-card"
                                aria-pressed={selectedIdSet.has(cam.id)}
                                onClick={() => {
                                  setSelectedIds([cam.id])
                                  setInspectorTab('inspector')
                                }}
                              >
                                <span className="sd-shot-card-main">
                                  <span className={`sd-shot-dot sd-swatch-${cam.color ?? 'blue'}`} />
                                  <span>{`${cam.shotNumber ? `${cam.shotNumber} · ` : ''}${cam.label}`}</span>
                                </span>
                                <span className="sd-shot-meta">
                                  {crosses ? <span className="sd-axis-warn-tag">180°! </span> : null}
                                  {[cam.lens, formatRigLabel(cam.cameraRig), cam.shotId ? 'Synced' : '']
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </div>
                ) : null}

                {inspectorTab === 'setups' ? (
                  <div className="floorplan-inspector-fields">
                    <h3>{copy.shotDesignerFreeze}</h3>
                    <form
                      className="ui-row-flex"
                      onSubmit={(event) => {
                        event.preventDefault()
                        saveFreezeSnapshot()
                      }}
                    >
                      <label htmlFor={freezeNameId} className="sr-only">
                        Snapshot name
                      </label>
                      <input
                        id={freezeNameId}
                        type="text"
                        value={freezeName}
                        placeholder={copy.shotDesignerFreezePlaceholder}
                        onChange={(event) => setFreezeName(event.target.value)}
                      />
                      <button type="submit" className="primary">
                        {copy.shotDesignerFreezeSave}
                      </button>
                    </form>
                    {(active.snapshots?.length ?? 0) === 0 ? (
                      <p className="help">{copy.shotDesignerFreezeEmpty}</p>
                    ) : (
                      <ul className="sd-freeze-list">
                        {(active.snapshots ?? []).map((snap) => (
                          <li key={snap.id} className="sd-freeze-row">
                            <span className="sd-freeze-name">{`${snap.name} (${snap.items.length})`}</span>
                            <span className="sd-freeze-actions">
                              <button type="button" onClick={() => restoreFreezeSnapshot(snap)}>
                                Restore
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete snapshot ${snap.name}`}
                                onClick={() => deleteFreezeSnapshot(snap.id)}
                              >
                                ×
                              </button>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <h3>Coverage templates</h3>
                    <ul className="sd-template-list">
                      {COVERAGE_TEMPLATES.map((tpl) => (
                        <li key={tpl.id}>
                          <button
                            type="button"
                            className="sd-template-card"
                            onClick={() => insertCoverageTemplate(tpl.id)}
                          >
                            <span>{tpl.name}</span>
                            <span className="sd-template-desc">{tpl.description}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {inspectorTab === 'layers' ? (
                  <div className="floorplan-inspector-fields">
                    <h3>Visibility layers</h3>
                    <div className="sd-layers-grid">
                      {(
                        [
                          ['grid', 'Grid'],
                          ['background', 'Blueprint'],
                          ['set', 'Walls & doors'],
                          ['props', 'Props & notes'],
                          ['actors', 'Actors'],
                          ['cameras', 'Cameras'],
                          ['fov', 'FOV cones'],
                          ['lighting', 'Lighting'],
                          ['paths', 'Motion paths'],
                          ['axis180', '180° line'],
                          ['labels', 'Labels'],
                        ] as const
                      ).map(([key, label]) => (
                        <label key={key} className="sd-check-row">
                          <input type="checkbox" checked={layers[key]} onChange={() => toggleLayer(key)} />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>

                    {actors.length >= 2 ? (
                      <div className="floorplan-coord-row">
                        <label>
                          <span>180° Actor A</span>
                          <select
                            className="ui-select-pill"
                            aria-label="180-degree axis Actor A"
                            value={active.axisActorIds?.[0] ?? actors[0]!.id}
                            onChange={(event) => {
                              const bId = active.axisActorIds?.[1] ?? actors[1]!.id
                              updatePlan({ axisActorIds: [event.target.value, bId] })
                            }}
                          >
                            {actors.map((actor) => (
                              <option key={actor.id} value={actor.id}>
                                {actor.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          <span>180° Actor B</span>
                          <select
                            className="ui-select-pill"
                            aria-label="180-degree axis Actor B"
                            value={active.axisActorIds?.[1] ?? actors[1]!.id}
                            onChange={(event) => {
                              const aId = active.axisActorIds?.[0] ?? actors[0]!.id
                              updatePlan({ axisActorIds: [aId, event.target.value] })
                            }}
                          >
                            {actors.map((actor) => (
                              <option key={actor.id} value={actor.id}>
                                {actor.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    ) : null}

                    <h3>Stage & blueprint</h3>
                    <div className="ui-prop-item">
                      <span className="ui-prop-label">{copy.shotDesignerDuration}</span>
                      <StepperInput
                        value={durationSec}
                        min={1}
                        max={120}
                        step={1}
                        ariaLabel={copy.shotDesignerDuration}
                        onChange={(next) => updatePlan({ durationSec: next })}
                      />
                    </div>

                    <input
                      ref={blueprintInputRef}
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      aria-label={copy.shotDesignerBlueprint}
                      onChange={(event) => void onBlueprintUpload(event)}
                    />
                    <div className="ui-row-flex">
                      <button type="button" onClick={() => blueprintInputRef.current?.click()}>
                        {copy.shotDesignerBlueprint}
                      </button>
                      {active.backgroundImage ? (
                        <button type="button" onClick={() => updatePlan({ backgroundImage: null })}>
                          {copy.shotDesignerBlueprintClear}
                        </button>
                      ) : null}
                    </div>
                    {active.backgroundImage ? (
                      <label>
                        <span>{`${copy.shotDesignerBlueprintOpacity} (${Math.round((active.backgroundOpacity ?? 0.45) * 100)}%)`}</span>
                        <input
                          type="range"
                          min={10}
                          max={100}
                          value={Math.round((active.backgroundOpacity ?? 0.45) * 100)}
                          aria-label={copy.shotDesignerBlueprintOpacity}
                          onChange={(event) =>
                            updatePlan({ backgroundOpacity: Number(event.target.value) / 100 })
                          }
                        />
                      </label>
                    ) : null}
                  </div>
                ) : null}
              </aside>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  )
}

function FloorPlanStepper({
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
  ariaLabel,
  decreaseLabel,
  increaseLabel,
}: {
  value: number
  onChange: (next: number) => void
  min?: number
  max?: number
  step?: number
  unit?: string
  ariaLabel: string
  decreaseLabel: string
  increaseLabel: string
}) {
  const [text, setText] = useState(String(value))
  const [prev, setPrev] = useState(value)
  if (value !== prev) {
    setPrev(value)
    setText(String(value))
  }

  function clamp(next: number): number {
    let clamped = next
    if (min !== undefined) clamped = Math.max(min, clamped)
    if (max !== undefined) clamped = Math.min(max, clamped)
    return Math.round(clamped * 1000) / 1000
  }

  function stepBy(delta: number) {
    const next = clamp(value + delta)
    setText(String(next))
    if (next !== value) onChange(next)
  }

  function commitText(raw: string) {
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) {
      setText(String(value))
      return
    }
    const next = clamp(parsed)
    setText(String(next))
    if (next !== value) onChange(next)
  }

  return (
    <div className="ui-stepper">
      <button
        type="button"
        className="ui-stepper-btn"
        aria-label={decreaseLabel}
        disabled={min !== undefined && value <= min}
        onClick={() => stepBy(-step)}
      >
        −
      </button>
      <input
        type="number"
        className="ui-stepper-input"
        value={text}
        min={min}
        max={max}
        step={step}
        aria-label={ariaLabel}
        onChange={(event) => {
          const raw = event.target.value
          setText(raw)
          const parsed = Number(raw)
          if (raw.trim() !== '' && Number.isFinite(parsed)) {
            const clamped = clamp(parsed)
            if (clamped !== value) onChange(clamped)
          }
        }}
        onBlur={() => commitText(text)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commitText(text)
            event.currentTarget.blur()
          }
        }}
      />
      {unit ? <span className="ui-stepper-unit">{unit}</span> : null}
      <button
        type="button"
        className="ui-stepper-btn"
        aria-label={increaseLabel}
        disabled={max !== undefined && value >= max}
        onClick={() => stepBy(step)}
      >
        +
      </button>
    </div>
  )
}
