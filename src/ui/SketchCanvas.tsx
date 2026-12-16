import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { StoryboardFrame } from '../model'
import { getMedia } from '../store/db'
import { copy, fill } from './copy'
import { SegmentedControl } from './controls'

const CANVAS_WIDTH = 960
const CANVAS_HEIGHT = 540

type SketchTool = 'pen' | 'line' | 'arrow' | 'eraser'
type SketchLayerId = 'bg' | 'char' | 'notes'

const LAYER_ORDER: readonly SketchLayerId[] = ['bg', 'char', 'notes']

interface Point {
  x: number
  y: number
  pressure: number
}

interface SketchStroke {
  layer: SketchLayerId
  tool: SketchTool
  color: string
  width: number
  pressureSensitive: boolean
  points: Point[]
}

interface SketchHistory {
  past: SketchStroke[][]
  present: SketchStroke[]
  future: SketchStroke[][]
}

const EMPTY_HISTORY: SketchHistory = { past: [], present: [], future: [] }

const INK_SWATCHES = [
  { label: 'Black', color: 'rgb(20, 20, 20)' },
  { label: 'Red', color: 'rgb(200, 38, 30)' },
  { label: 'Blue', color: 'rgb(28, 98, 210)' },
  { label: 'Amber', color: 'rgb(217, 128, 12)' },
  { label: 'Green', color: 'rgb(30, 128, 68)' },
  { label: 'White', color: 'rgb(255, 255, 255)' },
] as const

const STROKE_WIDTHS = [2, 4, 8, 14] as const

export function SketchCanvas({
  frame,
  previousImageHash,
  nextImageHash,
  hasPrevFrame = false,
  hasNextFrame = false,
  onStepFrame,
  onSave,
  onClose,
}: {
  frame: StoryboardFrame
  previousImageHash: string | undefined
  nextImageHash?: string | undefined
  hasPrevFrame?: boolean
  hasNextFrame?: boolean
  onStepFrame?: (delta: -1 | 1) => void
  onSave: (file: File) => Promise<void> | void
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const layerCanvasRef = useRef<Record<SketchLayerId, HTMLCanvasElement | null>>({
    bg: null,
    char: null,
    notes: null,
  })
  const tintCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const [tool, setTool] = useState<SketchTool>('pen')
  const [color, setColor] = useState<string>(INK_SWATCHES[0].color)
  const [strokeWidth, setStrokeWidth] = useState<number>(4)
  const [activeLayer, setActiveLayer] = useState<SketchLayerId>('char')
  const [layerVisible, setLayerVisible] = useState<Record<SketchLayerId, boolean>>({
    bg: true,
    char: true,
    notes: true,
  })
  const [pressureEnabled, setPressureEnabled] = useState<boolean>(true)
  const [history, setHistory] = useState<SketchHistory>(EMPTY_HISTORY)
  const [draftStroke, setDraftStroke] = useState<SketchStroke | null>(null)
  const [drawOverBg, setDrawOverBg] = useState<boolean>(Boolean(frame.image))
  const [onionPrev, setOnionPrev] = useState<boolean>(false)
  const [onionNext, setOnionNext] = useState<boolean>(false)
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null)
  const [prevImage, setPrevImage] = useState<HTMLImageElement | null>(null)
  const [nextImage, setNextImage] = useState<HTMLImageElement | null>(null)
  const [saving, setSaving] = useState(false)

  const drawingRef = useRef<SketchStroke | null>(null)
  const strokes = history.present

  const undoStroke = useCallback(() => {
    setHistory((current) => {
      if (current.past.length === 0) return current
      const previous = current.past[current.past.length - 1]!
      return {
        past: current.past.slice(0, -1),
        present: previous,
        future: [current.present, ...current.future],
      }
    })
  }, [])

  const redoStroke = useCallback(() => {
    setHistory((current) => {
      if (current.future.length === 0) return current
      const [next, ...rest] = current.future
      return {
        past: [...current.past, current.present],
        present: next!,
        future: rest,
      }
    })
  }, [])

  const clearStrokes = useCallback(() => {
    setHistory((current) => {
      if (current.present.length === 0) return current
      const remaining = current.present.filter((stroke) => stroke.layer !== activeLayer)
      if (remaining.length === current.present.length) {
        return {
          past: [...current.past, current.present],
          present: [],
          future: [],
        }
      }
      return {
        past: [...current.past, current.present],
        present: remaining,
        future: [],
      }
    })
  }, [activeLayer])

  const renderLayerCanvas = useCallback(
    (layer: SketchLayerId, committed: readonly SketchStroke[], active: SketchStroke | null) => {
      if (!layerCanvasRef.current[layer]) {
        const off = document.createElement('canvas')
        off.width = CANVAS_WIDTH
        off.height = CANVAS_HEIGHT
        layerCanvasRef.current[layer] = off
      }
      const off = layerCanvasRef.current[layer]!
      const offCtx = off.getContext('2d')
      if (!offCtx) return off
      offCtx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
      for (const stroke of committed) {
        if (stroke.layer === layer) drawStroke(offCtx, stroke)
      }
      if (active && active.layer === layer) drawStroke(offCtx, active)
      return off
    },
    [],
  )

  const buildOutputFile = useCallback(async (): Promise<File | null> => {
    const out = document.createElement('canvas')
    out.width = CANVAS_WIDTH
    out.height = CANVAS_HEIGHT
    const outCtx = out.getContext('2d')
    if (!outCtx) return null
    outCtx.fillStyle = 'rgb(255, 255, 255)'
    outCtx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
    if (drawOverBg && bgImage) {
      drawFittedImage(outCtx, bgImage, CANVAS_WIDTH, CANVAS_HEIGHT)
    }
    for (const layer of LAYER_ORDER) {
      if (!layerVisible[layer]) continue
      const layerCanvas = renderLayerCanvas(layer, strokes, null)
      outCtx.drawImage(layerCanvas, 0, 0)
    }
    const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'))
    if (!blob) return null
    const safeNum = (frame.number || 'frame').replace(/[^a-z0-9_-]+/gi, '-')
    return new File([blob], `sketch-${safeNum}.png`, { type: 'image/png' })
  }, [bgImage, drawOverBg, frame.number, layerVisible, renderLayerCanvas, strokes])

  const stepToFrame = useCallback(
    async (delta: -1 | 1) => {
      if (!onStepFrame || saving) return
      if (delta === -1 && !hasPrevFrame) return
      if (delta === 1 && !hasNextFrame) return
      if (strokes.length > 0) {
        setSaving(true)
        try {
          const file = await buildOutputFile()
          if (file) await onSave(file)
        } finally {
          setSaving(false)
        }
      }
      onStepFrame(delta)
    },
    [buildOutputFile, hasNextFrame, hasPrevFrame, onSave, onStepFrame, saving, strokes.length],
  )

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    const onCancel = (event: Event) => {
      event.preventDefault()
      onClose()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && event.key === 'ArrowLeft') {
        event.preventDefault()
        void stepToFrame(-1)
        return
      }
      if (event.altKey && event.key === 'ArrowRight') {
        event.preventDefault()
        void stepToFrame(1)
        return
      }
      if (!(event.ctrlKey || event.metaKey)) return
      const key = event.key.toLowerCase()
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault()
        event.stopPropagation()
        undoStroke()
        return
      }
      if (key === 'y' || (key === 'z' && event.shiftKey)) {
        event.preventDefault()
        event.stopPropagation()
        redoStroke()
      }
    }
    dialog.addEventListener('cancel', onCancel)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      dialog.removeEventListener('cancel', onCancel)
      window.removeEventListener('keydown', onKeyDown, true)
      if (dialog.open) dialog.close()
    }
  }, [onClose, redoStroke, stepToFrame, undoStroke])

  useEffect(() => {
    return loadStoredImage(frame.image, setBgImage)
  }, [frame.image])

  useEffect(() => {
    return loadStoredImage(previousImageHash, setPrevImage)
  }, [previousImageHash])

  useEffect(() => {
    return loadStoredImage(nextImageHash, setNextImage)
  }, [nextImageHash])

  const redraw = useCallback(
    (
      committed: readonly SketchStroke[],
      active: SketchStroke | null,
      showPrev: boolean,
      showNext: boolean,
    ) => {
      const display = canvasRef.current
      if (!display) return
      const ctx = display.getContext('2d')
      if (!ctx) return

      ctx.save()
      ctx.fillStyle = 'rgb(255, 255, 255)'
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)

      if (drawOverBg && bgImage) {
        drawFittedImage(ctx, bgImage, CANVAS_WIDTH, CANVAS_HEIGHT)
      }

      if (showPrev && prevImage) {
        drawTintedOnion(ctx, prevImage, 'rgb(210, 56, 48)', tintCanvasRef)
      }
      if (showNext && nextImage) {
        drawTintedOnion(ctx, nextImage, 'rgb(34, 145, 92)', tintCanvasRef)
      }

      for (const layer of LAYER_ORDER) {
        if (!layerVisible[layer]) continue
        const layerCanvas = renderLayerCanvas(layer, committed, active)
        ctx.drawImage(layerCanvas, 0, 0)
      }
      ctx.restore()
    },
    [bgImage, drawOverBg, layerVisible, nextImage, prevImage, renderLayerCanvas],
  )

  useEffect(() => {
    redraw(strokes, draftStroke, onionPrev, onionNext)
  }, [draftStroke, onionNext, onionPrev, redraw, strokes])

  function pointFromEvent(event: ReactPointerEvent<HTMLCanvasElement>): Point {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0, pressure: 0.5 }
    const rect = canvas.getBoundingClientRect()
    const scaleX = rect.width > 0 ? CANVAS_WIDTH / rect.width : 1
    const scaleY = rect.height > 0 ? CANVAS_HEIGHT / rect.height : 1
    const rawPressure =
      event.pointerType === 'pen' && Number.isFinite(event.pressure) && event.pressure > 0
        ? event.pressure
        : 0.5
    return {
      x: Math.max(0, Math.min(CANVAS_WIDTH, (event.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(CANVAS_HEIGHT, (event.clientY - rect.top) * scaleY)),
      pressure: Math.max(0.15, Math.min(1, rawPressure)),
    }
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!layerVisible[activeLayer]) {
      setLayerVisible((current) => ({ ...current, [activeLayer]: true }))
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    const start = pointFromEvent(event)
    const next: SketchStroke = {
      layer: activeLayer,
      tool,
      color,
      width: tool === 'eraser' ? strokeWidth * 2.5 : strokeWidth,
      pressureSensitive: pressureEnabled && event.pointerType === 'pen',
      points: [start],
    }
    drawingRef.current = next
    setDraftStroke(next)
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const active = drawingRef.current
    if (!active) return
    const pt = pointFromEvent(event)
    const updated: SketchStroke =
      active.tool === 'line' || active.tool === 'arrow'
        ? { ...active, points: [active.points[0]!, pt] }
        : { ...active, points: [...active.points, pt] }
    drawingRef.current = updated
    setDraftStroke(updated)
  }

  function finishStroke() {
    const active = drawingRef.current
    if (!active) return
    drawingRef.current = null
    setDraftStroke(null)
    setHistory((current) => ({
      past: [...current.past, current.present],
      present: [...current.present, active],
      future: [],
    }))
  }

  async function saveSketch() {
    if (saving) return
    setSaving(true)
    try {
      const file = await buildOutputFile()
      if (!file) return
      await onSave(file)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  const tools: Array<{ id: SketchTool; label: string }> = [
    { id: 'pen', label: copy.sketchToolPen },
    { id: 'line', label: copy.sketchToolLine },
    { id: 'arrow', label: copy.sketchToolArrow },
    { id: 'eraser', label: copy.sketchToolEraser },
  ]

  const layers: Array<{ id: SketchLayerId; label: string }> = [
    { id: 'bg', label: copy.sketchLayerBg },
    { id: 'char', label: copy.sketchLayerChar },
    { id: 'notes', label: copy.sketchLayerNotes },
  ]

  return (
    <dialog ref={dialogRef} className="sketch-dialog" aria-labelledby="sketch-dialog-heading">
      <div className="sketch-header">
        <h2 id="sketch-dialog-heading">{fill(copy.sketchDialogTitle, { number: frame.number || '1' })}</h2>
        <div className="sketch-header-actions">
          {onStepFrame ? (
            <div className="strip-toggle-group">
              <button
                type="button"
                disabled={!hasPrevFrame || saving}
                onClick={() => void stepToFrame(-1)}
              >
                {copy.sketchStepPrev}
              </button>
              <button
                type="button"
                disabled={!hasNextFrame || saving}
                onClick={() => void stepToFrame(1)}
              >
                {copy.sketchStepNext}
              </button>
            </div>
          ) : null}
          <button type="button" onClick={onClose}>
            {copy.close}
          </button>
        </div>
      </div>

      <div className="sketch-toolbar" role="toolbar" aria-label={copy.sketchFrame}>
        <div className="strip-toggle-group">
          {tools.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={tool === item.id}
              onClick={() => setTool(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="sketch-layers" role="group" aria-label="Drawing layers">
          {layers.map((item) => (
            <div key={item.id} className="sketch-layer-pill">
              <button
                type="button"
                className={activeLayer === item.id ? 'active' : undefined}
                aria-pressed={activeLayer === item.id}
                onClick={() => setActiveLayer(item.id)}
              >
                {item.label}
              </button>
              <label
                className="ui-switch"
                data-checked={layerVisible[item.id] ? 'true' : 'false'}
                title={`${copy.sketchLayerToggle}: ${item.label}`}
              >
                <input
                  type="checkbox"
                  checked={layerVisible[item.id]}
                  aria-label={`${copy.sketchLayerToggle}: ${item.label}`}
                  style={{ inset: 0, width: '100%', height: '100%', cursor: 'pointer' }}
                  onChange={(e) =>
                    setLayerVisible((current) => ({ ...current, [item.id]: e.target.checked }))
                  }
                />
                <span className="ui-switch-track" aria-hidden="true" style={{ pointerEvents: 'none' }}>
                  <span className="ui-switch-thumb" />
                </span>
              </label>
            </div>
          ))}
        </div>

        <div className="sketch-swatches" role="group" aria-label={copy.sketchColor}>
          {INK_SWATCHES.map((swatch) => (
            <button
              key={swatch.label}
              type="button"
              className="sketch-swatch-btn"
              aria-label={`${copy.sketchColor}: ${swatch.label}`}
              aria-pressed={color === swatch.color}
              onClick={() => setColor(swatch.color)}
            >
              <span className="sketch-swatch-dot" style={{ backgroundColor: swatch.color }} aria-hidden="true" />
            </button>
          ))}
        </div>

        <div className="sketch-width-field">
          <span className="ui-inline-label-muted">{copy.sketchWidth}</span>
          <SegmentedControl<string>
            size="sm"
            ariaLabel={copy.sketchWidth}
            value={String(strokeWidth)}
            options={STROKE_WIDTHS.map((width) => ({
              value: String(width),
              label: `${width} pt`,
            }))}
            onChange={(next) => setStrokeWidth(Number(next))}
          />
        </div>

        <button type="button" disabled={history.past.length === 0} onClick={undoStroke}>
          {copy.sketchUndo}
        </button>
        <button type="button" disabled={history.future.length === 0} onClick={redoStroke}>
          {copy.sketchRedo}
        </button>
        <button type="button" disabled={strokes.length === 0} onClick={clearStrokes}>
          {copy.sketchClear}
        </button>
      </div>

      <div className="sketch-options">
        <SketchSwitch
          checked={onionPrev}
          disabled={!previousImageHash}
          label={copy.sketchOnionSkin}
          onChange={setOnionPrev}
        />
        <SketchSwitch
          checked={onionNext}
          disabled={!nextImageHash}
          label={copy.sketchOnionNext}
          onChange={setOnionNext}
        />
        <SketchSwitch
          checked={pressureEnabled}
          label={copy.sketchPressure}
          onChange={setPressureEnabled}
        />
        <SketchSwitch
          checked={drawOverBg}
          disabled={!frame.image}
          label={copy.sketchDrawOver}
          onChange={setDrawOverBg}
        />
      </div>

      <div className="sketch-canvas-wrap">
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          className="sketch-canvas"
          aria-label={fill(copy.sketchDialogTitle, { number: frame.number || '1' })}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
        />
      </div>

      <div className="dialog-actions">
        <button type="button" className="primary" disabled={saving} onClick={() => void saveSketch()}>
          {copy.sketchSave}
        </button>
        <button type="button" onClick={onClose}>
          {copy.close}
        </button>
      </div>
    </dialog>
  )
}

function SketchSwitch({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean
  disabled?: boolean
  label: string
  onChange: (next: boolean) => void
}) {
  return (
    <label className="ui-switch" data-checked={checked ? 'true' : 'false'}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        style={{ inset: 0, width: '100%', height: '100%', cursor: disabled ? 'default' : 'pointer' }}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="ui-switch-track" aria-hidden="true" style={{ pointerEvents: 'none' }}>
        <span className="ui-switch-thumb" />
      </span>
      <span className="ui-switch-label" style={{ pointerEvents: 'none' }}>
        {label}
      </span>
    </label>
  )
}

function loadStoredImage(hash: string | undefined, setImg: (img: HTMLImageElement | null) => void): () => void {
  if (!hash) {
    setImg(null)
    return () => {}
  }
  let cancel = false
  let objectUrl: string | null = null
  void getMedia(hash)
    .then((item) => {
      if (!item || cancel) return
      objectUrl = URL.createObjectURL(new Blob([item.data], { type: item.mime }))
      const img = new Image()
      img.onload = () => {
        if (!cancel) setImg(img)
      }
      img.src = objectUrl
    })
    .catch(() => undefined)
  return () => {
    cancel = true
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    setImg(null)
  }
}

function drawFittedImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number,
) {
  if (img.naturalWidth <= 0 || img.naturalHeight <= 0) return
  const scale = Math.min(width / img.naturalWidth, height / img.naturalHeight)
  const drawW = img.naturalWidth * scale
  const drawH = img.naturalHeight * scale
  ctx.drawImage(img, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH)
}

function drawTintedOnion(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  tintColor: string,
  scratchRef: React.MutableRefObject<HTMLCanvasElement | null>,
) {
  if (!scratchRef.current) {
    const off = document.createElement('canvas')
    off.width = CANVAS_WIDTH
    off.height = CANVAS_HEIGHT
    scratchRef.current = off
  }
  const off = scratchRef.current
  const offCtx = off.getContext('2d')
  if (!offCtx) return
  offCtx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
  drawFittedImage(offCtx, img, CANVAS_WIDTH, CANVAS_HEIGHT)
  offCtx.save()
  offCtx.globalCompositeOperation = 'multiply'
  offCtx.fillStyle = tintColor
  offCtx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
  offCtx.restore()

  ctx.save()
  ctx.globalAlpha = 0.22
  ctx.drawImage(off, 0, 0)
  ctx.restore()
}

function drawStroke(ctx: CanvasRenderingContext2D, stroke: SketchStroke) {
  if (stroke.points.length === 0) return
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = stroke.width

  if (stroke.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out'
    ctx.strokeStyle = 'rgb(0, 0, 0)'
    ctx.fillStyle = 'rgb(0, 0, 0)'
  } else {
    ctx.globalCompositeOperation = 'source-over'
    ctx.strokeStyle = stroke.color
    ctx.fillStyle = stroke.color
  }

  const first = stroke.points[0]!
  if (stroke.points.length === 1) {
    const r = (stroke.pressureSensitive ? stroke.width * (0.4 + first.pressure * 1.2) : stroke.width) / 2
    ctx.beginPath()
    ctx.arc(first.x, first.y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    return
  }

  if (stroke.tool === 'line' || stroke.tool === 'arrow') {
    const end = stroke.points[stroke.points.length - 1]!
    ctx.beginPath()
    ctx.moveTo(first.x, first.y)
    ctx.lineTo(end.x, end.y)
    ctx.stroke()

    if (stroke.tool === 'arrow') {
      const angle = Math.atan2(end.y - first.y, end.x - first.x)
      const headLen = Math.max(12, stroke.width * 3.5)
      ctx.beginPath()
      ctx.moveTo(end.x, end.y)
      ctx.lineTo(end.x - headLen * Math.cos(angle - Math.PI / 6), end.y - headLen * Math.sin(angle - Math.PI / 6))
      ctx.moveTo(end.x, end.y)
      ctx.lineTo(end.x - headLen * Math.cos(angle + Math.PI / 6), end.y - headLen * Math.sin(angle + Math.PI / 6))
      ctx.stroke()
    }
    ctx.restore()
    return
  }

  if (stroke.pressureSensitive) {
    for (let i = 1; i < stroke.points.length; i += 1) {
      const prev = stroke.points[i - 1]!
      const pt = stroke.points[i]!
      const avgP = (prev.pressure + pt.pressure) / 2
      ctx.lineWidth = Math.max(1, stroke.width * (0.4 + avgP * 1.2))
      ctx.beginPath()
      ctx.moveTo(prev.x, prev.y)
      ctx.lineTo(pt.x, pt.y)
      ctx.stroke()
    }
    ctx.restore()
    return
  }

  ctx.beginPath()
  ctx.moveTo(first.x, first.y)
  for (let i = 1; i < stroke.points.length; i += 1) {
    const pt = stroke.points[i]!
    ctx.lineTo(pt.x, pt.y)
  }
  ctx.stroke()
  ctx.restore()
}
