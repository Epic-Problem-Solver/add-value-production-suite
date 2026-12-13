import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { takeLogCsv } from '../../src/export/set-log-csv'
import { unpackArchive } from '../../src/files/archive'
import { parseCsv } from '../../src/files/csv'
import { apply, createProject, FORMAT_VERSION, validate, type Project, type Scene } from '../../src/model'
import {
  buildDealMemoLines,
  buildLocationReleaseLines,
  buildTalentReleaseLines,
  dealMemoPdf,
  locationReleasePdf,
  RELEASE_LEGAL_NOTICE,
  talentReleasePdf,
} from '../../src/pdf/releases'
import {
  buildDprPdfLines,
  buildGearPackPdfLines,
  dprPdf,
  gearPackPdf,
} from '../../src/pdf/set-log'
import {
  calculateDprProgress,
  formatEighths,
  nextTakeNumber,
  plannedShotsForDay,
  summarizeGear,
} from '../../src/shoot/dpr'

const here = dirname(fileURLToPath(import.meta.url))
const fontBytes = new Uint8Array(readFileSync(join(here, '../../src/pdf/script-latin-400.ttf')))
const formatOneFixture = new Uint8Array(readFileSync(join(here, '../fixtures/format-1.avps')))

function scene(id: string, number: string, heading: string, eighths: number, omitted = false): Scene {
  return {
    id,
    number,
    omitted,
    intExt: heading.startsWith('EXT') ? 'EXT' : 'INT',
    set: 'SET',
    timeOfDay: 'DAY',
    heading,
    lineStart: 1,
    lineEnd: 10,
    pageStart: 1,
    eighths,
    synopsis: '',
    notes: '',
    elementIds: [],
    highlights: [],
  }
}

function sampleProject(): Project {
  let project = createProject({ title: 'Harvest Moon', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
  project = apply(project, { type: 'set-project-meta', company: 'Add Value Studios' })
  project = apply(project, { type: 'add-scene', scene: scene('s1', '1', 'INT. BARN - DAY', 10) })
  project = apply(project, { type: 'add-scene', scene: scene('s2', '2', 'EXT. FIELD - DAY', 6) })
  project = apply(project, { type: 'add-scene', scene: scene('s3', '3', 'INT. HOUSE - NIGHT', 8) })
  project = apply(project, {
    type: 'set-strips',
    scheduleId: 'sch1',
    strips: [
      { kind: 'day', id: 'day1', label: 'Day 1', date: '2026-12-10' },
      { kind: 'scene', id: 'st1', sceneId: 's1', dayId: 'day1' },
      { kind: 'scene', id: 'st2', sceneId: 's2', dayId: 'day1' },
      { kind: 'day', id: 'day2', label: 'Day 2', date: '2026-12-11' },
      { kind: 'scene', id: 'st3', sceneId: 's3', dayId: 'day2' },
    ],
  })
  project = apply(project, {
    type: 'add-shot-list',
    shotList: {
      id: 'sl1',
      name: 'Main Unit',
      shots: [
        {
          id: 'sh1',
          number: '1A',
          sceneId: 's1',
          description: 'Wide establishing barn interior',
          size: 'Wide',
          angle: 'Eye level',
          movement: 'Static',
          lens: '24mm',
          equipment: 'Tripod',
          notes: '',
        },
        {
          id: 'sh2',
          number: '1B',
          sceneId: 's1',
          description: 'Close-up on Maya hands',
          size: 'Close-up',
          angle: 'High',
          movement: 'Handheld',
          lens: '50mm',
          equipment: 'Easyrig',
          notes: '',
        },
        {
          id: 'sh3',
          number: '2A',
          sceneId: 's2',
          description: 'Tracking across field',
          size: 'Medium',
          angle: 'Eye level',
          movement: 'Tracking',
          lens: '35mm',
          equipment: 'Gimbal',
          notes: '',
        },
        {
          id: 'sh4',
          number: '3A',
          sceneId: 's3',
          description: 'Night house window',
          size: 'Wide',
          angle: 'Low',
          movement: 'Static',
          lens: '35mm',
          equipment: 'Tripod',
          notes: '',
        },
      ],
    },
  })
  return project
}

async function readPdfText(bytes: Uint8Array): Promise<{ text: string; width: number }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: bytes.slice(), disableWorkerRendering: true }).promise
  const words: string[] = []
  for (let num = 1; num <= doc.numPages; num += 1) {
    const page = await doc.getPage(num)
    const content = await page.getTextContent()
    for (const item of content.items) {
      if ('str' in item && item.str.trim()) words.push(item.str)
    }
  }
  const first = await doc.getPage(1)
  return { text: words.join('\n'), width: first.getViewport({ scale: 1 }).width }
}

describe('Stage S1: DPR progress, shot linking, take logs, gear & releases', () => {
  it('formats eighths accurately', () => {
    expect(formatEighths(0)).toBe('0/8')
    expect(formatEighths(5)).toBe('5/8')
    expect(formatEighths(8)).toBe('1')
    expect(formatEighths(11)).toBe('1 3/8')
    expect(formatEighths(16)).toBe('2')
  })

  it('links planned shots for a shoot day and calculates live DPR progress', () => {
    let project = sampleProject()
    const day1Shots = plannedShotsForDay(project, 'day1')
    expect(day1Shots.map((item) => item.shot.id)).toEqual(['sh1', 'sh2', 'sh3'])
    expect(plannedShotsForDay(project, 'day2').map((item) => item.shot.id)).toEqual(['sh4'])

    const initial = calculateDprProgress(project, 'day1')
    expect(initial).not.toBeNull()
    expect(initial?.scenesShot).toBe(0)
    expect(initial?.scenesTotal).toBe(2)
    expect(initial?.eighthsShot).toBe(0)
    expect(initial?.eighthsTotal).toBe(16)
    expect(initial?.shotsCompleted).toBe(0)
    expect(initial?.shotsTotal).toBe(3)

    project = apply(project, {
      type: 'add-dpr',
      report: {
        id: 'dpr1',
        dayId: 'day1',
        scheduleId: 'sch1',
        date: '2026-12-10',
        crewCall: '06:30',
        firstShot: '07:15',
        mealIn: '12:30',
        mealOut: '13:00',
        cameraWrap: '18:45',
        completedSceneIds: ['s1'],
        completedShotIds: ['sh1', 'sh2'],
        delays: '20 min cloud cover wait',
        notes: 'Wrapped 15 min early.',
      },
    })

    const updated = calculateDprProgress(project, 'day1')
    expect(updated?.scenesShot).toBe(1)
    expect(updated?.scenesTotal).toBe(2)
    expect(updated?.eighthsShot).toBe(10)
    expect(updated?.eighthsTotal).toBe(16)
    expect(updated?.shotsCompleted).toBe(2)
    expect(updated?.shotsTotal).toBe(3)
  })

  it('auto-suggests next take numbers and exports editorial CSV', () => {
    let project = sampleProject()
    project = apply(project, {
      type: 'add-media',
      hash: 'stillhash1',
      media: { mime: 'image/png', bytes: 120, name: 'sc1-t2.png' },
    })
    project = apply(project, {
      type: 'add-take-log',
      take: {
        id: 't1',
        sceneId: 's1',
        sceneNumber: '1',
        shotNumber: '1A',
        takeNumber: '1',
        circled: false,
        lens: '24mm',
        cameraRoll: 'A001',
        soundRoll: 'S001',
        continuityNotes: 'Boom shadow at tail',
      },
    })
    project = apply(project, {
      type: 'add-take-log',
      take: {
        id: 't2',
        sceneId: 's1',
        sceneNumber: '1',
        shotNumber: '1A',
        takeNumber: '2',
        circled: true,
        lens: '24mm',
        cameraRoll: 'A001',
        soundRoll: 'S001',
        durationSec: 38,
        continuityNotes: 'Print take, strong eye line',
        photo: 'stillhash1',
      },
    })

    expect(nextTakeNumber(project.takeLogs ?? [], '1', '1A')).toBe('3')
    expect(nextTakeNumber(project.takeLogs ?? [], '1', '1B')).toBe('1')

    const csv = takeLogCsv(project)
    const rows = parseCsv(csv)
    expect(rows[0]).toEqual([
      'Scene',
      'Shot',
      'Take',
      'Circle Take',
      'Lens',
      'Camera Roll',
      'Sound Roll',
      'Duration (sec)',
      'Continuity Notes',
      'Reference Still',
    ])
    expect(rows).toHaveLength(3)
    expect(rows[1]?.[3]).toBe('')
    expect(rows[2]?.[3]).toBe('YES')
    expect(rows[2]?.[7]).toBe('38')
    expect(rows[2]?.[9]).toBe('sc1-t2.png')
  })

  it('summarizes gear items and generates black-on-white DPR and Gear Pack PDFs', async () => {
    let project = sampleProject()
    project = apply(project, {
      type: 'add-dpr',
      report: {
        id: 'dpr1',
        dayId: 'day1',
        scheduleId: 'sch1',
        date: '2026-12-10',
        crewCall: '06:30',
        firstShot: '07:15',
        mealIn: '12:30',
        mealOut: '13:00',
        cameraWrap: '18:45',
        completedSceneIds: ['s1'],
        completedShotIds: ['sh1'],
        delays: 'Rain hold 15m',
        notes: 'Great first day.',
      },
    })
    project = apply(project, {
      type: 'add-gear-item',
      item: {
        id: 'g1',
        name: 'FX6 Camera Body',
        department: 'Camera',
        ownership: 'rented',
        vendor: 'LensRentals',
        quantity: 2,
        dayIds: ['day1'],
        packed: true,
        returned: false,
        notes: '2x CFexpress cards',
      },
    })
    project = apply(project, {
      type: 'add-gear-item',
      item: {
        id: 'g2',
        name: 'Boom Pole',
        department: 'Sound',
        ownership: 'owned',
        quantity: 1,
        dayIds: [],
        packed: true,
        returned: true,
        notes: '',
      },
    })

    expect(summarizeGear(project.gearItems ?? [])).toEqual({
      totalItems: 2,
      totalUnits: 3,
      packedItems: 2,
      returnedItems: 1,
    })

    const dprLines = buildDprPdfLines(project, 'day1').join('\n')
    expect(dprLines).toContain('Scenes Shot: 1 / 2')
    expect(dprLines).toContain('Shots Completed: 1 / 3')
    expect(dprLines).toContain('Rain hold 15m')
    expect(dprLines).toContain('Great first day.')

    const dprBytes = await dprPdf(project, 'day1', fontBytes)
    const dprParsed = await readPdfText(dprBytes)
    expect(dprParsed.width).toBeCloseTo(8.5 * 72, 0)
    expect(dprParsed.text).toContain('Harvest Moon')
    expect(dprParsed.text).toContain('06:30')
    expect(dprParsed.text).toContain('18:45')
    expect(dprParsed.text).toContain('Rain hold 15m')

    const gearLines = buildGearPackPdfLines(project).join('\n')
    expect(gearLines).toContain('FX6 Camera Body')
    expect(gearLines).toContain('LensRentals')
    expect(gearLines).toContain('Boom Pole')

    const gearBytes = await gearPackPdf(project, fontBytes)
    const gearParsed = await readPdfText(gearBytes)
    expect(gearParsed.text).toContain('Gear Pack Sheet')
    expect(gearParsed.text).toContain('FX6 Camera Body')
    expect(gearParsed.text).toContain('CAMERA')
  })

  it('generates Talent Release, Location Release, and Deal Memo PDFs with legal notice', async () => {
    const project = sampleProject()

    const talentLines = buildTalentReleaseLines(project, {
      talentName: 'Ada Lane',
      role: 'Maya',
      shootDates: '2026-12-10 to 2026-12-11',
      compensation: '$300/day + credit',
      notes: 'Copy of finished film upon festival premiere.',
    }).join('\n')
    expect(talentLines).toContain('Ada Lane')
    expect(talentLines).toContain('Harvest Moon')

    const talentBytes = await talentReleasePdf(
      project,
      {
        talentName: 'Ada Lane',
        role: 'Maya',
        shootDates: '2026-12-10',
        compensation: '$300/day',
      },
      fontBytes,
    )
    const talentParsed = await readPdfText(talentBytes)
    expect(talentParsed.text).toContain('TALENT / APPEARANCE RELEASE')
    expect(talentParsed.text).toContain('Ada Lane')
    expect(talentParsed.text).toContain(RELEASE_LEGAL_NOTICE)

    const locLines = buildLocationReleaseLines(project, {
      locationName: 'Red Barn',
      address: '100 County Rd',
      ownerName: 'Sam Miller',
      shootDates: '2026-12-10',
      conditions: 'Quiet hours after 10 PM.',
    }).join('\n')
    expect(locLines).toContain('Red Barn')
    expect(locLines).toContain('100 County Rd')

    const locBytes = await locationReleasePdf(
      project,
      {
        locationName: 'Red Barn',
        address: '100 County Rd',
        ownerName: 'Sam Miller',
        shootDates: '2026-12-10',
        conditions: 'Quiet hours after 10 PM.',
      },
      fontBytes,
    )
    const locParsed = await readPdfText(locBytes)
    expect(locParsed.text).toContain('LOCATION RELEASE AGREEMENT')
    expect(locParsed.text).toContain('Sam Miller')
    expect(locParsed.text).toContain(RELEASE_LEGAL_NOTICE)

    const dealLines = buildDealMemoLines(project, {
      crewName: 'Cam Reed',
      department: 'Camera',
      role: 'Director of Photography',
      dayRate: '$650 / 12hr',
      shootDates: '2026-12-10 to 2026-12-11',
      kitFee: '$150/day',
      notes: 'Includes tripod and matte box.',
    }).join('\n')
    expect(dealLines).toContain('Cam Reed')
    expect(dealLines).toContain('$650 / 12hr')

    project.settings.paper = 'a4'
    const dealBytes = await dealMemoPdf(
      project,
      {
        crewName: 'Cam Reed',
        department: 'Camera',
        role: 'Director of Photography',
        dayRate: '$650 / 12hr',
        shootDates: '2026-12-10',
        kitFee: '$150/day',
        notes: 'Includes matte box.',
      },
      fontBytes,
    )
    const dealParsed = await readPdfText(dealBytes)
    expect(dealParsed.width).toBeCloseTo(8.27 * 72, 0)
    expect(dealParsed.text).toContain('CREW DEAL MEMO')
    expect(dealParsed.text).toContain('Cam Reed')
    expect(dealParsed.text).toContain(RELEASE_LEGAL_NOTICE)
  })

  it('keeps tests/fixtures/format-1.avps backwards-compatible with FORMAT_VERSION = 1', () => {
    const unpacked = unpackArchive(formatOneFixture)
    expect(unpacked).not.toBeNull()
    const validated = validate(unpacked!.project)
    expect(validated.formatVersion).toBe(FORMAT_VERSION)
    expect(validated.formatVersion).toBe(1)
    expect(validated.productionReports).toBeUndefined()
    expect(validated.takeLogs).toBeUndefined()
    expect(validated.gearItems).toBeUndefined()
  })
})
