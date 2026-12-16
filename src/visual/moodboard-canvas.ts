import type { MoodBoardItem, MoodBoardItemKind } from '../model'

export interface WhiteboardViewport {
  panX: number
  panY: number
  zoom: number
}

export interface WhiteboardRect {
  x: number
  y: number
  width: number
  height: number
}

export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 2.5
export const DEFAULT_ZOOM = 1
export const GRID_STEP = 28

export const DEFAULT_VIEWPORT: WhiteboardViewport = {
  panX: 368,
  panY: 84,
  zoom: DEFAULT_ZOOM,
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return DEFAULT_ZOOM
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom * 100) / 100))
}

export function screenToWorld(
  screenX: number,
  screenY: number,
  viewport: WhiteboardViewport,
): { x: number; y: number } {
  return {
    x: (screenX - viewport.panX) / viewport.zoom,
    y: (screenY - viewport.panY) / viewport.zoom,
  }
}

export function worldToScreen(
  worldX: number,
  worldY: number,
  viewport: WhiteboardViewport,
): { x: number; y: number } {
  return {
    x: worldX * viewport.zoom + viewport.panX,
    y: worldY * viewport.zoom + viewport.panY,
  }
}

export function zoomAroundPoint(
  viewport: WhiteboardViewport,
  nextZoom: number,
  anchorScreenX: number,
  anchorScreenY: number,
): WhiteboardViewport {
  const clamped = clampZoom(nextZoom)
  const world = screenToWorld(anchorScreenX, anchorScreenY, viewport)
  return {
    panX: Math.round((anchorScreenX - world.x * clamped) * 10) / 10,
    panY: Math.round((anchorScreenY - world.y * clamped) * 10) / 10,
    zoom: clamped,
  }
}

export function defaultDimensionsForKind(kind: MoodBoardItemKind): { width: number; height: number } {
  switch (kind) {
    case 'image':
      return { width: 290, height: 340 }
    case 'note':
      return { width: 240, height: 190 }
    case 'heading':
      return { width: 320, height: 84 }
    case 'swatch':
      return { width: 196, height: 184 }
    case 'frame':
      return { width: 480, height: 360 }
  }
}

export function minDimensionsForKind(kind: MoodBoardItemKind): { width: number; height: number } {
  switch (kind) {
    case 'image':
      return { width: 220, height: 220 }
    case 'note':
      return { width: 180, height: 130 }
    case 'heading':
      return { width: 180, height: 64 }
    case 'swatch':
      return { width: 150, height: 148 }
    case 'frame':
      return { width: 240, height: 180 }
  }
}

export function defaultItemPosition(index: number): { x: number; y: number } {
  const cols = 3
  const col = index % cols
  const row = Math.floor(index / cols)
  return {
    x: col * 332,
    y: row * 384,
  }
}

export function resolveItemRect(item: MoodBoardItem, index: number): WhiteboardRect {
  const kind = item.kind ?? 'image'
  const dims = defaultDimensionsForKind(kind)
  const fallback = defaultItemPosition(index)
  return {
    x: item.x ?? fallback.x,
    y: item.y ?? fallback.y,
    width: item.width ?? dims.width,
    height: item.height ?? dims.height,
  }
}

export function computeFitViewport(
  items: readonly MoodBoardItem[],
  stageWidth: number,
  stageHeight: number,
  insetLeft = 0,
): WhiteboardViewport {
  const safeW = Math.max(240, stageWidth - insetLeft)
  const safeH = Math.max(200, stageHeight)
  if (items.length === 0) {
    return {
      panX: Math.round(insetLeft + safeW * 0.12),
      panY: Math.round(safeH * 0.14),
      zoom: DEFAULT_ZOOM,
    }
  }

  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  items.forEach((item, index) => {
    const rect = resolveItemRect(item, index)
    if (rect.x < minX) minX = rect.x
    if (rect.y < minY) minY = rect.y
    if (rect.x + rect.width > maxX) maxX = rect.x + rect.width
    if (rect.y + rect.height > maxY) maxY = rect.y + rect.height
  })

  const contentW = Math.max(120, maxX - minX)
  const contentH = Math.max(120, maxY - minY)
  const margin = 56
  const scaleX = (safeW - margin * 2) / contentW
  const scaleY = (safeH - margin * 2) / contentH
  const zoom = clampZoom(Math.min(1, Math.min(scaleX, scaleY)))

  const centerX = (minX + maxX) / 2
  const centerY = (minY + maxY) / 2
  return {
    panX: Math.round((insetLeft + safeW / 2 - centerX * zoom) * 10) / 10,
    panY: Math.round((safeH / 2 - centerY * zoom) * 10) / 10,
    zoom,
  }
}

export function tidyGridLayout(items: readonly MoodBoardItem[]): MoodBoardItem[] {
  const frames: MoodBoardItem[] = []
  const cards: MoodBoardItem[] = []
  for (const item of items) {
    if (item.kind === 'frame') frames.push(item)
    else cards.push(item)
  }

  const gap = 36
  const cols = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(Math.max(1, cards.length)))))
  const colWidth = 310
  const rowHeight = 368

  const positioned = new Map<string, { x: number; y: number }>()
  cards.forEach((item, index) => {
    const col = index % cols
    const row = Math.floor(index / cols)
    positioned.set(item.id, {
      x: col * (colWidth + gap),
      y: row * (rowHeight + gap),
    })
  })

  const frameStartY = Math.ceil(cards.length / cols) * (rowHeight + gap) + 40
  frames.forEach((frame, index) => {
    positioned.set(frame.id, {
      x: index * 520,
      y: frameStartY,
    })
  })

  return items.map((item) => {
    const pos = positioned.get(item.id)
    if (!pos) return item
    return { ...item, x: pos.x, y: pos.y }
  })
}

export function snapCoordinate(value: number, step = GRID_STEP): number {
  return Math.round(value / step) * step
}

export function rgbToHexString(r: number, g: number, b: number): string {
  const part = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
  return [String.fromCharCode(35), part(r), part(g), part(b)].join('')
}

export function hexStringToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace(/^[^0-9a-f]+/i, '')
  if (clean.length !== 6 || !/^[0-9a-f]{6}$/i.test(clean)) return null
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  }
}
