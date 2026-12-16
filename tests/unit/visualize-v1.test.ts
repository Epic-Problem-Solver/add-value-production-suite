import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { unpackArchive } from '../../src/files/archive'
import {
  apply,
  createProject,
  moduleKeys,
  validate,
  type FloorPlan,
  type MoodBoard,
  type Storyboard,
} from '../../src/model'
import { floorPlanPdf } from '../../src/pdf/floorplan'
import { moodBoardPdf } from '../../src/pdf/moodboard'
import { navPhases } from '../../src/ui/modules'
import {
  animaticTimeline,
  computeMatteBars,
  formatTimecode,
  frameDurationSec,
  segmentAtTime,
  storyboardToEdl,
  totalDurationSec,
} from '../../src/visual/animatic'
import {
  cameraWedgePoints,
  createFloorPlanItem,
  floorPlanToSvg,
  lensToFovDeg,
  normalizeAngle,
} from '../../src/visual/floorplan'
import {
  aggregatePalette,
  extractPaletteFromPixels,
  formatSwatchLabel,
  swatchCssColor,
} from '../../src/visual/palette'
import {
  computeFitViewport,
  hexStringToRgb,
  resolveItemRect,
  rgbToHexString,
  screenToWorld,
  tidyGridLayout,
  worldToScreen,
  zoomAroundPoint,
} from '../../src/visual/moodboard-canvas'

const here = dirname(fileURLToPath(import.meta.url))
const fontBytes = new Uint8Array(readFileSync(join(here, '../../src/pdf/script-latin-400.ttf')))
const tinyPng = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00,
  0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
  0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00, 0x03, 0x01, 0x01, 0x00, 0x18,
  0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
])

function makeProject() {
  let project = createProject({ title: 'Harvest Moon', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
  project = apply(project, {
    type: 'add-scene',
    scene: {
      id: 'sc1',
      number: '1',
      omitted: false,
      intExt: 'INT',
      set: 'BARN',
      timeOfDay: 'DAY',
      heading: 'INT. BARN - DAY',
      lineStart: 1,
      lineEnd: 5,
      pageStart: 1,
      eighths: 4,
      synopsis: '',
      notes: '',
      elementIds: [],
      highlights: [],
    },
  })
  return project
}

describe('UX1 modular phase navigation', () => {
  it('groups every module and settings into six ordered phases without duplicates', () => {
    expect(navPhases.map((phase) => phase.label)).toEqual([
      'Write',
      'Visualize',
      'Breakdown',
      'Plan',
      'Shoot',
      'Project',
    ])
    const allItems = navPhases.flatMap((phase) => [...phase.items])
    expect(new Set(allItems).size).toBe(allItems.length)
    expect(allItems.sort()).toEqual([...moduleKeys, 'settings'].sort())
  })
})

describe('V1.1 palette extraction & lookbook PDF', () => {
  it('extracts dominant distinct RGB swatches and skips transparent pixels', () => {
    const pixels = new Uint8ClampedArray([
      // 4 warm amber pixels
      220, 120, 40, 255,
      222, 118, 42, 255,
      218, 122, 38, 255,
      220, 120, 40, 255,
      // 2 deep blue pixels
      20, 50, 180, 255,
      24, 48, 176, 255,
      // 2 transparent green pixels (ignored)
      20, 220, 40, 0,
      20, 220, 40, 50,
    ])
    const swatches = extractPaletteFromPixels(pixels, 5)
    expect(swatches).toHaveLength(2)
    expect(swatches[0]).toEqual({ r: 220, g: 120, b: 40 })
    expect(swatches[1]).toEqual({ r: 22, g: 49, b: 178 })
    expect(swatchCssColor(swatches[0]!)).toBe('rgb(220, 120, 40)')
    expect(formatSwatchLabel(swatches[0]!)).toBe('RGB 220, 120, 40')
  })

  it('deduplicates similar swatches when aggregating a board palette', () => {
    const merged = aggregatePalette([
      { r: 200, g: 100, b: 50 },
      { r: 205, g: 102, b: 48 },
      { r: 20, g: 80, b: 160 },
    ])
    expect(merged).toHaveLength(2)
  })

  it('renders a valid Lookbook PDF with embedded PNG image and palette swatches', async () => {
    const project = makeProject()
    const board: MoodBoard = {
      id: 'mb1',
      name: 'Barn Lookbook',
      scope: 'scene',
      targetId: 'sc1',
      notes: 'Dusty shafts of dawn light.',
      items: [
        {
          id: 'item1',
          image: 'hash-png',
          caption: 'Morning backlight',
          notes: '35mm anamorphic reference',
          palette: [
            { r: 210, g: 140, b: 60 },
            { r: 30, g: 40, b: 65 },
          ],
        },
      ],
    }
    const bytes = await moodBoardPdf(
      project,
      board,
      fontBytes,
      new Map([['hash-png', { mime: 'image/png', bytes: tinyPng }]]),
    )
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
    expect(bytes.byteLength).toBeGreaterThan(2000)
  })

  it('computes infinite whiteboard coordinate transforms, zoom-around-cursor, fit, and tidy grid', () => {
    const vp = { panX: 200, panY: 100, zoom: 1.5 }
    const world = screenToWorld(350, 250, vp)
    expect(world).toEqual({ x: 100, y: 100 })
    expect(worldToScreen(world.x, world.y, vp)).toEqual({ x: 350, y: 250 })

    // Zooming around an anchor point keeps that world point fixed under the cursor
    const zoomed = zoomAroundPoint(vp, 2, 350, 250)
    expect(zoomed.zoom).toBe(2)
    expect(screenToWorld(350, 250, zoomed)).toEqual({ x: 100, y: 100 })

    const items = [
      { id: 'i1', kind: 'image' as const, image: 'h1', caption: 'A', notes: '', x: 0, y: 0, width: 290 },
      { id: 'n1', kind: 'note' as const, image: '', caption: 'Note', notes: 'Warm backlight', x: 600, y: 400 },
      { id: 'f1', kind: 'frame' as const, image: '', caption: 'Act 1', notes: '', x: -100, y: -50 },
    ]
    const fit = computeFitViewport(items, 1000, 700, 320)
    expect(fit.zoom).toBeGreaterThanOrEqual(0.25)
    expect(fit.zoom).toBeLessThanOrEqual(1)

    const tidied = tidyGridLayout(items)
    const tidiedImg = resolveItemRect(tidied[0]!, 0)
    const tidiedNote = resolveItemRect(tidied[1]!, 1)
    expect(tidiedImg.x).toBe(0)
    expect(tidiedNote.x).toBeGreaterThan(tidiedImg.x)

    const hex = rgbToHexString(255, 180, 84)
    expect(hexStringToRgb(hex)).toEqual({ r: 255, g: 180, b: 84 })
  })

  it('validates extended mood board whiteboard items and rejects image items without an image hash', () => {
    const project = makeProject()
    const valid = apply(project, {
      type: 'add-mood-board',
      moodBoard: {
        id: 'mb-wb',
        name: 'Whiteboard Look',
        scope: 'overall',
        notes: '',
        items: [
          { id: 'n1', kind: 'note', image: '', caption: 'Lighting', notes: 'Tungsten key', x: 120, y: 80, color: 'amber' },
          { id: 'h1', kind: 'heading', image: '', caption: 'ACT I', notes: '', x: 0, y: 0, width: 320 },
          { id: 's1', kind: 'swatch', image: '', caption: 'Key', notes: '', swatch: { r: 255, g: 180, b: 84 } },
          { id: 'f1', kind: 'frame', image: '', caption: 'Barn', notes: '', width: 480, height: 360, color: 'slate' },
        ],
      },
    })
    expect(() => validate(valid)).not.toThrow()

    const badProject = {
      ...valid,
      moodBoards: [
        {
          id: 'mb-bad',
          name: 'Broken',
          scope: 'overall' as const,
          notes: '',
          items: [{ id: 'bad1', image: '', caption: 'Missing image', notes: '' }],
        },
      ],
    }
    expect(() => validate(badProject)).toThrow()
  })
})

describe('V1.3 animatic timing, mattes, and CMX 3600 EDL', () => {
  it('computes segment timing and SMPTE timecodes', () => {
    const frames = [
      { id: 'f1', number: '1', title: 'Wide', notes: '' },
      { id: 'f2', number: '2', title: 'Close', notes: '', durationSec: 1.5 },
    ]
    expect(frameDurationSec(frames[0]!)).toBe(3)
    expect(frameDurationSec(frames[1]!)).toBe(1.5)
    expect(totalDurationSec(frames)).toBe(4.5)
    const timeline = animaticTimeline(frames)
    expect(timeline[0]).toMatchObject({ startSec: 0, endSec: 3, durationSec: 3 })
    expect(timeline[1]).toMatchObject({ startSec: 3, endSec: 4.5, durationSec: 1.5 })
    expect(segmentAtTime(timeline, 0)?.frame.id).toBe('f1')
    expect(segmentAtTime(timeline, 3.2)?.frame.id).toBe('f2')
    expect(formatTimecode(0)).toBe('00:00:00:00')
    expect(formatTimecode(1.5, 24)).toBe('00:00:01:12')
    expect(formatTimecode(3661.25, 24)).toBe('01:01:01:06')
  })

  it('calculates letterbox and pillarbox matte bars accurately', () => {
    expect(computeMatteBars(960, 540, '16:9').bars).toHaveLength(0)
    const scope = computeMatteBars(960, 540, '2.39:1')
    expect(scope.bars).toHaveLength(2)
    expect(scope.bars[0]!.w).toBe(960)
    expect(scope.bars[0]!.h).toBeGreaterThan(50)
    const academy = computeMatteBars(960, 540, '4:3')
    expect(academy.bars).toHaveLength(2)
    expect(academy.bars[0]!.h).toBe(540)
    expect(academy.bars[0]!.w).toBeGreaterThan(100)
  })

  it('generates a CMX 3600 EDL with video cuts and unmuted scratch audio', () => {
    const project = makeProject()
    const board: Storyboard = {
      id: 'sb1',
      name: 'Barn Opening',
      aspectRatio: '2.39:1',
      frames: [
        { id: 'f1', number: '1', sceneId: 'sc1', title: 'Establishing', notes: 'Fog rolls in', shotSize: 'Wide', durationSec: 2 },
        { id: 'f2', number: '2', sceneId: 'sc1', title: 'Door opens', notes: '', shotSize: 'Close-up', durationSec: 3 },
      ],
      audioTracks: [
        { id: 'a1', name: 'Scratch VO', kind: 'dialogue', mediaHash: 'h1', startSec: 1, volume: 1, muted: false },
        { id: 'a2', name: 'Muted Temp', kind: 'music', mediaHash: 'h2', startSec: 0, volume: 0.5, muted: true },
      ],
    }
    const edl = storyboardToEdl(project, board, 24)
    expect(edl).toContain('TITLE: Harvest Moon Barn Opening')
    expect(edl).toContain('FCM: NON-DROP FRAME')
    expect(edl).toContain('001  AX       V     C        00:00:00:00 00:00:02:00 00:00:00:00 00:00:02:00')
    expect(edl).toContain('* FROM CLIP NAME: Frame 1 - Establishing')
    expect(edl).toContain('* COMMENT: SC 1 | Wide | Fog rolls in')
    expect(edl).toContain('002  AX       V     C        00:00:00:00 00:00:03:00 00:00:02:00 00:00:05:00')
    expect(edl).toContain('003  AX       AA    C        00:00:00:00 00:00:04:00 00:00:01:00 00:00:05:00')
    expect(edl).toContain('Scratch VO (DIALOGUE)')
    expect(edl).not.toContain('Muted Temp')
  })
})

describe('V1.4 2D floor plans geometry, SVG, and PDF', () => {
  it('maps lenses to FOV and computes camera wedges and defaults', () => {
    expect(lensToFovDeg('18mm')).toBeGreaterThan(lensToFovDeg('50mm'))
    expect(lensToFovDeg('50mm')).toBeGreaterThan(lensToFovDeg('135mm'))
    expect(normalizeAngle(-15)).toBe(345)
    const cam = createFloorPlanItem('camera', 0, 200, 250, 'c1')
    expect(cam).toMatchObject({ kind: 'camera', label: 'Cam A', lens: '35mm', fovDeg: 54 })
    const wedge = cameraWedgePoints(cam, 100)
    expect(wedge.origin).toEqual({ x: 200, y: 250 })
    expect(wedge.left.x).toBeGreaterThan(200)
    expect(wedge.left.y).toBeLessThan(250)
    expect(wedge.right.y).toBeGreaterThan(250)
  })

  it('exports valid black-on-white SVG and PDF for all item kinds', async () => {
    const project = makeProject()
    const plan: FloorPlan = {
      id: 'fp1',
      name: 'Barn Master',
      sceneId: 'sc1',
      notes: 'Single camera dolly setup',
      width: 800,
      height: 500,
      items: [
        createFloorPlanItem('wall', 0, 400, 80, 'i1'),
        createFloorPlanItem('door', 0, 400, 120, 'i2'),
        createFloorPlanItem('actor', 0, 420, 240, 'i3'),
        createFloorPlanItem('camera', 0, 220, 260, 'i4'),
        createFloorPlanItem('light', 0, 300, 150, 'i5'),
        createFloorPlanItem('prop', 0, 500, 250, 'i6'),
        createFloorPlanItem('arrow', 0, 260, 340, 'i7'),
      ],
    }

    const svg = floorPlanToSvg(plan, 'Harvest Moon — Barn Master')
    expect(svg).toContain('<svg')
    expect(svg).toContain('Cam A (35mm)')
    expect(svg).toContain('Key Light')
    expect(svg).toContain('Actor 1')
    expect(svg).not.toMatch(/#[0-9a-f]{3,6}/i)

    const bytes = await floorPlanPdf(project, plan, fontBytes)
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
    expect(bytes.byteLength).toBeGreaterThan(2000)
  })

  it('computes infinite whiteboard coordinate transforms, zoom-around-cursor, fit, and tidy grid', () => {
    const vp = { panX: 200, panY: 100, zoom: 1.5 }
    const world = screenToWorld(350, 250, vp)
    expect(world).toEqual({ x: 100, y: 100 })
    expect(worldToScreen(world.x, world.y, vp)).toEqual({ x: 350, y: 250 })

    // Zooming around an anchor point keeps that world point fixed under the cursor
    const zoomed = zoomAroundPoint(vp, 2, 350, 250)
    expect(zoomed.zoom).toBe(2)
    expect(screenToWorld(350, 250, zoomed)).toEqual({ x: 100, y: 100 })

    const items = [
      { id: 'i1', kind: 'image' as const, image: 'h1', caption: 'A', notes: '', x: 0, y: 0, width: 290 },
      { id: 'n1', kind: 'note' as const, image: '', caption: 'Note', notes: 'Warm backlight', x: 600, y: 400 },
      { id: 'f1', kind: 'frame' as const, image: '', caption: 'Act 1', notes: '', x: -100, y: -50 },
    ]
    const fit = computeFitViewport(items, 1000, 700, 320)
    expect(fit.zoom).toBeGreaterThanOrEqual(0.25)
    expect(fit.zoom).toBeLessThanOrEqual(1)

    const tidied = tidyGridLayout(items)
    const tidiedImg = resolveItemRect(tidied[0]!, 0)
    const tidiedNote = resolveItemRect(tidied[1]!, 1)
    expect(tidiedImg.x).toBe(0)
    expect(tidiedNote.x).toBeGreaterThan(tidiedImg.x)

    const hex = rgbToHexString(255, 180, 84)
    expect(hexStringToRgb(hex)).toEqual({ r: 255, g: 180, b: 84 })
  })

  it('validates extended mood board whiteboard items and rejects image items without an image hash', () => {
    const project = makeProject()
    const valid = apply(project, {
      type: 'add-mood-board',
      moodBoard: {
        id: 'mb-wb',
        name: 'Whiteboard Look',
        scope: 'overall',
        notes: '',
        items: [
          { id: 'n1', kind: 'note', image: '', caption: 'Lighting', notes: 'Tungsten key', x: 120, y: 80, color: 'amber' },
          { id: 'h1', kind: 'heading', image: '', caption: 'ACT I', notes: '', x: 0, y: 0, width: 320 },
          { id: 's1', kind: 'swatch', image: '', caption: 'Key', notes: '', swatch: { r: 255, g: 180, b: 84 } },
          { id: 'f1', kind: 'frame', image: '', caption: 'Barn', notes: '', width: 480, height: 360, color: 'slate' },
        ],
      },
    })
    expect(() => validate(valid)).not.toThrow()

    const badProject = {
      ...valid,
      moodBoards: [
        {
          id: 'mb-bad',
          name: 'Broken',
          scope: 'overall' as const,
          notes: '',
          items: [{ id: 'bad1', image: '', caption: 'Missing image', notes: '' }],
        },
      ],
    }
    expect(() => validate(badProject)).toThrow()
  })
})

describe('formatVersion 1 backwards compatibility', () => {
  it('opens tests/fixtures/format-1.avps cleanly with zero migration', () => {
    const archiveBytes = new Uint8Array(readFileSync(join(here, '../fixtures/format-1.avps')))
    const unpacked = unpackArchive(archiveBytes)
    expect(unpacked).not.toBeNull()
    const validated = validate(unpacked!.project)
    expect(validated.formatVersion).toBe(1)
    expect(validated.moodBoards).toBeUndefined()
    expect(validated.floorPlans).toBeUndefined()
  })
})
