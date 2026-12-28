import { useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { FloorPlanItem, FloorPlanLayers, LightColorTemp, MotionWaypoint, ShotDesignerColor } from '../model'
import { getMedia } from '../store/db'
import {
  cameraWedgePoints,
  doorGeometry,
  lightBeamPoints,
  segmentEndpoints,
  type Axis180Line,
  type EvaluatedPose,
} from '../visual/floorplan'

function colorTokenVar(color?: ShotDesignerColor): string {
  switch (color) {
    case 'blue':
      return 'var(--sd-blue)'
    case 'green':
      return 'var(--sd-green)'
    case 'amber':
      return 'var(--sd-amber)'
    case 'red':
      return 'var(--sd-red)'
    case 'purple':
      return 'var(--sd-purple)'
    case 'teal':
      return 'var(--sd-teal)'
    case 'slate':
    default:
      return 'var(--sd-slate)'
  }
}

function lightTempTokenVar(temp?: LightColorTemp): string {
  switch (temp) {
    case 'daylight':
      return 'var(--sd-light-daylight)'
    case 'tungsten':
      return 'var(--sd-light-tungsten)'
    case 'warm':
      return 'var(--sd-light-warm)'
    case 'cool':
      return 'var(--sd-light-cool)'
    case 'negative':
      return 'var(--sd-light-negative)'
    case 'neutral':
    default:
      return 'var(--sd-light-neutral)'
  }
}

/** Loads a blueprint image from IndexedDB and renders it as an SVG <image> underlay. */
export function BlueprintSvgImage({
  hash,
  width,
  height,
  opacity,
}: {
  hash: string | undefined
  width: number
  height: number
  opacity: number
}) {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!hash) return
    let cancel = false
    let active: string | null = null
    getMedia(hash)
      .then((item) => {
        if (!item) return
        const next = URL.createObjectURL(new Blob([item.data], { type: item.mime }))
        if (cancel) {
          URL.revokeObjectURL(next)
          return
        }
        active = next
        setUrl(next)
      })
      .catch(() => undefined)
    return () => {
      cancel = true
      if (active) URL.revokeObjectURL(active)
      setUrl(null)
    }
  }, [hash])

  if (!hash || !url) return null
  return (
    <image
      href={url}
      x={0}
      y={0}
      width={width}
      height={height}
      preserveAspectRatio="xMidYMid meet"
      opacity={opacity}
      className="sd-blueprint-img"
    />
  )
}

/** Renders the 180-degree line of action between two actors. */
export function Axis180Overlay({ axis }: { axis: Axis180Line }) {
  const midX = (axis.a.x + axis.b.x) / 2
  const midY = (axis.a.y + axis.b.y) / 2
  return (
    <g className="sd-axis-180" pointerEvents="none">
      <line x1={axis.start.x} y1={axis.start.y} x2={axis.end.x} y2={axis.end.y} className="sd-axis-line" />
      <rect x={midX - 28} y={midY - 18} width={56} height={16} rx={8} className="sd-axis-pill" />
      <text x={midX} y={midY - 7} textAnchor="middle" className="sd-axis-text">
        180° LINE
      </text>
    </g>
  )
}

/** Renders an item's motion path polyline and interactive draggable waypoint marks. */
export function MotionPathOverlay({
  item,
  isSelected,
  dragWaypoint,
  onWaypointPointerDown,
}: {
  item: FloorPlanItem
  isSelected: boolean
  dragWaypoint: { itemId: string; waypointId: string; x: number; y: number } | null
  onWaypointPointerDown: (item: FloorPlanItem, wp: MotionWaypoint, event: ReactPointerEvent<SVGGElement>) => void
}) {
  const path = item.path
  if (!path || path.length === 0) return null

  const resolvedPoints = path.map((wp) =>
    dragWaypoint && dragWaypoint.itemId === item.id && dragWaypoint.waypointId === wp.id
      ? { ...wp, x: dragWaypoint.x, y: dragWaypoint.y }
      : wp,
  )
  const polyPoints = [
    `${item.x},${item.y}`,
    ...resolvedPoints.map((wp) => `${wp.x},${wp.y}`),
  ].join(' ')
  const strokeColor = item.color ? colorTokenVar(item.color) : 'var(--sd-path-stroke)'

  return (
    <g className="sd-motion-path" data-selected={isSelected ? 'true' : 'false'}>
      <polyline points={polyPoints} className="sd-path-line" style={{ stroke: strokeColor }} />
      {resolvedPoints.map((wp, idx) => (
        <g
          key={wp.id}
          className="sd-waypoint"
          transform={`translate(${wp.x}, ${wp.y})`}
          onPointerDown={(event) => onWaypointPointerDown(item, wp, event)}
        >
          <circle r={22} className="sd-hit-target" />
          <circle r={9} className="sd-waypoint-dot" style={{ stroke: strokeColor }} />
          <text y={3.5} textAnchor="middle" className="sd-waypoint-label">
            {wp.label || `M${idx + 1}`}
          </text>
        </g>
      ))}
    </g>
  )
}

/** Renders an on-canvas rotation handle with an enlarged touch hit target. */
export function RotationHandle({
  x,
  y,
  rotation,
  onPointerDown,
}: {
  x: number
  y: number
  rotation: number
  onPointerDown: (event: ReactPointerEvent<SVGGElement>) => void
}) {
  const rad = (rotation * Math.PI) / 180
  const dist = 38
  const hx = x + Math.cos(rad) * dist
  const hy = y + Math.sin(rad) * dist
  return (
    <g className="sd-rot-handle" onPointerDown={onPointerDown}>
      <line x1={x} y1={y} x2={hx} y2={hy} className="sd-rot-stem" />
      <circle cx={hx} cy={hy} r={22} className="sd-hit-target" />
      <circle cx={hx} cy={hy} r={7} className="sd-rot-knob" />
    </g>
  )
}

/** Draggable endpoint handles for walls, doors, windows, and movement arrows. */
export function SegmentEndpointHandles({
  item,
  onEndPointerDown,
}: {
  item: FloorPlanItem
  onEndPointerDown: (end: 'start' | 'end', event: ReactPointerEvent<SVGGElement>) => void
}) {
  if (item.kind !== 'wall' && item.kind !== 'door' && item.kind !== 'window' && item.kind !== 'arrow') {
    return null
  }
  const len = item.length ?? (item.kind === 'wall' ? 160 : item.kind === 'door' ? 64 : 90)
  const { start, end } = segmentEndpoints(item.x, item.y, item.rotation, len)
  return (
    <g className="sd-endpoint-handles">
      <g className="sd-endpoint-handle" onPointerDown={(event) => onEndPointerDown('start', event)}>
        <circle cx={start.x} cy={start.y} r={22} className="sd-hit-target" />
        <circle cx={start.x} cy={start.y} r={6} className="sd-endpoint-knob" />
      </g>
      <g className="sd-endpoint-handle" onPointerDown={(event) => onEndPointerDown('end', event)}>
        <circle cx={end.x} cy={end.y} r={22} className="sd-hit-target" />
        <circle cx={end.x} cy={end.y} r={6} className="sd-endpoint-knob" />
      </g>
    </g>
  )
}

/** Draggable FOV / Light Beam corner handles to resize focal length or beam spread live on canvas. */
export function ConeResizeHandles({
  item,
  onConePointerDown,
}: {
  item: FloorPlanItem
  onConePointerDown: (event: ReactPointerEvent<SVGGElement>) => void
}) {
  const cone =
    item.kind === 'camera'
      ? cameraWedgePoints(item)
      : item.kind === 'light'
        ? lightBeamPoints(item)
        : null
  if (!cone) return null
  return (
    <g className="sd-cone-handles">
      <g className="sd-cone-handle" onPointerDown={onConePointerDown}>
        <circle cx={cone.left.x} cy={cone.left.y} r={22} className="sd-hit-target" />
        <circle cx={cone.left.x} cy={cone.left.y} r={5.5} className="sd-cone-knob" />
      </g>
      <g className="sd-cone-handle" onPointerDown={onConePointerDown}>
        <circle cx={cone.right.x} cy={cone.right.y} r={22} className="sd-hit-target" />
        <circle cx={cone.right.x} cy={cone.right.y} r={5.5} className="sd-cone-knob" />
      </g>
    </g>
  )
}

/** Live wall-drawing preview while click-dragging to draw a wall. */
export function WallDraftOverlay({
  start,
  end,
  label,
}: {
  start: { x: number; y: number }
  end: { x: number; y: number }
  label: string
}) {
  const midX = (start.x + end.x) / 2
  const midY = (start.y + end.y) / 2
  return (
    <g pointerEvents="none" aria-hidden="true">
      <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} className="sd-wall-draft" />
      <circle cx={start.x} cy={start.y} r={5} className="sd-endpoint-knob" />
      <circle cx={end.x} cy={end.y} r={5} className="sd-endpoint-knob" />
      <rect x={midX - 36} y={midY - 22} width={72} height={18} rx={9} className="sd-hud-pill" />
      <text x={midX} y={midY - 9} textAnchor="middle" className="sd-hud-text">
        {label}
      </text>
    </g>
  )
}

/** Marquee box-select rectangle while dragging on empty canvas in Select mode. */
export function MarqueeRectOverlay({
  x1,
  y1,
  x2,
  y2,
}: {
  x1: number
  y1: number
  x2: number
  y2: number
}) {
  const x = Math.min(x1, x2)
  const y = Math.min(y1, y2)
  const w = Math.abs(x2 - x1)
  const h = Math.abs(y2 - y1)
  if (w < 3 && h < 3) return null
  return <rect x={x} y={y} width={w} height={h} className="sd-marquee-rect" pointerEvents="none" />
}

/** Floating live numeric HUD badge while rotating, resizing FOV, or dragging walls. */
export function LiveHudOverlay({ x, y, text }: { x: number; y: number; text: string }) {
  const w = Math.max(64, text.length * 7.2 + 18)
  return (
    <g transform={`translate(${x}, ${y - 32})`} pointerEvents="none" aria-hidden="true">
      <rect x={-w / 2} y={-11} width={w} height={22} rx={11} className="sd-hud-pill" />
      <text y={4} textAnchor="middle" className="sd-hud-text">
        {text}
      </text>
    </g>
  )
}

export function ItemBadgesOverlay({
  item,
  castNumber,
  crossesAxis,
}: {
  item: FloorPlanItem
  castNumber?: number
  crossesAxis?: boolean
}) {
  if (item.kind === 'camera') {
    const accent = colorTokenVar(item.color ?? 'blue')
    return (
      <g pointerEvents="none" aria-hidden="true">
        {item.shotNumber ? (
          <g transform={`translate(${item.x - 16}, ${item.y - 16})`}>
            <rect x={-12} y={-8} width={24} height={15} rx={7} style={{ fill: accent }} />
            <text y={3} textAnchor="middle" className="sd-badge-text">
              {item.shotNumber}
            </text>
          </g>
        ) : null}
        {crossesAxis ? (
          <g transform={`translate(${item.x + 18}, ${item.y - 16})`}>
            <circle r={8} className="sd-axis-warn-dot" />
            <line x1={0} y1={-4} x2={0} y2={1} stroke="var(--color-print-paper)" strokeWidth={2} strokeLinecap="round" />
            <circle cx={0} cy={4} r={1.2} fill="var(--color-print-paper)" />
          </g>
        ) : null}
      </g>
    )
  }
  if (item.kind === 'actor' && castNumber !== undefined) {
    const accent = colorTokenVar(item.color ?? 'amber')
    return (
      <g transform={`translate(${item.x + 14}, ${item.y - 14})`} pointerEvents="none" aria-hidden="true">
        <circle r={8} style={{ fill: accent }} />
        <text y={3} textAnchor="middle" className="sd-badge-text">
          {castNumber}
        </text>
      </g>
    )
  }
  return null
}

/** Renders the rich Shot Designer top-down SVG graphic for any item kind. */
export function ShotDesignerItemGraphic({
  item,
  layers,
  trackTargetPose,
}: {
  item: FloorPlanItem
  layers: Required<FloorPlanLayers>
  trackTargetPose?: EvaluatedPose
}) {
  const showLabel = layers.labels && item.label.trim().length > 0

  return (
    <g aria-hidden="true">
      {renderGraphicBody(item, layers, showLabel, trackTargetPose)}
    </g>
  )
}

function renderGraphicBody(
  item: FloorPlanItem,
  layers: Required<FloorPlanLayers>,
  showLabel: boolean,
  trackTargetPose?: EvaluatedPose,
) {

  if (item.kind === 'wall') {
    const { start, end } = segmentEndpoints(item.x, item.y, item.rotation, item.length ?? 160)
    return (
      <>
        <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} className="fp-wall" />
        {showLabel ? (
          <text x={item.x} y={item.y - 12} textAnchor="middle" className="fp-label">
            {item.label}
          </text>
        ) : null}
      </>
    )
  }

  if (item.kind === 'door') {
    const geom = doorGeometry(item)
    return (
      <>
        <line x1={geom.hinge.x} y1={geom.hinge.y} x2={geom.latch.x} y2={geom.latch.y} className="fp-door-opening" />
        <line x1={geom.hinge.x} y1={geom.hinge.y} x2={geom.openTip.x} y2={geom.openTip.y} className="fp-door" />
        <path
          d={`M ${geom.latch.x} ${geom.latch.y} A ${geom.radius} ${geom.radius} 0 0 ${geom.sweepFlag} ${geom.openTip.x} ${geom.openTip.y}`}
          className="fp-door-arc"
        />
        <circle cx={geom.hinge.x} cy={geom.hinge.y} r={3.5} className="fp-solid" />
        {showLabel ? (
          <text x={item.x} y={item.y - 12} textAnchor="middle" className="fp-label">
            {item.label}
          </text>
        ) : null}
      </>
    )
  }

  if (item.kind === 'window') {
    const len = item.length ?? 90
    const half = len / 2
    return (
      <>
        <g transform={`translate(${item.x}, ${item.y}) rotate(${item.rotation})`}>
          <rect x={-half} y={-4} width={len} height={8} className="fp-window" />
          <line x1={-half} y1={0} x2={half} y2={0} className="fp-stroke" />
        </g>
        {showLabel ? (
          <text x={item.x} y={item.y - 12} textAnchor="middle" className="fp-label">
            {item.label}
          </text>
        ) : null}
      </>
    )
  }

  if (item.kind === 'camera') {
    const wedge = layers.fov ? cameraWedgePoints(item) : null
    const accent = colorTokenVar(item.color ?? 'blue')
    const rig = item.cameraRig ?? 'tripod'
    return (
      <>
        {trackTargetPose ? (
          <line
            x1={item.x}
            y1={item.y}
            x2={trackTargetPose.x}
            y2={trackTargetPose.y}
            className="sd-track-sightline"
            style={{ stroke: accent }}
          />
        ) : null}
        {wedge ? (
          <polygon
            points={`${wedge.origin.x},${wedge.origin.y} ${wedge.left.x},${wedge.left.y} ${wedge.right.x},${wedge.right.y}`}
            className="fp-fov"
            style={{ fill: accent, stroke: accent }}
          />
        ) : null}
        <g transform={`translate(${item.x}, ${item.y}) rotate(${item.rotation})`}>
          {rig === 'dolly' ? <rect x={-18} y={-13} width={34} height={26} rx={3} className="sd-rig-dolly" /> : null}
          {rig === 'steadicam' ? <circle cx={0} cy={0} r={17} className="sd-rig-ring" /> : null}
          {rig === 'crane' ? (
            <>
              <line x1={-26} y1={0} x2={-12} y2={0} className="sd-rig-boom" />
              <circle cx={-26} cy={0} r={4} className="fp-solid" />
            </>
          ) : null}
          {rig === 'drone' ? (
            <>
              <circle cx={-12} cy={-12} r={5} className="sd-rig-ring" />
              <circle cx={-12} cy={12} r={5} className="sd-rig-ring" />
              <circle cx={12} cy={-12} r={5} className="sd-rig-ring" />
              <circle cx={12} cy={12} r={5} className="sd-rig-ring" />
            </>
          ) : null}
          {rig === 'handheld' ? (
            <>
              <line x1={-6} y1={-12} x2={4} y2={-12} className="fp-stroke" />
              <line x1={-6} y1={12} x2={4} y2={12} className="fp-stroke" />
            </>
          ) : null}
          <rect x={-12} y={-8} width={20} height={16} rx={2} className="fp-camera" style={{ fill: accent }} />
          <polygon points="8,-5 16,-9 16,9 8,5" className="fp-camera" style={{ fill: accent }} />
        </g>
        {showLabel ? (
          <text x={item.x} y={item.y + 26} textAnchor="middle" className="fp-label">
            {item.lens ? `${item.label} (${item.lens})` : item.label}
          </text>
        ) : null}
      </>
    )
  }

  if (item.kind === 'light') {
    const beam = lightBeamPoints(item)
    const kind = item.lightKind ?? 'fresnel'
    const tint = lightTempTokenVar(item.colorTemp ?? 'daylight')
    const halfLen = (item.length ?? 56) / 2
    return (
      <>
        {beam ? (
          <polygon
            points={`${beam.origin.x},${beam.origin.y} ${beam.left.x},${beam.left.y} ${beam.right.x},${beam.right.y}`}
            className="sd-light-beam"
            style={{ fill: tint, stroke: tint }}
          />
        ) : null}
        <g transform={`translate(${item.x}, ${item.y}) rotate(${item.rotation})`}>
          {kind === 'flag' ? (
            <line x1={0} y1={-halfLen} x2={0} y2={halfLen} className="sd-grip-flag" />
          ) : kind === 'bounce' ? (
            <line x1={0} y1={-halfLen} x2={0} y2={halfLen} className="sd-grip-bounce" />
          ) : kind === 'silk' ? (
            <line x1={0} y1={-halfLen} x2={0} y2={halfLen} className="sd-grip-silk" />
          ) : kind === 'tube' ? (
            <rect x={-4} y={-halfLen} width={8} height={halfLen * 2} rx={4} className="fp-light" style={{ stroke: tint }} />
          ) : kind === 'softbox' || kind === 'led-panel' ? (
            <>
              <rect x={-8} y={-13} width={14} height={26} rx={2} className="fp-light" style={{ stroke: tint }} />
              <line x1={6} y1={-13} x2={12} y2={-16} className="fp-stroke" />
              <line x1={6} y1={13} x2={12} y2={16} className="fp-stroke" />
            </>
          ) : kind === 'practical' ? (
            <>
              <circle cx={0} cy={0} r={14} className="sd-practical-glow" style={{ fill: tint }} />
              <circle cx={0} cy={0} r={8} className="fp-light" style={{ stroke: tint }} />
            </>
          ) : (
            <>
              <circle cx={0} cy={0} r={10} className="fp-light" style={{ stroke: tint }} />
              <line x1={12} y1={-6} x2={24} y2={-10} className="fp-stroke" />
              <line x1={13} y1={0} x2={26} y2={0} className="fp-stroke" />
              <line x1={12} y1={6} x2={24} y2={10} className="fp-stroke" />
            </>
          )}
        </g>
        {showLabel ? (
          <text x={item.x} y={item.y + 26} textAnchor="middle" className="fp-label">
            {item.label}
          </text>
        ) : null}
      </>
    )
  }

  if (item.kind === 'actor') {
    const accent = colorTokenVar(item.color ?? 'amber')
    const seated = item.stance === 'seated'
    return (
      <>
        <g transform={`translate(${item.x}, ${item.y}) rotate(${item.rotation})`}>
          {seated ? <rect x={-14} y={-14} width={14} height={28} rx={3} className="fp-prop" /> : null}
          <ellipse cx={-2} cy={0} rx={seated ? 10 : 8} ry={16} className="sd-actor-shoulders" style={{ stroke: accent }} />
          <circle cx={1} cy={0} r={8} className="fp-actor" style={{ stroke: accent }} />
          <polygon points="8,-4 18,0 8,4" style={{ fill: accent }} />
        </g>
        {showLabel ? (
          <text x={item.x} y={item.y + 28} textAnchor="middle" className="fp-label">
            {item.label}
          </text>
        ) : null}
      </>
    )
  }

  if (item.kind === 'arrow') {
    const half = (item.length ?? 90) / 2
    return (
      <>
        <g transform={`translate(${item.x}, ${item.y}) rotate(${item.rotation})`}>
          <line x1={-half} y1={0} x2={half - 6} y2={0} className="fp-arrow" />
          <polygon points={`${half},0 ${half - 12},-6 ${half - 12},6`} className="fp-solid" />
        </g>
        {showLabel ? (
          <text x={item.x} y={item.y - 12} textAnchor="middle" className="fp-label">
            {item.label}
          </text>
        ) : null}
      </>
    )
  }

  if (item.kind === 'note') {
    const w = item.width ?? 120
    const h = item.height ?? 38
    return (
      <g transform={`translate(${item.x}, ${item.y}) rotate(${item.rotation})`}>
        <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={5} className="sd-note-box" />
        <text x={0} y={4} textAnchor="middle" className="fp-label">
          {item.label}
        </text>
      </g>
    )
  }

  // prop
  const shape = item.propShape ?? 'box'
  const pw = item.width ?? 32
  const ph = item.height ?? 32
  return (
    <>
      <g transform={`translate(${item.x}, ${item.y}) rotate(${item.rotation})`}>
        {shape === 'tree' ? (
          <>
            <circle cx={0} cy={0} r={Math.min(pw, ph) / 2} className="sd-prop-tree" />
            <circle cx={0} cy={0} r={4} className="fp-solid" />
          </>
        ) : shape === 'vehicle' ? (
          <>
            <rect x={-pw / 2} y={-ph / 2} width={pw} height={ph} rx={10} className="fp-prop" />
            <line x1={pw * 0.18} y1={-ph / 2 + 5} x2={pw * 0.18} y2={ph / 2 - 5} className="fp-stroke" />
            <line x1={-pw * 0.22} y1={-ph / 2 + 6} x2={-pw * 0.22} y2={ph / 2 - 6} className="fp-stroke" />
          </>
        ) : shape === 'couch' ? (
          <>
            <rect x={-pw / 2} y={-ph / 2} width={pw} height={ph} rx={5} className="fp-prop" />
            <rect x={-pw / 2} y={-ph / 2} width={pw} height={ph * 0.32} rx={3} className="fp-prop" />
          </>
        ) : shape === 'bed' ? (
          <>
            <rect x={-pw / 2} y={-ph / 2} width={pw} height={ph} rx={4} className="fp-prop" />
            <rect x={-pw / 2 + 6} y={-ph / 2 + 6} width={pw / 2 - 9} height={18} rx={3} className="fp-prop" />
            <rect x={3} y={-ph / 2 + 6} width={pw / 2 - 9} height={18} rx={3} className="fp-prop" />
          </>
        ) : shape === 'chair' ? (
          <>
            <rect x={-pw / 2} y={-ph / 2} width={pw} height={ph} rx={4} className="fp-prop" />
            <line x1={-pw / 2} y1={-ph / 2 + 5} x2={pw / 2} y2={-ph / 2 + 5} className="fp-stroke" />
          </>
        ) : (
          <rect x={-pw / 2} y={-ph / 2} width={pw} height={ph} rx={3} className="fp-prop" />
        )}
      </g>
      {showLabel ? (
        <text x={item.x} y={item.y + ph / 2 + 15} textAnchor="middle" className="fp-label">
          {item.label}
        </text>
      ) : null}
    </>
  )
}
