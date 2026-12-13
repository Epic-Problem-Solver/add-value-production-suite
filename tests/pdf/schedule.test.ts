import { readFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { afterAll, describe, expect, it } from 'vitest'
import { createProject, type Element, type Project, type Scene } from '../../src/model'
import { scheduleReportLines, scheduleReportPdf } from '../../src/pdf/schedule-report'
import type { ScheduleReportKind } from '../../src/schedule/reports'
import { closeRaster, pixelRatio, readGolden, renderPdfPng } from './raster'

const fontBytes = new Uint8Array(readFileSync('src/pdf/script-latin-400.ttf'))
const username = userInfo().username

const kinds = ['one-liner', 'shooting-schedule', 'dood'] as const

const goldenName: Record<ScheduleReportKind, string> = {
  'one-liner': 'schedule-one-liner-p1.png',
  'shooting-schedule': 'schedule-shooting-p1.png',
  dood: 'schedule-dood-p1.png',
}

const known = 'Barn North Farm MAE JO Lunch Day GATE BARN ROAD YARD INT EXT NIGHT waits Meal'

function barn(): Project {
  const base = createProject({ title: 'Barn', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
  const schedule = base.schedules[0]
  if (!schedule) throw new Error('missing schedule')
  return {
    ...base,
    company: 'North Farm',
    scenes: [
      scene('s1', {
        number: '1',
        heading: 'INT. BARN - DAY',
        set: 'BARN',
        eighths: 8,
        synopsis: 'She waits.',
        elementIds: ['mae', 'umbrella'],
      }),
      scene('s2', {
        number: '2',
        heading: 'EXT. ROAD - NIGHT',
        intExt: 'EXT',
        set: 'ROAD',
        timeOfDay: 'NIGHT',
        eighths: 4,
        elementIds: ['mae'],
      }),
      scene('s3', { number: '3', heading: 'INT. YARD - DAY', set: 'YARD', eighths: 4, elementIds: ['mae', 'jo'] }),
      scene('s4', { number: '4', heading: 'INT. GATE - DAY', set: 'GATE', eighths: 2 }),
      scene('s5', { number: '5', heading: 'INT. CUT - DAY', omitted: true, elementIds: ['mae'] }),
    ],
    elements: [element('mae', 'MAE', 1), element('umbrella', 'Red umbrella'), element('jo', 'JO', 2)],
    schedules: [
      {
        ...schedule,
        strips: [
          { kind: 'day', id: 'day1', label: 'Day 1', date: '2026-06-01' },
          { kind: 'scene', id: 'strip1', sceneId: 's1', dayId: 'day1' },
          { kind: 'banner', id: 'ban1', text: 'Lunch', type: 'meal' },
          { kind: 'scene', id: 'strip2', sceneId: 's2', dayId: 'day1' },
          { kind: 'day', id: 'day2', label: 'Day 2' },
          { kind: 'day', id: 'day3', label: 'Day 3' },
          { kind: 'scene', id: 'strip3', sceneId: 's3', dayId: 'day3' },
          { kind: 'scene', id: 'strip4', sceneId: 's4', dayId: null },
        ],
      },
    ],
  }
}

function scene(id: string, overrides: Partial<Scene>): Scene {
  return {
    id,
    number: id,
    omitted: false,
    intExt: 'INT',
    set: '',
    timeOfDay: 'DAY',
    heading: '',
    lineStart: 1,
    lineEnd: 4,
    pageStart: 1,
    eighths: 8,
    synopsis: '',
    notes: '',
    elementIds: [],
    highlights: [],
    ...overrides,
  }
}

function element(id: string, name: string, castId?: number): Element {
  return {
    id,
    name,
    categoryIds: castId === undefined ? ['builtin-props'] : ['builtin-cast'],
    castId,
    notes: '',
    source: 'manual',
    status: 'accepted',
  }
}

async function readPdf(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: bytes.slice(), disableWorkerRendering: true }).promise
  const meta = await doc.getMetadata()
  const info = meta.info as { Title?: string; Author?: string }
  const words: string[] = []
  for (let number = 1; number <= doc.numPages; number += 1) {
    const page = await doc.getPage(number)
    const content = await page.getTextContent()
    for (const item of content.items) {
      if ('str' in item && item.str.trim()) words.push(item.str)
    }
  }
  return { pages: doc.numPages, info, text: words.join('\n') }
}

function hidesUser(bytes: Uint8Array): boolean {
  if (username.trim().length < 3) return true
  if (known.toLowerCase().includes(username.toLowerCase())) return true
  const raw = Buffer.from(bytes).toString('latin1')
  const utf16le = Buffer.from(username, 'utf16le').toString('latin1')
  const utf16be = Buffer.from(swap16(Buffer.from(username, 'utf16le'))).toString('latin1')
  return !raw.includes(username) && !raw.includes(utf16le) && !raw.includes(utf16be)
}

function swap16(buffer: Buffer): Buffer {
  const out = Buffer.alloc(buffer.length)
  for (let index = 0; index + 1 < buffer.length; index += 2) {
    out[index] = buffer[index + 1] ?? 0
    out[index + 1] = buffer[index] ?? 0
  }
  return out
}

describe('schedule PDFs', () => {
  afterAll(async () => {
    await closeRaster()
  })

  it.each(kinds)('pdfmake %s names the production and matches the page', async (kind) => {
    const bytes = await scheduleReportPdf(barn(), kind, fontBytes)
    const read = await readPdf(bytes)
    expect(read.pages).toBe(1)
    expect(read.info.Title).toBe('Barn')
    expect(read.info.Author).toBe('North Farm')
    expect(read.info.Author).not.toBe(username)
    expect(hidesUser(bytes)).toBe(true)
    expect(read.text).toContain('Barn')
    if (kind === 'one-liner') expect(read.text).toContain('INT. GATE - DAY')
    if (kind === 'shooting-schedule') {
      expect(read.text).toContain('INT. BARN - DAY')
      expect(read.text).toContain('No scenes on this day')
      expect(read.text).not.toContain('GATE')
    }
    if (kind === 'dood') {
      expect(read.text).toContain('SWF')
      expect(read.text).not.toContain('Red umbrella')
      expect(read.text).not.toContain('GATE')
    }
    const png = await renderPdfPng(bytes, 1)
    expect(await pixelRatio(png, readGolden(goldenName[kind]))).toBeLessThan(0.001)
  }, 60_000)

  it('pdf-lib draws the same one-liner', async () => {
    const { renderPdf } = await import('../../src/pdf/engine')
    const { linesSpec } = await import('../../src/pdf/lines')
    const sample = barn()
    const bytes = await renderPdf(
      linesSpec({
        title: sample.title,
        author: sample.company,
        paper: 'letter',
        fontBytes,
        lines: scheduleReportLines(sample, 'one-liner'),
      }),
      'pdf-lib',
    )
    const read = await readPdf(bytes)
    expect(read.pages).toBe(1)
    expect(read.info.Title).toBe('Barn')
    expect(read.info.Author).toBe('North Farm')
    expect(read.text).toContain('INT. BARN - DAY')
    expect(hidesUser(bytes)).toBe(true)
  })
})
