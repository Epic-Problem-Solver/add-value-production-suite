import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from 'react'
import {
  moodBoardNoteColors,
  moodBoardScopes,
  newId,
  type AtomicCommand,
  type Command,
  type MoodBoard,
  type MoodBoardItem,
  type MoodBoardItemKind,
  type MoodBoardNoteColor,
  type MoodBoardScope,
  type PaletteSwatch,
  type Project,
} from '../model'
import { moodBoardPdf } from '../pdf/moodboard'
import { loadScriptFont } from '../pdf/script'
import { saveVisualPdf, type EmbeddedImage } from '../pdf/visual'
import { getMedia } from '../store/db'
import {
  clampZoom,
  computeFitViewport,
  DEFAULT_VIEWPORT,
  defaultDimensionsForKind,
  hexStringToRgb,
  minDimensionsForKind,
  resolveItemRect,
  rgbToHexString,
  screenToWorld,
  snapCoordinate,
  tidyGridLayout,
  zoomAroundPoint,
  type WhiteboardViewport,
} from '../visual/moodboard-canvas'
import {
  aggregatePalette,
  extractPaletteFromImageFile,
  formatSwatchLabel,
  swatchCssColor,
} from '../visual/palette'
import { copy } from './copy'
import { contributeContextMenu, copyTextToClipboard } from './context-menu'
import { InlineInput, InlineTextarea, SegmentedControl } from './controls'
import { MediaThumb } from './media'
import { storeImageFile } from './media-store'
import { setExporting as markExporting } from './update'

type CanvasTool = 'select' | 'pan'

type DragPreview = {
  itemId: string
  x: number
  y: number
  width: number
  height: number
}

const DEFAULT_SWATCH: PaletteSwatch = { r: 255, g: 180, b: 84 }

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

function noteColorLabel(color: MoodBoardNoteColor): string {
  switch (color) {
    case 'slate':
      return copy.moodBoardColorSlate
    case 'amber':
      return copy.moodBoardColorAmber
    case 'blue':
      return copy.moodBoardColorBlue
    case 'sage':
      return copy.moodBoardColorSage
    case 'rose':
      return copy.moodBoardColorRose
  }
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function isInteractiveElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('input, textarea, select, button, a, label'))
}

const ClientReviewPanel = __LIVE_SYNC_ENABLED__ ? lazy(() => import('./ClientReviewPanel')) : null

export function MoodBoards({
  project,
  titleHeading,
  onCommand,
}: {
  project: Project | undefined
  titleHeading?: ReactNode
  onCommand: (command: Command) => void
}) {
  const [boardName, setBoardName] = useState('')
  const [boardScope, setBoardScope] = useState<MoodBoardScope>('overall')
  const [boardTargetId, setBoardTargetId] = useState('')
  const [scopeFilter, setScopeFilter] = useState<'' | MoodBoardScope>('')
  const [activeId, setActiveId] = useState('')
  const [renamingBoardId, setRenamingBoardId] = useState<string | null>(null)
  const [boardsOpen, setBoardsOpen] = useState(true)
  const [createFormOpen, setCreateFormOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(true)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [tool, setTool] = useState<CanvasTool>('select')
  const [spacePanning, setSpacePanning] = useState(false)
  const [isPanning, setIsPanning] = useState(false)
  const [dropActive, setDropActive] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null)
  const [viewport, setViewport] = useState<WhiteboardViewport>(() => ({ ...DEFAULT_VIEWPORT }))
  const [status, setStatus] = useState('')
  const [holding, setHolding] = useState(false)

  const busy = useRef(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const viewportsByBoard = useRef<Map<string, WhiteboardViewport>>(new Map())
  const panOriginRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    panX: number
    panY: number
  } | null>(null)
  const itemActionRef = useRef<{
    mode: 'move' | 'resize'
    itemId: string
    kind: MoodBoardItemKind
    pointerId: number
    startClientX: number
    startClientY: number
    origX: number
    origY: number
    origW: number
    origH: number
    moved: boolean
  } | null>(null)
  const dragPreviewRef = useRef<DragPreview | null>(null)
  const activeBoardIdRef = useRef<string>('')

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
    const allSwatches = active.items.flatMap((item) => {
      const list: PaletteSwatch[] = []
      if (item.palette) list.push(...item.palette)
      if (item.swatch) list.push(item.swatch)
      return list
    })
    return aggregatePalette(allSwatches, 8)
  }, [active])

  const setViewportForActive = useCallback(
    (updater: WhiteboardViewport | ((current: WhiteboardViewport) => WhiteboardViewport)) => {
      setViewport((current) => {
        const next = typeof updater === 'function' ? updater(current) : updater
        if (activeBoardIdRef.current) {
          viewportsByBoard.current.set(activeBoardIdRef.current, next)
        }
        return next
      })
    },
    [],
  )

  const switchBoard = useCallback((nextBoardId: string) => {
    setActiveId(nextBoardId)
    setRenamingBoardId(null)
    setSelectedId(null)
    const saved = viewportsByBoard.current.get(nextBoardId)
    setViewport(saved ? { ...saved } : { ...DEFAULT_VIEWPORT })
  }, [])

  useEffect(() => {
    const nextId = active?.id ?? ''
    if (nextId !== activeBoardIdRef.current) {
      activeBoardIdRef.current = nextId
      if (nextId) {
        const saved = viewportsByBoard.current.get(nextId)
        if (saved) setViewport({ ...saved })
      }
    }
  }, [active?.id])

  const updateItems = useCallback(
    (nextItems: MoodBoardItem[]) => {
      if (!active) return
      onCommand({ type: 'update-mood-board', moodBoardId: active.id, patch: { items: nextItems } })
    },
    [active, onCommand],
  )

  const patchItem = useCallback(
    (itemId: string, updater: (item: MoodBoardItem) => MoodBoardItem) => {
      if (!active) return
      updateItems(active.items.map((item) => (item.id === itemId ? updater(item) : item)))
    },
    [active, updateItems],
  )

  const viewportCenterWorld = useCallback(
    (width: number, height: number): { x: number; y: number } => {
      const stage = stageRef.current
      const insetLeft = boardsOpen ? 344 : 76
      if (!stage) {
        return { x: 40, y: 40 }
      }
      const rect = stage.getBoundingClientRect()
      const screenX = insetLeft + Math.max(80, (rect.width - insetLeft) / 2)
      const screenY = Math.max(120, rect.height / 2)
      const center = screenToWorld(screenX, screenY, viewport)
      const stagger = ((active?.items.length ?? 0) % 5) * 26
      return {
        x: Math.round(center.x - width / 2 + stagger),
        y: Math.round(center.y - height / 2 + stagger),
      }
    },
    [active?.items.length, boardsOpen, viewport],
  )

  const addCanvasItem = useCallback(
    (
      kind: Exclude<MoodBoardItemKind, 'image'>,
      options?: { swatch?: PaletteSwatch; caption?: string; worldPos?: { x: number; y: number } },
    ) => {
      if (!active) return
      const dims = defaultDimensionsForKind(kind)
      const pos = options?.worldPos
        ? {
            x: Math.round(options.worldPos.x - dims.width / 2),
            y: Math.round(options.worldPos.y - dims.height / 2),
          }
        : viewportCenterWorld(dims.width, dims.height)
      const id = newId()
      const base: MoodBoardItem = {
        id,
        kind,
        image: '',
        caption:
          options?.caption ??
          (kind === 'heading'
            ? 'Visual Direction'
            : kind === 'frame'
              ? 'Scene Look'
              : kind === 'swatch'
                ? 'Key Tone'
                : 'Note'),
        notes: '',
        x: pos.x,
        y: pos.y,
        width: dims.width,
        height: dims.height,
      }
      if (kind === 'note' || kind === 'frame') {
        base.color = kind === 'note' ? 'amber' : 'slate'
      }
      if (kind === 'swatch') {
        base.swatch = options?.swatch ?? boardPalette[0] ?? DEFAULT_SWATCH
      }
      updateItems([...active.items, base])
      setSelectedId(id)
      setTool('select')
    },
    [active, boardPalette, updateItems, viewportCenterWorld],
  )

  const uploadImageFiles = useCallback(
    async (files: File[], worldAnchor?: { x: number; y: number }) => {
      if (!active || files.length === 0) return
      const imageFiles = files.filter((file) => !file.type || file.type.startsWith('image/'))
      if (imageFiles.length === 0) return
      const commands: AtomicCommand[] = []
      const added: MoodBoardItem[] = []
      const baseIndex = active.items.length
      const imageDims = defaultDimensionsForKind('image')

      for (let i = 0; i < imageFiles.length; i += 1) {
        const file = imageFiles[i]!
        const [stored, palette] = await Promise.all([storeImageFile(file), extractPaletteFromImageFile(file, 5)])
        commands.push({ type: 'add-media', hash: stored.hash, media: stored.media })
        const stem = file.name.replace(/\.[^.]+$/, '') || `Reference ${baseIndex + i + 1}`
        const col = (baseIndex + i) % 3
        const row = Math.floor((baseIndex + i) / 3)
        const pos = worldAnchor
          ? { x: Math.round(worldAnchor.x + i * 320), y: Math.round(worldAnchor.y) }
          : { x: col * 324, y: row * 380 }
        const item: MoodBoardItem = {
          id: newId(),
          kind: 'image',
          image: stored.hash,
          caption: stem,
          notes: '',
          x: pos.x,
          y: pos.y,
          width: imageDims.width,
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
      if (added.length > 0) {
        setSelectedId(added[added.length - 1]!.id)
      }
    },
    [active, onCommand],
  )

  const fitToBoard = useCallback(() => {
    if (!active) return
    const stage = stageRef.current
    const width = stage ? stage.clientWidth : 960
    const height = stage ? stage.clientHeight : 640
    const insetLeft = width > 720 ? (boardsOpen ? 344 : 76) : 64
    const next = computeFitViewport(active.items, width, height, insetLeft)
    setViewportForActive(next)
  }, [active, boardsOpen, setViewportForActive])

  const zoomStep = useCallback(
    (delta: number) => {
      const stage = stageRef.current
      const anchorX = stage ? stage.clientWidth / 2 : 480
      const anchorY = stage ? stage.clientHeight / 2 : 320
      setViewportForActive((current) => zoomAroundPoint(current, current.zoom + delta, anchorX, anchorY))
    },
    [setViewportForActive],
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (isEditableElement(event.target)) return
      if (event.ctrlKey || event.metaKey || event.altKey) return

      if (event.code === 'Space') {
        event.preventDefault()
        setSpacePanning(true)
        return
      }
      const key = event.key.toLowerCase()
      if (key === 'v') {
        setTool('select')
      } else if (key === 'h') {
        setTool('pan')
      } else if (key === 'n' && active) {
        event.preventDefault()
        addCanvasItem('note')
      } else if (key === 't' && active) {
        event.preventDefault()
        addCanvasItem('heading')
      } else if (key === 'c' && active) {
        event.preventDefault()
        addCanvasItem('swatch')
      } else if (key === 'f' && active) {
        event.preventDefault()
        addCanvasItem('frame')
      } else if (key === '0' && active) {
        event.preventDefault()
        fitToBoard()
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault()
        zoomStep(0.15)
      } else if (event.key === '-') {
        event.preventDefault()
        zoomStep(-0.15)
      } else if (event.key === 'Escape') {
        setSelectedId(null)
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId && active) {
        event.preventDefault()
        updateItems(active.items.filter((entry) => entry.id !== selectedId))
        setSelectedId(null)
      }
    }

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') setSpacePanning(false)
    }

    const onPaste = (event: ClipboardEvent) => {
      if (!active || isEditableElement(event.target)) return
      const files = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith('image/'))
      if (files.length === 0) return
      event.preventDefault()
      const anchor = viewportCenterWorld(290, 340)
      void uploadImageFiles(files, anchor)
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('paste', onPaste)
    }
  }, [active, addCanvasItem, fitToBoard, selectedId, updateItems, uploadImageFiles, viewportCenterWorld, zoomStep])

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
    switchBoard(id)
    setBoardName('')
    setBoardTargetId('')
    setCreateFormOpen(false)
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
    await uploadImageFiles(files)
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

  function onStagePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | null
    if (target?.closest('.moodboard-left-submenu, .moodboard-top-hud, .moodboard-bottom-hud')) {
      return
    }
    const wantsPan =
      tool === 'pan' ||
      spacePanning ||
      event.button === 1 ||
      (event.button === 0 && !target?.closest('.moodboard-wb-item'))

    if (!wantsPan) return
    event.preventDefault()
    if (!target?.closest('.moodboard-wb-item')) {
      setSelectedId(null)
    }
    stageRef.current?.setPointerCapture(event.pointerId)
    panOriginRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      panX: viewport.panX,
      panY: viewport.panY,
    }
    setIsPanning(true)
  }

  function onStagePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const pan = panOriginRef.current
    if (pan && pan.pointerId === event.pointerId) {
      const dx = event.clientX - pan.startX
      const dy = event.clientY - pan.startY
      setViewportForActive((current) => ({
        ...current,
        panX: Math.round((pan.panX + dx) * 10) / 10,
        panY: Math.round((pan.panY + dy) * 10) / 10,
      }))
      return
    }

    const action = itemActionRef.current
    if (!action || action.pointerId !== event.pointerId) return
    const dxWorld = (event.clientX - action.startClientX) / viewport.zoom
    const dyWorld = (event.clientY - action.startClientY) / viewport.zoom
    if (Math.abs(dxWorld) > 1 || Math.abs(dyWorld) > 1) {
      action.moved = true
    }

    if (action.mode === 'move') {
      const rawX = action.origX + dxWorld
      const rawY = action.origY + dyWorld
      const nextPreview: DragPreview = {
        itemId: action.itemId,
        x: Math.round(event.shiftKey ? snapCoordinate(rawX) : rawX),
        y: Math.round(event.shiftKey ? snapCoordinate(rawY) : rawY),
        width: action.origW,
        height: action.origH,
      }
      dragPreviewRef.current = nextPreview
      setDragPreview(nextPreview)
    } else {
      const mins = minDimensionsForKind(action.kind)
      const rawW = Math.max(mins.width, action.origW + dxWorld)
      const rawH = Math.max(mins.height, action.origH + dyWorld)
      const nextPreview: DragPreview = {
        itemId: action.itemId,
        x: action.origX,
        y: action.origY,
        width: Math.round(event.shiftKey ? snapCoordinate(rawW) : rawW),
        height: Math.round(event.shiftKey ? snapCoordinate(rawH) : rawH),
      }
      dragPreviewRef.current = nextPreview
      setDragPreview(nextPreview)
    }
  }

  function finishPointerInteraction(event: ReactPointerEvent<HTMLDivElement>) {
    const pan = panOriginRef.current
    if (pan && pan.pointerId === event.pointerId) {
      panOriginRef.current = null
      setIsPanning(false)
      if (stageRef.current?.hasPointerCapture(event.pointerId)) {
        stageRef.current.releasePointerCapture(event.pointerId)
      }
    }

    const action = itemActionRef.current
    if (action && action.pointerId === event.pointerId) {
      const preview = dragPreviewRef.current
      itemActionRef.current = null
      dragPreviewRef.current = null
      setDragPreview(null)
      if (stageRef.current?.hasPointerCapture(event.pointerId)) {
        stageRef.current.releasePointerCapture(event.pointerId)
      }
      if (action.moved && preview) {
        patchItem(action.itemId, (current) => {
          const updated: MoodBoardItem = {
            ...current,
            x: preview.x,
            y: preview.y,
            width: preview.width,
          }
          if (action.mode === 'resize' && (action.kind === 'frame' || action.kind === 'note')) {
            updated.height = preview.height
          }
          return updated
        })
      }
    }
  }

  function startItemDrag(item: MoodBoardItem, index: number, event: ReactPointerEvent<HTMLElement>) {
    if (tool === 'pan' || spacePanning || event.button !== 0) return
    if (isInteractiveElement(event.target)) return
    event.stopPropagation()
    setSelectedId(item.id)
    const rect = resolveItemRect(item, index)
    stageRef.current?.setPointerCapture(event.pointerId)
    itemActionRef.current = {
      mode: 'move',
      itemId: item.id,
      kind: item.kind ?? 'image',
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      origX: rect.x,
      origY: rect.y,
      origW: rect.width,
      origH: rect.height,
      moved: false,
    }
    const preview: DragPreview = {
      itemId: item.id,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    }
    dragPreviewRef.current = preview
    setDragPreview(preview)
  }

  function startItemResize(item: MoodBoardItem, index: number, event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()
    setSelectedId(item.id)
    const rect = resolveItemRect(item, index)
    stageRef.current?.setPointerCapture(event.pointerId)
    itemActionRef.current = {
      mode: 'resize',
      itemId: item.id,
      kind: item.kind ?? 'image',
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      origX: rect.x,
      origY: rect.y,
      origW: rect.width,
      origH: rect.height,
      moved: false,
    }
    const preview: DragPreview = {
      itemId: item.id,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    }
    dragPreviewRef.current = preview
    setDragPreview(preview)
  }

  function onStageWheel(event: ReactWheelEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | null
    if (target?.closest('.moodboard-boards-drawer, textarea')) return
    const stage = stageRef.current
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    const anchorX = event.clientX - rect.left
    const anchorY = event.clientY - rect.top
    const factor = event.deltaY < 0 ? 1.1 : 0.9
    setViewportForActive((current) => zoomAroundPoint(current, current.zoom * factor, anchorX, anchorY))
  }

  function onStageDragOver(event: ReactDragEvent<HTMLDivElement>) {
    if (!active) return
    if (event.dataTransfer.types.includes('Files')) {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      if (!dropActive) setDropActive(true)
    }
  }

  function onStageDragLeave(event: ReactDragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    setDropActive(false)
  }

  function onStageDrop(event: ReactDragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDropActive(false)
    if (!active) return
    const files = [...event.dataTransfer.files].filter((file) => !file.type || file.type.startsWith('image/'))
    if (files.length === 0) return
    const stage = stageRef.current
    if (!stage) {
      void uploadImageFiles(files)
      return
    }
    const rect = stage.getBoundingClientRect()
    const world = screenToWorld(event.clientX - rect.left, event.clientY - rect.top, viewport)
    void uploadImageFiles(files, { x: Math.round(world.x - 145), y: Math.round(world.y - 120) })
  }

  function onItemHandleKeyDown(item: MoodBoardItem, index: number, event: ReactKeyboardEvent<HTMLElement>) {
    const step = event.shiftKey ? 56 : 16
    const rect = resolveItemRect(item, index)
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      patchItem(item.id, (cur) => ({ ...cur, x: rect.x - step, y: rect.y }))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      patchItem(item.id, (cur) => ({ ...cur, x: rect.x + step, y: rect.y }))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      patchItem(item.id, (cur) => ({ ...cur, x: rect.x, y: rect.y - step }))
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      patchItem(item.id, (cur) => ({ ...cur, x: rect.x, y: rect.y + step }))
    }
  }

  function tidyActiveBoard() {
    if (!active || active.items.length === 0) return
    const next = tidyGridLayout(active.items)
    updateItems(next)
    const stage = stageRef.current
    const width = stage ? stage.clientWidth : 960
    const height = stage ? stage.clientHeight : 640
    const insetLeft = width > 720 ? (boardsOpen ? 344 : 76) : 64
    setViewportForActive(computeFitViewport(next, width, height, insetLeft))
  }

  const createTargets = targetOptions(boardScope)
  const effectiveTool = spacePanning ? 'pan' : tool
  const showCreateForm = boards.length === 0 || createFormOpen
  const stageStyle = {
    '--wb-pan-x': viewport.panX,
    '--wb-pan-y': viewport.panY,
    '--wb-zoom': viewport.zoom,
    '--color-bg': 'var(--wb-bg)',
    '--color-surface': 'var(--wb-surface)',
    '--color-surface-2': 'var(--wb-surface-2)',
    '--color-text': 'var(--wb-text)',
    '--color-text-muted': 'var(--wb-text-muted)',
    '--color-border': 'var(--wb-border)',
    '--color-hairline': 'var(--wb-hairline)',
    '--color-hairline-strong': 'var(--wb-hairline-strong)',
    '--color-accent': 'var(--wb-accent)',
    '--color-on-accent': 'var(--wb-on-accent)',
  } as CSSProperties

  return (
    <section
      ref={stageRef}
      className="moodboard-stage"
      style={stageStyle}
      data-tool={effectiveTool}
      data-panning={isPanning ? 'true' : 'false'}
      data-drop-active={dropActive ? 'true' : 'false'}
      aria-label={copy.moodBoardCanvasLabel}
      onPointerDown={onStagePointerDown}
      onPointerMove={onStagePointerMove}
      onPointerUp={finishPointerInteraction}
      onPointerCancel={finishPointerInteraction}
      onWheel={onStageWheel}
      onDragOver={onStageDragOver}
      onDragLeave={onStageDragLeave}
      onDrop={onStageDrop}
      onContextMenu={(event) => {
        const rect = stageRef.current?.getBoundingClientRect()
        const worldPos = rect
          ? screenToWorld(event.clientX - rect.left, event.clientY - rect.top, viewport)
          : undefined
        contributeContextMenu(event, {
          contextLabel: active ? active.name : 'Mood Board Canvas',
          contextDetail: 'Whiteboard',
          phase: 'visualize',
          surface: 'whiteboard',
          groups: [
            ...(active
              ? [
                  {
                    id: 'wb-add-here',
                    label: 'Add at cursor',
                    items: [
                      {
                        id: 'wb-add-note',
                        label: 'Add sticky note here',
                        icon: 'note' as const,
                        onSelect: () => addCanvasItem('note', { worldPos }),
                      },
                      {
                        id: 'wb-add-heading',
                        label: 'Add heading here',
                        icon: 'format' as const,
                        onSelect: () => addCanvasItem('heading', { worldPos }),
                      },
                      {
                        id: 'wb-add-frame',
                        label: 'Add section frame here',
                        icon: 'frame' as const,
                        onSelect: () => addCanvasItem('frame', { worldPos }),
                      },
                      {
                        id: 'wb-add-swatch',
                        label: 'Add color swatch here',
                        icon: 'swatch' as const,
                        onSelect: () => addCanvasItem('swatch', { worldPos }),
                      },
                    ],
                  },
                ]
              : []),
            {
              id: 'wb-canvas-view',
              label: 'Canvas',
              items: [
                {
                  id: 'wb-tool-select',
                  label: copy.moodBoardToolSelect,
                  icon: 'open',
                  checked: effectiveTool === 'select',
                  onSelect: () => setTool('select'),
                },
                {
                  id: 'wb-tool-pan',
                  label: copy.moodBoardToolPan,
                  icon: 'nav',
                  checked: effectiveTool === 'pan',
                  onSelect: () => setTool('pan'),
                },
                ...(active
                  ? [
                      {
                        id: 'wb-tidy-grid',
                        label: copy.moodBoardToolTidy,
                        icon: 'grid' as const,
                        disabled: active.items.length === 0,
                        onSelect: tidyActiveBoard,
                      },
                      {
                        id: 'wb-fit-view',
                        label: copy.moodBoardToolFit,
                        icon: 'fit' as const,
                        onSelect: fitToBoard,
                      },
                      {
                        id: 'wb-reset-zoom',
                        label: 'Reset zoom (100%)',
                        icon: 'zoom-out' as const,
                        onSelect: () => setViewportForActive({ ...DEFAULT_VIEWPORT }),
                      },
                      {
                        id: 'wb-export-pdf',
                        label: copy.exportLookbookPdf,
                        icon: 'export' as const,
                        disabled: holding,
                        onSelect: () => void exportLookbook(),
                      },
                    ]
                  : []),
                {
                  id: 'wb-toggle-boards',
                  label: copy.moodBoardBoardsHeading,
                  icon: 'split',
                  checked: boardsOpen,
                  onSelect: () => setBoardsOpen((open) => !open),
                },
              ],
            },
          ],
        })
      }}
    >
      {/* Top Floating Title & Active Board Breadcrumb */}
      <div className="moodboard-top-hud">
        <div className="moodboard-title-pill">
          {titleHeading ?? <h1>{copy.selectMoodBoard}</h1>}
          {active ? (
            <>
              <span className="moodboard-title-sep" aria-hidden="true">
                /
              </span>
              {renamingBoardId === active.id ? (
                <input
                  type="text"
                  autoFocus
                  className="ui-inline-input ui-inline-title"
                  aria-label={copy.moodBoardName}
                  defaultValue={active.name}
                  onBlur={(event) => {
                    const trimmed = event.target.value.trim()
                    if (trimmed && trimmed !== active.name) {
                      onCommand({
                        type: 'update-mood-board',
                        moodBoardId: active.id,
                        patch: { name: trimmed },
                      })
                    }
                    setRenamingBoardId(null)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      event.currentTarget.blur()
                    } else if (event.key === 'Escape') {
                      event.preventDefault()
                      setRenamingBoardId(null)
                    }
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="moodboard-active-name ui-ghost-cue"
                  title="Click to rename board"
                  onClick={() => setRenamingBoardId(active.id)}
                >
                  {active.name}
                </button>
              )}
              <span className="moodboard-scope-pill">{targetSummary(active)}</span>
            </>
          ) : null}
        </div>
        <p className="moodboard-status-pill" role="status">
          {status}
        </p>
      </div>

      {/* Floating Left Submenu: Tool Rail + Boards Navigator Drawer */}
      <aside className="moodboard-left-submenu" aria-label={copy.moodBoardFloatingMenuLabel}>
        <div className="moodboard-tool-rail" role="toolbar" aria-label={copy.moodBoardFloatingMenuLabel}>
          <button
            type="button"
            className="moodboard-tool-btn"
            aria-label={
              boards.length > 0
                ? `${copy.moodBoardBoardsToggle} ${boards.length}`
                : copy.moodBoardBoardsToggle
            }
            aria-expanded={boardsOpen}
            title={copy.moodBoardBoardsToggle}
            onClick={() => setBoardsOpen((open) => !open)}
          >
            <BoardsIcon />
            {boards.length > 0 ? (
              <span className="moodboard-tool-badge">{boards.length}</span>
            ) : null}
          </button>

          <span className="moodboard-tool-divider" aria-hidden="true" />

          <button
            type="button"
            className="moodboard-tool-btn"
            aria-label={copy.moodBoardToolSelect}
            aria-pressed={effectiveTool === 'select'}
            title={copy.moodBoardToolSelect}
            onClick={() => setTool('select')}
          >
            <SelectIcon />
          </button>

          <button
            type="button"
            className="moodboard-tool-btn"
            aria-label={copy.moodBoardToolPan}
            aria-pressed={effectiveTool === 'pan'}
            title={copy.moodBoardToolPan}
            onClick={() => setTool('pan')}
          >
            <HandIcon />
          </button>

          <span className="moodboard-tool-divider" aria-hidden="true" />

          <span className="moodboard-tool-btn moodboard-upload-tool" title={copy.uploadMoodImages}>
            <ImageIcon />
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={!active}
              aria-label={copy.uploadMoodImages}
              onChange={(event) => void onUploadImages(event)}
            />
          </span>

          <button
            type="button"
            className="moodboard-tool-btn"
            disabled={!active}
            aria-label={copy.moodBoardToolNote}
            title={copy.moodBoardToolNote}
            onClick={() => addCanvasItem('note')}
          >
            <NoteIcon />
          </button>

          <button
            type="button"
            className="moodboard-tool-btn"
            disabled={!active}
            aria-label={copy.moodBoardToolHeading}
            title={copy.moodBoardToolHeading}
            onClick={() => addCanvasItem('heading')}
          >
            <HeadingIcon />
          </button>

          <button
            type="button"
            className="moodboard-tool-btn"
            disabled={!active}
            aria-label={copy.moodBoardToolSwatch}
            title={copy.moodBoardToolSwatch}
            onClick={() => addCanvasItem('swatch')}
          >
            <SwatchIcon />
          </button>

          <button
            type="button"
            className="moodboard-tool-btn"
            disabled={!active}
            aria-label={copy.moodBoardToolFrame}
            title={copy.moodBoardToolFrame}
            onClick={() => addCanvasItem('frame')}
          >
            <FrameIcon />
          </button>

          <span className="moodboard-tool-divider" aria-hidden="true" />

          <button
            type="button"
            className="moodboard-tool-btn"
            disabled={!active || active.items.length === 0}
            aria-label={copy.moodBoardToolTidy}
            title={copy.moodBoardToolTidy}
            onClick={tidyActiveBoard}
          >
            <GridIcon />
          </button>

          <button
            type="button"
            className="moodboard-tool-btn"
            disabled={!active}
            aria-label={copy.moodBoardToolFit}
            title={copy.moodBoardToolFit}
            onClick={fitToBoard}
          >
            <FitIcon />
          </button>

          {boardPalette.length > 0 ? (
            <button
              type="button"
              className="moodboard-tool-btn"
              aria-label={copy.moodBoardPaletteToggle}
              aria-pressed={paletteOpen}
              title={copy.moodBoardPaletteToggle}
              onClick={() => setPaletteOpen((open) => !open)}
            >
              <PaletteIcon />
            </button>
          ) : null}

          <button
            type="button"
            className="moodboard-tool-btn"
            disabled={!active || holding}
            aria-label={copy.exportLookbookPdf}
            title={copy.exportLookbookPdf}
            onClick={() => void exportLookbook()}
          >
            <PdfIcon />
          </button>

          {ClientReviewPanel ? (
            <button
              type="button"
              className="moodboard-tool-btn"
              disabled={!active}
              aria-label={copy.clientReviewButton}
              aria-pressed={reviewOpen}
              title={copy.clientReviewButton}
              onClick={() => setReviewOpen((open) => !open)}
            >
              ↗
            </button>
          ) : null}
        </div>

        {ClientReviewPanel && reviewOpen && active && project ? (
          <div className="moodboard-review-drawer">
            <Suspense fallback={null}>
              <ClientReviewPanel
                project={project}
                source={{ kind: 'mood-board', board: active }}
                onClose={() => setReviewOpen(false)}
              />
            </Suspense>
          </div>
        ) : null}

        {boardsOpen ? (
          <div className="moodboard-boards-drawer" role="region" aria-label={copy.moodBoardBoardsHeading}>
            <div className="moodboard-drawer-head">
              <h2>{copy.moodBoardBoardsHeading}</h2>
              <button
                type="button"
                className="moodboard-drawer-close"
                aria-label={copy.close}
                onClick={() => setBoardsOpen(false)}
              >
                ×
              </button>
            </div>

            {boards.length === 0 ? <p className="moodboard-empty-note">{copy.moodBoardsEmpty}</p> : null}

            {boards.length > 0 ? (
              <div className="moodboard-drawer-section">
                <div className="ui-prop-item">
                  <span className="ui-prop-label">{copy.filterByScope}</span>
                  <SegmentedControl<'' | MoodBoardScope>
                    size="sm"
                    ariaLabel={copy.filterByScope}
                    value={scopeFilter}
                    options={[
                      { value: '', label: copy.allScopes },
                      ...moodBoardScopes.map((scope) => ({
                        value: scope,
                        label: scopeLabel(scope),
                      })),
                    ]}
                    onChange={(next) => setScopeFilter(next)}
                  />
                </div>

                {filteredBoards.length === 0 ? (
                  <p className="moodboard-empty-note">{copy.moodBoardNoMatchingBoards}</p>
                ) : (
                  <ul className="moodboard-board-list" aria-label={copy.selectMoodBoard}>
                    {filteredBoards.map((board) => {
                      const isCurrent = active?.id === board.id
                      return (
                        <li
                          key={board.id}
                          onContextMenu={(event) => {
                            contributeContextMenu(event, {
                              contextLabel: board.name,
                              contextDetail: targetSummary(board),
                              phase: 'visualize',
                              surface: 'whiteboard',
                              groups: [
                                {
                                  id: `wb-board-${board.id}`,
                                  items: [
                                    {
                                      id: `wb-board-open-${board.id}`,
                                      label: 'Open board',
                                      icon: 'open',
                                      disabled: isCurrent,
                                      onSelect: () => switchBoard(board.id),
                                    },
                                    {
                                      id: `wb-board-copy-${board.id}`,
                                      label: 'Copy board name',
                                      icon: 'copy',
                                      onSelect: () => void copyTextToClipboard(board.name),
                                    },
                                    {
                                      id: `wb-board-del-${board.id}`,
                                      label: copy.deleteMoodBoard,
                                      icon: 'trash',
                                      danger: true,
                                      onSelect: () => {
                                        onCommand({ type: 'remove-mood-board', moodBoardId: board.id })
                                        if (isCurrent) {
                                          setActiveId('')
                                          setSelectedId(null)
                                        }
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
                            className="moodboard-board-nav-btn"
                            aria-current={isCurrent ? 'true' : undefined}
                            onClick={() => switchBoard(board.id)}
                          >
                            <span className="moodboard-board-nav-main">
                              <span className="moodboard-board-nav-title">{board.name}</span>
                              <span className="moodboard-board-nav-meta">{targetSummary(board)}</span>
                            </span>
                            <span className="moodboard-board-nav-count">{board.items.length}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}

                {active ? (
                  <>
                    <div className="ui-prop-item">
                      <span className="ui-prop-label">{copy.moodBoardNotes}</span>
                      <InlineTextarea
                        key={active.id}
                        ariaLabel={copy.moodBoardNotes}
                        placeholder={copy.moodBoardNotes}
                        rows={2}
                        value={active.notes}
                        onCommit={(next) => {
                          onCommand({
                            type: 'update-mood-board',
                            moodBoardId: active.id,
                            patch: { notes: next },
                          })
                        }}
                      />
                    </div>
                    <div className="moodboard-drawer-actions">
                      <button
                        type="button"
                        onClick={() => setCreateFormOpen((open) => !open)}
                      >
                        {createFormOpen ? copy.close : `+ ${copy.moodBoardNewBoardToggle}`}
                      </button>
                      <button
                        type="button"
                        className="btn-danger"
                        onClick={() => {
                          onCommand({ type: 'remove-mood-board', moodBoardId: active.id })
                          setActiveId('')
                          setSelectedId(null)
                        }}
                      >
                        {copy.deleteMoodBoard}
                      </button>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}

            {showCreateForm ? (
              <form
                className="moodboard-drawer-section moodboard-create-form"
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
                    className="ui-select-pill"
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
                    <select
                      className="ui-select-pill"
                      value={boardTargetId}
                      onChange={(event) => setBoardTargetId(event.target.value)}
                    >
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
            ) : null}
          </div>
        ) : null}
      </aside>

      {/* Empty Canvas Prompt */}
      {active && active.items.length === 0 ? (
        <div className="moodboard-canvas-hint">
          <p>{copy.moodBoardEmptyCanvasHint}</p>
        </div>
      ) : null}

      {/* Infinite World Layer */}
      {active ? (
        <div className="moodboard-world">
          <ol className="moodboard-items-list">
            {active.items.map((item, index) => {
              const kind: MoodBoardItemKind = item.kind ?? 'image'
              const rect = resolveItemRect(item, index)
              const live = dragPreview?.itemId === item.id ? dragPreview : null
              const x = live ? live.x : rect.x
              const y = live ? live.y : rect.y
              const w = live ? live.width : rect.width
              const h = live ? live.height : rect.height
              const isSelected = selectedId === item.id
              const itemStyle = {
                '--item-x': x,
                '--item-y': y,
                '--item-w': w,
                '--item-h': h,
                '--item-z': kind === 'frame' ? 1 : isSelected ? 20 + index : 2 + index,
              } as CSSProperties

              return (
                <li
                  key={item.id}
                  className="moodboard-wb-item"
                  style={itemStyle}
                  data-kind={kind}
                  data-tint={item.color}
                  data-selected={isSelected ? 'true' : 'false'}
                  onPointerDown={(event) => startItemDrag(item, index, event)}
                  onContextMenu={(event) => {
                    setSelectedId(item.id)
                    const kindName =
                      kind === 'note'
                        ? 'Sticky note'
                        : kind === 'frame'
                          ? 'Section frame'
                          : kind === 'swatch'
                            ? 'Color swatch'
                            : kind === 'heading'
                              ? 'Heading'
                              : 'Reference image'
                    contributeContextMenu(event, {
                      contextLabel: item.caption || kindName,
                      contextDetail: kindName,
                      phase: 'visualize',
                      surface: 'whiteboard',
                      groups: [
                        {
                          id: `wb-item-${item.id}`,
                          items: [
                            {
                              id: `wb-item-dup-${item.id}`,
                              label: 'Duplicate item',
                              icon: 'duplicate',
                              onSelect: () => {
                                const copyItem: MoodBoardItem = {
                                  ...item,
                                  id: newId(),
                                  x: Math.round(x + 28),
                                  y: Math.round(y + 28),
                                  width: w,
                                  height: h,
                                }
                                updateItems([...active.items, copyItem])
                                setSelectedId(copyItem.id)
                              },
                            },
                            ...(kind === 'note' || kind === 'frame'
                              ? [
                                  {
                                    id: `wb-item-color-${item.id}`,
                                    label: 'Card tint',
                                    icon: 'swatch' as const,
                                    submenu: moodBoardNoteColors.map((tint) => ({
                                      id: `wb-tint-${item.id}-${tint}`,
                                      label: noteColorLabel(tint),
                                      tintColor: tint,
                                      checked: (item.color ?? 'slate') === tint,
                                      onSelect: () => patchItem(item.id, (cur) => ({ ...cur, color: tint })),
                                    })),
                                  },
                                ]
                              : []),
                            {
                              id: `wb-item-front-${item.id}`,
                              label: 'Bring forward',
                              icon: 'front',
                              disabled: index >= active.items.length - 1,
                              onSelect: () => moveItem(item.id, 1),
                            },
                            {
                              id: `wb-item-back-${item.id}`,
                              label: 'Send backward',
                              icon: 'back',
                              disabled: index <= 0,
                              onSelect: () => moveItem(item.id, -1),
                            },
                            ...(item.caption || item.notes
                              ? [
                                  {
                                    id: `wb-item-copy-${item.id}`,
                                    label: 'Copy text',
                                    icon: 'copy' as const,
                                    onSelect: () =>
                                      void copyTextToClipboard(
                                        [item.caption, item.notes].filter(Boolean).join('\n'),
                                      ),
                                  },
                                ]
                              : []),
                            {
                              id: `wb-item-delete-${item.id}`,
                              label: 'Delete item',
                              icon: 'trash',
                              danger: true,
                              onSelect: () => {
                                updateItems(active.items.filter((entry) => entry.id !== item.id))
                                if (selectedId === item.id) setSelectedId(null)
                              },
                            },
                          ],
                        },
                      ],
                    })
                  }}
                >
                  <div className="moodboard-item-handle">
                    <span
                      className="moodboard-item-grip"
                      tabIndex={0}
                      aria-label={`${item.caption || kind} — drag or use arrow keys to position`}
                      onKeyDown={(event) => onItemHandleKeyDown(item, index, event)}
                    >
                      ⋮⋮
                    </span>
                    {kind === 'note' || kind === 'frame' ? (
                      <div className="moodboard-item-tint-row" role="group" aria-label={copy.moodBoardSwatchColor}>
                        {moodBoardNoteColors.map((tint) => (
                          <button
                            key={tint}
                            type="button"
                            className="moodboard-tint-dot"
                            data-color={tint}
                            aria-label={noteColorLabel(tint)}
                            aria-pressed={(item.color ?? 'slate') === tint}
                            onClick={() => patchItem(item.id, (cur) => ({ ...cur, color: tint }))}
                          />
                        ))}
                      </div>
                    ) : null}
                    {kind !== 'image' ? (
                      <button
                        type="button"
                        className="moodboard-item-del"
                        aria-label={`${copy.moodBoardDeleteNote} ${index + 1}`}
                        onClick={() => {
                          updateItems(active.items.filter((entry) => entry.id !== item.id))
                          if (selectedId === item.id) setSelectedId(null)
                        }}
                      >
                        ×
                      </button>
                    ) : null}
                  </div>

                  {kind === 'image' ? (
                    <div className="moodboard-card">
                      <div className="moodboard-image-box">
                        <MediaThumb
                          hash={item.image}
                          alt={item.caption || `Reference ${index + 1}`}
                          className="moodboard-thumb"
                        />
                      </div>
                      {item.palette && item.palette.length > 0 ? (
                        <ul
                          className="palette-strip"
                          aria-label={`Palette for ${item.caption || `image ${index + 1}`}`}
                        >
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
                          <span className="sr-only">{copy.moodItemCaption}</span>
                          <InlineInput
                            className="ui-inline-title"
                            ariaLabel={`${copy.moodItemCaption} ${index + 1}`}
                            placeholder={copy.moodItemCaption}
                            value={item.caption}
                            onCommit={(next) =>
                              patchItem(item.id, (current) => ({ ...current, caption: next }))
                            }
                          />
                        </label>
                        <label>
                          <span className="sr-only">{copy.moodItemNotes}</span>
                          <InlineInput
                            ariaLabel={`${copy.moodItemNotes} ${index + 1}`}
                            placeholder={copy.moodItemNotes}
                            value={item.notes}
                            onCommit={(next) =>
                              patchItem(item.id, (current) => ({ ...current, notes: next }))
                            }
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
                          onClick={() => {
                            updateItems(active.items.filter((entry) => entry.id !== item.id))
                            if (selectedId === item.id) setSelectedId(null)
                          }}
                        >
                          {copy.deleteMoodItem}
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {kind === 'note' ? (
                    <div className="moodboard-note-body">
                      <InlineInput
                        ariaLabel={`${copy.moodBoardNoteTitle} ${index + 1}`}
                        placeholder={copy.moodBoardNoteTitle}
                        value={item.caption}
                        onCommit={(next) =>
                          patchItem(item.id, (current) => ({ ...current, caption: next }))
                        }
                      />
                      <InlineTextarea
                        ariaLabel={`${copy.moodBoardNoteBody} ${index + 1}`}
                        placeholder={copy.moodBoardNoteBody}
                        rows={3}
                        value={item.notes}
                        onCommit={(next) =>
                          patchItem(item.id, (current) => ({ ...current, notes: next }))
                        }
                      />
                    </div>
                  ) : null}

                  {kind === 'heading' ? (
                    <div className="moodboard-heading-body">
                      <InlineInput
                        className="moodboard-heading-input"
                        ariaLabel={`${copy.moodBoardHeadingText} ${index + 1}`}
                        placeholder={copy.moodBoardHeadingText}
                        value={item.caption}
                        onCommit={(next) =>
                          patchItem(item.id, (current) => ({ ...current, caption: next }))
                        }
                      />
                    </div>
                  ) : null}

                  {kind === 'swatch' ? (
                    <div className="moodboard-swatch-body">
                      <div
                        className="moodboard-swatch-preview"
                        style={{ backgroundColor: swatchCssColor(item.swatch ?? DEFAULT_SWATCH) }}
                      >
                        <input
                          type="color"
                          className="moodboard-swatch-picker"
                          aria-label={`${copy.moodBoardSwatchColor} ${index + 1}`}
                          value={rgbToHexString(
                            (item.swatch ?? DEFAULT_SWATCH).r,
                            (item.swatch ?? DEFAULT_SWATCH).g,
                            (item.swatch ?? DEFAULT_SWATCH).b,
                          )}
                          onChange={(event) => {
                            const parsed = hexStringToRgb(event.target.value)
                            if (!parsed) return
                            patchItem(item.id, (current) => ({ ...current, swatch: parsed }))
                          }}
                        />
                      </div>
                      <span className="moodboard-swatch-rgb">
                        {formatSwatchLabel(item.swatch ?? DEFAULT_SWATCH)}
                      </span>
                      <InlineInput
                        ariaLabel={`${copy.moodItemCaption} ${index + 1}`}
                        placeholder={copy.moodItemCaption}
                        value={item.caption}
                        onCommit={(next) =>
                          patchItem(item.id, (current) => ({ ...current, caption: next }))
                        }
                      />
                    </div>
                  ) : null}

                  {kind === 'frame' ? (
                    <div className="moodboard-frame-head">
                      <InlineInput
                        ariaLabel={`${copy.moodBoardFrameLabel} ${index + 1}`}
                        placeholder={copy.moodBoardFrameLabel}
                        value={item.caption}
                        onCommit={(next) =>
                          patchItem(item.id, (current) => ({ ...current, caption: next }))
                        }
                      />
                    </div>
                  ) : null}

                  <div
                    className="moodboard-resize-handle"
                    aria-hidden="true"
                    title={copy.moodBoardResizeHandle}
                    onPointerDown={(event) => startItemResize(item, index, event)}
                  />
                </li>
              )
            })}
          </ol>
        </div>
      ) : null}

      {/* Bottom Floating HUD: Extracted Board Palette + Zoom Controls */}
      <div className="moodboard-bottom-hud">
        {active && boardPalette.length > 0 && paletteOpen ? (
          <div className="palette-panel">
            <h2>{copy.boardPaletteHeading}</h2>
            <ul className="palette-strip" aria-label={copy.boardPaletteHeading}>
              {boardPalette.map((swatch, index) => (
                <li key={`${swatch.r}-${swatch.g}-${swatch.b}-${index}`} className="palette-chip">
                  <button
                    type="button"
                    className="palette-chip-btn"
                    title={copy.moodBoardPinSwatch}
                    onClick={() =>
                      addCanvasItem('swatch', { swatch, caption: formatSwatchLabel(swatch) })
                    }
                  >
                    <span
                      className="palette-swatch"
                      style={{ backgroundColor: swatchCssColor(swatch) }}
                      aria-hidden="true"
                    />
                    <span className="palette-label">{formatSwatchLabel(swatch)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="moodboard-zoom-bar" role="group" aria-label={copy.moodBoardZoomReset}>
          <button
            type="button"
            aria-label={copy.moodBoardZoomOut}
            onClick={() => zoomStep(-0.15)}
          >
            −
          </button>
          <button
            type="button"
            aria-label={`${Math.round(viewport.zoom * 100)}% — ${copy.moodBoardZoomReset}`}
            title={copy.moodBoardZoomReset}
            onClick={() =>
              setViewportForActive((current) => ({ ...current, zoom: clampZoom(1) }))
            }
          >
            {`${Math.round(viewport.zoom * 100)}%`}
          </button>
          <button
            type="button"
            aria-label={copy.moodBoardZoomIn}
            onClick={() => zoomStep(0.15)}
          >
            +
          </button>
          <button type="button" disabled={!active} onClick={fitToBoard}>
            {copy.moodBoardToolFit}
          </button>
        </div>
      </div>
    </section>
  )
}

function BoardsIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <rect x="3" y="4" width="7" height="7" rx="1.5" />
      <rect x="14" y="4" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="6" rx="1.5" />
      <rect x="14" y="14" width="7" height="6" rx="1.5" />
    </svg>
  )
}

function SelectIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path d="M5 4l13 7-6 2-2 6-5-15z" strokeLinejoin="round" />
    </svg>
  )
}

function HandIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path
        d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11m0-5.5a1.5 1.5 0 0 1 3 0V11m0-4a1.5 1.5 0 0 1 3 0V12m0-2.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-2a6 6 0 0 1-5.2-3L4.7 13a1.5 1.5 0 0 1 2.4-1.8L8 12z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ImageIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M21 16l-5-5-6 6-3-3-4 4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function NoteIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path d="M5 4h14v11l-5 5H5V4z" strokeLinejoin="round" />
      <path d="M14 15v5M14 15h5" strokeLinecap="round" />
    </svg>
  )
}

function HeadingIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M5 6h14M12 6v13M9 19h6" strokeLinecap="round" />
    </svg>
  )
}

function SwatchIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path
        d="M12 3.5c-4.7 0-8.5 3.6-8.5 8a8.2 8.2 0 0 0 8.5 8.5c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.3-.5-.8-.5-1.2 0-1.1.9-2 2-2h2.3a3.7 3.7 0 0 0 3.7-3.7c0-3.7-4-6.3-9-6.3z"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="10" r="1" fill="currentColor" />
      <circle cx="12" cy="7.5" r="1" fill="currentColor" />
      <circle cx="16" cy="9.5" r="1" fill="currentColor" />
    </svg>
  )
}

function FrameIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path d="M7 3v18M17 3v18M3 7h18M3 17h18" strokeLinecap="round" />
    </svg>
  )
}

function GridIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <rect x="4" y="4" width="6" height="6" rx="1" />
      <rect x="14" y="4" width="6" height="6" rx="1" />
      <rect x="4" y="14" width="6" height="6" rx="1" />
      <rect x="14" y="14" width="6" height="6" rx="1" />
    </svg>
  )
}

function FitIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function PaletteIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <rect x="3" y="6" width="4.5" height="12" rx="1" />
      <rect x="9.75" y="6" width="4.5" height="12" rx="1" />
      <rect x="16.5" y="6" width="4.5" height="12" rx="1" />
    </svg>
  )
}

function PdfIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5z" strokeLinejoin="round" />
      <path d="M14 3v5h5M9 13h6M9 17h4" strokeLinecap="round" />
    </svg>
  )
}
