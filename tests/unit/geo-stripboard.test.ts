import { describe, expect, it } from 'vitest'
import { apply, createProject, validate, type GeoBoard, type Location, type Project, type Scene } from '../../src/model'
import {
  addLocationNodeToBoard,
  autoLayoutByGps,
  boardFromGeoTeams,
  colorNodesByShootDay,
  createDefaultGeoBoard,
  createDefaultGeoTeam,
  createTeamsFromLocationGroups,
  estimateTravelMinutes,
  formatNodeSceneLine,
  formatTravelLabel,
  geoBoardToSvg,
  geoTeamsToSvg,
  getGeoTeams,
  outlineNodesByTimeOfDay,
  pickOutlineForScenes,
  pullScoutedLocations,
  pullScoutedLocationsForTeam,
  summarizeNodeSchedule,
} from '../../src/schedule/geo'

function makeCounter() {
  let n = 0
  return () => `id-${++n}`
}

function makeScene(id: string, number: string, locationId?: string, overrides: Partial<Scene> = {}): Scene {
  return {
    id,
    number,
    omitted: false,
    intExt: 'EXT',
    set: `SET ${number}`,
    timeOfDay: 'DAY',
    heading: `EXT. SET ${number} - DAY`,
    lineStart: 1,
    lineEnd: 5,
    pageStart: 1,
    eighths: 8,
    synopsis: '',
    notes: '',
    ...(locationId ? { locationId } : {}),
    elementIds: [],
    highlights: [],
    ...overrides,
  }
}

function makeLocation(id: string, name: string, overrides: Partial<Location> = {}): Location {
  return {
    id,
    name,
    address: '',
    parking: '',
    scoutingNotes: '',
    ...overrides,
  }
}

describe('Geographical stripboard logic', () => {
  it('initializes with a Home base hub node', () => {
    const board = createDefaultGeoBoard(makeCounter())
    expect(board.nodes).toHaveLength(1)
    expect(board.nodes[0]?.kind).toBe('hub')
    expect(board.nodes[0]?.label).toBe('Home base')
    expect(board.links).toHaveLength(0)
  })

  it('pulls scouted locations, clusters groups, maps Day/Night/Sunset outlines, and formats scenes', () => {
    const ids = makeCounter()
    const locs: Location[] = [
      makeLocation('l-hill', 'Hilltop', { group: 'North Ridge' }),
      makeLocation('l-firepit', 'Homestead Firepit', { group: 'Village 1' }),
      makeLocation('l-borehole', 'TBD = Borehole'),
    ]
    const scenes: Scene[] = [
      makeScene('s1', '1', 'l-hill', { timeOfDay: 'DAY' }),
      makeScene('s9', '9', 'l-hill', { timeOfDay: 'DAY' }),
      makeScene('s23', '23', 'l-firepit', { timeOfDay: 'NIGHT' }),
      makeScene('s27', '27', 'l-borehole', { timeOfDay: 'SUNSET' }),
    ]

    const { board, addedCount } = pullScoutedLocations(undefined, locs, scenes, undefined, ids)
    expect(addedCount).toBe(3)
    expect(board.nodes.filter((n) => n.kind === 'hub')).toHaveLength(1)
    expect(board.nodes.filter((n) => n.kind === 'location')).toHaveLength(3)

    const hillNode = board.nodes.find((n) => n.locationId === 'l-hill')!
    const firepitNode = board.nodes.find((n) => n.locationId === 'l-firepit')!
    const boreholeNode = board.nodes.find((n) => n.locationId === 'l-borehole')!
    expect(formatNodeSceneLine(hillNode, scenes)).toBe('Sc. 1, 9')
    expect(formatNodeSceneLine(firepitNode, scenes)).toBe('Sc. 23')
    expect(formatNodeSceneLine(boreholeNode, scenes)).toBe('Sc. 27')
    // Yellow = Day, Black (ink) = Night, Red = Sunset
    expect(hillNode.borderColor).toBe('amber')
    expect(firepitNode.borderColor).toBe('ink')
    expect(boreholeNode.borderColor).toBe('red')
    expect(pickOutlineForScenes([makeScene('s-dusk', '30', undefined, { timeOfDay: 'DUSK' })])).toBe('red')

    // Re-applying outlineNodesByTimeOfDay updates stale borders
    const reset = {
      ...board,
      nodes: board.nodes.map((node) => ({ ...node, borderColor: 'default' as const })),
    }
    const outlined = outlineNodesByTimeOfDay(reset, scenes)
    expect(outlined.nodes.find((n) => n.locationId === 'l-hill')?.borderColor).toBe('amber')
    expect(outlined.nodes.find((n) => n.locationId === 'l-firepit')?.borderColor).toBe('ink')
    expect(outlined.nodes.find((n) => n.locationId === 'l-borehole')?.borderColor).toBe('red')

    // Pulling again adds nothing new
    const second = pullScoutedLocations(board, locs, scenes, undefined, ids)
    expect(second.addedCount).toBe(0)
  })

  it('projects GPS-equipped locations north-up / east-right and estimates drive times', () => {
    const ids = makeCounter()
    const base = makeLocation('l-base', 'Basecamp', { lat: 0.0, lon: 0.0 })
    const north = makeLocation('l-north', 'North Village', { lat: 0.35, lon: 0.0 })
    const west = makeLocation('l-west', 'West Homestead', { lat: 0.0, lon: -0.25 })
    const locations = [base, north, west]

    let board = createDefaultGeoBoard(ids)
    board = {
      ...board,
      nodes: board.nodes.map((node) => (node.kind === 'hub' ? { ...node, locationId: 'l-base' } : node)),
    }
    const pulled = pullScoutedLocations(board, locations, [], undefined, ids)
    const laid = autoLayoutByGps(pulled.board, locations)

    const hubNode = laid.nodes.find((n) => n.kind === 'hub')!
    const northNode = laid.nodes.find((n) => n.locationId === 'l-north')!
    const westNode = laid.nodes.find((n) => n.locationId === 'l-west')!

    // North has smaller SVG y than Home base; West has smaller SVG x than Home base
    expect(northNode.y).toBeLessThan(hubNode.y)
    expect(westNode.x).toBeLessThan(hubNode.x)

    const northEst = estimateTravelMinutes(base, north)
    expect(northEst).toBeGreaterThan(30)
    const northLink = laid.links.find((l) => l.toId === northNode.id)
    expect(northLink?.travelMinutes).toBe(northEst)
    expect(formatTravelLabel(northLink!)).toMatch(/minutes$/)
  })

  it('supports split bubbles for one location and shoot-day color coding', () => {
    const ids = makeCounter()
    const church = makeLocation('l-church', 'Old Church')
    const scenes = [makeScene('s13', '13', 'l-church'), makeScene('s21', '21', 'l-church'), makeScene('s22', '22', 'l-church')]
    let project: Project = createProject({ title: 'Test', id: 'p1', scheduleId: 'sch1' })
    project = apply(project, {
      type: 'batch',
      commands: [
        { type: 'add-location', location: church },
        ...scenes.map((scene) => ({ type: 'add-scene' as const, scene })),
        {
          type: 'set-strips',
          scheduleId: 'sch1',
          strips: [
            { kind: 'day', id: 'd1', label: 'Day 1' },
            { kind: 'scene', id: 'st1', sceneId: 's13', dayId: 'd1' },
            { kind: 'day', id: 'd2', label: 'Day 2' },
            { kind: 'scene', id: 'st2', sceneId: 's21', dayId: 'd2' },
            { kind: 'scene', id: 'st3', sceneId: 's22', dayId: 'd2' },
          ],
        },
      ],
    })

    const schedule = project.schedules[0]!
    let board = createDefaultGeoBoard(ids)
    const first = addLocationNodeToBoard(board, church, [church], scenes, schedule, ids)
    board = first.board
    const second = addLocationNodeToBoard(board, church, [church], scenes, schedule, ids)
    board = second.board

    // Assign split scene subsets
    board = {
      ...board,
      nodes: board.nodes.map((node) => {
        if (node.id === first.node.id) return { ...node, sceneIds: ['s13'] }
        if (node.id === second.node.id) return { ...node, sceneIds: ['s21', 's22'] }
        return node
      }),
    }

    const colored = colorNodesByShootDay(board, scenes, schedule)
    const n1 = colored.nodes.find((n) => n.id === first.node.id)!
    const n2 = colored.nodes.find((n) => n.id === second.node.id)!
    expect(formatNodeSceneLine(n1, scenes)).toBe('Sc. 13')
    expect(formatNodeSceneLine(n2, scenes)).toBe('Sc. 21, 22')
    expect(n1.color).toBe('amber')
    expect(n2.color).toBe('sage')
    expect(summarizeNodeSchedule(n2, scenes, schedule).dayLabels).toEqual(['Day 2'])
  })

  it('exports standalone SVG with Home base, bubbles, scene labels, and travel times', () => {
    const ids = makeCounter()
    const loc = makeLocation('l1', 'Village Homestead')
    const scenes = [makeScene('s17', '17', 'l1'), makeScene('s18', '18', 'l1')]
    const pulled = pullScoutedLocations(undefined, [loc], scenes, undefined, ids)
    const board: GeoBoard = {
      ...pulled.board,
      links: pulled.board.links.map((link) => ({ ...link, travelMinutes: 35 })),
    }

    const svg = geoBoardToSvg(board, scenes, 'Harvest Moon — Schedule 1')
    expect(svg).toContain('<svg')
    expect(svg).toContain('Home base')
    expect(svg).toContain('Village Homestead')
    expect(svg).toContain('Sc. 17, 18')
    expect(svg).toContain('35 minutes')
  })

  it('persists geoBoard via update-schedule, remaps on duplicate-schedule, and clears locationId on remove-location', () => {
    const ids = makeCounter()
    let project = createProject({ title: 'Map Film', id: 'p1', scheduleId: 'sch1' })
    const loc = makeLocation('loc-1', 'Mill Barn')
    project = apply(project, { type: 'add-location', location: loc })

    const pulled = pullScoutedLocations(undefined, [loc], [], project.schedules[0], ids)
    project = apply(project, {
      type: 'update-schedule',
      scheduleId: 'sch1',
      patch: { geoBoard: pulled.board },
    })
    expect(() => validate(project)).not.toThrow()
    expect(project.schedules[0]?.geoBoard?.nodes).toHaveLength(2)

    // Duplicate schedule remaps node and link IDs independently
    project = apply(project, { type: 'duplicate-schedule', scheduleId: 'sch1', name: 'Draft B' })
    expect(() => validate(project)).not.toThrow()
    const origIds = new Set(project.schedules[0]!.geoBoard!.nodes.map((n) => n.id))
    const copyIds = project.schedules[1]!.geoBoard!.nodes.map((n) => n.id)
    expect(copyIds.every((id) => !origIds.has(id))).toBe(true)

    // Removing the location clears locationId on geoBoard nodes without deleting the bubbles
    project = apply(project, { type: 'remove-location', locationId: 'loc-1' })
    expect(() => validate(project)).not.toThrow()
    expect(project.schedules[0]!.geoBoard!.nodes.every((n) => n.locationId === undefined)).toBe(true)

    // Self-loop links fail schema validation
    const invalidBoard: GeoBoard = {
      width: 960,
      height: 600,
      nodes: [{ id: 'n1', kind: 'hub', label: 'Home base', x: 100, y: 100, color: 'sky' }],
      links: [{ id: 'k1', fromId: 'n1', toId: 'n1', travelMinutes: 5 }],
    }
    expect(() =>
      apply(project, {
        type: 'update-schedule',
        scheduleId: 'sch1',
        patch: { geoBoard: invalidBoard },
      }),
    ).toThrow()
  })

  it('supports multiple regional teams (e.g. England & Colorado) with separate Home bases and local GPS scales', () => {
    const ids = makeCounter()
    const locs: Location[] = [
      makeLocation('uk-1', 'Oxford Barn', { group: 'England', lat: 51.752, lon: -1.257 }),
      makeLocation('uk-2', 'Cotswold Lane', { group: 'England', lat: 51.833, lon: -1.843 }),
      makeLocation('co-1', 'Boulder Trail', { group: 'Colorado', lat: 40.015, lon: -105.27 }),
      makeLocation('co-2', 'Red Rocks Overlook', { group: 'Colorado', lat: 39.665, lon: -105.205 }),
    ]
    const scenes: Scene[] = [
      makeScene('s1', '1', 'uk-1', { timeOfDay: 'DAY' }),
      makeScene('s2', '2', 'uk-2', { timeOfDay: 'NIGHT' }),
      makeScene('s3', '3', 'co-1', { timeOfDay: 'SUNSET' }),
      makeScene('s4', '4', 'co-2', { timeOfDay: 'DAY' }),
    ]

    const synced = createTeamsFromLocationGroups(undefined, locs, scenes, undefined, ids)
    expect(synced.createdTeams).toBe(2)
    expect(synced.addedLocations).toBe(4)

    const teams = getGeoTeams(synced.board, ids)
    expect(teams.map((t) => t.name)).toEqual(['Colorado', 'England'])

    const colorado = teams.find((t) => t.name === 'Colorado')!
    const england = teams.find((t) => t.name === 'England')!

    // Each team has its own Home base and only its region's locations
    expect(colorado.nodes.filter((n) => n.kind === 'hub')).toHaveLength(1)
    expect(england.nodes.filter((n) => n.kind === 'hub')).toHaveLength(1)
    expect(colorado.nodes.filter((n) => n.kind === 'location').map((n) => n.label).sort()).toEqual([
      'Boulder Trail',
      'Red Rocks Overlook',
    ])
    expect(england.nodes.filter((n) => n.kind === 'location').map((n) => n.label).sort()).toEqual([
      'Cotswold Lane',
      'Oxford Barn',
    ])

    // Local GPS scaling keeps Boulder north of Red Rocks (smaller y) without cross-ocean squishing
    const boulder = colorado.nodes.find((n) => n.locationId === 'co-1')!
    const redRocks = colorado.nodes.find((n) => n.locationId === 'co-2')!
    expect(boulder.y).toBeLessThan(redRocks.y)
    expect(redRocks.y - boulder.y).toBeGreaterThan(100)
    expect(boulder.borderColor).toBe('red') // Sunset
    expect(redRocks.borderColor).toBe('amber') // Day

    // Pulling again on a specific team adds nothing new
    const repull = pullScoutedLocationsForTeam(england, locs, scenes, undefined, ids)
    expect(repull.addedCount).toBe(0)

    // Multi-team SVG includes both team headers and locations
    const multiSvg = geoTeamsToSvg(teams, scenes, 'Transatlantic Shoot')
    expect(multiSvg).toContain('England')
    expect(multiSvg).toContain('Colorado')
    expect(multiSvg).toContain('Oxford Barn')
    expect(multiSvg).toContain('Boulder Trail')

    // Persist multi-team board, duplicate schedule, and remove a location cleanly across teams
    let project = createProject({ title: 'Transatlantic', id: 'p-multi', scheduleId: 'sch1' })
    project = apply(project, {
      type: 'batch',
      commands: [
        ...locs.map((location) => ({ type: 'add-location' as const, location })),
        { type: 'update-schedule', scheduleId: 'sch1', patch: { geoBoard: synced.board } },
      ],
    })
    expect(() => validate(project)).not.toThrow()

    project = apply(project, { type: 'duplicate-schedule', scheduleId: 'sch1', name: 'Draft 2' })
    expect(() => validate(project)).not.toThrow()
    expect(project.schedules[1]?.geoBoard?.teams).toHaveLength(2)

    project = apply(project, { type: 'remove-location', locationId: 'uk-1' })
    expect(() => validate(project)).not.toThrow()
    const englandAfter = project.schedules[0]?.geoBoard?.teams?.find((t) => t.name === 'England')
    expect(englandAfter?.nodes.some((n) => n.locationId === 'uk-1')).toBe(false)

    // Manual team creation helper keeps activeTeamId valid
    const extraTeam = createDefaultGeoTeam('Unit 3', ids, 'Iceland')
    const combined = boardFromGeoTeams([...teams, extraTeam], extraTeam.id)
    expect(combined.activeTeamId).toBe(extraTeam.id)
    expect(combined.teams).toHaveLength(3)
  })
})
