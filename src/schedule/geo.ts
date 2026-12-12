import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import type {
  GeoBoard,
  GeoBorderColor,
  GeoBubbleColor,
  GeoLink,
  GeoNode,
  GeoNodeSize,
  GeoTeam,
  Location,
  Scene,
  Schedule,
} from '../model'
import { copy } from '../ui/copy'

export const DEFAULT_GEO_WIDTH = 960
export const DEFAULT_GEO_HEIGHT = 600
export const HOME_BASE_DEFAULT_X = 640
export const HOME_BASE_DEFAULT_Y = 490
export const HOME_BASE_RADIUS = 38

export interface GeoPoint {
  x: number
  y: number
}

export interface BubbleRadii {
  rx: number
  ry: number
}

const BUBBLE_SIZES: Record<GeoNodeSize, BubbleRadii> = {
  sm: { rx: 62, ry: 30 },
  md: { rx: 80, ry: 38 },
  lg: { rx: 100, ry: 46 },
}

const DAY_COLOR_CYCLE: readonly GeoBubbleColor[] = ['amber', 'sage', 'sky', 'rose', 'lavender']

/** Return ellipse radii for a location bubble size preset. */
export function bubbleRadii(size: GeoNodeSize = 'md'): BubbleRadii {
  return BUBBLE_SIZES[size]
}

/** Build a fresh team map centered on its own blue Home base hub node. */
export function createDefaultGeoTeam(
  name: string,
  makeId: () => string,
  locationGroup?: string,
): GeoTeam {
  const trimmedGroup = locationGroup?.trim()
  return {
    id: makeId(),
    name: name.trim() || copy.geoDefaultTeamName,
    ...(trimmedGroup ? { locationGroup: trimmedGroup } : {}),
    width: DEFAULT_GEO_WIDTH,
    height: DEFAULT_GEO_HEIGHT,
    nodes: [
      {
        id: makeId(),
        kind: 'hub',
        label: copy.geoHomeBaseDefault,
        x: HOME_BASE_DEFAULT_X,
        y: HOME_BASE_DEFAULT_Y,
        color: 'sky',
      },
    ],
    links: [],
  }
}

/** Extract canonical team list from a GeoBoard (upgrading legacy single-team boards seamlessly). */
export function getGeoTeams(board: GeoBoard | undefined, makeId: () => string): GeoTeam[] {
  if (board?.teams && board.teams.length > 0) {
    return board.teams
  }
  if (board && board.nodes.length > 0) {
    return [
      {
        id: 'team-primary',
        name: copy.geoDefaultTeamName,
        width: board.width,
        height: board.height,
        nodes: board.nodes,
        links: board.links,
      },
    ]
  }
  return [createDefaultGeoTeam(copy.geoDefaultTeamName, makeId)]
}

/** Package a list of teams into a GeoBoard, mirroring the active team on the top-level fields. */
export function boardFromGeoTeams(teams: GeoTeam[], activeTeamId?: string): GeoBoard {
  const active = teams.find((team) => team.id === activeTeamId) ?? teams[0]!
  return {
    width: active.width,
    height: active.height,
    nodes: active.nodes,
    links: active.links,
    teams,
    activeTeamId: active.id,
  }
}

/** Convert a GeoTeam into a single-team GeoBoard slice for layout/SVG helpers. */
export function teamAsBoard(team: GeoTeam): GeoBoard {
  return {
    width: team.width,
    height: team.height,
    nodes: team.nodes,
    links: team.links,
  }
}

/** Apply a single-team GeoBoard slice back onto a GeoTeam. */
export function applyBoardToTeam(team: GeoTeam, slice: GeoBoard): GeoTeam {
  return {
    ...team,
    width: slice.width,
    height: slice.height,
    nodes: slice.nodes,
    links: slice.links,
  }
}

/**
 * Pull scouted locations for a specific team:
 * - If the team has a locationGroup (e.g. "England"), pulls only locations in that group.
 * - Otherwise pulls unmapped locations not in excludeLocationIds.
 */
export function pullScoutedLocationsForTeam(
  team: GeoTeam,
  locations: readonly Location[],
  scenes: readonly Scene[],
  schedule: Schedule | undefined,
  makeId: () => string,
  excludeLocationIds?: ReadonlySet<string>,
): { team: GeoTeam; addedCount: number } {
  const groupKey = team.locationGroup?.trim().toLowerCase() ?? ''
  const eligible = groupKey
    ? locations.filter((loc) => (loc.group?.trim().toLowerCase() ?? '') === groupKey)
    : locations.filter((loc) => !excludeLocationIds?.has(loc.id))
  const result = pullScoutedLocations(teamAsBoard(team), eligible, scenes, schedule, makeId)
  return {
    team: applyBoardToTeam(team, result.board),
    addedCount: result.addedCount,
  }
}

/** Return distinct non-empty location group names (e.g. ["Colorado", "England"]). */
export function distinctLocationGroups(locations: readonly Location[]): string[] {
  const seen = new Map<string, string>()
  for (const loc of locations) {
    const trimmed = loc.group?.trim() ?? ''
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (!seen.has(key)) seen.set(key, trimmed)
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b))
}

/**
 * Create a dedicated regional GeoTeam (each with its own Home base and local GPS projection)
 * for every team/region tagged in Location Scout (`location.group`) that isn't already a team.
 */
export function createTeamsFromLocationGroups(
  currentBoard: GeoBoard | undefined,
  locations: readonly Location[],
  scenes: readonly Scene[],
  schedule: Schedule | undefined,
  makeId: () => string,
): { board: GeoBoard; createdTeams: number; addedLocations: number } {
  const groups = distinctLocationGroups(locations)
  const existingTeams = getGeoTeams(currentBoard, makeId)
  if (groups.length === 0) {
    return {
      board: boardFromGeoTeams(existingTeams, currentBoard?.activeTeamId),
      createdTeams: 0,
      addedLocations: 0,
    }
  }

  const existingKeys = new Set(
    existingTeams.flatMap((team) => [
      team.name.trim().toLowerCase(),
      ...(team.locationGroup ? [team.locationGroup.trim().toLowerCase()] : []),
    ]),
  )

  const missingGroups = groups.filter((group) => !existingKeys.has(group.toLowerCase()))
  if (missingGroups.length === 0) {
    return {
      board: boardFromGeoTeams(existingTeams, currentBoard?.activeTeamId),
      createdTeams: 0,
      addedLocations: 0,
    }
  }

  // If the only existing team is an empty untouched default "Team 1", replace it cleanly with the regional teams
  const isUntouchedDefault =
    existingTeams.length === 1 &&
    !existingTeams[0]!.locationGroup &&
    existingTeams[0]!.nodes.every((node) => node.kind === 'hub') &&
    existingTeams[0]!.links.length === 0

  const nextTeams: GeoTeam[] = isUntouchedDefault ? [] : [...existingTeams]
  let addedLocations = 0
  for (const group of missingGroups) {
    const fresh = createDefaultGeoTeam(group, makeId, group)
    const pulled = pullScoutedLocationsForTeam(fresh, locations, scenes, schedule, makeId)
    nextTeams.push(pulled.team)
    addedLocations += pulled.addedCount
  }

  const activeId = isUntouchedDefault
    ? nextTeams[0]?.id
    : (currentBoard?.activeTeamId ?? nextTeams[0]?.id)
  return {
    board: boardFromGeoTeams(nextTeams, activeId),
    createdTeams: missingGroups.length,
    addedLocations,
  }
}

/** Build a fresh geographical stripboard with a blue Home base hub node. */
export function createDefaultGeoBoard(makeId: () => string): GeoBoard {
  return {
    width: DEFAULT_GEO_WIDTH,
    height: DEFAULT_GEO_HEIGHT,
    nodes: [
      {
        id: makeId(),
        kind: 'hub',
        label: copy.geoHomeBaseDefault,
        x: HOME_BASE_DEFAULT_X,
        y: HOME_BASE_DEFAULT_Y,
        color: 'sky',
      },
    ],
    links: [],
  }
}

/** Return the existing board or build a default one centered on Home base. */
export function ensureGeoBoard(board: GeoBoard | undefined, makeId: () => string): GeoBoard {
  if (board && board.nodes.length > 0) return board
  return createDefaultGeoBoard(makeId)
}

/** Keep a node inside the canvas bounds with comfortable margin for ovals. */
export function clampGeoPoint(
  x: number,
  y: number,
  width: number,
  height: number,
  padX = 64,
  padY = 44,
): GeoPoint {
  return {
    x: Math.round(Math.max(padX, Math.min(width - padX, x))),
    y: Math.round(Math.max(padY, Math.min(height - padY, y))),
  }
}

/** Great-circle distance in kilometers between two WGS84 coordinates. */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return 6371 * c
}

/** Estimate driving time in minutes between two scouted locations with GPS coordinates. */
export function estimateTravelMinutes(
  from: Pick<Location, 'lat' | 'lon'> | undefined,
  to: Pick<Location, 'lat' | 'lon'> | undefined,
  speedKmh = 52,
): number | undefined {
  if (
    !from ||
    !to ||
    from.lat === undefined ||
    from.lon === undefined ||
    to.lat === undefined ||
    to.lon === undefined
  ) {
    return undefined
  }
  // Road factor 1.25x over straight-line distance for realistic drive estimates
  const km = haversineKm(from.lat, from.lon, to.lat, to.lon) * 1.25
  const rawMin = (km / speedKmh) * 60
  if (rawMin < 1) return 1
  if (rawMin <= 15) return Math.round(rawMin)
  return Math.max(5, Math.round(rawMin / 5) * 5)
}

/** Format a connector's travel-time label (e.g. "35 minutes" or custom label). */
export function formatTravelLabel(link: Pick<GeoLink, 'travelMinutes' | 'label'>): string {
  const custom = link.label?.trim()
  if (custom) return custom
  if (link.travelMinutes === undefined) return ''
  const mins = Math.round(link.travelMinutes)
  if (mins === 1) return '1 minute'
  return `${mins} minutes`
}

/** Resolve the live scenes attached to a geo node (explicit list or auto-linked via locationId). */
export function resolveNodeScenes(node: GeoNode, scenes: readonly Scene[]): Scene[] {
  const live = scenes.filter((scene) => !scene.omitted)
  if (node.sceneIds !== undefined) {
    const wanted = new Set(node.sceneIds)
    return live.filter((scene) => wanted.has(scene.id))
  }
  if (node.locationId) {
    return live.filter((scene) => scene.locationId === node.locationId)
  }
  return []
}

/** Format the scene number line shown inside a bubble (e.g. "Sc. 7, 8, 10, 11"). */
export function formatNodeSceneLine(node: GeoNode, scenes: readonly Scene[]): string {
  const custom = node.sceneLabel?.trim()
  if (custom) return custom
  const linked = resolveNodeScenes(node, scenes)
  if (linked.length === 0) return ''
  return `Sc. ${linked.map((scene) => scene.number).join(', ')}`
}

export interface NodeScheduleSummary {
  dayNumbers: number[]
  dayLabels: string[]
  totalEighths: number
  unscheduledCount: number
}

/** Summarize which shoot days a bubble's scenes fall on in the active schedule. */
export function summarizeNodeSchedule(
  node: GeoNode,
  scenes: readonly Scene[],
  schedule: Schedule | undefined,
): NodeScheduleSummary {
  const linked = resolveNodeScenes(node, scenes)
  const totalEighths = linked.reduce((sum, scene) => sum + scene.eighths, 0)
  if (!schedule || linked.length === 0) {
    return { dayNumbers: [], dayLabels: [], totalEighths, unscheduledCount: linked.length }
  }
  const dayIndexById = new Map<string, { num: number; label: string }>()
  let dayCount = 0
  for (const strip of schedule.strips) {
    if (strip.kind === 'day') {
      dayCount += 1
      dayIndexById.set(strip.id, { num: dayCount, label: strip.label || `Day ${dayCount}` })
    }
  }
  const sceneToDay = new Map<string, string | null>()
  for (const strip of schedule.strips) {
    if (strip.kind === 'scene') sceneToDay.set(strip.sceneId, strip.dayId)
  }
  const seenDays = new Map<number, string>()
  let unscheduledCount = 0
  for (const scene of linked) {
    const dayId = sceneToDay.get(scene.id) ?? null
    const info = dayId ? dayIndexById.get(dayId) : undefined
    if (info) {
      seenDays.set(info.num, info.label)
    } else {
      unscheduledCount += 1
    }
  }
  const sortedNums = [...seenDays.keys()].sort((a, b) => a - b)
  return {
    dayNumbers: sortedNums,
    dayLabels: sortedNums.map((num) => seenDays.get(num)!),
    totalEighths,
    unscheduledCount,
  }
}

/** Find the primary hub node on the board (Home base), if any. */
export function findHubNode(board: GeoBoard): GeoNode | undefined {
  return board.nodes.find((node) => node.kind === 'hub')
}

/** Pick a default bubble color based on shoot day or group index. */
export function pickBubbleColor(
  location: Location,
  scenes: readonly Scene[],
  schedule: Schedule | undefined,
  fallbackIndex: number,
): GeoBubbleColor {
  const tempNode: GeoNode = {
    id: 'tmp',
    kind: 'location',
    label: location.name,
    x: 0,
    y: 0,
    locationId: location.id,
    color: 'amber',
  }
  const summary = summarizeNodeSchedule(tempNode, scenes, schedule)
  if (summary.dayNumbers.length > 0) {
    const firstDay = summary.dayNumbers[0]!
    return DAY_COLOR_CYCLE[(firstDay - 1) % DAY_COLOR_CYCLE.length]!
  }
  return fallbackIndex % 2 === 0 ? 'amber' : 'sage'
}

/**
 * Pick the bubble outline color from linked scenes' time of day:
 * - Red outline = Sunset (sunset, dusk, magic/golden hour, twilight)
 * - Black outline (ink) = Night
 * - Yellow outline (amber) = Day
 */
export function pickOutlineForScenes(scenes: readonly Scene[]): GeoBorderColor {
  if (scenes.length === 0) return 'default'
  let hasDay = false
  let hasNight = false
  for (const scene of scenes) {
    const tod = scene.timeOfDay.trim().toLowerCase()
    if (/\b(sunset|dusk|magic|golden|twilight|sundown)\b/.test(tod)) {
      return 'red'
    }
    if (/\b(night|midnight|evening)\b/.test(tod)) {
      hasNight = true
    } else if (tod.length > 0) {
      hasDay = true
    }
  }
  if (hasNight) return 'ink'
  if (hasDay) return 'amber'
  return 'default'
}

/** Recolor bubble outlines across the board from each bubble's linked scenes' time of day. */
export function outlineNodesByTimeOfDay(board: GeoBoard, scenes: readonly Scene[]): GeoBoard {
  return {
    ...board,
    nodes: board.nodes.map((node) => {
      if (node.kind === 'hub') return node
      const linked = resolveNodeScenes(node, scenes)
      if (linked.length === 0) return node
      return { ...node, borderColor: pickOutlineForScenes(linked) }
    }),
  }
}

/**
 * Add a single scouted Location onto the board, placed smartly near its group,
 * by GPS relative to Home base, or radially around Home base.
 */
export function addLocationNodeToBoard(
  board: GeoBoard,
  location: Location,
  allLocations: readonly Location[],
  scenes: readonly Scene[],
  schedule: Schedule | undefined,
  makeId: () => string,
  options?: { connectToHub?: boolean; offsetIndex?: number },
): { board: GeoBoard; node: GeoNode } {
  const hub = findHubNode(board)
  const existingLocNodes = board.nodes.filter((item) => item.kind === 'location')
  const locById = new Map(allLocations.map((loc) => [loc.id, loc]))
  const hubLoc = hub?.locationId ? locById.get(hub.locationId) : undefined

  // Check if a sibling from the same location group is already placed
  const groupKey = location.group?.trim().toLowerCase() ?? ''
  const sameGroupNodes = groupKey
    ? existingLocNodes.filter((item) => {
        const ref = item.locationId ? locById.get(item.locationId) : undefined
        return ref?.group?.trim().toLowerCase() === groupKey
      })
    : []

  const sameLocNodes = existingLocNodes.filter((item) => item.locationId === location.id)

  let pos: GeoPoint
  if (sameLocNodes.length > 0) {
    // Split bubble for same location (e.g. Lukodi Church Sc. 13 + Sc. 21,22) — tuck right beside it
    const anchor = sameLocNodes[sameLocNodes.length - 1]!
    pos = clampGeoPoint(anchor.x + 88, anchor.y + 18, board.width, board.height)
  } else if (sameGroupNodes.length > 0) {
    // Cluster near existing group members like Lukodi cluster or Village 1 cluster
    const anchor = sameGroupNodes[0]!
    const idx = sameGroupNodes.length
    const ringAngle = (idx * 2.1) - 0.6
    const offsetX = Math.cos(ringAngle) * 105
    const offsetY = Math.sin(ringAngle) * 58
    pos = clampGeoPoint(anchor.x + offsetX, anchor.y + offsetY, board.width, board.height)
  } else {
    // Place radially up-and-left / up-and-right around Home base
    const originX = hub?.x ?? HOME_BASE_DEFAULT_X
    const originY = hub?.y ?? HOME_BASE_DEFAULT_Y
    const idx = options?.offsetIndex ?? existingLocNodes.length
    // Spread smoothly across north/northwest/west/northeast arcs like the reference board
    const arcAngles = [-Math.PI / 2, Math.PI, -Math.PI * 0.72, -Math.PI * 0.3, -Math.PI * 0.86, -Math.PI * 0.14]
    const angle = arcAngles[idx % arcAngles.length]! + Math.floor(idx / arcAngles.length) * 0.18
    const radius = 190 + (idx % 3) * 75
    pos = clampGeoPoint(
      originX + Math.cos(angle) * radius,
      originY + Math.sin(angle) * radius * 0.85,
      board.width,
      board.height,
    )
  }

  const linkedScenes = scenes.filter((scene) => !scene.omitted && scene.locationId === location.id)
  const nodeId = makeId()
  const node: GeoNode = {
    id: nodeId,
    kind: 'location',
    label: location.name,
    x: pos.x,
    y: pos.y,
    locationId: location.id,
    color: pickBubbleColor(location, scenes, schedule, existingLocNodes.length),
    borderColor: pickOutlineForScenes(linkedScenes),
    size: 'md',
  }

  const nextLinks = [...board.links]
  const shouldConnect = options?.connectToHub ?? true
  if (shouldConnect && hub && sameLocNodes.length === 0) {
    // If joining an existing group cluster, connect only if no group link exists yet
    const anchorForLink = sameGroupNodes.length > 0 ? undefined : hub
    if (anchorForLink) {
      const est = estimateTravelMinutes(hubLoc, location)
      nextLinks.push({
        id: makeId(),
        fromId: anchorForLink.id,
        toId: nodeId,
        ...(est !== undefined ? { travelMinutes: est } : {}),
      })
    }
  }

  return {
    board: {
      ...board,
      nodes: [...board.nodes, node],
      links: nextLinks,
    },
    node,
  }
}

/**
 * Pull every scouted Location not yet placed on the map, auto-laying out by GPS
 * when coordinates are available, otherwise clustering neatly around Home base.
 */
export function pullScoutedLocations(
  currentBoard: GeoBoard | undefined,
  locations: readonly Location[],
  scenes: readonly Scene[],
  schedule: Schedule | undefined,
  makeId: () => string,
): { board: GeoBoard; addedCount: number } {
  let working = ensureGeoBoard(currentBoard, makeId)
  const placedIds = new Set(
    working.nodes.map((node) => node.locationId).filter((id): id is string => Boolean(id)),
  )
  const missing = locations.filter((loc) => !placedIds.has(loc.id))
  if (missing.length === 0) {
    return { board: working, addedCount: 0 }
  }

  // Group by location.group so siblings cluster cleanly
  const ordered = [...missing].sort((a, b) => {
    const ga = a.group?.trim().toLowerCase() ?? ''
    const gb = b.group?.trim().toLowerCase() ?? ''
    if (ga !== gb) return ga.localeCompare(gb)
    return a.name.localeCompare(b.name)
  })

  for (const loc of ordered) {
    working = addLocationNodeToBoard(working, loc, locations, scenes, schedule, makeId, {
      connectToHub: true,
    }).board
  }

  // If at least 2 placed locations have GPS coordinates, project geographically!
  const gpsCount = working.nodes.filter((node) => {
    const loc = node.locationId ? locations.find((item) => item.id === node.locationId) : undefined
    return loc?.lat !== undefined && loc?.lon !== undefined
  }).length

  if (gpsCount >= 2) {
    working = autoLayoutByGps(working, locations)
  }

  return { board: working, addedCount: missing.length }
}

/**
 * Project GPS-equipped nodes geographically onto the 2D canvas (North = up, East = right)
 * and fill in estimated travel minutes on links between GPS-equipped nodes.
 */
export function autoLayoutByGps(board: GeoBoard, locations: readonly Location[]): GeoBoard {
  const locById = new Map(locations.map((loc) => [loc.id, loc]))
  const gpsNodes = board.nodes
    .map((node) => {
      const loc = node.locationId ? locById.get(node.locationId) : undefined
      if (!loc || loc.lat === undefined || loc.lon === undefined) return null
      return { node, lat: loc.lat, lon: loc.lon }
    })
    .filter((entry): entry is { node: GeoNode; lat: number; lon: number } => entry !== null)

  if (gpsNodes.length < 2) return board

  const lats = gpsNodes.map((item) => item.lat)
  const lons = gpsNodes.map((item) => item.lon)
  const minLat = Math.min(...lats)
  const maxLat = Math.max(...lats)
  const minLon = Math.min(...lons)
  const maxLon = Math.max(...lons)
  const midLat = (minLat + maxLat) / 2
  const cosLat = Math.max(0.2, Math.cos((midLat * Math.PI) / 180))

  const padX = 110
  const padY = 80
  const usableW = Math.max(200, board.width - padX * 2)
  const usableH = Math.max(160, board.height - padY * 2)

  const spanLon = Math.max(0.0005, (maxLon - minLon) * cosLat)
  const spanLat = Math.max(0.0005, maxLat - minLat)
  const scale = Math.min(usableW / spanLon, usableH / spanLat)
  const offsetX = padX + (usableW - spanLon * scale) / 2
  const offsetY = padY + (usableH - spanLat * scale) / 2

  const projected = new Map<string, GeoPoint>()
  for (const item of gpsNodes) {
    const x = offsetX + (item.lon - minLon) * cosLat * scale
    const y = offsetY + (maxLat - item.lat) * scale
    projected.set(item.node.id, clampGeoPoint(x, y, board.width, board.height))
  }

  const nextNodes = board.nodes.map((node) => {
    const pt = projected.get(node.id)
    return pt ? { ...node, x: pt.x, y: pt.y } : node
  })

  const nodeById = new Map(nextNodes.map((node) => [node.id, node]))
  const nextLinks = board.links.map((link) => {
    if (link.travelMinutes !== undefined) return link
    const fromLocId = nodeById.get(link.fromId)?.locationId
    const toLocId = nodeById.get(link.toId)?.locationId
    const est = estimateTravelMinutes(
      fromLocId ? locById.get(fromLocId) : undefined,
      toLocId ? locById.get(toLocId) : undefined,
    )
    return est !== undefined ? { ...link, travelMinutes: est } : link
  })

  return { ...board, nodes: nextNodes, links: nextLinks }
}

/** Recolor every location bubble by its first scheduled shoot day (unscheduled -> paper). */
export function colorNodesByShootDay(
  board: GeoBoard,
  scenes: readonly Scene[],
  schedule: Schedule | undefined,
): GeoBoard {
  return {
    ...board,
    nodes: board.nodes.map((node) => {
      if (node.kind === 'hub') return node
      const summary = summarizeNodeSchedule(node, scenes, schedule)
      if (summary.dayNumbers.length === 0) {
        return { ...node, color: 'paper' as GeoBubbleColor }
      }
      const firstDay = summary.dayNumbers[0]!
      return {
        ...node,
        color: DAY_COLOR_CYCLE[(firstDay - 1) % DAY_COLOR_CYCLE.length]!,
      }
    }),
  }
}

/** Wrap short bubble labels cleanly into 1–3 lines for crisp SVG rendering. */
export function wrapBubbleText(text: string, maxChars = 18): string[] {
  const cleaned = text.trim()
  if (!cleaned) return []
  const words = cleaned.split(/\s+/)
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    if (!current) {
      current = word
      continue
    }
    if (`${current} ${word}`.length <= maxChars) {
      current = `${current} ${word}`
    } else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  return lines.slice(0, 3)
}

/** Compute the visual midpoint and slight perpendicular offset for a travel-time label. */
export function linkLabelPosition(from: GeoPoint, to: GeoPoint): GeoPoint {
  const midX = (from.x + to.x) / 2
  const midY = (from.y + to.y) / 2
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy)
  if (len < 1) return { x: midX, y: midY - 10 }
  // Offset slightly above horizontal lines or to the right of vertical lines
  if (Math.abs(dx) >= Math.abs(dy)) {
    return { x: midX, y: midY - 12 }
  }
  return { x: midX + 46, y: midY }
}

const SVG_FILL_RGB: Record<GeoBubbleColor, string> = {
  amber: 'rgb(246,204,82)',
  sage: 'rgb(184,221,163)',
  sky: 'rgb(185,211,255)',
  rose: 'rgb(246,193,193)',
  lavender: 'rgb(217,199,245)',
  paper: 'rgb(255,255,255)',
}

const SVG_BORDER_RGB: Record<GeoBorderColor, string> = {
  default: 'rgb(143,143,136)',
  amber: 'rgb(224,168,0)',
  red: 'rgb(211,47,47)',
  ink: 'rgb(0,0,0)',
  blue: 'rgb(29,91,191)',
}

/** Export a standalone vector SVG of the Geographical Stripboard ready for meetings or slides. */
export function geoBoardToSvg(board: GeoBoard, scenes: readonly Scene[], heading?: string): string {
  const w = Math.max(300, Math.round(board.width))
  const h = Math.max(200, Math.round(board.height))
  const headerH = heading ? 40 : 0
  const totalH = h + headerH
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${totalH}" width="${w}" height="${totalH}">`,
    `<rect x="0" y="0" width="${w}" height="${totalH}" fill="rgb(255,255,255)" />`,
  ]

  if (heading) {
    parts.push(
      `<text x="20" y="26" font-size="15" font-weight="700" fill="rgb(17,17,17)">${escapeXml(heading)}</text>`,
    )
  }

  parts.push(`<g transform="translate(0, ${headerH})">`)
  parts.push(renderGeoBoardInnerSvg(board, scenes, w, h))
  parts.push('</g>', '</svg>')
  return parts.join('\n')
}

/** Export multiple regional teams (e.g. England + Colorado) stacked cleanly into a single SVG. */
export function geoTeamsToSvg(teams: readonly GeoTeam[], scenes: readonly Scene[], heading?: string): string {
  if (teams.length <= 1) {
    const single = teams[0]
    if (!single) return geoBoardToSvg(createDefaultGeoBoard(() => 'hub'), scenes, heading)
    const title = heading ? `${heading} — ${single.name}` : single.name
    return geoBoardToSvg(teamAsBoard(single), scenes, title)
  }
  const pad = 20
  const headerH = heading ? 44 : 16
  const teamHeaderH = 30
  const panelW = Math.max(...teams.map((team) => Math.max(300, Math.round(team.width))))
  const totalW = panelW + pad * 2
  let cursorY = headerH
  const panels: string[] = []
  for (const team of teams) {
    const w = Math.max(300, Math.round(team.width))
    const h = Math.max(200, Math.round(team.height))
    const subtitle = team.locationGroup && team.locationGroup !== team.name
      ? `${team.name} (${team.locationGroup})`
      : team.name
    panels.push(
      `<text x="${pad}" y="${cursorY + 20}" font-size="14" font-weight="700" fill="rgb(17,17,17)">${escapeXml(subtitle)}</text>`,
    )
    panels.push(`<g transform="translate(${pad}, ${cursorY + teamHeaderH})">`)
    panels.push(renderGeoBoardInnerSvg(teamAsBoard(team), scenes, w, h))
    panels.push('</g>')
    cursorY += teamHeaderH + h + pad
  }
  const totalH = cursorY
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}">`,
    `<rect x="0" y="0" width="${totalW}" height="${totalH}" fill="rgb(255,255,255)" />`,
  ]
  if (heading) {
    parts.push(
      `<text x="${pad}" y="28" font-size="16" font-weight="700" fill="rgb(17,17,17)">${escapeXml(heading)}</text>`,
    )
  }
  parts.push(...panels, '</svg>')
  return parts.join('\n')
}

function renderGeoBoardInnerSvg(board: GeoBoard, scenes: readonly Scene[], w: number, h: number): string {
  const nodeById = new Map(board.nodes.map((node) => [node.id, node]))
  const parts: string[] = [
    `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" fill="rgb(255,255,255)" stroke="rgb(220,220,216)" stroke-width="1" />`,
  ]

  // Draw links first so they terminate cleanly behind bubbles
  for (const link of board.links) {
    const from = nodeById.get(link.fromId)
    const to = nodeById.get(link.toId)
    if (!from || !to) continue
    parts.push(
      `<line x1="${r1(from.x)}" y1="${r1(from.y)}" x2="${r1(to.x)}" y2="${r1(to.y)}" stroke="rgb(92,99,106)" stroke-width="1.5" />`,
    )
    const label = formatTravelLabel(link)
    if (label) {
      const pos = linkLabelPosition(from, to)
      parts.push(
        `<text x="${r1(pos.x)}" y="${r1(pos.y)}" text-anchor="middle" font-size="14" font-weight="500" fill="rgb(55,60,65)" stroke="rgb(255,255,255)" stroke-width="4" paint-order="stroke">${escapeXml(label)}</text>`,
      )
    }
  }

  // Draw location bubbles first, hub nodes on top
  const sortedNodes = [...board.nodes].sort((a, b) => (a.kind === 'hub' ? 1 : 0) - (b.kind === 'hub' ? 1 : 0))
  for (const node of sortedNodes) {
    if (node.kind === 'hub') {
      const lines = wrapBubbleText(node.label, 12)
      const startY = node.y - ((lines.length - 1) * 14) / 2 + 4
      parts.push(
        `<circle cx="${r1(node.x)}" cy="${r1(node.y)}" r="${HOME_BASE_RADIUS}" fill="rgb(29,91,191)" stroke="rgb(20,66,143)" stroke-width="2" />`,
      )
      lines.forEach((line, idx) => {
        parts.push(
          `<text x="${r1(node.x)}" y="${r1(startY + idx * 14)}" text-anchor="middle" font-size="12" font-weight="700" fill="rgb(255,255,255)">${escapeXml(line)}</text>`,
        )
      })
      continue
    }

    const { rx, ry } = bubbleRadii(node.size ?? 'md')
    const fill = SVG_FILL_RGB[node.color]
    const borderKey = node.borderColor ?? 'default'
    const stroke = SVG_BORDER_RGB[borderKey]
    const strokeW = borderKey === 'default' ? 1.5 : 2.75
    const titleLines = wrapBubbleText(node.label, node.size === 'sm' ? 14 : node.size === 'lg' ? 22 : 17)
    const sceneLine = formatNodeSceneLine(node, scenes)
    const noteLine = node.note?.trim() ?? ''
    const allLines: { text: string; weight: string; size: number }[] = titleLines.map((line) => ({
      text: line,
      weight: '600',
      size: 11.5,
    }))
    if (sceneLine) allLines.push({ text: sceneLine, weight: '500', size: 10.5 })
    if (noteLine) allLines.push({ text: noteLine, weight: '400', size: 10 })

    parts.push(
      `<ellipse cx="${r1(node.x)}" cy="${r1(node.y)}" rx="${rx}" ry="${ry}" fill="${fill}" fill-opacity="0.94" stroke="${stroke}" stroke-width="${strokeW}" />`,
    )
    const lineHeight = 13
    const startY = node.y - ((allLines.length - 1) * lineHeight) / 2 + 4
    allLines.forEach((entry, idx) => {
      parts.push(
        `<text x="${r1(node.x)}" y="${r1(startY + idx * lineHeight)}" text-anchor="middle" font-size="${entry.size}" font-weight="${entry.weight}" fill="rgb(17,17,17)">${escapeXml(entry.text)}</text>`,
      )
    })
  }

  // Compact outline legend (Day / Night / Sunset) in bottom-left corner
  const legendY = h - 22
  parts.push(
    `<g transform="translate(20, ${legendY})">`,
    `<ellipse cx="10" cy="0" rx="9" ry="5.5" fill="rgb(255,255,255)" stroke="${SVG_BORDER_RGB.amber}" stroke-width="2.5" />`,
    `<text x="24" y="4" font-size="11" fill="rgb(55,60,65)">Day</text>`,
    `<ellipse cx="70" cy="0" rx="9" ry="5.5" fill="rgb(255,255,255)" stroke="${SVG_BORDER_RGB.ink}" stroke-width="2.5" />`,
    `<text x="84" y="4" font-size="11" fill="rgb(55,60,65)">Night</text>`,
    `<ellipse cx="140" cy="0" rx="9" ry="5.5" fill="rgb(255,255,255)" stroke="${SVG_BORDER_RGB.red}" stroke-width="2.5" />`,
    `<text x="154" y="4" font-size="11" fill="rgb(55,60,65)">Sunset</text>`,
    `</g>`,
  )

  return parts.join('\n')
}

export async function saveGeoBoardSvg(
  svg: string,
  projectTitle: string,
  scheduleName: string,
): Promise<'saved' | 'aborted'> {
  try {
    await fileSave(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), {
      description: copy.fullName,
      extensions: ['.svg'],
      mimeTypes: ['image/svg+xml'],
      id: 'avps-geo-stripboard-svg',
      fileName: reportFileName(projectTitle, `geo stripboard ${scheduleName}`, 'svg'),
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
