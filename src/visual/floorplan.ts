import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import type {
  AtomicCommand,
  CameraRigKind,
  FloorPlan,
  FloorPlanItem,
  FloorPlanItemKind,
  FloorPlanLayers,
  LightColorTemp,
  LightFixtureKind,
  MotionWaypoint,
  Project,
  PropShapeKind,
  Shot,
  ShotDesignerColor,
  ShotList,
} from '../model'
import { copy } from '../ui/copy'

export const DEFAULT_FLOOR_PLAN_WIDTH = 960
export const DEFAULT_FLOOR_PLAN_HEIGHT = 600
export const DEFAULT_DURATION_SEC = 8
export const DEFAULT_GRID_STEP = 25

export const DESIGNER_LENSES = [
  '14mm',
  '18mm',
  '24mm',
  '28mm',
  '35mm',
  '40mm',
  '50mm',
  '85mm',
  '100mm',
  '135mm',
] as const

const LENS_FOV_MAP: Record<string, number> = {
  '14mm': 96,
  '18mm': 82,
  '24mm': 69,
  '28mm': 63,
  '35mm': 54,
  '40mm': 48,
  '50mm': 40,
  '85mm': 24,
  '100mm': 20,
  '135mm': 15,
}

export const CAMERA_COLOR_CYCLE: readonly ShotDesignerColor[] = [
  'blue',
  'green',
  'amber',
  'red',
  'purple',
  'teal',
]

export const DEFAULT_LAYERS: Required<FloorPlanLayers> = {
  grid: true,
  background: true,
  set: true,
  props: true,
  actors: true,
  cameras: true,
  fov: true,
  lighting: true,
  paths: true,
  axis180: false,
  labels: true,
}

export type LayerPresetId = 'all' | 'blocking' | 'camera' | 'lighting'

export const LAYER_PRESETS: Record<LayerPresetId, Required<FloorPlanLayers>> = {
  all: { ...DEFAULT_LAYERS },
  blocking: {
    grid: true,
    background: true,
    set: true,
    props: true,
    actors: true,
    cameras: true,
    fov: false,
    lighting: false,
    paths: true,
    axis180: true,
    labels: true,
  },
  camera: {
    grid: true,
    background: true,
    set: true,
    props: true,
    actors: true,
    cameras: true,
    fov: true,
    lighting: false,
    paths: true,
    axis180: true,
    labels: true,
  },
  lighting: {
    grid: true,
    background: true,
    set: true,
    props: true,
    actors: true,
    cameras: false,
    fov: false,
    lighting: true,
    paths: false,
    axis180: false,
    labels: true,
  },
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

export interface EvaluatedPose {
  x: number
  y: number
  rotation: number
  hasPath: boolean
}

export interface Axis180Line {
  actorAId: string
  actorBId: string
  a: PlanPoint
  b: PlanPoint
  start: PlanPoint
  end: PlanPoint
  angleDeg: number
}

export interface DoorGeometry {
  hinge: PlanPoint
  latch: PlanPoint
  openTip: PlanPoint
  radius: number
  sweepFlag: 0 | 1
}

export function resolveLayers(layers?: FloorPlanLayers): Required<FloorPlanLayers> {
  if (!layers) return { ...DEFAULT_LAYERS }
  return {
    grid: layers.grid ?? DEFAULT_LAYERS.grid,
    background: layers.background ?? DEFAULT_LAYERS.background,
    set: layers.set ?? DEFAULT_LAYERS.set,
    props: layers.props ?? DEFAULT_LAYERS.props,
    actors: layers.actors ?? DEFAULT_LAYERS.actors,
    cameras: layers.cameras ?? DEFAULT_LAYERS.cameras,
    fov: layers.fov ?? DEFAULT_LAYERS.fov,
    lighting: layers.lighting ?? DEFAULT_LAYERS.lighting,
    paths: layers.paths ?? DEFAULT_LAYERS.paths,
    axis180: layers.axis180 ?? DEFAULT_LAYERS.axis180,
    labels: layers.labels ?? DEFAULT_LAYERS.labels,
  }
}

export function isItemVisibleInLayers(item: FloorPlanItem, layers: Required<FloorPlanLayers>): boolean {
  switch (item.kind) {
    case 'wall':
    case 'door':
    case 'window':
      return layers.set
    case 'prop':
    case 'note':
      return layers.props
    case 'actor':
      return layers.actors
    case 'camera':
      return layers.cameras
    case 'light':
      return layers.lighting
    case 'arrow':
      return layers.paths
  }
}

/** Map a standard cinema lens focal length to an approximate horizontal FOV in degrees. */
export function lensToFovDeg(lens: string): number {
  const key = lens.trim().toLowerCase()
  if (LENS_FOV_MAP[key] !== undefined) return LENS_FOV_MAP[key]!
  const match = /^(\d+(?:\.\d+)?)\s*mm$/.exec(key)
  if (match) {
    const mm = Number(match[1])
    if (Number.isFinite(mm) && mm > 0) {
      // Full-frame 36mm horizontal sensor approximation
      const deg = Math.round((2 * Math.atan(36 / (2 * mm)) * 180) / Math.PI)
      return Math.max(5, Math.min(160, deg))
    }
  }
  return 50
}

/** Normalize any angle to [0, 360). */
export function normalizeAngle(degrees: number): number {
  const mod = degrees % 360
  return mod < 0 ? mod + 360 : mod
}

/** Shortest signed delta from angle a to angle b in degrees (-180..180]. */
export function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  const a = normalizeAngle(fromDeg)
  const b = normalizeAngle(toDeg)
  let diff = b - a
  if (diff > 180) diff -= 360
  if (diff <= -180) diff += 360
  return diff
}

/** Interpolate smoothly between two angles along the shortest arc. */
export function lerpAngle(fromDeg: number, toDeg: number, t: number): number {
  return normalizeAngle(fromDeg + shortestAngleDelta(fromDeg, toDeg) * t)
}

/** Angle in degrees from point A to point B in SVG coordinates (0 deg = right, CW positive). */
export function angleBetween(from: PlanPoint, to: PlanPoint): number {
  return normalizeAngle((Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI)
}

/** Snap a coordinate to a grid interval. */
export function snapToGrid(value: number, step = DEFAULT_GRID_STEP): number {
  if (step <= 1) return Math.round(value)
  return Math.round(value / step) * step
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
  options?: {
    lightKind?: LightFixtureKind
    propShape?: PropShapeKind
    cameraRig?: CameraRigKind
    color?: ShotDesignerColor
    label?: string
  },
): FloorPlanItem {
  const index = existingOfKind + 1
  switch (kind) {
    case 'camera': {
      const letter = String.fromCharCode(65 + ((index - 1) % 26))
      const color = options?.color ?? CAMERA_COLOR_CYCLE[(index - 1) % CAMERA_COLOR_CYCLE.length]!
      return {
        id,
        kind,
        label: options?.label ?? `Cam ${letter}`,
        x,
        y,
        rotation: 0,
        lens: '35mm',
        fovDeg: 54,
        fovRange: 145,
        color,
        shotNumber: `${index}${letter}`,
        shotSize: 'Medium',
        cameraRig: options?.cameraRig ?? 'tripod',
      }
    }
    case 'light': {
      const lightKind = options?.lightKind ?? 'fresnel'
      const defaultBeam =
        lightKind === 'softbox' || lightKind === 'led-panel'
          ? 70
          : lightKind === 'sun'
            ? 32
            : lightKind === 'tube'
              ? 110
              : 44
      const defaultTemp: LightColorTemp =
        lightKind === 'flag'
          ? 'negative'
          : lightKind === 'sun'
            ? 'daylight'
            : lightKind === 'practical'
              ? 'tungsten'
              : 'daylight'
      return {
        id,
        kind,
        label: options?.label ?? (index === 1 ? 'Key Light' : defaultLightLabel(lightKind, index)),
        x,
        y,
        rotation: 45,
        lightKind,
        beamDeg: defaultBeam,
        beamRange: lightKind === 'sun' ? 190 : 125,
        colorTemp: defaultTemp,
        length: lightKind === 'flag' || lightKind === 'bounce' || lightKind === 'silk' || lightKind === 'tube' ? 56 : undefined,
      }
    }
    case 'actor': {
      const color = options?.color ?? CAMERA_COLOR_CYCLE[(index + 1) % CAMERA_COLOR_CYCLE.length]!
      return {
        id,
        kind,
        label: options?.label ?? `Actor ${index}`,
        x,
        y,
        rotation: 180,
        color,
        stance: 'standing',
      }
    }
    case 'wall':
      return { id, kind, label: options?.label ?? `Wall ${index}`, x, y, rotation: 0, length: 160 }
    case 'door':
      return { id, kind, label: options?.label ?? `Door ${index}`, x, y, rotation: 0, length: 64, swingDir: 1 }
    case 'window':
      return { id, kind, label: options?.label ?? `Window ${index}`, x, y, rotation: 0, length: 90 }
    case 'arrow':
      return { id, kind, label: options?.label ?? `Move ${index}`, x, y, rotation: 0, length: 90 }
    case 'note':
      return { id, kind, label: options?.label ?? `Note ${index}`, x, y, rotation: 0, width: 120, height: 42 }
    case 'prop': {
      const shape = options?.propShape ?? 'box'
      const dims = defaultPropDimensions(shape)
      return {
        id,
        kind,
        label: options?.label ?? defaultPropLabel(shape, index),
        x,
        y,
        rotation: 0,
        propShape: shape,
        width: dims.width,
        height: dims.height,
      }
    }
  }
}

function defaultLightLabel(lightKind: LightFixtureKind, index: number): string {
  switch (lightKind) {
    case 'fresnel':
      return `Fresnel ${index}`
    case 'led-panel':
      return `LED Panel ${index}`
    case 'softbox':
      return `Softbox ${index}`
    case 'tube':
      return `Tube ${index}`
    case 'practical':
      return `Practical ${index}`
    case 'sun':
      return `Sun / HMI ${index}`
    case 'bounce':
      return `Bounce ${index}`
    case 'flag':
      return `Flag ${index}`
    case 'silk':
      return `Silk ${index}`
  }
}

function defaultPropLabel(shape: PropShapeKind, index: number): string {
  switch (shape) {
    case 'table':
      return `Table ${index}`
    case 'chair':
      return `Chair ${index}`
    case 'couch':
      return `Couch ${index}`
    case 'bed':
      return `Bed ${index}`
    case 'vehicle':
      return `Vehicle ${index}`
    case 'tree':
      return `Tree ${index}`
    case 'box':
      return `Prop ${index}`
  }
}

function defaultPropDimensions(shape: PropShapeKind): { width: number; height: number } {
  switch (shape) {
    case 'table':
      return { width: 84, height: 48 }
    case 'chair':
      return { width: 26, height: 26 }
    case 'couch':
      return { width: 96, height: 38 }
    case 'bed':
      return { width: 88, height: 112 }
    case 'vehicle':
      return { width: 132, height: 60 }
    case 'tree':
      return { width: 52, height: 52 }
    case 'box':
      return { width: 32, height: 32 }
  }
}

/** Generate 4 walls + 1 door forming a quick room box around a center point. */
export function createRoomWalls(
  centerX: number,
  centerY: number,
  roomW: number,
  roomH: number,
  makeId: () => string,
  existingWalls: number,
  existingDoors: number,
): FloorPlanItem[] {
  const halfW = roomW / 2
  const halfH = roomH / 2
  const top: FloorPlanItem = {
    id: makeId(),
    kind: 'wall',
    label: `Wall ${existingWalls + 1}`,
    x: Math.round(centerX),
    y: Math.round(centerY - halfH),
    rotation: 0,
    length: Math.round(roomW),
  }
  const bottomLeftLen = Math.max(40, Math.round(roomW * 0.35))
  const doorLen = 64
  const bottomRightLen = Math.max(40, Math.round(roomW - bottomLeftLen - doorLen))
  const bottomLeft: FloorPlanItem = {
    id: makeId(),
    kind: 'wall',
    label: `Wall ${existingWalls + 2}`,
    x: Math.round(centerX - halfW + bottomLeftLen / 2),
    y: Math.round(centerY + halfH),
    rotation: 0,
    length: bottomLeftLen,
  }
  const door: FloorPlanItem = {
    id: makeId(),
    kind: 'door',
    label: `Door ${existingDoors + 1}`,
    x: Math.round(centerX - halfW + bottomLeftLen + doorLen / 2),
    y: Math.round(centerY + halfH),
    rotation: 0,
    length: doorLen,
    swingDir: -1,
  }
  const bottomRight: FloorPlanItem = {
    id: makeId(),
    kind: 'wall',
    label: `Wall ${existingWalls + 3}`,
    x: Math.round(centerX + halfW - bottomRightLen / 2),
    y: Math.round(centerY + halfH),
    rotation: 0,
    length: bottomRightLen,
  }
  const left: FloorPlanItem = {
    id: makeId(),
    kind: 'wall',
    label: `Wall ${existingWalls + 4}`,
    x: Math.round(centerX - halfW),
    y: Math.round(centerY),
    rotation: 90,
    length: Math.round(roomH),
  }
  const right: FloorPlanItem = {
    id: makeId(),
    kind: 'wall',
    label: `Wall ${existingWalls + 5}`,
    x: Math.round(centerX + halfW),
    y: Math.round(centerY),
    rotation: 90,
    length: Math.round(roomH),
  }
  return [top, bottomLeft, door, bottomRight, left, right]
}

/** Compute the two endpoints of a centered line segment (wall, door, window, or arrow). */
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

/** Compute hinged door leaf + swing arc geometry. */
export function doorGeometry(item: Pick<FloorPlanItem, 'x' | 'y' | 'rotation' | 'length' | 'swingDir'>): DoorGeometry {
  const len = item.length ?? 64
  const { start: hinge, end: latch } = segmentEndpoints(item.x, item.y, item.rotation, len)
  const dir = item.swingDir === -1 ? -1 : 1
  const openRad = ((item.rotation + 90 * dir) * Math.PI) / 180
  return {
    hinge,
    latch,
    openTip: {
      x: hinge.x + Math.cos(openRad) * len,
      y: hinge.y + Math.sin(openRad) * len,
    },
    radius: len,
    sweepFlag: dir === 1 ? 1 : 0,
  }
}

/** Compute camera FOV cone triangle points in SVG top-down coordinates (0 deg = right, CW positive). */
export function cameraWedgePoints(
  item: Pick<FloorPlanItem, 'x' | 'y' | 'rotation' | 'fovDeg' | 'fovRange'>,
  range?: number,
): CameraWedge {
  const actualRange = range ?? item.fovRange ?? 130
  const halfFov = ((item.fovDeg ?? 50) / 2) * (Math.PI / 180)
  const baseRad = (item.rotation * Math.PI) / 180
  const leftRad = baseRad - halfFov
  const rightRad = baseRad + halfFov
  return {
    origin: { x: item.x, y: item.y },
    left: { x: item.x + Math.cos(leftRad) * actualRange, y: item.y + Math.sin(leftRad) * actualRange },
    right: { x: item.x + Math.cos(rightRad) * actualRange, y: item.y + Math.sin(rightRad) * actualRange },
  }
}

/** Compute light beam cone triangle for directional lighting fixtures. */
export function lightBeamPoints(
  item: Pick<FloorPlanItem, 'x' | 'y' | 'rotation' | 'beamDeg' | 'beamRange' | 'lightKind'>,
): CameraWedge | null {
  const kind = item.lightKind ?? 'fresnel'
  if (kind === 'flag' || kind === 'bounce' || kind === 'silk' || kind === 'practical') return null
  const range = item.beamRange ?? (kind === 'sun' ? 190 : 120)
  const halfBeam = ((item.beamDeg ?? 46) / 2) * (Math.PI / 180)
  const baseRad = (item.rotation * Math.PI) / 180
  return {
    origin: { x: item.x, y: item.y },
    left: { x: item.x + Math.cos(baseRad - halfBeam) * range, y: item.y + Math.sin(baseRad - halfBeam) * range },
    right: { x: item.x + Math.cos(baseRad + halfBeam) * range, y: item.y + Math.sin(baseRad + halfBeam) * range },
  }
}

/** Append a motion path waypoint to an item and rebalance waypoint timestamps evenly across 0..1. */
export function addWaypointToItem(
  item: FloorPlanItem,
  x: number,
  y: number,
  waypointId: string,
  label?: string,
): FloorPlanItem {
  const existing = item.path ?? []
  const next: MotionWaypoint[] = [
    ...existing,
    {
      id: waypointId,
      x: Math.round(x),
      y: Math.round(y),
      t: 1,
      label: label ?? `M${existing.length + 1}`,
    },
  ]
  return { ...item, path: rebalanceWaypointTimes(next) }
}

/** Evenly space waypoint progress times t in (0, 1]. */
export function rebalanceWaypointTimes(waypoints: readonly MotionWaypoint[]): MotionWaypoint[] {
  const count = waypoints.length
  if (count === 0) return []
  return waypoints.map((wp, index) => ({
    ...wp,
    t: Math.round(((index + 1) / count) * 1000) / 1000,
  }))
}

/** Evaluate a single item's position and rotation at normalized progress [0..1]. */
export function evaluateItemPose(item: FloorPlanItem, progress: number): EvaluatedPose {
  const path = item.path
  if (!path || path.length === 0) {
    return { x: item.x, y: item.y, rotation: item.rotation, hasPath: false }
  }
  const p = Math.max(0, Math.min(1, progress))
  const keyframes: Array<{ x: number; y: number; t: number; rotation: number }> = [
    { x: item.x, y: item.y, t: 0, rotation: item.rotation },
  ]
  const sorted = [...path].sort((a, b) => a.t - b.t)
  for (const wp of sorted) {
    const prev = keyframes[keyframes.length - 1]!
    const rot = wp.rotation !== undefined ? wp.rotation : prev.rotation
    keyframes.push({ x: wp.x, y: wp.y, t: wp.t, rotation: rot })
  }

  if (p <= 0) {
    const first = keyframes[0]!
    return { x: first.x, y: first.y, rotation: first.rotation, hasPath: true }
  }
  const last = keyframes[keyframes.length - 1]!
  if (p >= last.t) {
    return { x: last.x, y: last.y, rotation: last.rotation, hasPath: true }
  }

  for (let i = 0; i < keyframes.length - 1; i += 1) {
    const a = keyframes[i]!
    const b = keyframes[i + 1]!
    if (p >= a.t && p <= b.t) {
      const span = b.t - a.t
      const localT = span > 0 ? (p - a.t) / span : 1
      // Smoothstep easing for natural actor/dolly movement
      const eased = localT * localT * (3 - 2 * localT)
      return {
        x: a.x + (b.x - a.x) * eased,
        y: a.y + (b.y - a.y) * eased,
        rotation: lerpAngle(a.rotation, b.rotation, eased),
        hasPath: true,
      }
    }
  }
  return { x: last.x, y: last.y, rotation: last.rotation, hasPath: true }
}

/** Evaluate all items on a plan at normalized progress [0..1], applying camera auto-track targets. */
export function evaluatePlanPoses(plan: FloorPlan, progress: number): Map<string, EvaluatedPose> {
  const poses = new Map<string, EvaluatedPose>()
  for (const item of plan.items) {
    poses.set(item.id, evaluateItemPose(item, progress))
  }
  // Pass 2: aim tracking cameras at their target's evaluated position
  for (const item of plan.items) {
    if (item.kind !== 'camera' || !item.trackTargetId) continue
    const camPose = poses.get(item.id)
    const targetPose = poses.get(item.trackTargetId)
    if (!camPose || !targetPose) continue
    const dx = targetPose.x - camPose.x
    const dy = targetPose.y - camPose.y
    if (Math.hypot(dx, dy) > 0.5) {
      poses.set(item.id, { ...camPose, rotation: angleBetween(camPose, targetPose) })
    }
  }
  return poses
}

/** Compute the 180-degree line of action between two actors, extended to the canvas edges. */
export function computeAxis180(
  plan: FloorPlan,
  poses?: Map<string, EvaluatedPose>,
): Axis180Line | null {
  const actors = plan.items.filter((item) => item.kind === 'actor')
  if (actors.length < 2) return null
  let actorA: FloorPlanItem | undefined
  let actorB: FloorPlanItem | undefined
  if (plan.axisActorIds) {
    actorA = actors.find((item) => item.id === plan.axisActorIds![0])
    actorB = actors.find((item) => item.id === plan.axisActorIds![1])
  }
  if (!actorA || !actorB || actorA.id === actorB.id) {
    actorA = actors[0]
    actorB = actors[1]
  }
  if (!actorA || !actorB) return null

  const poseA = poses?.get(actorA.id) ?? { x: actorA.x, y: actorA.y }
  const poseB = poses?.get(actorB.id) ?? { x: actorB.x, y: actorB.y }
  const dx = poseB.x - poseA.x
  const dy = poseB.y - poseA.y
  const dist = Math.hypot(dx, dy)
  if (dist < 1) return null

  const ux = dx / dist
  const uy = dy / dist
  const diag = Math.hypot(plan.width, plan.height)
  const midX = (poseA.x + poseB.x) / 2
  const midY = (poseA.y + poseB.y) / 2

  return {
    actorAId: actorA.id,
    actorBId: actorB.id,
    a: { x: poseA.x, y: poseA.y },
    b: { x: poseB.x, y: poseB.y },
    start: { x: midX - ux * diag, y: midY - uy * diag },
    end: { x: midX + ux * diag, y: midY + uy * diag },
    angleDeg: angleBetween(poseA, poseB),
  }
}

/** Return true if candidate camera lies on the opposite side of the 180-degree axis from reference camera. */
export function isCameraAcrossAxis(
  candidate: PlanPoint,
  axis: Axis180Line,
  reference: PlanPoint,
): boolean {
  const vx = axis.b.x - axis.a.x
  const vy = axis.b.y - axis.a.y
  const sideRef = vx * (reference.y - axis.a.y) - vy * (reference.x - axis.a.x)
  const sideCand = vx * (candidate.y - axis.a.y) - vy * (candidate.x - axis.a.x)
  if (Math.abs(sideRef) < 1 || Math.abs(sideCand) < 1) return false
  return sideRef * sideCand < 0
}

/** Map a camera rig + motion path presence to a ShotList movement value. */
export function rigToShotMovement(rig?: CameraRigKind, hasPath?: boolean): string {
  switch (rig) {
    case 'dolly':
      return 'Dolly'
    case 'steadicam':
      return 'Steadicam'
    case 'handheld':
      return 'Handheld'
    case 'crane':
      return 'Crane'
    case 'drone':
      return 'Drone'
    case 'overhead':
      return hasPath ? 'Tracking' : 'Static'
    case 'tripod':
    default:
      return hasPath ? 'Tracking' : 'Static'
  }
}

/** Map a ShotList movement string back to a CameraRigKind. */
export function shotMovementToRig(movement: string): CameraRigKind {
  const norm = movement.trim().toLowerCase()
  if (norm.includes('dolly') || norm.includes('track')) return 'dolly'
  if (norm.includes('steadi')) return 'steadicam'
  if (norm.includes('hand')) return 'handheld'
  if (norm.includes('crane') || norm.includes('jib')) return 'crane'
  if (norm.includes('drone')) return 'drone'
  return 'tripod'
}

/** Build atomic commands to sync all camera setups on a diagram into a project ShotList. */
export function buildSyncToShotListCommands(
  project: Project,
  plan: FloorPlan,
  makeId: () => string,
): { commands: AtomicCommand[]; shotListId: string; syncedCount: number; createdList: boolean } {
  const existingList =
    (plan.shotListId ? project.shotLists.find((list) => list.id === plan.shotListId) : undefined) ??
    project.shotLists[0]

  const shotListId = existingList ? existingList.id : makeId()
  const createdList = !existingList
  const nextShots: Shot[] = existingList ? existingList.shots.map((shot) => ({ ...shot })) : []
  const shotIndexById = new Map(nextShots.map((shot, idx) => [shot.id, idx]))

  const updatedItems: FloorPlanItem[] = plan.items.map((item) => ({ ...item }))
  let syncedCount = 0

  for (let i = 0; i < updatedItems.length; i += 1) {
    const item = updatedItems[i]!
    if (item.kind !== 'camera') continue
    syncedCount += 1
    const movement = rigToShotMovement(item.cameraRig, (item.path?.length ?? 0) > 0)
    const equipment = item.cameraRig && item.cameraRig !== 'tripod' ? formatRigLabel(item.cameraRig) : ''
    const existingIdx = item.shotId ? shotIndexById.get(item.shotId) : undefined
    const shotNum = item.shotNumber?.trim() || String(nextShots.length + 1)

    if (existingIdx !== undefined) {
      const prev = nextShots[existingIdx]!
      nextShots[existingIdx] = {
        ...prev,
        number: shotNum,
        ...(plan.sceneId ? { sceneId: plan.sceneId } : {}),
        description: prev.description || item.notes || item.label,
        size: item.shotSize || prev.size || 'Medium',
        angle: item.cameraRig === 'overhead' ? 'Overhead' : prev.angle || 'Eye level',
        movement,
        lens: item.lens || prev.lens || '35mm',
        equipment: equipment || prev.equipment,
        notes: item.notes ?? prev.notes,
      }
    } else {
      const newShotId = makeId()
      const created: Shot = {
        id: newShotId,
        number: shotNum,
        ...(plan.sceneId ? { sceneId: plan.sceneId } : {}),
        description: item.notes?.trim() || item.label,
        size: item.shotSize || 'Medium',
        angle: item.cameraRig === 'overhead' ? 'Overhead' : 'Eye level',
        movement,
        lens: item.lens || '35mm',
        equipment,
        notes: item.notes?.trim() || '',
      }
      shotIndexById.set(newShotId, nextShots.length)
      nextShots.push(created)
      updatedItems[i] = { ...item, shotId: newShotId, shotNumber: shotNum }
    }
  }

  const commands: AtomicCommand[] = []
  if (createdList) {
    const newList: ShotList = {
      id: shotListId,
      name: `${plan.name} — Shots`,
      shots: nextShots,
    }
    commands.push({ type: 'add-shot-list', shotList: newList })
  } else {
    commands.push({
      type: 'update-shot-list',
      shotListId,
      patch: { shots: nextShots },
    })
  }
  commands.push({
    type: 'update-floor-plan',
    floorPlanId: plan.id,
    patch: {
      shotListId,
      items: updatedItems,
    },
  })

  return { commands, shotListId, syncedCount, createdList }
}

/** Pull shots from a ShotList into the diagram as camera setups (skipping shots already placed). */
export function buildPullFromShotListPatch(
  plan: FloorPlan,
  shotList: ShotList,
  makeId: () => string,
): { items: FloorPlanItem[]; addedCount: number } {
  const linkedShotIds = new Set(
    plan.items.filter((item) => item.kind === 'camera' && item.shotId).map((item) => item.shotId!),
  )
  const candidateShots = shotList.shots.filter((shot) => {
    if (linkedShotIds.has(shot.id)) return false
    if (plan.sceneId && shot.sceneId && shot.sceneId !== plan.sceneId) return false
    return true
  })

  let existingCams = plan.items.filter((item) => item.kind === 'camera').length
  const added: FloorPlanItem[] = []
  for (let i = 0; i < candidateShots.length; i += 1) {
    const shot = candidateShots[i]!
    const col = i % 4
    const row = Math.floor(i / 4)
    const pos = clampToPlan(140 + col * 140, plan.height - 110 - row * 100, plan.width, plan.height)
    const cam = createFloorPlanItem('camera', existingCams, pos.x, pos.y, makeId(), {
      label: shot.description ? `${shot.number} ${shot.description.slice(0, 22)}` : `Shot ${shot.number}`,
      cameraRig: shot.angle.toLowerCase() === 'overhead' ? 'overhead' : shotMovementToRig(shot.movement),
    })
    cam.shotId = shot.id
    cam.shotNumber = shot.number
    cam.shotSize = shot.size
    cam.lens = shot.lens || '35mm'
    cam.fovDeg = lensToFovDeg(cam.lens)
    cam.rotation = 270
    if (shot.notes) cam.notes = shot.notes
    added.push(cam)
    existingCams += 1
  }

  return {
    items: [...plan.items, ...added],
    addedCount: added.length,
  }
}

export function formatRigLabel(rig?: CameraRigKind): string {
  switch (rig) {
    case 'dolly':
      return 'Dolly'
    case 'steadicam':
      return 'Steadicam'
    case 'handheld':
      return 'Handheld'
    case 'crane':
      return 'Crane / Jib'
    case 'drone':
      return 'Drone'
    case 'overhead':
      return 'Overhead'
    case 'tripod':
    default:
      return 'Tripod'
  }
}

export function formatLightKindLabel(kind?: LightFixtureKind): string {
  switch (kind) {
    case 'led-panel':
      return 'LED Panel'
    case 'softbox':
      return 'Softbox'
    case 'tube':
      return 'Tube'
    case 'practical':
      return 'Practical'
    case 'sun':
      return 'Sun / HMI'
    case 'bounce':
      return 'Bounce'
    case 'flag':
      return 'Flag / Floppy'
    case 'silk':
      return 'Silk / Diff'
    case 'fresnel':
    default:
      return 'Fresnel'
  }
}

export function formatPropShapeLabel(shape?: PropShapeKind): string {
  switch (shape) {
    case 'table':
      return 'Table'
    case 'chair':
      return 'Chair'
    case 'couch':
      return 'Couch'
    case 'bed':
      return 'Bed'
    case 'vehicle':
      return 'Vehicle'
    case 'tree':
      return 'Tree / Foliage'
    case 'box':
    default:
      return 'Prop box'
  }
}

/** Export a standalone black-on-white SVG string for a 2D Shot Designer diagram. */
export function floorPlanToSvg(
  plan: FloorPlan,
  heading?: string,
  options?: { layers?: FloorPlanLayers; progress?: number },
): string {
  const w = Math.max(100, Math.round(plan.width))
  const h = Math.max(100, Math.round(plan.height))
  const headerH = heading ? 36 : 0
  const totalH = h + headerH
  const layers = resolveLayers(options?.layers ?? plan.layers)
  const poses = evaluatePlanPoses(plan, options?.progress ?? 0)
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

  if (layers.grid) {
    for (let gx = 50; gx < w; gx += 50) {
      parts.push(`<line x1="${gx}" y1="0" x2="${gx}" y2="${h}" stroke="rgb(225,225,225)" stroke-width="0.75" />`)
    }
    for (let gy = 50; gy < h; gy += 50) {
      parts.push(`<line x1="0" y1="${gy}" x2="${w}" y2="${gy}" stroke="rgb(225,225,225)" stroke-width="0.75" />`)
    }
  }

  // 180-degree line of action
  if (layers.axis180) {
    const axis = computeAxis180(plan, poses)
    if (axis) {
      parts.push(
        `<line x1="${r1(axis.start.x)}" y1="${r1(axis.start.y)}" x2="${r1(axis.end.x)}" y2="${r1(axis.end.y)}" stroke="rgb(90,90,90)" stroke-width="1.25" stroke-dasharray="8 6" />`,
      )
    }
  }

  // Motion paths under items
  if (layers.paths) {
    for (const item of plan.items) {
      if (!isItemVisibleInLayers(item, layers) || !item.path || item.path.length === 0) continue
      const pts = [`${r1(item.x)},${r1(item.y)}`, ...item.path.map((wp) => `${r1(wp.x)},${r1(wp.y)}`)].join(' ')
      parts.push(`<polyline points="${pts}" fill="none" stroke="rgb(60,60,60)" stroke-width="1.5" stroke-dasharray="5 4" />`)
      item.path.forEach((wp, idx) => {
        const markLabel = escapeXml(wp.label || `M${idx + 1}`)
        parts.push(`<circle cx="${r1(wp.x)}" cy="${r1(wp.y)}" r="7" fill="rgb(255,255,255)" stroke="rgb(0,0,0)" stroke-width="1.25" />`)
        parts.push(`<text x="${r1(wp.x)}" y="${r1(wp.y + 3.5)}" text-anchor="middle" font-size="8" font-weight="700" fill="rgb(0,0,0)">${markLabel}</text>`)
      })
    }
  }

  for (const item of plan.items) {
    if (!isItemVisibleInLayers(item, layers)) continue
    const pose = poses.get(item.id)
    const renderedItem: FloorPlanItem = pose
      ? { ...item, x: pose.x, y: pose.y, rotation: pose.rotation }
      : item
    parts.push(renderSvgItem(renderedItem, layers))
  }

  parts.push('</g>', '</svg>')
  return parts.join('\n')
}

function renderSvgItem(item: FloorPlanItem, layers: Required<FloorPlanLayers>): string {
  const label = escapeXml(item.label)
  const showLabel = layers.labels && item.label.trim().length > 0

  if (item.kind === 'wall') {
    const len = item.length ?? 140
    const { start, end } = segmentEndpoints(item.x, item.y, item.rotation, len)
    return [
      `<g>`,
      `<line x1="${r1(start.x)}" y1="${r1(start.y)}" x2="${r1(end.x)}" y2="${r1(end.y)}" stroke="rgb(0,0,0)" stroke-width="6" stroke-linecap="square" />`,
      showLabel ? `<text x="${r1(item.x)}" y="${r1(item.y - 10)}" text-anchor="middle" font-size="11" fill="rgb(0,0,0)">${label}</text>` : '',
      `</g>`,
    ].join('')
  }

  if (item.kind === 'door') {
    const geom = doorGeometry(item)
    return [
      `<g>`,
      `<line x1="${r1(geom.hinge.x)}" y1="${r1(geom.hinge.y)}" x2="${r1(geom.latch.x)}" y2="${r1(geom.latch.y)}" stroke="rgb(130,130,130)" stroke-width="1.5" stroke-dasharray="4 3" />`,
      `<line x1="${r1(geom.hinge.x)}" y1="${r1(geom.hinge.y)}" x2="${r1(geom.openTip.x)}" y2="${r1(geom.openTip.y)}" stroke="rgb(0,0,0)" stroke-width="3" />`,
      `<path d="M ${r1(geom.latch.x)} ${r1(geom.latch.y)} A ${r1(geom.radius)} ${r1(geom.radius)} 0 0 ${geom.sweepFlag} ${r1(geom.openTip.x)} ${r1(geom.openTip.y)}" fill="none" stroke="rgb(80,80,80)" stroke-width="1" stroke-dasharray="3 3" />`,
      `<circle cx="${r1(geom.hinge.x)}" cy="${r1(geom.hinge.y)}" r="3" fill="rgb(0,0,0)" />`,
      showLabel ? `<text x="${r1(item.x)}" y="${r1(item.y - 10)}" text-anchor="middle" font-size="11" fill="rgb(0,0,0)">${label}</text>` : '',
      `</g>`,
    ].join('')
  }

  if (item.kind === 'window') {
    const len = item.length ?? 90
    const half = len / 2
    return [
      `<g>`,
      `<g transform="translate(${r1(item.x)},${r1(item.y)}) rotate(${r1(item.rotation)})">`,
      `<rect x="${r1(-half)}" y="-4" width="${r1(len)}" height="8" fill="rgb(255,255,255)" stroke="rgb(0,0,0)" stroke-width="1.5" />`,
      `<line x1="${r1(-half)}" y1="0" x2="${r1(half)}" y2="0" stroke="rgb(0,0,0)" stroke-width="1" />`,
      `</g>`,
      showLabel ? `<text x="${r1(item.x)}" y="${r1(item.y - 10)}" text-anchor="middle" font-size="11" fill="rgb(0,0,0)">${label}</text>` : '',
      `</g>`,
    ].join('')
  }

  if (item.kind === 'camera') {
    const wedge = layers.fov ? cameraWedgePoints(item) : null
    const badge = item.shotNumber ? `[${escapeXml(item.shotNumber)}] ` : ''
    const spec = item.lens ? `${badge}${label} (${escapeXml(item.lens)})` : `${badge}${label}`
    const rigSuffix = item.cameraRig && item.cameraRig !== 'tripod' ? ` · ${escapeXml(formatRigLabel(item.cameraRig))}` : ''
    return [
      `<g>`,
      wedge
        ? `<polygon points="${r1(wedge.origin.x)},${r1(wedge.origin.y)} ${r1(wedge.left.x)},${r1(wedge.left.y)} ${r1(wedge.right.x)},${r1(wedge.right.y)}" fill="rgba(0,0,0,0.08)" stroke="rgb(60,60,60)" stroke-width="1" stroke-dasharray="4 3" />`
        : '',
      `<g transform="translate(${r1(item.x)},${r1(item.y)}) rotate(${r1(item.rotation)})">`,
      item.cameraRig === 'dolly'
        ? `<rect x="-18" y="-12" width="32" height="24" rx="2" fill="none" stroke="rgb(0,0,0)" stroke-width="1.2" stroke-dasharray="3 2" />`
        : '',
      `<rect x="-12" y="-8" width="20" height="16" rx="2" fill="rgb(0,0,0)" />`,
      `<polygon points="8,-5 16,-9 16,9 8,5" fill="rgb(0,0,0)" />`,
      `</g>`,
      showLabel ? `<text x="${r1(item.x)}" y="${r1(item.y + 24)}" text-anchor="middle" font-size="11" font-weight="700" fill="rgb(0,0,0)">${spec}${rigSuffix}</text>` : '',
      `</g>`,
    ].join('')
  }

  if (item.kind === 'light') {
    const beam = lightBeamPoints(item)
    const kind = item.lightKind ?? 'fresnel'
    const len = item.length ?? 56
    let fixtureMarkup = ''
    if (kind === 'flag' || kind === 'bounce' || kind === 'silk') {
      const half = len / 2
      const dash = kind === 'silk' ? ' stroke-dasharray="4 3"' : ''
      const width = kind === 'flag' ? 5 : 3
      fixtureMarkup = `<line x1="0" y1="${r1(-half)}" x2="0" y2="${r1(half)}" stroke="rgb(0,0,0)" stroke-width="${width}"${dash} />`
    } else if (kind === 'softbox' || kind === 'led-panel') {
      fixtureMarkup = [
        `<rect x="-8" y="-13" width="14" height="26" fill="rgb(255,255,255)" stroke="rgb(0,0,0)" stroke-width="2" />`,
        `<line x1="6" y1="-13" x2="12" y2="-16" stroke="rgb(0,0,0)" stroke-width="1.5" />`,
        `<line x1="6" y1="13" x2="12" y2="16" stroke="rgb(0,0,0)" stroke-width="1.5" />`,
      ].join('')
    } else if (kind === 'tube') {
      const half = len / 2
      fixtureMarkup = `<rect x="-4" y="${r1(-half)}" width="8" height="${r1(len)}" rx="4" fill="rgb(255,255,255)" stroke="rgb(0,0,0)" stroke-width="1.8" />`
    } else {
      fixtureMarkup = [
        `<circle cx="0" cy="0" r="10" fill="rgb(255,255,255)" stroke="rgb(0,0,0)" stroke-width="2" />`,
        `<line x1="12" y1="-6" x2="24" y2="-10" stroke="rgb(0,0,0)" stroke-width="1.5" />`,
        `<line x1="13" y1="0" x2="26" y2="0" stroke="rgb(0,0,0)" stroke-width="1.5" />`,
        `<line x1="12" y1="6" x2="24" y2="10" stroke="rgb(0,0,0)" stroke-width="1.5" />`,
      ].join('')
    }
    return [
      `<g>`,
      beam
        ? `<polygon points="${r1(beam.origin.x)},${r1(beam.origin.y)} ${r1(beam.left.x)},${r1(beam.left.y)} ${r1(beam.right.x)},${r1(beam.right.y)}" fill="rgba(0,0,0,0.05)" stroke="rgb(110,110,110)" stroke-width="0.9" stroke-dasharray="3 3" />`
        : '',
      `<g transform="translate(${r1(item.x)},${r1(item.y)}) rotate(${r1(item.rotation)})">${fixtureMarkup}</g>`,
      showLabel ? `<text x="${r1(item.x)}" y="${r1(item.y + 24)}" text-anchor="middle" font-size="11" fill="rgb(0,0,0)">${label}</text>` : '',
      `</g>`,
    ].join('')
  }

  if (item.kind === 'actor') {
    const seated = item.stance === 'seated'
    return [
      `<g>`,
      `<g transform="translate(${r1(item.x)},${r1(item.y)}) rotate(${r1(item.rotation)})">`,
      `<ellipse cx="-2" cy="0" rx="${seated ? 10 : 8}" ry="16" fill="rgb(245,245,245)" stroke="rgb(0,0,0)" stroke-width="1.8" />`,
      `<circle cx="1" cy="0" r="8" fill="rgb(255,255,255)" stroke="rgb(0,0,0)" stroke-width="2" />`,
      `<polygon points="8,-4 17,0 8,4" fill="rgb(0,0,0)" />`,
      `</g>`,
      showLabel ? `<text x="${r1(item.x)}" y="${r1(item.y + 27)}" text-anchor="middle" font-size="11" font-weight="600" fill="rgb(0,0,0)">${label}</text>` : '',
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
      showLabel ? `<text x="${r1(item.x)}" y="${r1(item.y - 10)}" text-anchor="middle" font-size="11" fill="rgb(0,0,0)">${label}</text>` : '',
      `</g>`,
    ].join('')
  }

  if (item.kind === 'note') {
    const w = item.width ?? 120
    const h = item.height ?? 36
    return [
      `<g>`,
      `<g transform="translate(${r1(item.x)},${r1(item.y)}) rotate(${r1(item.rotation)})">`,
      `<rect x="${r1(-w / 2)}" y="${r1(-h / 2)}" width="${r1(w)}" height="${r1(h)}" rx="4" fill="rgb(250,250,250)" stroke="rgb(80,80,80)" stroke-width="1" stroke-dasharray="3 2" />`,
      `<text x="0" y="4" text-anchor="middle" font-size="10" fill="rgb(0,0,0)">${label}</text>`,
      `</g>`,
      `</g>`,
    ].join('')
  }

  // prop
  const shape = item.propShape ?? 'box'
  const pw = item.width ?? 32
  const ph = item.height ?? 32
  const propBody =
    shape === 'tree'
      ? `<circle cx="0" cy="0" r="${r1(Math.min(pw, ph) / 2)}" fill="rgb(240,240,240)" stroke="rgb(0,0,0)" stroke-width="1.5" stroke-dasharray="5 3" />`
      : shape === 'vehicle'
        ? `<rect x="${r1(-pw / 2)}" y="${r1(-ph / 2)}" width="${r1(pw)}" height="${r1(ph)}" rx="10" fill="rgb(240,240,240)" stroke="rgb(0,0,0)" stroke-width="1.8" /><line x1="${r1(pw * 0.18)}" y1="${r1(-ph / 2 + 4)}" x2="${r1(pw * 0.18)}" y2="${r1(ph / 2 - 4)}" stroke="rgb(0,0,0)" stroke-width="1.2" />`
        : `<rect x="${r1(-pw / 2)}" y="${r1(-ph / 2)}" width="${r1(pw)}" height="${r1(ph)}" rx="3" fill="rgb(240,240,240)" stroke="rgb(0,0,0)" stroke-width="1.5" />`

  return [
    `<g>`,
    `<g transform="translate(${r1(item.x)},${r1(item.y)}) rotate(${r1(item.rotation)})">${propBody}</g>`,
    showLabel ? `<text x="${r1(item.x)}" y="${r1(item.y + ph / 2 + 14)}" text-anchor="middle" font-size="11" fill="rgb(0,0,0)">${label}</text>` : '',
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
      fileName: reportFileName(projectTitle, `shot diagram ${planName}`, 'svg'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

/** Rasterize a standalone SVG diagram to a crisp 2x PNG image and save it. */
export async function saveFloorPlanPng(
  svg: string,
  width: number,
  height: number,
  projectTitle: string,
  planName: string,
): Promise<'saved' | 'aborted'> {
  const scale = 2
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Failed to render diagram SVG for PNG export.'))
      el.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(200, Math.round(width * scale))
    canvas.height = Math.max(200, Math.round(height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D context unavailable.')
    ctx.fillStyle = 'rgb(255,255,255)'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((out) => (out ? resolve(out) : reject(new Error('PNG encoding failed.'))), 'image/png')
    })
    await fileSave(pngBlob, {
      description: copy.fullName,
      extensions: ['.png'],
      mimeTypes: ['image/png'],
      id: 'avps-floor-plan-png',
      fileName: reportFileName(projectTitle, `shot diagram ${planName}`, 'png'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Convert two arbitrary endpoints into centered segment geometry (x, y, rotation, length). */
export function endpointsToSegment(
  start: PlanPoint,
  end: PlanPoint,
): { x: number; y: number; rotation: number; length: number } {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const length = Math.max(20, Math.round(Math.hypot(dx, dy)))
  const rotation = Math.round(angleBetween(start, end))
  return {
    x: Math.round((start.x + end.x) / 2),
    y: Math.round((start.y + end.y) / 2),
    rotation,
    length,
  }
}

/** Magnetically snap a dragged endpoint to nearby wall/door/window corners. */
export function snapToWallEndpoints(
  point: PlanPoint,
  items: readonly FloorPlanItem[],
  excludeId?: string,
  threshold = 14,
): PlanPoint {
  let best = point
  let bestDist = threshold
  for (const item of items) {
    if (item.id === excludeId) continue
    if (item.kind !== 'wall' && item.kind !== 'door' && item.kind !== 'window') continue
    const { start, end } = segmentEndpoints(item.x, item.y, item.rotation, item.length ?? 140)
    for (const candidate of [start, end]) {
      const dist = Math.hypot(candidate.x - point.x, candidate.y - point.y)
      if (dist < bestDist) {
        bestDist = dist
        best = { x: Math.round(candidate.x), y: Math.round(candidate.y) }
      }
    }
  }
  return best
}

/** Find the closest standard cinema focal length for a given horizontal FOV in degrees. */
export function nearestLensForFov(fovDeg: number): string {
  let bestLens: string = DESIGNER_LENSES[4]
  let bestDiff = Infinity
  for (const lens of DESIGNER_LENSES) {
    const diff = Math.abs(lensToFovDeg(lens) - fovDeg)
    if (diff < bestDiff) {
      bestDiff = diff
      bestLens = lens
    }
  }
  return bestLens
}

/** Compute updated camera FOV angle, throw range, and closest cinema lens from dragging an FOV corner. */
export function fovFromDragPoint(
  cam: Pick<FloorPlanItem, 'x' | 'y' | 'rotation'>,
  dragPt: PlanPoint,
): { fovDeg: number; fovRange: number; lens: string } {
  const dist = Math.hypot(dragPt.x - cam.x, dragPt.y - cam.y)
  const fovRange = Math.max(45, Math.min(500, Math.round(dist)))
  const ptAngle = angleBetween(cam, dragPt)
  const halfAngle = Math.abs(shortestAngleDelta(cam.rotation, ptAngle))
  const fovDeg = Math.max(10, Math.min(140, Math.round(halfAngle * 2)))
  return { fovDeg, fovRange, lens: nearestLensForFov(fovDeg) }
}

/** Compute updated light beam angle & throw range from dragging a beam edge handle. */
export function beamFromDragPoint(
  light: Pick<FloorPlanItem, 'x' | 'y' | 'rotation'>,
  dragPt: PlanPoint,
): { beamDeg: number; beamRange: number } {
  const dist = Math.hypot(dragPt.x - light.x, dragPt.y - light.y)
  const beamRange = Math.max(35, Math.min(400, Math.round(dist)))
  const ptAngle = angleBetween(light, dragPt)
  const halfAngle = Math.abs(shortestAngleDelta(light.rotation, ptAngle))
  const beamDeg = Math.max(10, Math.min(150, Math.round(halfAngle * 2)))
  return { beamDeg, beamRange }
}

/** Zoom a viewBox smoothly while keeping anchorPlanPt stationary under the cursor/pinch center. */
export function zoomViewportAroundPoint(
  currentPan: PlanPoint,
  currentZoom: number,
  nextZoomRaw: number,
  anchorFrac: { fx: number; fy: number },
  planW: number,
  planH: number,
): { pan: PlanPoint; zoom: number } {
  const nextZoom = Math.max(0.5, Math.min(3.5, Math.round(nextZoomRaw * 100) / 100))
  const oldW = planW / currentZoom
  const oldH = planH / currentZoom
  const newW = planW / nextZoom
  const newH = planH / nextZoom
  const anchorPlanX = currentPan.x + anchorFrac.fx * oldW
  const anchorPlanY = currentPan.y + anchorFrac.fy * oldH
  const rawPanX = anchorPlanX - anchorFrac.fx * newW
  const rawPanY = anchorPlanY - anchorFrac.fy * newH
  return {
    zoom: nextZoom,
    pan: {
      x: Math.max(-planW * 0.45, Math.min(planW * 0.85, rawPanX)),
      y: Math.max(-planH * 0.45, Math.min(planH * 0.85, rawPanY)),
    },
  }
}

/** Translate moved items and automatically carry any cameras with followTargetId attached to them. */
export function applyMoveWithFollowers(
  items: readonly FloorPlanItem[],
  movedIds: ReadonlySet<string>,
  dx: number,
  dy: number,
  planW: number,
  planH: number,
): FloorPlanItem[] {
  const effectiveIds = new Set<string>(movedIds)
  for (const item of items) {
    if (item.followTargetId && movedIds.has(item.followTargetId) && !item.locked) {
      effectiveIds.add(item.id)
    }
  }
  return items.map((item) => {
    if (!effectiveIds.has(item.id)) return item
    const clamped = clampToPlan(item.x + dx, item.y + dy, planW, planH)
    return { ...item, x: clamped.x, y: clamped.y }
  })
}

export type CoverageTemplateId =
  | 'ots-two-person'
  | 'master-singles'
  | 'diner-booth'
  | 'walk-and-talk'
  | 'car-interior'

export interface CoverageTemplateDef {
  id: CoverageTemplateId
  name: string
  description: string
}

export const COVERAGE_TEMPLATES: readonly CoverageTemplateDef[] = [
  {
    id: 'ots-two-person',
    name: '2-Person OTS (Shot-Reverse-Shot)',
    description: 'Two actors facing off with matching over-the-shoulder cameras respecting the 180° line.',
  },
  {
    id: 'master-singles',
    name: 'Master + Singles + Key Light',
    description: 'Wide 24mm master plus two 50mm singles and a soft key/backlight setup.',
  },
  {
    id: 'diner-booth',
    name: 'Diner Booth / Table Scene',
    description: 'Table, two seated actors, window key motivation, and 3-camera booth coverage.',
  },
  {
    id: 'walk-and-talk',
    name: 'Walk & Talk Dolly Track',
    description: 'Two walking actors with motion marks and a tracking dolly camera auto-aimed at the lead.',
  },
  {
    id: 'car-interior',
    name: 'Car Interior (Hood + French OTS)',
    description: 'Vehicle silhouette, driver & passenger, hood-mount two-shot, and side OTS cameras.',
  },
]

/** Build ready-to-tweak filmmaking coverage setups centered around (centerX, centerY). */
export function createTemplateItems(
  templateId: CoverageTemplateId,
  centerX: number,
  centerY: number,
  makeId: () => string,
  existingItems: readonly FloorPlanItem[],
): FloorPlanItem[] {
  const count = (kind: FloorPlanItemKind) => existingItems.filter((item) => item.kind === kind).length
  const cx = Math.round(centerX)
  const cy = Math.round(centerY)

  if (templateId === 'ots-two-person') {
    const a1Id = makeId()
    const a2Id = makeId()
    const actor1: FloorPlanItem = {
      ...createFloorPlanItem('actor', count('actor'), cx - 100, cy, a1Id, { label: 'Actor A', color: 'amber' }),
      rotation: 0,
    }
    const actor2: FloorPlanItem = {
      ...createFloorPlanItem('actor', count('actor') + 1, cx + 100, cy, a2Id, { label: 'Actor B', color: 'teal' }),
      rotation: 180,
    }
    const cam1: FloorPlanItem = {
      ...createFloorPlanItem('camera', count('camera'), cx - 155, cy + 75, makeId(), { label: 'OTS B', color: 'blue' }),
      lens: '50mm',
      fovDeg: 40,
      shotSize: 'Over the shoulder',
      rotation: Math.round(angleBetween({ x: cx - 155, y: cy + 75 }, actor2)),
      trackTargetId: a2Id,
      followTargetId: a1Id,
    }
    const cam2: FloorPlanItem = {
      ...createFloorPlanItem('camera', count('camera') + 1, cx + 155, cy + 75, makeId(), { label: 'OTS A', color: 'green' }),
      lens: '50mm',
      fovDeg: 40,
      shotSize: 'Over the shoulder',
      rotation: Math.round(angleBetween({ x: cx + 155, y: cy + 75 }, actor1)),
      trackTargetId: a1Id,
      followTargetId: a2Id,
    }
    return [actor1, actor2, cam1, cam2]
  }

  if (templateId === 'master-singles') {
    const a1Id = makeId()
    const a2Id = makeId()
    const actor1: FloorPlanItem = {
      ...createFloorPlanItem('actor', count('actor'), cx - 90, cy - 20, a1Id, { label: 'Actor A', color: 'amber' }),
      rotation: 0,
    }
    const actor2: FloorPlanItem = {
      ...createFloorPlanItem('actor', count('actor') + 1, cx + 90, cy - 20, a2Id, { label: 'Actor B', color: 'teal' }),
      rotation: 180,
    }
    const master: FloorPlanItem = {
      ...createFloorPlanItem('camera', count('camera'), cx, cy + 160, makeId(), { label: 'Master', color: 'blue' }),
      lens: '24mm',
      fovDeg: 69,
      fovRange: 200,
      shotSize: 'Wide',
      rotation: 270,
    }
    const singleA: FloorPlanItem = {
      ...createFloorPlanItem('camera', count('camera') + 1, cx + 85, cy + 100, makeId(), { label: 'Single A', color: 'green' }),
      lens: '50mm',
      fovDeg: 40,
      shotSize: 'Close-up',
      rotation: Math.round(angleBetween({ x: cx + 85, y: cy + 100 }, actor1)),
      trackTargetId: a1Id,
    }
    const singleB: FloorPlanItem = {
      ...createFloorPlanItem('camera', count('camera') + 2, cx - 85, cy + 100, makeId(), { label: 'Single B', color: 'amber' }),
      lens: '50mm',
      fovDeg: 40,
      shotSize: 'Close-up',
      rotation: Math.round(angleBetween({ x: cx - 85, y: cy + 100 }, actor2)),
      trackTargetId: a2Id,
    }
    const keyLight: FloorPlanItem = {
      ...createFloorPlanItem('light', count('light'), cx - 165, cy - 120, makeId(), { lightKind: 'softbox', label: 'Key Softbox' }),
      rotation: 32,
      colorTemp: 'daylight',
    }
    const backLight: FloorPlanItem = {
      ...createFloorPlanItem('light', count('light') + 1, cx + 150, cy - 130, makeId(), { lightKind: 'fresnel', label: 'Rim / Hair' }),
      rotation: 140,
      colorTemp: 'tungsten',
    }
    return [actor1, actor2, master, singleA, singleB, keyLight, backLight]
  }

  if (templateId === 'diner-booth') {
    const a1Id = makeId()
    const a2Id = makeId()
    const table: FloorPlanItem = {
      ...createFloorPlanItem('prop', count('prop'), cx, cy, makeId(), { propShape: 'table', label: 'Booth Table' }),
      width: 96,
      height: 54,
    }
    const win: FloorPlanItem = {
      ...createFloorPlanItem('window', count('window'), cx - 150, cy, makeId(), { label: 'Diner Window' }),
      rotation: 90,
      length: 120,
    }
    const actor1: FloorPlanItem = {
      ...createFloorPlanItem('actor', count('actor'), cx, cy - 58, a1Id, { label: 'Guest A', color: 'amber' }),
      rotation: 90,
      stance: 'seated',
    }
    const actor2: FloorPlanItem = {
      ...createFloorPlanItem('actor', count('actor') + 1, cx, cy + 58, a2Id, { label: 'Guest B', color: 'purple' }),
      rotation: 270,
      stance: 'seated',
    }
    const twoShot: FloorPlanItem = {
      ...createFloorPlanItem('camera', count('camera'), cx + 165, cy, makeId(), { label: 'Profile 2-Shot', color: 'blue' }),
      lens: '35mm',
      fovDeg: 54,
      shotSize: 'Two-shot',
      rotation: 180,
    }
    const singleA: FloorPlanItem = {
      ...createFloorPlanItem('camera', count('camera') + 1, cx + 90, cy + 70, makeId(), { label: 'CU Guest A', color: 'green' }),
      lens: '85mm',
      fovDeg: 24,
      shotSize: 'Close-up',
      rotation: Math.round(angleBetween({ x: cx + 90, y: cy + 70 }, actor1)),
      trackTargetId: a1Id,
    }
    const sunKey: FloorPlanItem = {
      ...createFloorPlanItem('light', count('light'), cx - 220, cy - 10, makeId(), { lightKind: 'sun', label: 'Window Key' }),
      rotation: 4,
      colorTemp: 'daylight',
    }
    return [win, table, actor1, actor2, twoShot, singleA, sunKey]
  }

  if (templateId === 'walk-and-talk') {
    const a1Id = makeId()
    const a2Id = makeId()
    const actor1: FloorPlanItem = {
      ...createFloorPlanItem('actor', count('actor'), cx - 180, cy - 26, a1Id, { label: 'Lead A', color: 'amber' }),
      rotation: 0,
      path: [{ id: makeId(), x: cx + 180, y: cy - 26, t: 1, label: 'M1' }],
    }
    const actor2: FloorPlanItem = {
      ...createFloorPlanItem('actor', count('actor') + 1, cx - 180, cy + 26, a2Id, { label: 'Lead B', color: 'teal' }),
      rotation: 0,
      path: [{ id: makeId(), x: cx + 180, y: cy + 26, t: 1, label: 'M1' }],
    }
    const dollyCam: FloorPlanItem = {
      ...createFloorPlanItem('camera', count('camera'), cx - 80, cy + 115, makeId(), {
        label: 'Lead Dolly',
        cameraRig: 'dolly',
        color: 'blue',
      }),
      lens: '35mm',
      fovDeg: 54,
      shotSize: 'Two-shot',
      rotation: 250,
      trackTargetId: a1Id,
      path: [{ id: makeId(), x: cx + 260, y: cy + 115, t: 1, label: 'M1' }],
    }
    return [actor1, actor2, dollyCam]
  }

  // car-interior
  const driverId = makeId()
  const passId = makeId()
  const car: FloorPlanItem = {
    ...createFloorPlanItem('prop', count('prop'), cx, cy, makeId(), { propShape: 'vehicle', label: 'Picture Car' }),
    width: 190,
    height: 92,
  }
  const driver: FloorPlanItem = {
    ...createFloorPlanItem('actor', count('actor'), cx + 12, cy - 20, driverId, { label: 'Driver', color: 'amber' }),
    rotation: 0,
    stance: 'seated',
  }
  const passenger: FloorPlanItem = {
    ...createFloorPlanItem('actor', count('actor') + 1, cx + 12, cy + 20, passId, { label: 'Passenger', color: 'teal' }),
    rotation: 0,
    stance: 'seated',
  }
  const hoodMount: FloorPlanItem = {
    ...createFloorPlanItem('camera', count('camera'), cx + 125, cy, makeId(), { label: 'Hood 2-Shot', color: 'blue' }),
    lens: '24mm',
    fovDeg: 69,
    shotSize: 'Two-shot',
    rotation: 180,
  }
  const sideOts: FloorPlanItem = {
    ...createFloorPlanItem('camera', count('camera') + 1, cx + 32, cy + 88, makeId(), { label: 'Driver Single', color: 'green' }),
    lens: '50mm',
    fovDeg: 40,
    shotSize: 'Close-up',
    rotation: 260,
    trackTargetId: driverId,
  }
  return [car, driver, passenger, hoodMount, sideOts]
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
