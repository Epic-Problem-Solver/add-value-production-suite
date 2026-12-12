import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { contactsToCsv, parseContactsCsv } from '../../src/export/contacts-csv'
import { exportFullBundleZip } from '../../src/export/full-bundle'
import { exportFdx, exportFountain } from '../../src/export/script'
import { formatCsv, parseCsv } from '../../src/files/csv'
import { parseFdx } from '../../src/import/fdx'
import { parseFountain } from '../../src/import/fountain'
import {
  buildStudioBinderImport,
  detectStudioBinderKind,
  parsePagesToEighths,
  parseStudioBinderCsv,
  suggestMapping,
} from '../../src/import/studiobinder'
import { apply, createProject, validate, type Contact, type Project } from '../../src/model'
import { buildCrewListRows, crewListPdf } from '../../src/pdf/crew-list'
import { harvestMoon } from '../../src/sample/harvest-moon'

const fixtureDir = join(process.cwd(), 'tests', 'fixtures', 'studiobinder')
const scriptFont = new Uint8Array(
  readFileSync(join(process.cwd(), 'src', 'pdf', 'script-latin-400.ttf')),
)

function readFixture(name: string): string {
  return readFileSync(join(fixtureDir, name), 'utf8')
}

function fixedIds(prefix = 'id'): () => string {
  let n = 0
  return () => {
    n += 1
    return `${prefix}-${n}`
  }
}

describe('RFC 4180 CSV helpers', () => {
  it('round-trips commas, quotes, and embedded newlines', () => {
    const rows = [
      ['Name', 'Notes'],
      ['Maya, Lead', 'Line 1\n"Hero" prop'],
    ]
    const csv = formatCsv(rows)
    expect(parseCsv(`\ufeff${csv}`)).toEqual(rows)
  })
})

function projectWithScript(): Project {
  const parsed = parseFountain(
    [
      'Title: Harvest Moon',
      '',
      'INT. BARN - DAY #1#',
      '',
      'MAYA opens the barn door.',
      '',
      'EXT. ROAD - NIGHT #2#',
      '',
      'A pickup truck idles.',
      '',
    ].join('\n'),
    fixedIds('sc'),
  )
  return apply(harvestMoon(), { type: 'set-script', script: parsed.script, scenes: parsed.scenes })
}

describe('Stage 7.3: Fountain, FDX, and full archive export', () => {
  it('exports Fountain and round-trips FDX with title page, dual dialogue, scene numbers, and TagData', () => {
    const fountain = [
      'Title: Barn Night',
      'Author: Ada Lane',
      '',
      'INT. BARN - NIGHT #1#',
      '',
      'MAYA lifts the *brass lantern*.',
      '',
      'MAYA',
      '(whispering)',
      'Over here.',
      '',
      'SAM ^',
      'Coming.',
      '',
      'CUT TO:',
      '',
      'EXT. ROAD - DAWN #2A#',
      '',
      'Dust settles.',
      '',
    ].join('\n')

    const base = createProject({ id: 'p-1', title: 'Barn Night' })
    const propsCat = base.categories.find((c) => c.name === 'Props')!
    const project: Project = {
      ...base,
      script: {
        source: 'fountain',
        fountain,
        titlePage: { title: 'Barn Night', author: 'Ada Lane' },
        locked: false,
        importReport: { sceneCount: 2, pageCount: 1, issues: [] },
      },
      scenes: [
        {
          id: 's1',
          number: '1',
          omitted: false,
          intExt: 'INT',
          set: 'BARN',
          timeOfDay: 'NIGHT',
          heading: 'INT. BARN - NIGHT',
          lineStart: 4,
          lineEnd: 15,
          pageStart: 1,
          eighths: 4,
          synopsis: '',
          notes: '',
          elementIds: ['e1'],
          highlights: [],
        },
        {
          id: 's2',
          number: '2A',
          omitted: false,
          intExt: 'EXT',
          set: 'ROAD',
          timeOfDay: 'DAWN',
          heading: 'EXT. ROAD - DAWN',
          lineStart: 17,
          lineEnd: 19,
          pageStart: 1,
          eighths: 2,
          synopsis: '',
          notes: '',
          elementIds: [],
          highlights: [],
        },
      ],
      elements: [
        {
          id: 'e1',
          name: 'Brass lantern',
          categoryIds: [propsCat.id],
          notes: '',
          source: 'manual',
          status: 'accepted',
        },
      ],
    }

    expect(exportFountain(project)).toContain('INT. BARN - NIGHT #1#')

    const fdx = exportFdx(project)
    expect(fdx).toContain('<FinalDraft')
    expect(fdx).toContain('<DualDialogue>')
    expect(fdx).toContain('<TagData>')
    expect(fdx).toContain('Brass lantern')

    const reparsed = parseFdx(fdx, fixedIds('fdx'))
    expect(reparsed.ok).toBe(true)
    if (!reparsed.ok) return
    expect(reparsed.scenes.map((s) => s.number)).toEqual(['1', '2A'])
    expect(reparsed.script.titlePage.title).toBe('Barn Night')
    expect(reparsed.script.titlePage.author).toBe('Ada Lane')
    expect(reparsed.script.fountain).toContain('SAM ^')
    expect(reparsed.elements.some((el) => el.name === 'Brass lantern')).toBe(true)
    expect(reparsed.categories.some((cat) => cat.name === 'Props')).toBe(true)
  })

  it('exports a full zip archive with JSON, Fountain, FDX, and all CSVs', async () => {
    let project = projectWithScript()
    project = apply(project, {
      type: 'add-shot-list',
      shotList: {
        id: 'sl-1',
        name: 'Main Unit',
        shots: [
          {
            id: 'sh-1',
            number: '1A',
            size: 'Wide',
            angle: 'Eye level',
            movement: 'Static',
            lens: '35mm',
            equipment: 'Sticks',
            description: 'Establish barn',
            notes: '',
          },
        ],
      },
    })
    project = apply(project, {
      type: 'add-storyboard',
      storyboard: {
        id: 'sb-1',
        name: 'Opening Boards',
        frames: [{ id: 'fr-1', number: '1', title: 'Barn beam', notes: '' }],
      },
    })
    const contacts: Contact[] = [
      {
        id: 'c-1',
        name: 'Ada Lane',
        phone: '+1 555-204-8811',
        email: 'ada@example.com',
        notes: 'DP',
        shareOnCallSheet: 'name-role',
      },
    ]

    const archiveBytes = await exportFullBundleZip(project, contacts)
    const files = unzipSync(archiveBytes)
    const names = Object.keys(files).sort()

    expect(names).toEqual(
      expect.arrayContaining([
        'project.json',
        'script.fountain',
        'script.fdx',
        'elements.csv',
        'one-liner.csv',
        'shooting-schedule.csv',
        'dood.csv',
        'contacts.csv',
        'shot-lists/Main Unit.csv',
        'storyboards/Opening Boards.csv',
      ]),
    )

    const parsedJson = validate(JSON.parse(strFromU8(files['project.json']!)))
    expect(parsedJson.title).toBe(project.title)
    expect(strFromU8(files['contacts.csv']!)).toContain('Ada Lane')
    expect(strFromU8(files['script.fdx']!)).toContain('<FinalDraft')
  })
})

describe('Stage 7.2: Contacts CSV and Crew List PDF', () => {
  it('exports and re-imports contacts CSV with departments, roles, and privacy modes', () => {
    const project = apply(
      apply(createProject({ id: 'p-2', title: 'Test Film' }), {
        type: 'add-department',
        department: { id: 'd-cam', name: 'Camera', roles: ['DP'] },
      }),
      {
        type: 'add-contact-ref',
        ref: { contactId: 'c-1', departmentId: 'd-cam', role: 'DP' },
      },
    )
    const contacts: Contact[] = [
      {
        id: 'c-1',
        name: 'Ada Lane',
        phone: '+44 20 7946 0958',
        email: 'ada@example.com',
        notes: 'Owns lenses',
        shareOnCallSheet: 'name-role-phone',
      },
    ]

    const csv = contactsToCsv(contacts, project)
    expect(csv).toContain('Ada Lane')
    expect(csv).toContain('Camera')
    expect(csv).toContain('DP')

    const parsed = parseContactsCsv(csv, fixedIds('c'))
    expect(parsed.skipped).toBe(0)
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0]!.contact.name).toBe('Ada Lane')
    expect(parsed.rows[0]!.contact.phone).toBe('+44 20 7946 0958')
    expect(parsed.rows[0]!.contact.shareOnCallSheet).toBe('name-role-phone')
    expect(parsed.rows[0]!.department).toBe('Camera')
    expect(parsed.rows[0]!.role).toBe('DP')
  })

  it('builds Crew List PDF with optional footer watermark', async () => {
    const project = apply(
      apply(createProject({ id: 'p-3', title: 'Harvest Moon' }), {
        type: 'add-department',
        department: { id: 'd-cam', name: 'Camera', roles: ['1st AC'] },
      }),
      {
        type: 'add-contact-ref',
        ref: { contactId: 'c-1', departmentId: 'd-cam', role: '1st AC' },
      },
    )
    const contacts: Contact[] = [
      {
        id: 'c-1',
        name: 'Ada Lane',
        phone: '+1 555-010-2020',
        email: 'ada@example.com',
        notes: '',
        shareOnCallSheet: 'name-role',
      },
    ]

    const rows = buildCrewListRows(project, contacts)
    expect(rows[0]).toMatchObject({ department: 'Camera', role: '1st AC', name: 'Ada Lane' })

    const plainBytes = await crewListPdf(project, contacts, scriptFont)
    const watermarkedBytes = await crewListPdf(project, contacts, scriptFont, {
      watermark: 'CONFIDENTIAL CREW COPY',
    })
    expect(new TextDecoder().decode(plainBytes.slice(0, 5))).toBe('%PDF-')
    expect(new TextDecoder().decode(watermarkedBytes.slice(0, 5))).toBe('%PDF-')
    expect(watermarkedBytes.byteLength).not.toBe(plainBytes.byteLength)
  })
})

describe('Stage 7.1: StudioBinder CSV import (guessed fixtures, Flag F5)', () => {
  it('auto-detects all five guessed StudioBinder CSV fixture types', () => {
    expect(detectStudioBinderKind(parseStudioBinderCsv(readFixture('elements.csv')).headers)).toBe('elements')
    expect(detectStudioBinderKind(parseStudioBinderCsv(readFixture('stripboard.csv')).headers)).toBe('stripboard')
    expect(detectStudioBinderKind(parseStudioBinderCsv(readFixture('shot-list.csv')).headers)).toBe('shot-list')
    expect(detectStudioBinderKind(parseStudioBinderCsv(readFixture('storyboard.csv')).headers)).toBe('storyboard')
    expect(detectStudioBinderKind(parseStudioBinderCsv(readFixture('contacts.csv')).headers)).toBe('contacts')
  })

  it('imports elements fixture with studiobinder source and links to scenes', () => {
    const base = projectWithScript()
    const parsed = parseStudioBinderCsv(readFixture('elements.csv'))
    const result = buildStudioBinderImport({
      kind: parsed.detectedKind,
      headers: parsed.headers,
      rows: parsed.rows,
      mapping: parsed.mapping,
      project: base,
      ids: fixedIds('sb-el'),
    })

    expect(result.importedCount).toBe(4)
    const next = validate(apply(base, { type: 'batch', commands: result.commands }))
    const imported = next.elements.filter((el) => el.source === 'studiobinder')
    expect(imported).toHaveLength(4)
    expect(imported.some((el) => el.name === 'Red umbrella')).toBe(true)
    const scene1 = next.scenes.find((scene) => scene.number === '1')
    const umbrella = imported.find((el) => el.name === 'Red umbrella')!
    expect(scene1?.elementIds).toContain(umbrella.id)
  })

  it('imports stripboard fixture with day breaks, banners, scenes, locations, and eighths', () => {
    expect(parsePagesToEighths('1 3/8')).toBe(11)
    expect(parsePagesToEighths('5/8')).toBe(5)
    expect(parsePagesToEighths('1.5')).toBe(12)

    const base = createProject({ id: 'p-strip', title: 'Strip Import' })
    const parsed = parseStudioBinderCsv(readFixture('stripboard.csv'))
    const result = buildStudioBinderImport({
      kind: parsed.detectedKind,
      headers: parsed.headers,
      rows: parsed.rows,
      mapping: parsed.mapping,
      project: base,
      ids: fixedIds('sb-st'),
    })

    expect(result.importedCount).toBe(4)
    const next = validate(apply(base, { type: 'batch', commands: result.commands }))
    expect(next.scenes.map((s) => s.number)).toEqual(['10', '11', '12'])
    expect(next.scenes[0]!.eighths).toBe(11)
    expect(next.locations.map((l) => l.name)).toEqual(['Miller Farm', 'Route 9 Diner'])
    const active = next.schedules.find((s) => s.id === next.activeScheduleId)!
    expect(active.strips.filter((s) => s.kind === 'day')).toHaveLength(2)
    expect(active.strips.filter((s) => s.kind === 'banner')).toHaveLength(1)
    expect(active.strips.filter((s) => s.kind === 'scene')).toHaveLength(3)
  })

  it('imports shot-list and storyboard fixtures and supports manual column remapping', () => {
    const base = harvestMoon()
    const shotParsed = parseStudioBinderCsv(readFixture('shot-list.csv'))
    const shotResult = buildStudioBinderImport({
      kind: 'shot-list',
      headers: shotParsed.headers,
      rows: shotParsed.rows,
      mapping: { ...shotParsed.mapping, notes: 'Equipment' },
      project: base,
      fileName: 'day1-shots.csv',
      ids: fixedIds('sb-sh'),
    })
    const withShots = validate(apply(base, { type: 'batch', commands: shotResult.commands }))
    expect(withShots.shotLists).toHaveLength(1)
    expect(withShots.shotLists[0]!.name).toBe('day1-shots')
    expect(withShots.shotLists[0]!.shots).toHaveLength(3)
    expect(withShots.shotLists[0]!.shots[0]!.notes).toBe('Track & dolly')

    const boardParsed = parseStudioBinderCsv(readFixture('storyboard.csv'))
    expect(suggestMapping('storyboard', boardParsed.headers).title).toBe('Title')
    const boardResult = buildStudioBinderImport({
      kind: 'storyboard',
      headers: boardParsed.headers,
      rows: boardParsed.rows,
      mapping: boardParsed.mapping,
      project: withShots,
      fileName: 'boards.csv',
      ids: fixedIds('sb-fr'),
    })
    const withBoards = validate(apply(withShots, { type: 'batch', commands: boardResult.commands }))
    expect(withBoards.storyboards).toHaveLength(1)
    expect(withBoards.storyboards[0]!.frames).toHaveLength(3)
    expect(withBoards.storyboards[0]!.frames[0]!.title).toBe('Barn opening beam')
  })

  it('imports contacts fixture combining First Name and Last Name with department and role', () => {
    const parsed = parseStudioBinderCsv(readFixture('contacts.csv'))
    const result = buildStudioBinderImport({
      kind: 'contacts',
      headers: parsed.headers,
      rows: parsed.rows,
      mapping: parsed.mapping,
      project: undefined,
      ids: fixedIds('sb-ct'),
    })
    expect(result.importedCount).toBe(3)
    expect(result.contacts[0]!.contact.name).toBe('Nadia Park')
    expect(result.contacts[0]!.department).toBe('Camera')
    expect(result.contacts[0]!.role).toBe('Director of Photography')
  })
})
