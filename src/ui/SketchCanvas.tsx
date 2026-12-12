import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { StoryboardFrame } from '../model'
import { getMedia } from '../store/db'
import { copy, fill } from './copy'

const CANVAS_WIDTH = 960
const CANVAS_HEIGHT = 540

type SketchTool = 'pen' | 'line' | 'arrow' | 'eraser'

interface Point {
  x: number
  y: number
}

interface SketchStroke {
  tool: SketchTool
  color: string
  width: number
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
  onSave,
  onClose,
}: {
  frame: StoryboardFrame
  previousImageHash: string | undefined
  onSave: (file: File) => Promise<void> | void
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const [tool, setTool] = useState<SketchTool>('pen')
  const [color, setColor] = useState<string>(INK_SWATCHES[0].color)
  const [strokeWidth, setStrokeWidth] = useState<number>(4)
  const [history, setHistory] = useState<SketchHistory>(EMPTY_HISTORY)
  const [draftStroke, setDraftStroke] = useState<SketchStroke | null>(null)
  const [drawOverBg, setDrawOverBg] = useState<boolean>(Boolean(frame.image))
  const [onionSkin, setOnionSkin] = useState<boolean>(false)
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null)
  const [prevImage, setPrevImage] = useState<HTMLImageElement | null>(null)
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
      return {
        past: [...current.past, current.present],
        present: [],
        future: [],
      }
    })
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    const onCancel = (event: Event) => {
      event.preventDefault()
      onClose()
    }
    const onKeyDown = (event: KeyboardEvent) => {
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
  }, [onClose, redoStroke, undoStroke])

  useEffect(() => {
    if (!frame.image) return
    let cancel = false
    let objectUrl: string | null = null
    void getMedia(frame.image)
      .then((item) => {
        if (!item || cancel) return
        objectUrl = URL.createObjectURL(new Blob([item.data], { type: item.mime }))
        const img = new Image()
        img.onload = () => {
          if (!cancel) setBgImage(img)
        }
        img.src = objectUrl
      })
      .catch(() => undefined)
    return () => {
      cancel = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      setBgImage(null)
    }
  }, [frame.image])

  useEffect(() => {
    if (!previousImageHash) return
    let cancel = false
    let objectUrl: string | null = null
    void getMedia(previousImageHash)
      .then((item) => {
        if (!item || cancel) return
        objectUrl = URL.createObjectURL(new Blob([item.data], { type: item.mime }))
        const img = new Image()
        img.onload = () => {
          if (!cancel) setPrevImage(img)
        }
        img.src = objectUrl
      })
      .catch(() => undefined)
    return () => {
      cancel = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      setPrevImage(null)
    }
  }, [previousImageHash])

  const redraw = useCallback(
    (committed: readonly SketchStroke[], active: SketchStroke | null, includeOnion: boolean) => {
      const display = canvasRef.current
      if (!display) return
      const ctx = display.getContext('2d')
      if (!ctx) return

      if (!inkCanvasRef.current) {
        const off = document.createElement('canvas')
        off.width = CANVAS_WIDTH
        off.height = CANVAS_HEIGHT
        inkCanvasRef.current = off
      }
      const inkCanvas = inkCanvasRef.current
      const inkCtx = inkCanvas.getContext('2d')
      if (!inkCtx) return

      inkCtx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
      for (const stroke of committed) drawStroke(inkCtx, stroke)
      if (active) drawStroke(inkCtx, active)

      ctx.save()
      ctx.fillStyle = 'rgb(255, 255, 255)'
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)

      if (drawOverBg && bgImage) {
        drawFittedImage(ctx, bgImage, CANVAS_WIDTH, CANVAS_HEIGHT)
      }

      if (includeOnion && prevImage) {
        ctx.save()
        ctx.globalAlpha = 0.25
        drawFittedImage(ctx, prevImage, CANVAS_WIDTH, CANVAS_HEIGHT)
        ctx.restore()
      }

      ctx.drawImage(inkCanvas, 0, 0)
      ctx.restore()
    },
    [bgImage, drawOverBg, prevImage],
  )

  useEffect(() => {
    redraw(strokes, draftStroke, onionSkin)
  }, [draftStroke, onionSkin, redraw, strokes])

  function pointFromEvent(event: ReactPointerEvent<HTMLCanvasElement>): Point {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    const scaleX = rect.width > 0 ? CANVAS_WIDTH / rect.width : 1
    const scaleY = rect.height > 0 ? CANVAS_HEIGHT / rect.height : 1
    return {
      x: Math.max(0, Math.min(CANVAS_WIDTH, (event.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(CANVAS_HEIGHT, (event.clientY - rect.top) * scaleY)),
    }
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    const start = pointFromEvent(event)
    const next: SketchStroke = {
      tool,
      color,
      width: tool === 'eraser' ? strokeWidth * 2.5 : strokeWidth,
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
      const out = document.createElement('canvas')
      out.width = CANVAS_WIDTH
      out.height = CANVAS_HEIGHT
      const outCtx = out.getContext('2d')
      if (!outCtx) return
      outCtx.fillStyle = 'rgb(255, 255, 255)'
      outCtx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
      if (drawOverBg && bgImage) {
        drawFittedImage(outCtx, bgImage, CANVAS_WIDTH, CANVAS_HEIGHT)
      }
      if (inkCanvasRef.current) {
        outCtx.drawImage(inkCanvasRef.current, 0, 0)
      }
      const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'))
      if (!blob) return
      const safeNum = (frame.number || 'frame').replace(/[^a-z0-9_-]+/gi, '-')
      const file = new File([blob], `sketch-${safeNum}.png`, { type: 'image/png' })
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

  return (
    <dialog ref={dialogRef} className="sketch-dialog" aria-labelledby="sketch-dialog-heading">
      <div className="sketch-header">
        <h2 id="sketch-dialog-heading">{fill(copy.sketchDialogTitle, { number: frame.number || '1' })}</h2>
        <button type="button" onClick={onClose}>
          {copy.close}
        </button>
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

        <label className="sketch-width-field">
          {copy.sketchWidth}
          <select value={String(strokeWidth)} onChange={(event) => setStrokeWidth(Number(event.target.value))}>
            {STROKE_WIDTHS.map((width) => (
              <option key={width} value={String(width)}>
                {`${width} pt`}
              </option>
            ))}
          </select>
        </label>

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
        <label className="choice">
          <input
            type="checkbox"
            checked={onionSkin}
            disabled={!previousImageHash}
            onChange={(event) => setOnionSkin(event.target.checked)}
          />
          {copy.sketchOnionSkin}
        </label>
        <label className="choice">
          <input
            type="checkbox"
            checked={drawOverBg}
            disabled={!frame.image}
            onChange={(event) => setDrawOverBg(event.target.checked)}
          />
          {copy.sketchDrawOver}
        </label>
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
    ctx.beginPath()
    ctx.arc(first.x, first.y, stroke.width / 2, 0, Math.PI * 2)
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

  ctx.beginPath()
  ctx.moveTo(first.x, first.y)
  for (let i = 1; i < stroke.points.length; i += 1) {
    const pt = stroke.points[i]!
    ctx.lineTo(pt.x, pt.y)
  }
  ctx.stroke()
  ctx.restore()
}
