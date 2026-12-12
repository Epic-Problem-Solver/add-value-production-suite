import type { FloorPlan, FloorPlanItem, Project } from '../model'
import { cameraWedgePoints, segmentEndpoints } from '../visual/floorplan'
import { printTokens } from './print-tokens'

const point = 72
const margin = 0.75 * point
const fixedDate = new Date(Date.UTC(2026, 0, 1))

const pageSize = {
  letter: { width: 8.5 * point, height: 11 * point },
  a4: { width: 8.27 * point, height: 11.7 * point },
}

/** Print-accurate black-on-white vector 2D Floor Plan PDF with legend. */
export async function floorPlanPdf(
  project: Project,
  plan: FloorPlan,
  fontBytes: Uint8Array,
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
  const subtitle = scene ? `Scene ${scene.number} — ${scene.heading}` : 'General floor plan'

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
  for (let gx = 50; gx < plan.width; gx += 50) {
    const px = mapX(gx)
    page.drawLine({ start: { x: px, y: boxY }, end: { x: px, y: boxY + boxH }, color: gridColor, thickness: 0.4 })
  }
  for (let gy = 50; gy < plan.height; gy += 50) {
    const py = mapY(gy)
    page.drawLine({ start: { x: boxX, y: py }, end: { x: boxX + boxW, y: py }, color: gridColor, thickness: 0.4 })
  }

  for (const item of plan.items) {
    drawPdfItem(page, item, mapX, mapY, scale, font, ink, mid, fillLight)
  }

  // Legend below diagram
  let legendY = boxY - 22
  page.drawText('LEGEND', { x: margin, y: legendY, size: printTokens.smallPt, font, color: ink })
  legendY -= 14

  if (plan.items.length === 0) {
    page.drawText('No items placed on this floor plan.', {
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
        item.label || '-',
        item.lens ? `Lens ${item.lens}` : '',
        item.fovDeg ? `FOV ${Math.round(item.fovDeg)}°` : '',
        `Rot ${Math.round(item.rotation)}°`,
      ]
        .filter(Boolean)
        .join('  ·  ')
      page.drawText(details, { x: margin, y: legendY, size: printTokens.smallPt - 1, font, color: ink })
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
) {
  const cx = mapX(item.x)
  const cy = mapY(item.y)
  const labelSize = Math.max(7, printTokens.smallPt - 2)
  const rad = (item.rotation * Math.PI) / 180

  if (item.kind === 'wall' || item.kind === 'door') {
    const len = item.length ?? (item.kind === 'wall' ? 140 : 64)
    const { start, end } = segmentEndpoints(item.x, item.y, item.rotation, len)
    page.drawLine({
      start: { x: mapX(start.x), y: mapY(start.y) },
      end: { x: mapX(end.x), y: mapY(end.y) },
      color: ink,
      thickness: item.kind === 'wall' ? 3.5 : 1.5,
      ...(item.kind === 'door' ? { dashArray: [4, 3] } : {}),
    })
    page.drawText(item.label, { x: cx - 14, y: cy + 6, size: labelSize, font, color: ink })
    return
  }

  if (item.kind === 'camera') {
    const wedge = cameraWedgePoints(item, 130)
    const pOrigin = { x: mapX(wedge.origin.x), y: mapY(wedge.origin.y) }
    const pLeft = { x: mapX(wedge.left.x), y: mapY(wedge.left.y) }
    const pRight = { x: mapX(wedge.right.x), y: mapY(wedge.right.y) }
    page.drawLine({ start: pOrigin, end: pLeft, color: mid, thickness: 0.75, dashArray: [3, 2] })
    page.drawLine({ start: pOrigin, end: pRight, color: mid, thickness: 0.75, dashArray: [3, 2] })
    page.drawLine({ start: pLeft, end: pRight, color: mid, thickness: 0.5, dashArray: [2, 2] })
    const box = Math.max(7, 12 * scale)
    page.drawRectangle({ x: cx - box / 2, y: cy - box / 2, width: box, height: box, color: ink })
    const caption = item.lens ? `${item.label} (${item.lens})` : item.label
    page.drawText(caption, { x: cx - 18, y: cy - box - 8, size: labelSize, font, color: ink })
    return
  }

  if (item.kind === 'light') {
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
    page.drawText(item.label, { x: cx - 16, y: cy - r - 10, size: labelSize, font, color: ink })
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
    page.drawText(item.label, { x: cx - 16, y: cy - r - 10, size: labelSize, font, color: ink })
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
    page.drawText(item.label, { x: cx - 14, y: cy + 6, size: labelSize, font, color: ink })
    return
  }

  // prop
  const box = Math.max(8, 16 * scale)
  page.drawRectangle({
    x: cx - box / 2,
    y: cy - box / 2,
    width: box,
    height: box,
    color: fillLight,
    borderColor: ink,
    borderWidth: 1,
  })
  page.drawText(item.label, { x: cx - 14, y: cy - box / 2 - 9, size: labelSize, font, color: ink })
}
