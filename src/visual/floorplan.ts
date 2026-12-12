import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import type { FloorPlan, FloorPlanItem, FloorPlanItemKind } from '../model'
import { copy } from '../ui/copy'

export const DEFAULT_FLOOR_PLAN_WIDTH = 800
export const DEFAULT_FLOOR_PLAN_HEIGHT = 500

const LENS_FOV_MAP: Record<string, number> = {
  '18mm': 82,
  '24mm': 69,
  '35mm': 54,
  '50mm': 40,
  '85mm': 24,
  '135mm': 15,
}

export interface PlanPoint {
  x: number
  y: number
}

export interface CameraWedge {
  origin: PlanPoint
  left: PlanPoint
  right: PlanPoint
}

/** Map a standard cinema lens focal length to an approximate horizontal FOV in degrees. */
export function lensToFovDeg(lens: string): number {
  const key = lens.trim().toLowerCase()
  return LENS_FOV_MAP[key] ?? 50
}

/** Normalize any angle to [0, 360). */
export function normalizeAngle(degrees: number): number {
  const mod = degrees % 360
  return mod < 0 ? mod + 360 : mod
}

/** Keep coordinates inside the floor plan canvas with small edge padding. */
export function clampToPlan(x: number, y: number, width: number, height: number): PlanPoint {
  const pad = 16
  return {
    x: Math.round(Math.max(pad, Math.min(width - pad, x))),
    y: Math.round(Math.max(pad, Math.min(height - pad, y))),
  }
}

/** Build a new floor plan item with sensible defaults for its kind. */
export function createFloorPlanItem(
  kind: FloorPlanItemKind,
  existingOfKind: number,
  x: number,
  y: number,
  id: string,
): FloorPlanItem {
  const index = existingOfKind + 1
  switch (kind) {
    case 'camera': {
      const letter = String.fromCharCode(65 + ((index - 1) % 26))
      return { id, kind, label: `Cam ${letter}`, x, y, rotation: 0, lens: '35mm', fovDeg: 54 }
    }
    case 'light':
      return { id, kind, label: index === 1 ? 'Key Light' : `Light ${index}`, x, y, rotation: 45 }
    case 'actor':
      return { id, kind, label: `Actor ${index}`, x, y, rotation: 180 }
    case 'wall':
      return { id, kind, label: `Wall ${index}`, x, y, rotation: 0, length: 140 }
    case 'door':
      return { id, kind, label: `Door ${index}`, x, y, rotation: 0, length: 64 }
    case 'arrow':
      return { id, kind, label: `Move ${index}`, x, y, rotation: 0, length: 90 }
    case 'prop':
      return { id, kind, label: `Prop ${index}`, x, y, rotation: 0 }
  }
}

/** Compute the two endpoints of a centered line segment (wall, door, or movement arrow). */
export function segmentEndpoints(
  x: number,
  y: number,
  rotation: number,
  length: number,
): { start: PlanPoint; end: PlanPoint } {
  const rad = (rotation * Math.PI) / 180
  const half = length / 2
  const dx = Math.cos(rad) * half
  const dy = Math.sin(rad) * half
  return {
    start: { x: x - dx, y: y - dy },
    end: { x: x + dx, y: y + dy },
  }
}

/** Compute camera FOV cone triangle points in SVG top-down coordinates (0 deg = right, CW positive). */
export function cameraWedgePoints(item: Pick<FloorPlanItem, 'x' | 'y' | 'rotation' | 'fovDeg'>, range = 130): CameraWedge {
  const halfFov = ((item.fovDeg ?? 50) / 2) * (Math.PI / 180)
  const baseRad = (item.rotation * Math.PI) / 180
  const leftRad = baseRad - halfFov
  const rightRad = baseRad + halfFov
  return {
    origin: { x: item.x, y: item.y },
    left: { x: item.x + Math.cos(leftRad) * range, y: item.y + Math.sin(leftRad) * range },
    right: { x: item.x + Math.cos(rightRad) * range, y: item.y + Math.sin(rightRad) * range },
  }
}

/** Export a standalone black-on-white SVG string for a 2D floor plan diagram. */
export function floorPlanToSvg(plan: FloorPlan, heading?: string): string {
  const w = Math.max(100, Math.round(plan.width))
  const h = Math.max(100, Math.round(plan.height))
  const headerH = heading ? 36 : 0
  const totalH = h + headerH
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${totalH}" width="${w}" height="${totalH}">`,
    `<rect x="0" y="0" width="${w}" height="${totalH}" fill="rgb(255,255,255)" />`,
  ]

  if (heading) {
    parts.push(
      `<text x="16" y="24" font-size="14" font-weight="700" fill="rgb(0,0,0)">${escapeXml(heading)}</text>`,
    )
  }

  parts.push(`<g transform="translate(0, ${headerH})">`)
  parts.push(
    `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" fill="rgb(255,255,255)" stroke="rgb(0,0,0)" stroke-width="1.5" />`,
  )

  for (let gx = 50; gx < w; gx += 50) {
    parts.push(`<line x1="${gx}" y1="0" x2="${gx}" y2="${h}" stroke="rgb(225,225,225)" stroke-width="0.75" />`)
  }
  for (let gy = 50; gy < h; gy += 50) {
    parts.push(`<line x1="0" y1="${gy}" x2="${w}" y2="${gy}" stroke="rgb(225,225,225)" stroke-width="0.75" />`)
  }

  for (const item of plan.items) {
    parts.push(renderSvgItem(item))
  }

  parts.push('</g>', '</svg>')
  return parts.join('\n')
}

function renderSvgItem(item: FloorPlanItem): string {
  const label = escapeXml(item.label)
  if (item.kind === 'wall') {
    const len = item.length ?? 140
    const { start, end } = segmentEndpoints(item.x, item.y, item.rotation, len)
    return [
      `<g>`,
      `<line x1="${r1(start.x)}" y1="${r1(start.y)}" x2="${r1(end.x)}" y2="${r1(end.y)}" stroke="rgb(0,0,0)" stroke-width="6" stroke-linecap="square" />`,
      `<text x="${r1(item.x)}" y="${r1(item.y - 10)}" text-anchor="middle" font-size="11" fill="rgb(0,0,0)">${label}</text>`,
      `</g>`,
    ].join('')
  }
  if (item.kind === 'door') {
    const len = item.length ?? 64
    const { start, end } = segmentEndpoints(item.x, item.y, item.rotation, len)
    return [
      `<g>`,
      `<line x1="${r1(start.x)}" y1="${r1(start.y)}" x2="${r1(end.x)}" y2="${r1(end.y)}" stroke="rgb(0,0,0)" stroke-width="3" stroke-dasharray="6 4" />`,
      `<circle cx="${r1(start.x)}" cy="${r1(start.y)}" r="3" fill="rgb(0,0,0)" />`,
      `<text x="${r1(item.x)}" y="${r1(item.y - 10)}" text-anchor="middle" font-size="11" fill="rgb(0,0,0)">${label}</text>`,
      `</g>`,
    ].join('')
  }
  if (item.kind === 'camera') {
    const wedge = cameraWedgePoints(item, 130)
    const spec = item.lens ? `${label} (${escapeXml(item.lens)})` : label
    return [
      `<g>`,
      `<polygon points="${r1(wedge.origin.x)},${r1(wedge.origin.y)} ${r1(wedge.left.x)},${r1(wedge.left.y)} ${r1(wedge.right.x)},${r1(wedge.right.y)}" fill="rgba(0,0,0,0.08)" stroke="rgb(60,60,60)" stroke-width="1" stroke-dasharray="4 3" />`,
      `<g transform="translate(${r1(item.x)},${r1(item.y)}) rotate(${r1(item.rotation)})">`,
      `<rect x="-12" y="-8" width="20" height="16" fill="rgb(0,0,0)" />`,
      `<polygon points="8,-5 16,-9 16,9 8,5" fill="rgb(0,0,0)" />`,
      `</g>`,
      `<text x="${r1(item.x)}" y="${r1(item.y + 24)}" text-anchor="middle" font-size="11" font-weight="700" fill="rgb(0,0,0)">${spec}</text>`,
      `</g>`,
    ].join('')
  }
  if (item.kind === 'light') {
    return [
      `<g>`,
      `<g transform="translate(${r1(item.x)},${r1(item.y)}) rotate(${r1(item.rotation)})">`,
      `<circle cx="0" cy="0" r="10" fill="rgb(255,255,255)" stroke="rgb(0,0,0)" stroke-width="2" />`,
      `<line x1="12" y1="-6" x2="24" y2="-10" stroke="rgb(0,0,0)" stroke-width="1.5" />`,
      `<line x1="13" y1="0" x2="26" y2="0" stroke="rgb(0,0,0)" stroke-width="1.5" />`,
      `<line x1="12" y1="6" x2="24" y2="10" stroke="rgb(0,0,0)" stroke-width="1.5" />`,
      `</g>`,
      `<text x="${r1(item.x)}" y="${r1(item.y + 24)}" text-anchor="middle" font-size="11" fill="rgb(0,0,0)">${label}</text>`,
      `</g>`,
    ].join('')
  }
  if (item.kind === 'actor') {
    return [
      `<g>`,
      `<g transform="translate(${r1(item.x)},${r1(item.y)}) rotate(${r1(item.rotation)})">`,
      `<circle cx="0" cy="0" r="12" fill="rgb(255,255,255)" stroke="rgb(0,0,0)" stroke-width="2" />`,
      `<polygon points="10,-5 19,0 10,5" fill="rgb(0,0,0)" />`,
      `</g>`,
      `<text x="${r1(item.x)}" y="${r1(item.y + 25)}" text-anchor="middle" font-size="11" font-weight="600" fill="rgb(0,0,0)">${label}</text>`,
      `</g>`,
    ].join('')
  }
  if (item.kind === 'arrow') {
    const len = item.length ?? 90
    const half = len / 2
    return [
      `<g>`,
      `<g transform="translate(${r1(item.x)},${r1(item.y)}) rotate(${r1(item.rotation)})">`,
      `<line x1="${r1(-half)}" y1="0" x2="${r1(half - 6)}" y2="0" stroke="rgb(0,0,0)" stroke-width="2.5" />`,
      `<polygon points="${r1(half)},0 ${r1(half - 12)},-6 ${r1(half - 12)},6" fill="rgb(0,0,0)" />`,
      `</g>`,
      `<text x="${r1(item.x)}" y="${r1(item.y - 10)}" text-anchor="middle" font-size="11" fill="rgb(0,0,0)">${label}</text>`,
      `</g>`,
    ].join('')
  }
  // prop
  return [
    `<g>`,
    `<g transform="translate(${r1(item.x)},${r1(item.y)}) rotate(${r1(item.rotation)})">`,
    `<rect x="-12" y="-12" width="24" height="24" fill="rgb(240,240,240)" stroke="rgb(0,0,0)" stroke-width="1.5" />`,
    `</g>`,
    `<text x="${r1(item.x)}" y="${r1(item.y + 24)}" text-anchor="middle" font-size="11" fill="rgb(0,0,0)">${label}</text>`,
    `</g>`,
  ].join('')
}

export async function saveFloorPlanSvg(
  svg: string,
  projectTitle: string,
  planName: string,
): Promise<'saved' | 'aborted'> {
  try {
    await fileSave(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), {
      description: copy.fullName,
      extensions: ['.svg'],
      mimeTypes: ['image/svg+xml'],
      id: 'avps-floor-plan-svg',
      fileName: reportFileName(projectTitle, `floor plan ${planName}`, 'svg'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function r1(value: number): string {
  return String(Math.round(value * 10) / 10)
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
