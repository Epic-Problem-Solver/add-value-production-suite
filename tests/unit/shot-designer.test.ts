import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  apply,
  createProject,
  validate,
  type FloorPlan,
  type Project,
} from '../../src/model'
import { floorPlanPdf } from '../../src/pdf/floorplan'
import {
  addWaypointToItem,
  applyMoveWithFollowers,
  beamFromDragPoint,
  buildPullFromShotListPatch,
  buildSyncToShotListCommands,
  computeAxis180,
  COVERAGE_TEMPLATES,
  createFloorPlanItem,
  createRoomWalls,
  createTemplateItems,
  doorGeometry,
  endpointsToSegment,
  evaluateItemPose,
  evaluatePlanPoses,
  floorPlanToSvg,
  fovFromDragPoint,
  isCameraAcrossAxis,
  LAYER_PRESETS,
  lensToFovDeg,
  lerpAngle,
  lightBeamPoints,
  snapToGrid,
  snapToWallEndpoints,
  zoomViewportAroundPoint,
} from '../../src/visual/floorplan'

const fontBytes = new Uint8Array(readFileSync('src/pdf/script-latin-400.ttf'))

function makeProject(): Project {
  const base = createProject({ title: 'Neon Diner', id: 'p-sd', scheduleId: 's-sd' })
  return apply(base, {
    type: 'add-scene',
    scene: {
      id: 'sc-1',
      number: '1',
      omitted: false,
      intExt: 'INT',
      set: 'DINER',
      timeOfDay: 'NIGHT',
      heading: 'INT. DINER - NIGHT',
      lineStart: 0,
      lineEnd: 10,
      pageStart: 1,
      eighths: 8,
      synopsis: 'Two detectives argue across a booth.',
      notes: '',
      elementIds: [],
      highlights: [],
    },
  })
}

describe('Shot Designer engine, animation, 180-degree line, and Shot List sync', () => {
  it('validates extended Shot Designer plans and stays backwards-compatible with legacy plans', () => {
    let project = makeProject()
    const legacyPlan: FloorPlan = {
      id: 'fp-legacy',
      name: 'Legacy Diagram',
      notes: '',
      width: 800,
      height: 500,
      items: [{ id: 'i1', kind: 'camera', label: 'Cam A', x: 200, y: 200, rotation: 0, lens: '35mm', fovDeg: 54 }],
    }
    const richPlan: FloorPlan = {
      id: 'fp-rich',
      name: 'Diner Booth Master',
      sceneId: 'sc-1',
      notes: 'Dolly push into booth',
      width: 960,
      height: 600,
      durationSec: 10,
      unit: 'ft',
      backgroundOpacity: 0.5,
      layers: { ...LAYER_PRESETS.camera },
      items: [
        {
          ...createFloorPlanItem('actor', 0, 300, 200, 'a1', { label: 'Elena', color: 'amber' }),
          stance: 'seated',
          path: [{ id: 'wp1', x: 500, y: 200, t: 1, label: 'M1' }],
        },
        {
          ...createFloorPlanItem('camera', 0, 300, 420, 'c1', { cameraRig: 'dolly', color: 'blue' }),
          trackTargetId: 'a1',
          shotNumber: '1A',
          shotSize: 'Wide',
        },
        createFloorPlanItem('light', 0, 200, 120, 'l1', { lightKind: 'softbox' }),
        createFloorPlanItem('window', 0, 480, 80, 'w1'),
        createFloorPlanItem('note', 0, 700, 140, 'n1', { label: 'Check reflection' }),
      ],
    }

    project = apply(project, {
      type: 'batch',
      commands: [
        { type: 'add-floor-plan', floorPlan: legacyPlan },
        { type: 'add-floor-plan', floorPlan: richPlan },
      ],
    })
    const validated = validate(project)
    expect(validated.floorPlans).toHaveLength(2)
    expect(validated.floorPlans?.[1]?.durationSec).toBe(10)
    expect(validated.floorPlans?.[1]?.items[0]?.path).toHaveLength(1)
  })

  it('interpolates motion waypoints smoothly and auto-tracks camera aim on moving actors', () => {
    expect(lerpAngle(350, 10, 0.5)).toBe(0)
    expect(snapToGrid(38, 25)).toBe(50)
    expect(lensToFovDeg('28mm')).toBe(63)
    expect(lensToFovDeg('65mm')).toBeGreaterThan(20)

    let actor = createFloorPlanItem('actor', 0, 200, 200, 'a1')
    actor = addWaypointToItem(actor, 400, 200, 'wp1')
    actor = addWaypointToItem(actor, 400, 400, 'wp2')
    expect(actor.path?.map((w) => w.t)).toEqual([0.5, 1])

    expect(evaluateItemPose(actor, 0)).toMatchObject({ x: 200, y: 200, hasPath: true })
    expect(evaluateItemPose(actor, 0.5)).toMatchObject({ x: 400, y: 200, hasPath: true })
    expect(evaluateItemPose(actor, 1)).toMatchObject({ x: 400, y: 400, hasPath: true })

    const cam = {
      ...createFloorPlanItem('camera', 0, 200, 400, 'c1'),
      trackTargetId: 'a1',
    }
    const plan: FloorPlan = {
      id: 'fp-anim',
      name: 'Track test',
      notes: '',
      width: 960,
      height: 600,
      items: [actor, cam],
    }

    // At t=0 actor is straight above camera (200, 200) -> 270 deg
    const posesStart = evaluatePlanPoses(plan, 0)
    expect(Math.round(posesStart.get('c1')!.rotation)).toBe(270)
    // At t=1 actor is straight right of camera (400, 400) -> 0 deg
    const posesEnd = evaluatePlanPoses(plan, 1)
    expect(Math.round(posesEnd.get('c1')!.rotation)).toBe(0)
  })

  it('computes 180-degree line of action and detects cameras crossing the axis', () => {
    const a1 = createFloorPlanItem('actor', 0, 200, 300, 'a1')
    const a2 = createFloorPlanItem('actor', 1, 600, 300, 'a2')
    const camSafe1 = createFloorPlanItem('camera', 0, 300, 450, 'c1')
    const camSafe2 = createFloorPlanItem('camera', 1, 500, 460, 'c2')
    const camCross = createFloorPlanItem('camera', 2, 400, 150, 'c3')

    const plan: FloorPlan = {
      id: 'fp-180',
      name: 'Axis test',
      notes: '',
      width: 800,
      height: 600,
      items: [a1, a2, camSafe1, camSafe2, camCross],
    }
    const axis = computeAxis180(plan)
    expect(axis).not.toBeNull()
    expect(isCameraAcrossAxis(camSafe2, axis!, camSafe1)).toBe(false)
    expect(isCameraAcrossAxis(camCross, axis!, camSafe1)).toBe(true)
  })

  it('builds room walls, door swing arcs, and directional lighting beam cones', () => {
    let n = 0
    const room = createRoomWalls(480, 300, 400, 260, () => `r${++n}`, 0, 0)
    expect(room.filter((item) => item.kind === 'wall')).toHaveLength(5)
    expect(room.filter((item) => item.kind === 'door')).toHaveLength(1)

    const door = doorGeometry({ x: 400, y: 300, rotation: 0, length: 60, swingDir: 1 })
    expect(door.radius).toBe(60)
    expect(Math.round(door.openTip.y)).toBe(360)

    const fresnel = createFloorPlanItem('light', 0, 200, 200, 'l1', { lightKind: 'fresnel' })
    const flag = createFloorPlanItem('light', 1, 260, 200, 'l2', { lightKind: 'flag' })
    expect(lightBeamPoints(fresnel)).not.toBeNull()
    expect(lightBeamPoints(flag)).toBeNull()
  })

  it('syncs camera setups bi-directionally with ShotList without duplicating linked shots', () => {
    let project = makeProject()
    let idSeq = 0
    const makeId = () => `gen-${++idSeq}`

    const camA = createFloorPlanItem('camera', 0, 220, 400, 'cam-a', { cameraRig: 'dolly' })
    const camB = createFloorPlanItem('camera', 1, 520, 400, 'cam-b', { cameraRig: 'handheld' })
    camB.lens = '85mm'
    camB.fovDeg = 24
    const plan: FloorPlan = {
      id: 'fp-sync',
      name: 'Diner Coverage',
      sceneId: 'sc-1',
      notes: '',
      width: 960,
      height: 600,
      items: [camA, camB],
    }
    project = apply(project, { type: 'add-floor-plan', floorPlan: plan })

    // Push cameras -> creates ShotList with 2 shots and links shotId back onto cameras
    const sync1 = buildSyncToShotListCommands(project, project.floorPlans![0]!, makeId)
    expect(sync1.createdList).toBe(true)
    expect(sync1.syncedCount).toBe(2)
    project = apply(project, { type: 'batch', commands: sync1.commands })
    expect(project.shotLists).toHaveLength(1)
    expect(project.shotLists[0]!.shots).toHaveLength(2)
    expect(project.shotLists[0]!.shots[0]!.movement).toBe('Dolly')
    expect(project.shotLists[0]!.shots[1]!.lens).toBe('85mm')

    // Add a 3rd shot in ShotList and pull it back into the diagram
    const list = project.shotLists[0]!
    project = apply(project, {
      type: 'update-shot-list',
      shotListId: list.id,
      patch: {
        shots: [
          ...list.shots,
          {
            id: 'sh-extra',
            number: '3C',
            sceneId: 'sc-1',
            description: 'Insert coffee cup',
            size: 'Insert',
            angle: 'Overhead',
            movement: 'Static',
            lens: '50mm',
            equipment: '',
            notes: 'Top-down rig',
          },
        ],
      },
    })

    const pull = buildPullFromShotListPatch(project.floorPlans![0]!, project.shotLists[0]!, makeId)
    expect(pull.addedCount).toBe(1)
    expect(pull.items).toHaveLength(3)
    expect(pull.items[2]).toMatchObject({
      kind: 'camera',
      shotId: 'sh-extra',
      shotNumber: '3C',
      lens: '50mm',
      cameraRig: 'overhead',
    })
  })

  it('respects layer visibility in SVG and PDF export (e.g. Lighting plot hides cameras)', async () => {
    const project = makeProject()
    const plan: FloorPlan = {
      id: 'fp-export',
      name: 'Lighting Plot Test',
      sceneId: 'sc-1',
      notes: 'Moody tungsten key',
      width: 960,
      height: 600,
      layers: { ...LAYER_PRESETS.lighting },
      items: [
        createFloorPlanItem('camera', 0, 220, 420, 'c1'),
        createFloorPlanItem('light', 0, 320, 180, 'l1', { lightKind: 'softbox', label: 'Key Softbox' }),
        createFloorPlanItem('light', 1, 420, 220, 'l2', { lightKind: 'flag', label: '4x4 Floppy' }),
        createFloorPlanItem('window', 0, 480, 60, 'w1', { label: 'Front Window' }),
        createFloorPlanItem('prop', 0, 480, 320, 'p1', { propShape: 'table', label: 'Booth Table' }),
        addWaypointToItem(createFloorPlanItem('actor', 0, 360, 320, 'a1', { label: 'Elena' }), 520, 320, 'wp1'),
      ],
    }

    const lightingSvg = floorPlanToSvg(plan, 'Neon Diner — Lighting Plot')
    expect(lightingSvg).toContain('Key Softbox')
    expect(lightingSvg).toContain('Front Window')
    expect(lightingSvg).not.toContain('Cam A')

    const fullSvg = floorPlanToSvg(plan, 'Neon Diner — Full', {
      layers: { ...LAYER_PRESETS.camera, lighting: true },
    })
    expect(fullSvg).toContain('Cam A')
    expect(fullSvg).toContain('M1')

    const pdfBytes = await floorPlanPdf(project, plan, fontBytes, {
      layers: { ...LAYER_PRESETS.all, axis180: true },
    })
    expect(new TextDecoder().decode(pdfBytes.slice(0, 5))).toBe('%PDF-')
    expect(pdfBytes.byteLength).toBeGreaterThan(2000)
  })

  it('builds coverage templates, moves follow-locked cameras with actors, and persists Scene Freeze snapshots', () => {
    let seq = 0
    const makeId = () => `tpl-${++seq}`
    for (const tpl of COVERAGE_TEMPLATES) {
      const items = createTemplateItems(tpl.id, 480, 300, makeId, [])
      expect(items.length).toBeGreaterThanOrEqual(3)
      expect(items.some((i) => i.kind === 'camera')).toBe(true)
    }

    // 2-Person OTS attaches OTS cameras to their anchor actors via followTargetId
    const ots = createTemplateItems('ots-two-person', 480, 300, makeId, [])
    const actorA = ots.find((i) => i.label === 'Actor A')!
    const otsB = ots.find((i) => i.label === 'OTS B')!
    expect(otsB.followTargetId).toBe(actorA.id)

    const moved = applyMoveWithFollowers(ots, new Set([actorA.id]), 40, -20, 960, 600)
    const movedActorA = moved.find((i) => i.id === actorA.id)!
    const movedOtsB = moved.find((i) => i.id === otsB.id)!
    expect(movedActorA.x).toBe(actorA.x + 40)
    expect(movedOtsB.x).toBe(otsB.x + 40)
    expect(movedOtsB.y).toBe(otsB.y - 20)

    // Scene Freeze snapshot validates and persists through apply()
    let project = makeProject()
    const plan: FloorPlan = {
      id: 'fp-freeze',
      name: 'Freeze Test',
      notes: '',
      width: 960,
      height: 600,
      items: ots,
      snapshots: [{ id: 'snap-1', name: 'Option A', createdAt: '2026-12-28T00:00:00.000Z', items: ots }],
    }
    project = apply(project, { type: 'add-floor-plan', floorPlan: plan })
    const validated = validate(project)
    expect(validated.floorPlans?.[0]?.snapshots).toHaveLength(1)
  })

  it('computes wall endpoint segments, magnetic corner snapping, live FOV/beam handles, and cursor zoom', () => {
    const seg = endpointsToSegment({ x: 100, y: 200 }, { x: 260, y: 200 })
    expect(seg).toEqual({ x: 180, y: 200, rotation: 0, length: 160 })

    const existingWall: FloorPlan['items'][number] = {
      id: 'w1',
      kind: 'wall',
      label: 'Wall 1',
      x: 180,
      y: 200,
      rotation: 0,
      length: 160,
    }
    const snapped = snapToWallEndpoints({ x: 254, y: 205 }, [existingWall])
    expect(snapped).toEqual({ x: 260, y: 200 })

    const cam = createFloorPlanItem('camera', 0, 200, 200, 'c1')
    const fov = fovFromDragPoint(cam, { x: 350, y: 275 })
    expect(fov.fovRange).toBeGreaterThan(150)
    expect(fov.fovDeg).toBeGreaterThan(40)
    expect(fov.lens).toMatch(/mm$/)

    const light = createFloorPlanItem('light', 0, 200, 200, 'l1')
    const beam = beamFromDragPoint({ ...light, rotation: 0 }, { x: 320, y: 240 })
    expect(beam.beamDeg).toBeGreaterThan(20)
    expect(beam.beamRange).toBeGreaterThan(100)

    // Cursor-centered zoom keeps the point under the cursor invariant
    const zoomed = zoomViewportAroundPoint({ x: 0, y: 0 }, 1, 2, { fx: 0.5, fy: 0.5 }, 960, 600)
    expect(zoomed.zoom).toBe(2)
    expect(zoomed.pan).toEqual({ x: 240, y: 150 })
  })
})
