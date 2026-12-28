import type { FloorPlan, FloorPlanItem, FloorPlanLayers, Project } from '../model'
import {
  cameraWedgePoints,
  computeAxis180,
  doorGeometry,
  evaluatePlanPoses,
  formatLightKindLabel,
  formatRigLabel,
  isItemVisibleInLayers,
  lightBeamPoints,
  resolveLayers,
  segmentEndpoints,
} from '../visual/floorplan'
import { printTokens } from './print-tokens'

const point = 72
const margin = 0.75 * point
const fixedDate = new Date(Date.UTC(2026, 0, 1))

const pageSize = {
  letter: { width: 8.5 * point, height: 11 * point },
  a4: { width: 8.27 * point, height: 11.7 * point },
}

/** Print-accurate black-on-white vector 2D Shot Designer / Floor Plan PDF with legend. */
export async function floorPlanPdf(
  project: Project,
  plan: FloorPlan,
  fontBytes: Uint8Array,
  options?: { layers?: FloorPlanLayers; progress?: number },
): Promise<Uint8Array> {
  const { PDFDocument, rgb } = await import('pdf-lib')
  const pdfDoc = await PDFDocument.create()
  const loaded = (await import('@pdf-lib/fontkit')) as unknown as {
    default: Parameters<typeof pdfDoc.registerFontkit>[0]
  }
  pdfDoc.registerFontkit(loaded.default)
  const font = await pdfDoc.embedFont(Uint8Array.from(fontBytes), { subset: true })

  const ink = rgb(0, 0, 0)
  const mid = rgb(0.35, 0.35, 0.35)
  const gridColor = rgb(0.86, 0.86, 0.86)
  const fillLight = rgb(0.94, 0.94, 0.94)
  const size = pageSize[project.settings.paper]
  const title = `${project.title} — ${plan.name}`.trim()
  const scene = plan.sceneId ? project.scenes.find((item) => item.id === plan.sceneId) : undefined
  const subtitle = scene ? `Scene ${scene.number} — ${scene.heading}` : 'Shot Designer diagram'
  const layers = resolveLayers(options?.layers ?? plan.layers)
  const poses = evaluatePlanPoses(plan, options?.progress ?? 0)

  pdfDoc.setTitle(title)
  pdfDoc.setProducer('Add Value Production Suite')
  pdfDoc.setCreator('Add Value Production Suite')
  pdfDoc.setCreationDate(fixedDate)
  pdfDoc.setModificationDate(fixedDate)
  const author = project.company?.trim()
  if (author) pdfDoc.setAuthor(author)

  const page = pdfDoc.addPage([size.width, size.height])
  const usableWidth = size.width - margin * 2
  const headerY = size.height - margin - 10
  const subY = headerY - 13
  const footerY = margin

  page.drawText(title, { x: margin, y: headerY, size: printTokens.smallPt, font, color: ink })
  page.drawText(subtitle, { x: margin, y: subY, size: printTokens.smallPt, font, color: mid })
  if (plan.notes.trim()) {
    page.drawText(plan.notes.trim().slice(0, 90), {
      x: margin,
      y: subY - 12,
      size: printTokens.smallPt,
      font,
      color: ink,
    })
  }

  const diagramTop = subY - (plan.notes.trim() ? 28 : 16)
  const maxDiagramHeight = size.height * 0.48
  const scale = Math.min(usableWidth / plan.width, maxDiagramHeight / plan.height)
  const boxW = plan.width * scale
  const boxH = plan.height * scale
  const boxX = margin + (usableWidth - boxW) / 2
  const boxY = diagramTop - boxH

  const mapX = (x: number) => boxX + x * scale
  const mapY = (y: number) => boxY + (plan.height - y) * scale

  // Diagram border & subtle grid
  page.drawRectangle({ x: boxX, y: boxY, width: boxW, height: boxH, borderColor: ink, borderWidth: 1 })
  if (layers.grid) {
    for (let gx = 50; gx < plan.width; gx += 50) {
      const px = mapX(gx)
      page.drawLine({ start: { x: px, y: boxY }, end: { x: px, y: boxY + boxH }, color: gridColor, thickness: 0.4 })
    }
    for (let gy = 50; gy < plan.height; gy += 50) {
      const py = mapY(gy)
      page.drawLine({ start: { x: boxX, y: py }, end: { x: boxX + boxW, y: py }, color: gridColor, thickness: 0.4 })
    }
  }

  // 180-degree line of action (clamped inside box)
  if (layers.axis180) {
    const axis = computeAxis180(plan, poses)
    if (axis) {
      const clipped = clipLineToRect(axis.start.x, axis.start.y, axis.end.x, axis.end.y, 0, 0, plan.width, plan.height)
      if (clipped) {
        page.drawLine({
          start: { x: mapX(clipped.x1), y: mapY(clipped.y1) },
          end: { x: mapX(clipped.x2), y: mapY(clipped.y2) },
          color: mid,
          thickness: 0.9,
          dashArray: [6, 4],
        })
      }
    }
  }

  // Motion paths under items
  if (layers.paths) {
    for (const item of plan.items) {
      if (!isItemVisibleInLayers(item, layers) || !item.path || item.path.length === 0) continue
      let prevX = item.x
      let prevY = item.y
      item.path.forEach((wp, idx) => {
        page.drawLine({
          start: { x: mapX(prevX), y: mapY(prevY) },
          end: { x: mapX(wp.x), y: mapY(wp.y) },
          color: mid,
          thickness: 1,
          dashArray: [4, 3],
        })
        const wx = mapX(wp.x)
        const wy = mapY(wp.y)
        page.drawCircle({ x: wx, y: wy, size: 5.5, color: rgb(1, 1, 1), borderColor: ink, borderWidth: 0.9 })
        const markLabel = wp.label || `M${idx + 1}`
        page.drawText(markLabel, { x: wx - 4, y: wy - 2.5, size: 6, font, color: ink })
        prevX = wp.x
        prevY = wp.y
      })
    }
  }

  for (const item of plan.items) {
    if (!isItemVisibleInLayers(item, layers)) continue
    const pose = poses.get(item.id)
    const renderedItem: FloorPlanItem = pose
      ? { ...item, x: pose.x, y: pose.y, rotation: pose.rotation }
      : item
    drawPdfItem(page, renderedItem, mapX, mapY, scale, font, ink, mid, fillLight, layers)
  }

  // Legend below diagram
  let legendY = boxY - 22
  page.drawText('SHOTS & BLOCKING LEGEND', { x: margin, y: legendY, size: printTokens.smallPt, font, color: ink })
  legendY -= 14

  if (plan.items.length === 0) {
    page.drawText('No items placed on this diagram.', {
      x: margin,
      y: legendY,
      size: printTokens.smallPt,
      font,
      color: mid,
    })
  } else {
    for (const item of plan.items) {
      if (legendY < footerY + 18) break
      const details = [
        item.kind.toUpperCase().padEnd(7),
        item.shotNumber ? `#${item.shotNumber}` : '',
        item.label || '-',
        item.lens ? `Lens ${item.lens}` : '',
        item.fovDeg ? `FOV ${Math.round(item.fovDeg)}°` : '',
        item.cameraRig && item.cameraRig !== 'tripod' ? formatRigLabel(item.cameraRig) : '',
        item.lightKind ? formatLightKindLabel(item.lightKind) : '',
        item.path && item.path.length > 0 ? `${item.path.length} mark${item.path.length === 1 ? '' : 's'}` : '',
        `Rot ${Math.round(item.rotation)}°`,
      ]
        .filter(Boolean)
        .join('  ·  ')
      page.drawText(details.slice(0, 105), { x: margin, y: legendY, size: printTokens.smallPt - 1, font, color: ink })
      legendY -= printTokens.smallPt + 3
    }
  }

  page.drawText(`${title}  Page 1 of 1`, { x: margin, y: footerY, size: printTokens.smallPt, font, color: ink })
  return pdfDoc.save()
}

function drawPdfItem(
  page: ReturnType<Awaited<ReturnType<typeof import('pdf-lib')['PDFDocument']['create']>>['addPage']>,
  item: FloorPlanItem,
  mapX: (x: number) => number,
  mapY: (y: number) => number,
  scale: number,
  font: Awaited<ReturnType<Awaited<ReturnType<typeof import('pdf-lib')['PDFDocument']['create']>>['embedFont']>>,
  ink: ReturnType<(typeof import('pdf-lib'))['rgb']>,
  mid: ReturnType<(typeof import('pdf-lib'))['rgb']>,
  fillLight: ReturnType<(typeof import('pdf-lib'))['rgb']>,
  layers: Required<FloorPlanLayers>,
) {
  const cx = mapX(item.x)
  const cy = mapY(item.y)
  const labelSize = Math.max(7, printTokens.smallPt - 2)
  const rad = (item.rotation * Math.PI) / 180
  const showLabel = layers.labels && item.label.trim().length > 0

  if (item.kind === 'wall') {
    const len = item.length ?? 140
    const { start, end } = segmentEndpoints(item.x, item.y, item.rotation, len)
    page.drawLine({
      start: { x: mapX(start.x), y: mapY(start.y) },
      end: { x: mapX(end.x), y: mapY(end.y) },
      color: ink,
      thickness: 3.5,
    })
    if (showLabel) page.drawText(item.label, { x: cx - 14, y: cy + 6, size: labelSize, font, color: ink })
    return
  }

  if (item.kind === 'door') {
    const geom = doorGeometry(item)
    page.drawLine({
      start: { x: mapX(geom.hinge.x), y: mapY(geom.hinge.y) },
      end: { x: mapX(geom.latch.x), y: mapY(geom.latch.y) },
      color: mid,
      thickness: 1,
      dashArray: [3, 2],
    })
    page.drawLine({
      start: { x: mapX(geom.hinge.x), y: mapY(geom.hinge.y) },
      end: { x: mapX(geom.openTip.x), y: mapY(geom.openTip.y) },
      color: ink,
      thickness: 2,
    })
    if (showLabel) page.drawText(item.label, { x: cx - 14, y: cy + 6, size: labelSize, font, color: ink })
    return
  }

  if (item.kind === 'window') {
    const len = item.length ?? 90
    const { start, end } = segmentEndpoints(item.x, item.y, item.rotation, len)
    page.drawLine({
      start: { x: mapX(start.x), y: mapY(start.y) },
      end: { x: mapX(end.x), y: mapY(end.y) },
      color: ink,
      thickness: 3,
    })
    page.drawLine({
      start: { x: mapX(start.x), y: mapY(start.y) },
      end: { x: mapX(end.x), y: mapY(end.y) },
      color: fillLight,
      thickness: 1.4,
    })
    if (showLabel) page.drawText(item.label, { x: cx - 14, y: cy + 6, size: labelSize, font, color: ink })
    return
  }

  if (item.kind === 'camera') {
    if (layers.fov) {
      const wedge = cameraWedgePoints(item)
      const pOrigin = { x: mapX(wedge.origin.x), y: mapY(wedge.origin.y) }
      const pLeft = { x: mapX(wedge.left.x), y: mapY(wedge.left.y) }
      const pRight = { x: mapX(wedge.right.x), y: mapY(wedge.right.y) }
      page.drawLine({ start: pOrigin, end: pLeft, color: mid, thickness: 0.75, dashArray: [3, 2] })
      page.drawLine({ start: pOrigin, end: pRight, color: mid, thickness: 0.75, dashArray: [3, 2] })
      page.drawLine({ start: pLeft, end: pRight, color: mid, thickness: 0.5, dashArray: [2, 2] })
    }
    const box = Math.max(7, 12 * scale)
    page.drawRectangle({ x: cx - box / 2, y: cy - box / 2, width: box, height: box, color: ink })
    if (showLabel) {
      const prefix = item.shotNumber ? `[${item.shotNumber}] ` : ''
      const caption = item.lens ? `${prefix}${item.label} (${item.lens})` : `${prefix}${item.label}`
      page.drawText(caption, { x: cx - 18, y: cy - box - 8, size: labelSize, font, color: ink })
    }
    return
  }

  if (item.kind === 'light') {
    const beam = lightBeamPoints(item)
    if (beam) {
      const pOrigin = { x: mapX(beam.origin.x), y: mapY(beam.origin.y) }
      const pLeft = { x: mapX(beam.left.x), y: mapY(beam.left.y) }
      const pRight = { x: mapX(beam.right.x), y: mapY(beam.right.y) }
      page.drawLine({ start: pOrigin, end: pLeft, color: mid, thickness: 0.6, dashArray: [2, 2] })
      page.drawLine({ start: pOrigin, end: pRight, color: mid, thickness: 0.6, dashArray: [2, 2] })
    }
    const kind = item.lightKind ?? 'fresnel'
    if (kind === 'flag' || kind === 'bounce' || kind === 'silk') {
      const { start, end } = segmentEndpoints(item.x, item.y, item.rotation + 90, item.length ?? 56)
      page.drawLine({
        start: { x: mapX(start.x), y: mapY(start.y) },
        end: { x: mapX(end.x), y: mapY(end.y) },
        color: ink,
        thickness: kind === 'flag' ? 2.8 : 1.5,
        ...(kind === 'silk' ? { dashArray: [3, 2] } : {}),
      })
    } else {
      const r = Math.max(4, 8 * scale)
      page.drawCircle({ x: cx, y: cy, size: r, color: fillLight, borderColor: ink, borderWidth: 1.2 })
      for (const offset of [-0.35, 0, 0.35]) {
        const a = rad + offset
        page.drawLine({
          start: { x: cx + Math.cos(a) * (r + 2), y: cy - Math.sin(a) * (r + 2) },
          end: { x: cx + Math.cos(a) * (r + 10), y: cy - Math.sin(a) * (r + 10) },
          color: ink,
          thickness: 0.9,
        })
      }
    }
    if (showLabel) page.drawText(item.label, { x: cx - 16, y: cy - 16, size: labelSize, font, color: ink })
    return
  }

  if (item.kind === 'actor') {
    const r = Math.max(5, 9 * scale)
    page.drawCircle({ x: cx, y: cy, size: r, color: fillLight, borderColor: ink, borderWidth: 1.2 })
    page.drawLine({
      start: { x: cx + Math.cos(rad) * r, y: cy - Math.sin(rad) * r },
      end: { x: cx + Math.cos(rad) * (r + 6), y: cy - Math.sin(rad) * (r + 6) },
      color: ink,
      thickness: 1.5,
    })
    if (showLabel) page.drawText(item.label, { x: cx - 16, y: cy - r - 10, size: labelSize, font, color: ink })
    return
  }

  if (item.kind === 'arrow') {
    const len = item.length ?? 90
    const { start, end } = segmentEndpoints(item.x, item.y, item.rotation, len)
    const sx = mapX(start.x)
    const sy = mapY(start.y)
    const ex = mapX(end.x)
    const ey = mapY(end.y)
    page.drawLine({ start: { x: sx, y: sy }, end: { x: ex, y: ey }, color: ink, thickness: 1.5 })
    const headAngle = Math.atan2(ey - sy, ex - sx)
    const headLen = 7
    page.drawLine({
      start: { x: ex, y: ey },
      end: { x: ex - headLen * Math.cos(headAngle - 0.5), y: ey - headLen * Math.sin(headAngle - 0.5) },
      color: ink,
      thickness: 1.5,
    })
    page.drawLine({
      start: { x: ex, y: ey },
      end: { x: ex - headLen * Math.cos(headAngle + 0.5), y: ey - headLen * Math.sin(headAngle + 0.5) },
      color: ink,
      thickness: 1.5,
    })
    if (showLabel) page.drawText(item.label, { x: cx - 14, y: cy + 6, size: labelSize, font, color: ink })
    return
  }

  if (item.kind === 'note') {
    const w = Math.max(24, (item.width ?? 120) * scale)
    const h = Math.max(14, (item.height ?? 36) * scale)
    page.drawRectangle({
      x: cx - w / 2,
      y: cy - h / 2,
      width: w,
      height: h,
      color: fillLight,
      borderColor: mid,
      borderWidth: 0.8,
    })
    if (showLabel) page.drawText(item.label.slice(0, 26), { x: cx - w / 2 + 4, y: cy - 3, size: labelSize, font, color: ink })
    return
  }

  // prop
  const w = Math.max(8, (item.width ?? 28) * scale)
  const h = Math.max(8, (item.height ?? 28) * scale)
  page.drawRectangle({
    x: cx - w / 2,
    y: cy - h / 2,
    width: w,
    height: h,
    color: fillLight,
    borderColor: ink,
    borderWidth: 1,
  })
  if (showLabel) page.drawText(item.label, { x: cx - 14, y: cy - h / 2 - 9, size: labelSize, font, color: ink })
}

/** Liang-Barsky line clipping to keep the 180-degree line neatly inside the PDF diagram frame. */
function clipLineToRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): { x1: number; y1: number; x2: number; y2: number } | null {
  const dx = x2 - x1
  const dy = y2 - y1
  let t0 = 0
  let t1 = 1
  const checks: Array<[number, number]> = [
    [-dx, x1 - minX],
    [dx, maxX - x1],
    [-dy, y1 - minY],
    [dy, maxY - y1],
  ]
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return null
    } else {
      const r = q / p
      if (p < 0) {
        if (r > t1) return null
        if (r > t0) t0 = r
      } else {
        if (r < t0) return null
        if (r < t1) t1 = r
      }
    }
  }
  return {
    x1: x1 + t0 * dx,
    y1: y1 + t0 * dy,
    x2: x1 + t1 * dx,
    y2: y1 + t1 * dy,
  }
}
