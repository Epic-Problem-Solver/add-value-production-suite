import {
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  geoBorderColors,
  geoBubbleColors,
  geoNodeSizes,
  newId,
  type AtomicCommand,
  type Command,
  type GeoBoard,
  type GeoBorderColor,
  type GeoBubbleColor,
  type GeoLink,
  type GeoNode,
  type GeoNodeSize,
  type GeoTeam,
  type Location,
  type Project,
  type Scene,
  type Schedule,
} from '../model'
import {
  addLocationNodeToBoard,
  applyBoardToTeam,
  autoLayoutByGps,
  boardFromGeoTeams,
  bubbleRadii,
  clampGeoPoint,
  colorNodesByShootDay,
  createDefaultGeoTeam,
  createTeamsFromLocationGroups,
  distinctLocationGroups,
  estimateTravelMinutes,
  findHubNode,
  formatNodeSceneLine,
  formatTravelLabel,
  geoBoardToSvg,
  geoTeamsToSvg,
  getGeoTeams,
  HOME_BASE_RADIUS,
  linkLabelPosition,
  outlineNodesByTimeOfDay,
  pullScoutedLocationsForTeam,
  resolveNodeScenes,
  saveGeoBoardSvg,
  summarizeNodeSchedule,
  teamAsBoard,
  wrapBubbleText,
} from '../schedule/geo'
import { InlineInput, SegmentedControl, ToggleSwitch } from './controls'
import { copy, fill } from './copy'
import { MediaThumb } from './media'
import { setExporting as markExporting } from './update'

const TRAVEL_TIME_PRESETS = [5, 10, 15, 30, 45, 60] as const

function sizeShortLabel(size: GeoNodeSize): string {
  if (size === 'sm') return 'S'
  if (size === 'md') return 'M'
  return 'L'
}

function colorLabel(color: GeoBubbleColor): string {
  switch (color) {
    case 'amber':
      return copy.geoColorAmber
    case 'sage':
      return copy.geoColorSage
    case 'sky':
      return copy.geoColorSky
    case 'rose':
      return copy.geoColorRose
    case 'lavender':
      return copy.geoColorLavender
    case 'paper':
      return copy.geoColorPaper
  }
}

function borderLabel(border: GeoBorderColor): string {
  switch (border) {
    case 'default':
      return copy.geoBorderDefault
    case 'amber':
      return copy.geoBorderAmber
    case 'red':
      return copy.geoBorderRed
    case 'ink':
      return copy.geoBorderInk
    case 'blue':
      return copy.geoBorderBlue
  }
}

function sizeLabel(size: GeoNodeSize): string {
  switch (size) {
    case 'sm':
      return copy.geoSizeSm
    case 'md':
      return copy.geoSizeMd
    case 'lg':
      return copy.geoSizeLg
  }
}

export function GeoStripboard({
  project,
  schedule,
  onCommand,
  onFilterLocation,
}: {
  project: Project
  schedule: Schedule
  onCommand: (command: Command) => void
  onFilterLocation: (locationId: string) => void
}) {
  const fallbackTeam = useMemo(() => {
    let idx = 0
    return createDefaultGeoTeam(copy.geoDefaultTeamName, () => `default-geo-${++idx}`)
  }, [])

  const teams: GeoTeam[] = useMemo(() => {
    if (schedule.geoBoard) {
      return getGeoTeams(schedule.geoBoard, () => 'default-geo-fallback')
    }
    return [fallbackTeam]
  }, [fallbackTeam, schedule.geoBoard])

  const [localActiveTeamId, setLocalActiveTeamId] = useState<string | null>(null)
  const activeTeam: GeoTeam = useMemo(() => {
    const wanted = localActiveTeamId ?? schedule.geoBoard?.activeTeamId
    return teams.find((team) => team.id === wanted) ?? teams[0]!
  }, [localActiveTeamId, schedule.geoBoard?.activeTeamId, teams])

  const board: GeoBoard = useMemo(() => teamAsBoard(activeTeam), [activeTeam])

  const [compareAll, setCompareAll] = useState(false)
  const [newTeamName, setNewTeamName] = useState('')
  const [scoutFilterMode, setScoutFilterMode] = useState<'team' | 'all'>('team')
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null)
  const [connectMode, setConnectMode] = useState(false)
  const [connectFromId, setConnectFromId] = useState<string | null>(null)
  const [dragState, setDragState] = useState<{ nodeId: string; x: number; y: number } | null>(null)
  const [customName, setCustomName] = useState('')
  const [customAddToLocations, setCustomAddToLocations] = useState(true)
  const [status, setStatus] = useState('')
  const [exporting, setExporting] = useState(false)

  const svgRef = useRef<SVGSVGElement>(null)
  const dragOriginRef = useRef<{ nodeId: string; offsetX: number; offsetY: number; moved: boolean } | null>(null)

  const liveScenes = useMemo(() => project.scenes.filter((scene) => !scene.omitted), [project.scenes])
  const locationById = useMemo(
    () => new Map(project.locations.map((loc) => [loc.id, loc])),
    [project.locations],
  )
  const nodeById = useMemo(() => new Map(board.nodes.map((node) => [node.id, node])), [board.nodes])
  const locationGroups = useMemo(() => distinctLocationGroups(project.locations), [project.locations])

  // Check if Location Scout has team/region groups not yet turned into Geo teams
  const unmappedScoutGroups = useMemo(() => {
    const existingKeys = new Set(
      teams.flatMap((team) => [
        team.name.trim().toLowerCase(),
        ...(team.locationGroup ? [team.locationGroup.trim().toLowerCase()] : []),
      ]),
    )
    return locationGroups.filter((group) => !existingKeys.has(group.toLowerCase()))
  }, [locationGroups, teams])

  // Track which teams have each location placed
  const teamsByLocationId = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const team of teams) {
      const seen = new Set<string>()
      for (const node of team.nodes) {
        if (!node.locationId || seen.has(node.locationId)) continue
        seen.add(node.locationId)
        const list = map.get(node.locationId) ?? []
        list.push(team.name)
        map.set(node.locationId, list)
      }
    }
    return map
  }, [teams])

  const placedOnActiveTeam = useMemo(() => {
    const counts = new Map<string, number>()
    for (const node of board.nodes) {
      if (node.locationId) {
        counts.set(node.locationId, (counts.get(node.locationId) ?? 0) + 1)
      }
    }
    return counts
  }, [board.nodes])

  const placedOnOtherTeams = useMemo(() => {
    const set = new Set<string>()
    for (const team of teams) {
      if (team.id === activeTeam.id) continue
      for (const node of team.nodes) {
        if (node.locationId) set.add(node.locationId)
      }
    }
    return set
  }, [activeTeam.id, teams])

  const visibleScoutLocations = useMemo(() => {
    const groupKey = activeTeam.locationGroup?.trim().toLowerCase() ?? ''
    if (!groupKey || scoutFilterMode === 'all') return project.locations
    return project.locations.filter((loc) => (loc.group?.trim().toLowerCase() ?? '') === groupKey)
  }, [activeTeam.locationGroup, project.locations, scoutFilterMode])

  const scoutPhotoCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const loc of project.locations) {
      if (loc.photos && loc.photos.length > 0) {
        counts.set(loc.id, loc.photos.length)
      }
    }
    for (const idea of project.ideas ?? []) {
      if (idea.kind === 'photo' && idea.locationId) {
        counts.set(idea.locationId, Math.max(counts.get(idea.locationId) ?? 0, 1))
      }
    }
    return counts
  }, [project.ideas, project.locations])

  const selectedNode = selectedNodeId ? (nodeById.get(selectedNodeId) ?? null) : null
  const selectedLink = selectedLinkId ? (board.links.find((item) => item.id === selectedLinkId) ?? null) : null
  const hubNode = useMemo(() => findHubNode(board), [board])

  const showingAllTeams = compareAll && teams.length > 1

  function commitTeams(nextTeams: GeoTeam[], nextActiveId: string, extraCommands?: AtomicCommand[]) {
    const packaged = boardFromGeoTeams(nextTeams, nextActiveId)
    const updateCmd: AtomicCommand = {
      type: 'update-schedule',
      scheduleId: schedule.id,
      patch: { geoBoard: packaged },
    }
    setLocalActiveTeamId(packaged.activeTeamId ?? nextActiveId)
    if (extraCommands && extraCommands.length > 0) {
      onCommand({ type: 'batch', commands: [...extraCommands, updateCmd] })
    } else {
      onCommand(updateCmd)
    }
  }

  function commitActiveBoard(nextSlice: GeoBoard, extraCommands?: AtomicCommand[]) {
    const nextTeams = teams.map((team) =>
      team.id === activeTeam.id ? applyBoardToTeam(team, nextSlice) : team,
    )
    commitTeams(nextTeams, activeTeam.id, extraCommands)
  }

  function selectTeam(teamId: string) {
    setLocalActiveTeamId(teamId)
    setCompareAll(false)
    setSelectedNodeId(null)
    setSelectedLinkId(null)
    setConnectMode(false)
    setConnectFromId(null)
    setStatus('')
    if (schedule.geoBoard?.teams && schedule.geoBoard.activeTeamId !== teamId) {
      commitTeams(teams, teamId)
    }
  }

  function addTeam(event: FormEvent) {
    event.preventDefault()
    const trimmed = newTeamName.trim()
    if (!trimmed) return
    // If a Location Scout group matches this team name, auto-link it
    const matchingGroup = locationGroups.find((g) => g.toLowerCase() === trimmed.toLowerCase())
    const created = createDefaultGeoTeam(trimmed, newId, matchingGroup)
    const nextTeams = [...teams, created]
    commitTeams(nextTeams, created.id)
    setNewTeamName('')
    setCompareAll(false)
    setSelectedNodeId(null)
    setSelectedLinkId(null)
    setStatus('')
  }

  function renameActiveTeam(nextName: string) {
    const trimmed = nextName.trim()
    if (!trimmed || trimmed === activeTeam.name) return
    const nextTeams = teams.map((team) =>
      team.id === activeTeam.id ? { ...team, name: trimmed } : team,
    )
    commitTeams(nextTeams, activeTeam.id)
  }

  function setActiveTeamLocationGroup(nextGroup: string) {
    const trimmed = nextGroup.trim()
    const current = activeTeam.locationGroup ?? ''
    if (trimmed === current) return
    const nextTeams = teams.map((team) => {
      if (team.id !== activeTeam.id) return team
      const updated = { ...team }
      if (trimmed) updated.locationGroup = trimmed
      else delete updated.locationGroup
      return updated
    })
    commitTeams(nextTeams, activeTeam.id)
  }

  function removeActiveTeam() {
    if (teams.length <= 1) return
    const remaining = teams.filter((team) => team.id !== activeTeam.id)
    const fallback = remaining[0]!
    commitTeams(remaining, fallback.id)
    setSelectedNodeId(null)
    setSelectedLinkId(null)
    setCompareAll(false)
    setStatus('')
  }

  function syncTeamsFromScout() {
    const result = createTeamsFromLocationGroups(
      boardFromGeoTeams(teams, activeTeam.id),
      project.locations,
      project.scenes,
      schedule,
      newId,
    )
    if (result.createdTeams === 0) {
      setStatus(copy.geoNoNewScoutTeams)
      return
    }
    const nextActiveId = result.board.activeTeamId ?? result.board.teams?.[0]?.id ?? activeTeam.id
    onCommand({
      type: 'update-schedule',
      scheduleId: schedule.id,
      patch: { geoBoard: result.board },
    })
    setLocalActiveTeamId(nextActiveId)
    setSelectedNodeId(null)
    setSelectedLinkId(null)
    setStatus(
      fill(copy.geoSyncedTeamsStatus, {
        teams: String(result.createdTeams),
        locations: String(result.addedLocations),
      }),
    )
  }

  function patchNode(nodeId: string, updater: (node: GeoNode) => GeoNode) {
    commitActiveBoard({
      ...board,
      nodes: board.nodes.map((node) => (node.id === nodeId ? updater(node) : node)),
    })
  }

  function patchLink(linkId: string, updater: (link: GeoLink) => GeoLink) {
    commitActiveBoard({
      ...board,
      links: board.links.map((link) => (link.id === linkId ? updater(link) : link)),
    })
  }

  function removeNode(nodeId: string) {
    const target = nodeById.get(nodeId)
    if (!target) return
    if (target.kind === 'hub' && board.nodes.filter((n) => n.kind === 'hub').length <= 1) {
      return
    }
    commitActiveBoard({
      ...board,
      nodes: board.nodes.filter((node) => node.id !== nodeId),
      links: board.links.filter((link) => link.fromId !== nodeId && link.toId !== nodeId),
    })
    if (selectedNodeId === nodeId) setSelectedNodeId(null)
    if (connectFromId === nodeId) setConnectFromId(null)
  }

  function removeLink(linkId: string) {
    commitActiveBoard({
      ...board,
      links: board.links.filter((link) => link.id !== linkId),
    })
    if (selectedLinkId === linkId) setSelectedLinkId(null)
  }

  function pullAllFromScout() {
    const result = pullScoutedLocationsForTeam(
      activeTeam,
      project.locations,
      project.scenes,
      schedule,
      newId,
      placedOnOtherTeams,
    )
    if (result.addedCount === 0) {
      setStatus(copy.geoAllPulled)
      return
    }
    const nextTeams = teams.map((team) => (team.id === activeTeam.id ? result.team : team))
    commitTeams(nextTeams, activeTeam.id)
    setStatus(fill(copy.geoPulledCount, { n: String(result.addedCount) }))
  }

  function addSingleLocation(location: Location) {
    const result = addLocationNodeToBoard(
      board,
      location,
      project.locations,
      project.scenes,
      schedule,
      newId,
      { connectToHub: true },
    )
    commitActiveBoard(result.board)
    setSelectedNodeId(result.node.id)
    setSelectedLinkId(null)
    setStatus('')
  }

  function addCustomBubble(event: FormEvent) {
    event.preventDefault()
    const trimmed = customName.trim()
    if (!trimmed) return
    const locId = customAddToLocations ? newId() : undefined
    const extraCommands: AtomicCommand[] = []
    if (locId) {
      const groupTag = activeTeam.locationGroup?.trim()
      extraCommands.push({
        type: 'add-location',
        location: {
          id: locId,
          name: trimmed,
          address: '',
          parking: '',
          scoutingNotes: '',
          ...(groupTag ? { group: groupTag } : {}),
        },
      })
    }
    const existingCount = board.nodes.filter((item) => item.kind === 'location').length
    const originX = hubNode?.x ?? board.width * 0.65
    const originY = hubNode?.y ?? board.height * 0.8
    const angle = -Math.PI * 0.65 - (existingCount % 5) * 0.25
    const pos = clampGeoPoint(
      originX + Math.cos(angle) * 210,
      originY + Math.sin(angle) * 180,
      board.width,
      board.height,
    )
    const nodeId = newId()
    const node: GeoNode = {
      id: nodeId,
      kind: 'location',
      label: trimmed,
      x: pos.x,
      y: pos.y,
      ...(locId ? { locationId: locId } : {}),
      color: existingCount % 2 === 0 ? 'amber' : 'sage',
      borderColor: 'default',
      size: 'md',
    }
    const nextLinks = [...board.links]
    if (hubNode) {
      nextLinks.push({ id: newId(), fromId: hubNode.id, toId: nodeId })
    }
    commitActiveBoard({ ...board, nodes: [...board.nodes, node], links: nextLinks }, extraCommands)
    setSelectedNodeId(nodeId)
    setSelectedLinkId(null)
    setCustomName('')
    setStatus('')
  }

  function addExtraHub() {
    const hubCount = board.nodes.filter((item) => item.kind === 'hub').length
    const pos = clampGeoPoint(
      board.width * 0.65 - hubCount * 110,
      board.height * 0.82,
      board.width,
      board.height,
    )
    const nodeId = newId()
    const node: GeoNode = {
      id: nodeId,
      kind: 'hub',
      label: hubCount === 0 ? copy.geoHomeBaseDefault : `${copy.geoHomeBaseDefault} ${hubCount + 1}`,
      x: pos.x,
      y: pos.y,
      color: 'sky',
    }
    commitActiveBoard({ ...board, nodes: [...board.nodes, node] })
    setSelectedNodeId(nodeId)
    setSelectedLinkId(null)
  }

  function runGpsLayout() {
    const gpsNodes = board.nodes.filter((node) => {
      const loc = node.locationId ? locationById.get(node.locationId) : undefined
      return loc?.lat !== undefined && loc?.lon !== undefined
    })
    if (gpsNodes.length < 2) {
      setStatus(copy.geoGpsNeeded)
      return
    }
    commitActiveBoard(autoLayoutByGps(board, project.locations))
    setStatus('')
  }

  function runColorByDay() {
    commitActiveBoard(colorNodesByShootDay(board, project.scenes, schedule))
    setStatus('')
  }

  function runOutlineByTime() {
    commitActiveBoard(outlineNodesByTimeOfDay(board, project.scenes))
    setStatus('')
  }

  function createLinkBetween(fromId: string, toId: string) {
    if (fromId === toId) return
    const existing = board.links.find(
      (link) =>
        (link.fromId === fromId && link.toId === toId) || (link.fromId === toId && link.toId === fromId),
    )
    if (existing) {
      setSelectedLinkId(existing.id)
      setSelectedNodeId(null)
      return
    }
    const fromNode = nodeById.get(fromId)
    const toNode = nodeById.get(toId)
    const fromLoc = fromNode?.locationId ? locationById.get(fromNode.locationId) : undefined
    const toLoc = toNode?.locationId ? locationById.get(toNode.locationId) : undefined
    const est = estimateTravelMinutes(fromLoc, toLoc)
    const linkId = newId()
    const newLink: GeoLink = {
      id: linkId,
      fromId,
      toId,
      ...(est !== undefined ? { travelMinutes: est } : {}),
    }
    commitActiveBoard({ ...board, links: [...board.links, newLink] })
    setSelectedLinkId(linkId)
    setSelectedNodeId(null)
  }

  function clientToBoard(clientX: number, clientY: number): { x: number; y: number } {
    const svg = svgRef.current
    if (!svg) return { x: 0, y: 0 }
    const rect = svg.getBoundingClientRect()
    const scaleX = rect.width > 0 ? board.width / rect.width : 1
    const scaleY = rect.height > 0 ? board.height / rect.height : 1
    return clampGeoPoint(
      (clientX - rect.left) * scaleX,
      (clientY - rect.top) * scaleY,
      board.width,
      board.height,
    )
  }

  function handleNodeClick(node: GeoNode) {
    if (connectMode) {
      if (!connectFromId) {
        setConnectFromId(node.id)
        setStatus(fill(copy.geoConnectPickEnd, { name: node.label }))
      } else if (connectFromId === node.id) {
        setConnectFromId(null)
        setStatus(copy.geoConnectPickStart)
      } else {
        createLinkBetween(connectFromId, node.id)
        setConnectFromId(null)
        setConnectMode(false)
        setStatus('')
      }
      return
    }
    setSelectedNodeId(node.id)
    setSelectedLinkId(null)
  }

  function onNodePointerDown(node: GeoNode, event: ReactPointerEvent<SVGGElement>) {
    event.stopPropagation()
    if (connectMode) return
    setSelectedNodeId(node.id)
    setSelectedLinkId(null)
    event.currentTarget.setPointerCapture(event.pointerId)
    const pt = clientToBoard(event.clientX, event.clientY)
    dragOriginRef.current = {
      nodeId: node.id,
      offsetX: pt.x - node.x,
      offsetY: pt.y - node.y,
      moved: false,
    }
    setDragState({ nodeId: node.id, x: node.x, y: node.y })
  }

  function onNodePointerMove(event: ReactPointerEvent<SVGGElement>) {
    const origin = dragOriginRef.current
    if (!origin) return
    const pt = clientToBoard(event.clientX, event.clientY)
    const clamped = clampGeoPoint(
      pt.x - origin.offsetX,
      pt.y - origin.offsetY,
      board.width,
      board.height,
    )
    origin.moved = true
    setDragState({ nodeId: origin.nodeId, x: clamped.x, y: clamped.y })
  }

  function onNodePointerUp() {
    const origin = dragOriginRef.current
    const currentDrag = dragState
    dragOriginRef.current = null
    setDragState(null)
    if (!origin || !origin.moved || !currentDrag) return
    patchNode(origin.nodeId, (node) => ({ ...node, x: currentDrag.x, y: currentDrag.y }))
  }

  function onNodeKeyDown(node: GeoNode, event: ReactKeyboardEvent<SVGGElement>) {
    const step = event.shiftKey ? 25 : 10
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      const pos = clampGeoPoint(node.x - step, node.y, board.width, board.height)
      patchNode(node.id, (cur) => ({ ...cur, x: pos.x, y: pos.y }))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      const pos = clampGeoPoint(node.x + step, node.y, board.width, board.height)
      patchNode(node.id, (cur) => ({ ...cur, x: pos.x, y: pos.y }))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      const pos = clampGeoPoint(node.x, node.y - step, board.width, board.height)
      patchNode(node.id, (cur) => ({ ...cur, x: pos.x, y: pos.y }))
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      const pos = clampGeoPoint(node.x, node.y + step, board.width, board.height)
      patchNode(node.id, (cur) => ({ ...cur, x: pos.x, y: pos.y }))
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      handleNodeClick(node)
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      removeNode(node.id)
    }
  }

  async function exportSvg(allTeams: boolean) {
    if (exporting) return
    setExporting(true)
    markExporting(true)
    try {
      const heading = allTeams
        ? `${project.title} — ${schedule.name} (${copy.geoHeading})`
        : `${project.title} — ${schedule.name} — ${activeTeam.name}`
      const svg = allTeams
        ? geoTeamsToSvg(teams, project.scenes, heading)
        : geoBoardToSvg(board, project.scenes, heading)
      const namePart = allTeams ? `${schedule.name} all teams` : `${schedule.name} ${activeTeam.name}`
      const saved = await saveGeoBoardSvg(svg, project.title, namePart)
      if (saved === 'saved') setStatus(copy.geoSvgSaved)
    } finally {
      setExporting(false)
      markExporting(false)
    }
  }

  const displayNodePosition = (node: GeoNode) =>
    dragState?.nodeId === node.id ? { x: dragState.x, y: dragState.y } : { x: node.x, y: node.y }

  const sortedNodes = useMemo(
    () => [...board.nodes].sort((a, b) => (a.kind === 'hub' ? 1 : 0) - (b.kind === 'hub' ? 1 : 0)),
    [board.nodes],
  )

  const selectedLocation = selectedNode?.locationId
    ? locationById.get(selectedNode.locationId)
    : undefined
  const selectedSummary = selectedNode
    ? summarizeNodeSchedule(selectedNode, project.scenes, schedule)
    : null
  const selectedLinkFrom = selectedLink ? nodeById.get(selectedLink.fromId) : undefined
  const selectedLinkTo = selectedLink ? nodeById.get(selectedLink.toId) : undefined
  const selectedLinkGpsEstimate = useMemo(() => {
    if (!selectedLinkFrom?.locationId || !selectedLinkTo?.locationId) return undefined
    return estimateTravelMinutes(
      locationById.get(selectedLinkFrom.locationId),
      locationById.get(selectedLinkTo.locationId),
    )
  }, [locationById, selectedLinkFrom, selectedLinkTo])

  const selectedConnectedToHub = Boolean(
    selectedNode &&
      hubNode &&
      selectedNode.id !== hubNode.id &&
      board.links.some(
        (link) =>
          (link.fromId === hubNode.id && link.toId === selectedNode.id) ||
          (link.fromId === selectedNode.id && link.toId === hubNode.id),
      ),
  )

  return (
    <section className="geo-screen" aria-label={copy.geoHeading}>
      <div className="geo-teams-bar" role="region" aria-label={copy.geoTeamsLabel}>
        <div className="geo-teams-tabs" role="group" aria-label={copy.geoTeamsLabel}>
          {teams.map((team) => {
            const locCount = team.nodes.filter((item) => item.kind === 'location').length
            const isActive = !showingAllTeams && team.id === activeTeam.id
            return (
              <button
                key={team.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => selectTeam(team.id)}
              >
                {`${team.name} (${locCount})`}
              </button>
            )
          })}
          {teams.length > 1 ? (
            <button
              type="button"
              aria-pressed={showingAllTeams}
              onClick={() => setCompareAll((cur) => !cur)}
            >
              {copy.geoViewAllTeams}
            </button>
          ) : null}
          {unmappedScoutGroups.length > 0 ? (
            <button type="button" onClick={syncTeamsFromScout}>
              {copy.geoSyncTeamsFromScout}
            </button>
          ) : null}
        </div>
        <form className="geo-team-add-form ui-quick-add" onSubmit={addTeam}>
          <label>
            <span className="ui-inline-label-muted">{copy.geoAddTeamName}</span>
            <input
              type="text"
              value={newTeamName}
              placeholder={copy.geoAddTeamPlaceholder}
              onChange={(event) => setNewTeamName(event.target.value)}
            />
          </label>
          <button type="submit" disabled={newTeamName.trim().length === 0}>
            {copy.geoAddTeamAction}
          </button>
        </form>
      </div>

      {status ? (
        <p className="scene-note" role="status">
          {status}
        </p>
      ) : null}

      {showingAllTeams ? (
        <>
          <div className="geo-toolbar" role="toolbar" aria-label={copy.geoHeading}>
            <button type="button" disabled={exporting} onClick={() => void exportSvg(true)}>
              {copy.geoExportAllTeamsSvg}
            </button>
          </div>
          <div className="geo-all-teams-grid">
            {teams.map((team) => {
              const teamNodes = [...team.nodes].sort(
                (a, b) => (a.kind === 'hub' ? 1 : 0) - (b.kind === 'hub' ? 1 : 0),
              )
              const teamNodeById = new Map(team.nodes.map((node) => [node.id, node]))
              return (
                <article key={team.id} className="geo-team-card" aria-label={team.name}>
                  <div className="geo-team-card-head">
                    <h2>{team.name}</h2>
                    <button type="button" onClick={() => selectTeam(team.id)}>
                      {copy.geoViewSingleTeam}
                    </button>
                  </div>
                  <div className="geo-canvas-wrap">
                    <svg
                      className="geo-svg"
                      viewBox={`0 0 ${team.width} ${team.height}`}
                      role="img"
                      aria-label={`${team.name} ${copy.geoHeading}`}
                    >
                      <rect x={0} y={0} width={team.width} height={team.height} className="geo-bg" />
                      {team.links.map((link) => {
                        const from = teamNodeById.get(link.fromId)
                        const to = teamNodeById.get(link.toId)
                        if (!from || !to) return null
                        const label = formatTravelLabel(link)
                        const pos = linkLabelPosition(from, to)
                        return (
                          <g key={link.id}>
                            <line
                              x1={from.x}
                              y1={from.y}
                              x2={to.x}
                              y2={to.y}
                              className="geo-link-line"
                            />
                            {label ? (
                              <text x={pos.x} y={pos.y} textAnchor="middle" className="geo-link-label">
                                {label}
                              </text>
                            ) : null}
                          </g>
                        )
                      })}
                      {teamNodes.map((node) => (
                        <g key={node.id}>
                          <GeoNodeGraphic node={node} scenes={project.scenes} />
                        </g>
                      ))}
                    </svg>
                    <GeoLegendBar />
                  </div>
                </article>
              )
            })}
          </div>
        </>
      ) : (
        <>
          <div className="geo-team-meta">
            <label>
              <span className="ui-inline-label-muted">{copy.geoTeamName}</span>
              <InlineInput
                key={activeTeam.id}
                className="ui-inline-title"
                value={activeTeam.name}
                onCommit={(next) => renameActiveTeam(next)}
              />
            </label>
            <label>
              <span className="ui-inline-label-muted">{copy.geoTeamLocationGroup}</span>
              <select
                className="ui-select-pill"
                value={activeTeam.locationGroup ?? ''}
                onChange={(event) => setActiveTeamLocationGroup(event.target.value)}
              >
                <option value="">{copy.geoTeamAllLocations}</option>
                {locationGroups.map((group) => (
                  <option key={group} value={group}>
                    {group}
                  </option>
                ))}
                {activeTeam.locationGroup && !locationGroups.includes(activeTeam.locationGroup) ? (
                  <option value={activeTeam.locationGroup}>{activeTeam.locationGroup}</option>
                ) : null}
              </select>
            </label>
            {teams.length > 1 ? (
              <button type="button" onClick={removeActiveTeam}>
                {copy.geoRemoveTeam}
              </button>
            ) : null}
          </div>

          <div className="geo-toolbar" role="toolbar" aria-label={copy.geoHeading}>
            <button
              type="button"
              className="primary"
              disabled={project.locations.length === 0}
              onClick={pullAllFromScout}
            >
              {copy.geoPullFromScout}
            </button>
            <button
              type="button"
              aria-pressed={connectMode}
              onClick={() => {
                if (connectMode) {
                  setConnectMode(false)
                  setConnectFromId(null)
                  setStatus('')
                } else {
                  setConnectMode(true)
                  setConnectFromId(null)
                  setStatus(copy.geoConnectPickStart)
                }
              }}
            >
              {connectMode ? copy.geoConnectCancel : copy.geoConnectMode}
            </button>
            <button type="button" onClick={runGpsLayout}>
              {copy.geoAutoLayoutGps}
            </button>
            <button type="button" onClick={runColorByDay}>
              {copy.geoColorByDay}
            </button>
            <button type="button" onClick={runOutlineByTime}>
              {copy.geoOutlineByTime}
            </button>
            <button type="button" onClick={addExtraHub}>
              {copy.geoAddHub}
            </button>
            <button type="button" disabled={exporting} onClick={() => void exportSvg(false)}>
              {copy.geoExportSvg}
            </button>
            {teams.length > 1 ? (
              <button type="button" disabled={exporting} onClick={() => void exportSvg(true)}>
                {copy.geoExportAllTeamsSvg}
              </button>
            ) : null}
          </div>

          <div className="geo-workspace">
            <div className="geo-canvas-wrap">
              <svg
                ref={svgRef}
                className="geo-svg"
                viewBox={`0 0 ${board.width} ${board.height}`}
                role="group"
                aria-label={copy.geoCanvasLabel}
                onClick={() => {
                  if (!connectMode) {
                    setSelectedNodeId(null)
                    setSelectedLinkId(null)
                  }
                }}
              >
                <rect x={0} y={0} width={board.width} height={board.height} className="geo-bg" />

                {/* Subtle north indicator */}
                <g aria-hidden="true" transform="translate(34, 34)">
                  <line x1={0} y1={14} x2={0} y2={-8} className="geo-compass-line" />
                  <polyline points="-4,-2 0,-9 4,-2" fill="none" className="geo-compass-line" />
                  <text x={0} y={-14} textAnchor="middle" className="geo-compass-label">
                    N
                  </text>
                </g>

                {/* Travel-time connector lines */}
                {board.links.map((link) => {
                  const fromNode = nodeById.get(link.fromId)
                  const toNode = nodeById.get(link.toId)
                  if (!fromNode || !toNode) return null
                  const fromPos = displayNodePosition(fromNode)
                  const toPos = displayNodePosition(toNode)
                  const midX = (fromPos.x + toPos.x) / 2
                  const midY = (fromPos.y + toPos.y) / 2
                  const travelText = formatTravelLabel(link)
                  const labelPos = linkLabelPosition(fromPos, toPos)
                  const isSelected = selectedLinkId === link.id
                  return (
                    <g
                      key={link.id}
                      className="geo-link-group"
                      data-selected={isSelected ? 'true' : 'false'}
                      tabIndex={0}
                      role="button"
                      aria-label={`${fromNode.label} to ${toNode.label}${travelText ? `, ${travelText}` : ''}`}
                      onClick={(event) => {
                        event.stopPropagation()
                        setSelectedLinkId(link.id)
                        setSelectedNodeId(null)
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Delete' || event.key === 'Backspace') {
                          event.preventDefault()
                          removeLink(link.id)
                        } else if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          setSelectedLinkId(link.id)
                          setSelectedNodeId(null)
                        }
                      }}
                    >
                      <line
                        x1={fromPos.x}
                        y1={fromPos.y}
                        x2={toPos.x}
                        y2={toPos.y}
                        className="geo-link-hit"
                      />
                      <line
                        x1={fromPos.x}
                        y1={fromPos.y}
                        x2={toPos.x}
                        y2={toPos.y}
                        className="geo-link-line"
                      />
                      <circle cx={midX} cy={midY} r={14} className="geo-link-mid-hit" />
                      {!travelText ? <circle cx={midX} cy={midY} r={4} className="geo-link-dot" /> : null}
                      {travelText ? (
                        <text
                          x={labelPos.x}
                          y={labelPos.y}
                          textAnchor="middle"
                          className="geo-link-label"
                        >
                          {travelText}
                        </text>
                      ) : null}
                    </g>
                  )
                })}

                {/* Location bubbles and Home base hub */}
                {sortedNodes.map((node) => {
                  const pos = displayNodePosition(node)
                  const isSelected = selectedNodeId === node.id
                  const isConnectSource = connectFromId === node.id
                  const sceneLine = node.kind === 'location' ? formatNodeSceneLine(node, project.scenes) : ''
                  const noteLine = node.kind === 'location' ? (node.note?.trim() ?? '') : ''
                  const accessibleName = [node.label, sceneLine, noteLine].filter(Boolean).join(' ')
                  return (
                    <g
                      key={node.id}
                      className="geo-node"
                      data-kind={node.kind}
                      data-node-id={node.id}
                      data-selected={isSelected ? 'true' : 'false'}
                      data-connect-source={isConnectSource ? 'true' : 'false'}
                      tabIndex={0}
                      role="button"
                      aria-label={accessibleName}
                      onClick={(event) => {
                        event.stopPropagation()
                        handleNodeClick(node)
                      }}
                      onPointerDown={(event) => onNodePointerDown(node, event)}
                      onPointerMove={onNodePointerMove}
                      onPointerUp={onNodePointerUp}
                      onPointerCancel={onNodePointerUp}
                      onKeyDown={(event) => onNodeKeyDown(node, event)}
                    >
                      <GeoNodeGraphic node={{ ...node, x: pos.x, y: pos.y }} scenes={project.scenes} />
                    </g>
                  )
                })}
              </svg>
              <GeoLegendBar />
            </div>

            <aside className="geo-sidebar">
              <section className="geo-panel" aria-label={copy.geoInspectorHeading}>
                <h2>{copy.geoInspectorHeading}</h2>
                {selectedNode ? (
                  <>
                    <label>
                      <span className="ui-prop-label">{copy.geoNodeLabel}</span>
                      <InlineInput
                        key={`${selectedNode.id}:label`}
                        className="ui-inline-title"
                        value={selectedNode.label}
                        onCommit={(raw) => {
                          const next = raw.trim()
                          if (!next || next === selectedNode.label) return
                          patchNode(selectedNode.id, (cur) => ({ ...cur, label: next }))
                        }}
                      />
                    </label>

                    <label>
                      <span className="ui-prop-label">{copy.geoLinkedLocation}</span>
                      <select
                        className="ui-select-pill"
                        value={selectedNode.locationId ?? ''}
                        onChange={(event) => {
                          const locId = event.target.value
                          patchNode(selectedNode.id, (cur) => {
                            const next = { ...cur }
                            if (locId) {
                              next.locationId = locId
                            } else {
                              delete next.locationId
                            }
                            return next
                          })
                        }}
                      >
                        <option value="">{copy.geoNoLinkedLocation}</option>
                        {project.locations.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.group ? `${loc.name} (${loc.group})` : loc.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    {selectedLocation ? (
                      <div className="geo-scout-details">
                        {selectedLocation.group ? <p>{`Team: ${selectedLocation.group}`}</p> : null}
                        {selectedLocation.address ? <p>{selectedLocation.address}</p> : null}
                        {selectedLocation.lat !== undefined && selectedLocation.lon !== undefined ? (
                          <p>{`GPS: ${selectedLocation.lat}, ${selectedLocation.lon}`}</p>
                        ) : null}
                        {selectedLocation.parking ? <p>{`Parking: ${selectedLocation.parking}`}</p> : null}
                        {selectedLocation.scoutingNotes ? <p>{selectedLocation.scoutingNotes}</p> : null}
                        {(selectedLocation.photos?.length ?? 0) > 0 ? (
                          <div className="location-scout-photos">
                            {(selectedLocation.photos ?? []).slice(0, 3).map((hash, idx) => (
                              <MediaThumb
                                key={hash}
                                hash={hash}
                                alt={`${selectedLocation.name} scout ${idx + 1}`}
                                className="capture-thumb"
                              />
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    {selectedNode.kind === 'location' ? (
                      <>
                        <div>
                          <span className="help">{copy.geoBubbleColor}</span>
                          <div className="geo-swatch-row" role="group" aria-label={copy.geoBubbleColor}>
                            {geoBubbleColors.map((color) => (
                              <button
                                key={color}
                                type="button"
                                className="geo-swatch-btn"
                                aria-pressed={selectedNode.color === color}
                                onClick={() => patchNode(selectedNode.id, (cur) => ({ ...cur, color }))}
                              >
                                <span className="geo-swatch-dot" data-color={color} aria-hidden="true" />
                                {colorLabel(color)}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="geo-row">
                          <label>
                            <span className="ui-prop-label">{copy.geoBorderColor}</span>
                            <select
                              className="ui-select-pill"
                              value={selectedNode.borderColor ?? 'default'}
                              onChange={(event) =>
                                patchNode(selectedNode.id, (cur) => ({
                                  ...cur,
                                  borderColor: event.target.value as GeoBorderColor,
                                }))
                              }
                            >
                              {geoBorderColors.map((border) => (
                                <option key={border} value={border}>
                                  {borderLabel(border)}
                                </option>
                              ))}
                            </select>
                          </label>
                          <div className="ui-prop-item">
                            <span className="ui-prop-label">{copy.geoBubbleSize}</span>
                            <SegmentedControl
                              size="sm"
                              ariaLabel={copy.geoBubbleSize}
                              value={selectedNode.size ?? 'md'}
                              options={geoNodeSizes.map((sz) => ({
                                value: sz,
                                label: sizeShortLabel(sz),
                                title: sizeLabel(sz),
                              }))}
                              onChange={(size) =>
                                patchNode(selectedNode.id, (cur) => ({
                                  ...cur,
                                  size,
                                }))
                              }
                            />
                          </div>
                        </div>

                        <div className="geo-swatch-row" role="group" aria-label="Border ring swatches">
                          {geoBorderColors.map((border) => (
                            <button
                              key={border}
                              type="button"
                              className="geo-swatch-btn"
                              aria-pressed={(selectedNode.borderColor ?? 'default') === border}
                              title={borderLabel(border)}
                              onClick={() =>
                                patchNode(selectedNode.id, (cur) => ({
                                  ...cur,
                                  borderColor: border,
                                }))
                              }
                            >
                              <span
                                className="geo-legend-oval"
                                style={{ borderColor: `var(--geo-border-${border})` }}
                                aria-hidden="true"
                              />
                              <span>{borderLabel(border)}</span>
                            </button>
                          ))}
                        </div>

                        <label>
                          <span className="ui-prop-label">{copy.geoSceneLabelOverride}</span>
                          <InlineInput
                            key={`${selectedNode.id}:sceneLabel`}
                            value={selectedNode.sceneLabel ?? ''}
                            placeholder={copy.geoSceneLabelPlaceholder}
                            onCommit={(raw) => {
                              const next = raw.trim()
                              if (next === (selectedNode.sceneLabel ?? '')) return
                              patchNode(selectedNode.id, (cur) => {
                                const updated = { ...cur }
                                if (next) updated.sceneLabel = next
                                else delete updated.sceneLabel
                                return updated
                              })
                            }}
                          />
                        </label>

                        <label>
                          <span className="ui-prop-label">{copy.geoNodeNote}</span>
                          <InlineInput
                            key={`${selectedNode.id}:note`}
                            value={selectedNode.note ?? ''}
                            placeholder="1hr / 10mins"
                            onCommit={(raw) => {
                              const next = raw.trim()
                              if (next === (selectedNode.note ?? '')) return
                              patchNode(selectedNode.id, (cur) => {
                                const updated = { ...cur }
                                if (next) updated.note = next
                                else delete updated.note
                                return updated
                              })
                            }}
                          />
                        </label>

                        {selectedSummary ? (
                          <p className="help">
                            {selectedSummary.dayLabels.length > 0
                              ? fill(copy.geoScheduledOn, { days: selectedSummary.dayLabels.join(', ') })
                              : copy.geoUnscheduled}
                          </p>
                        ) : null}

                        {liveScenes.length > 0 ? (
                          <div className="geo-scenes-box">
                            <h3>{copy.geoScenesHeading}</h3>
                            <ToggleSwitch
                              checked={selectedNode.sceneIds === undefined}
                              label={copy.geoScenesAutoMode}
                              onChange={(auto) => {
                                if (auto) {
                                  patchNode(selectedNode.id, (cur) => {
                                    const next = { ...cur }
                                    delete next.sceneIds
                                    return next
                                  })
                                } else {
                                  const autoIds = resolveNodeScenes(selectedNode, project.scenes).map((s) => s.id)
                                  patchNode(selectedNode.id, (cur) => ({ ...cur, sceneIds: autoIds }))
                                }
                              }}
                            />
                            {selectedNode.sceneIds !== undefined ? (
                              <div className="ui-chip-bar" role="group" aria-label={copy.geoScenesCustomMode}>
                                {liveScenes.map((scene) => {
                                  const checked = selectedNode.sceneIds?.includes(scene.id) ?? false
                                  return (
                                    <button
                                      key={scene.id}
                                      type="button"
                                      className="ui-chip-btn"
                                      aria-pressed={checked}
                                      onClick={() => {
                                        const current = selectedNode.sceneIds ?? []
                                        const nextIds = checked
                                          ? current.filter((id) => id !== scene.id)
                                          : [...current, scene.id]
                                        patchNode(selectedNode.id, (cur) => ({ ...cur, sceneIds: nextIds }))
                                      }}
                                    >
                                      {`Sc. ${scene.number} · ${scene.set || scene.heading}`}
                                    </button>
                                  )
                                })}
                              </div>
                            ) : null}
                          </div>
                        ) : null}

                        <div className="geo-row">
                          {hubNode && !selectedConnectedToHub ? (
                            <button
                              type="button"
                              onClick={() => createLinkBetween(hubNode.id, selectedNode.id)}
                            >
                              {copy.geoConnectToHub}
                            </button>
                          ) : null}
                          {selectedNode.locationId ? (
                            <button
                              type="button"
                              onClick={() => onFilterLocation(selectedNode.locationId!)}
                            >
                              {copy.geoFilterOnBoard}
                            </button>
                          ) : null}
                        </div>
                      </>
                    ) : null}

                    {selectedNode.kind === 'location' ||
                    board.nodes.filter((item) => item.kind === 'hub').length > 1 ? (
                      <button type="button" onClick={() => removeNode(selectedNode.id)}>
                        {copy.geoDeleteNode}
                      </button>
                    ) : null}
                  </>
                ) : selectedLink ? (
                  <>
                    <p className="help">
                      {`${selectedLinkFrom?.label ?? '?'} → ${selectedLinkTo?.label ?? '?'}`}
                    </p>
                    <div className="ui-chip-bar" role="group" aria-label="Travel time presets">
                      {TRAVEL_TIME_PRESETS.map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          className="ui-chip-btn"
                          aria-pressed={selectedLink.travelMinutes === mins}
                          onClick={() =>
                            patchLink(selectedLink.id, (cur) => ({
                              ...cur,
                              travelMinutes: mins,
                            }))
                          }
                        >
                          {`${mins}m`}
                        </button>
                      ))}
                    </div>
                    <label>
                      <span className="ui-prop-label">{copy.geoTravelMinutes}</span>
                      <InlineInput
                        type="number"
                        inputMode="numeric"
                        key={`${selectedLink.id}:min`}
                        value={selectedLink.travelMinutes !== undefined ? String(selectedLink.travelMinutes) : ''}
                        placeholder="Minutes"
                        onCommit={(rawText) => {
                          const raw = rawText.trim()
                          if (!raw) {
                            if (selectedLink.travelMinutes === undefined) return
                            patchLink(selectedLink.id, (cur) => {
                              const next = { ...cur }
                              delete next.travelMinutes
                              return next
                            })
                            return
                          }
                          const parsed = Number(raw)
                          if (!Number.isFinite(parsed) || parsed < 0) return
                          patchLink(selectedLink.id, (cur) => ({ ...cur, travelMinutes: parsed }))
                        }}
                      />
                    </label>
                    <label>
                      <span className="ui-prop-label">{copy.geoTravelCustomLabel}</span>
                      <InlineInput
                        key={`${selectedLink.id}:label`}
                        value={selectedLink.label ?? ''}
                        placeholder={copy.geoTravelCustomPlaceholder}
                        onCommit={(raw) => {
                          const next = raw.trim()
                          if (next === (selectedLink.label ?? '')) return
                          patchLink(selectedLink.id, (cur) => {
                            const updated = { ...cur }
                            if (next) updated.label = next
                            else delete updated.label
                            return updated
                          })
                        }}
                      />
                    </label>
                    {selectedLinkGpsEstimate !== undefined ? (
                      <button
                        type="button"
                        onClick={() =>
                          patchLink(selectedLink.id, (cur) => ({
                            ...cur,
                            travelMinutes: selectedLinkGpsEstimate,
                          }))
                        }
                      >
                        {`${copy.geoEstimateFromGps} (~${selectedLinkGpsEstimate} min)`}
                      </button>
                    ) : null}
                    <button type="button" onClick={() => removeLink(selectedLink.id)}>
                      {copy.geoDeleteLink}
                    </button>
                  </>
                ) : (
                  <p className="help">{copy.geoInspectorEmpty}</p>
                )}
              </section>

              <section className="geo-panel" aria-label={copy.geoScoutDrawerHeading}>
                <div className="geo-scout-head">
                  <h3>{copy.geoScoutDrawerHeading}</h3>
                  {activeTeam.locationGroup ? (
                    <SegmentedControl
                      size="sm"
                      ariaLabel={copy.geoTeamLocationGroup}
                      value={scoutFilterMode}
                      options={[
                        { value: 'team', label: copy.geoScoutFilterTeam },
                        { value: 'all', label: copy.geoScoutFilterAll },
                      ]}
                      onChange={setScoutFilterMode}
                    />
                  ) : null}
                </div>
                {visibleScoutLocations.length === 0 ? (
                  <p className="help">{copy.geoScoutEmpty}</p>
                ) : (
                  <ul className="geo-scout-list">
                    {visibleScoutLocations.map((loc) => {
                      const placedHere = placedOnActiveTeam.get(loc.id) ?? 0
                      const mappedTeams = teamsByLocationId.get(loc.id) ?? []
                      const linkedScenes = liveScenes.filter((scene) => scene.locationId === loc.id)
                      const photos = scoutPhotoCounts.get(loc.id) ?? 0
                      return (
                        <li key={loc.id} className="geo-scout-item">
                          <div className="geo-scout-meta">
                            <strong>{loc.name}</strong>
                            <div className="geo-scout-badges">
                              {placedHere > 0 ? (
                                <span className="geo-badge">{copy.geoOnMapBadge}</span>
                              ) : mappedTeams.length > 0 ? (
                                <span className="geo-badge">
                                  {fill(copy.geoOnTeamBadge, { team: mappedTeams[0]! })}
                                </span>
                              ) : null}
                              {loc.lat !== undefined && loc.lon !== undefined ? (
                                <span className="geo-badge">{copy.geoGpsBadge}</span>
                              ) : null}
                              {loc.group ? <span className="geo-badge">{loc.group}</span> : null}
                              {linkedScenes.length > 0 ? (
                                <span>{`Sc. ${linkedScenes.map((s) => s.number).join(', ')}`}</span>
                              ) : null}
                              {photos > 0 ? <span>{`${photos} photo${photos === 1 ? '' : 's'}`}</span> : null}
                            </div>
                          </div>
                          <button type="button" onClick={() => addSingleLocation(loc)}>
                            {placedHere > 0 ? copy.geoAddSplitBubble : copy.geoAddToMap}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>

              <section className="geo-panel" aria-label={copy.geoAddCustomHeading}>
                <h3>{copy.geoAddCustomHeading}</h3>
                <form className="ui-quick-add" onSubmit={addCustomBubble}>
                  <label>
                    <span className="ui-inline-label-muted">{copy.geoCustomName}</span>
                    <input
                      type="text"
                      value={customName}
                      placeholder={copy.geoCustomPlaceholder}
                      onChange={(event) => setCustomName(event.target.value)}
                    />
                  </label>
                  <ToggleSwitch
                    checked={customAddToLocations}
                    label={copy.geoSaveToLocations}
                    onChange={setCustomAddToLocations}
                  />
                  <button type="submit" disabled={customName.trim().length === 0}>
                    {copy.geoAddBubble}
                  </button>
                </form>
              </section>
            </aside>
          </div>
        </>
      )}
    </section>
  )
}

function GeoLegendBar() {
  return (
    <div className="geo-legend" aria-label={copy.geoLegendLabel}>
      <span className="help">{`${copy.geoLegendLabel}:`}</span>
      <span className="geo-legend-item">
        <span className="geo-legend-oval" data-border="amber" aria-hidden="true" />
        {copy.geoLegendDay}
      </span>
      <span className="geo-legend-item">
        <span className="geo-legend-oval" data-border="ink" aria-hidden="true" />
        {copy.geoLegendNight}
      </span>
      <span className="geo-legend-item">
        <span className="geo-legend-oval" data-border="red" aria-hidden="true" />
        {copy.geoLegendSunset}
      </span>
    </div>
  )
}

function GeoNodeGraphic({ node, scenes }: { node: GeoNode; scenes: readonly Scene[] }) {
  if (node.kind === 'hub') {
    const lines = wrapBubbleText(node.label, 12)
    const startY = node.y - ((lines.length - 1) * 14) / 2 + 4
    return (
      <>
        <circle cx={node.x} cy={node.y} r={HOME_BASE_RADIUS} className="geo-shape geo-hub-circle" />
        <text textAnchor="middle" className="geo-hub-text">
          {lines.map((line, idx) => (
            <tspan key={`${node.id}-hub-${idx}`} x={node.x} y={startY + idx * 14}>
              {idx > 0 ? ` ${line}` : line}
            </tspan>
          ))}
        </text>
      </>
    )
  }

  const { rx, ry } = bubbleRadii(node.size ?? 'md')
  const titleLines = wrapBubbleText(
    node.label,
    node.size === 'sm' ? 14 : node.size === 'lg' ? 22 : 17,
  )
  const sceneLine = formatNodeSceneLine(node, scenes)
  const noteLine = node.note?.trim() ?? ''
  const rows: { text: string; className: string }[] = titleLines.map((line) => ({
    text: line,
    className: 'geo-bubble-title',
  }))
  if (sceneLine) rows.push({ text: sceneLine, className: 'geo-bubble-sub' })
  if (noteLine) rows.push({ text: noteLine, className: 'geo-bubble-note' })

  const lineHeight = 13
  const startY = node.y - ((rows.length - 1) * lineHeight) / 2 + 4

  return (
    <>
      <ellipse
        cx={node.x}
        cy={node.y}
        rx={rx}
        ry={ry}
        className="geo-shape geo-bubble"
        data-color={node.color}
        data-border={node.borderColor ?? 'default'}
      />
      <text textAnchor="middle">
        {rows.map((row, idx) => (
          <tspan
            key={`${node.id}-row-${idx}`}
            x={node.x}
            y={startY + idx * lineHeight}
            className={row.className}
          >
            {idx > 0 ? ` ${row.text}` : row.text}
          </tspan>
        ))}
      </text>
    </>
  )
}
