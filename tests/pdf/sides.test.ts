import { readFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { afterAll, describe, expect, it } from 'vitest'
import { createProject, type Project, type Scene } from '../../src/model'
import { MissingPdfPageError, sidesPdf } from '../../src/pdf/sides'
import { closeRaster, pixelRatio, readGolden, renderPdfPng } from './raster'

const fontBytes = new Uint8Array(readFileSync('src/pdf/script-latin-400.ttf'))
const username = userInfo().username
const sharedSource = ['INT. BARN - DAY', '', 'She waits.', '', 'EXT. ROAD - NIGHT', '', 'A car passes.'].join('\n')

function scene(id: string, overrides: Partial<Scene>): Scene {
  return {
    id,
    number: id,
    omitted: false,
    intExt: 'INT',
    set: 'BARN',
    timeOfDay: 'DAY',
    heading: 'INT. BARN - DAY',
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

function fountainProject(): Project {
  const base = createProject({ title: 'Barn', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
  return {
    ...base,
    company: 'North Farm',
    script: {
      source: 'fountain',
      fountain: sharedSource,
      titlePage: {},
      locked: false,
      importReport: { sceneCount: 2, pageCount: 1, issues: [] },
    },
    scenes: [
      scene('s1', { number: '1', heading: 'INT. BARN - DAY', set: 'BARN' }),
      scene('s2', { number: '2', heading: 'EXT. ROAD - NIGHT', intExt: 'EXT', set: 'ROAD', timeOfDay: 'NIGHT' }),
    ],
  }
}

function pdfProject(pageStarts: number[]): Project {
  const headings = ['INT. BARN - DAY', 'EXT. ROAD - NIGHT', 'INT. GATE - DAY']
  const sets = ['BARN', 'ROAD', 'GATE']
  const base = createProject({ title: 'Barn', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
  return {
    ...base,
    company: 'North Farm',
    script: {
      source: 'pdf',
      fountain: '',
      titlePage: {},
      locked: false,
      pdfPages: 'original-hash',
      importReport: { sceneCount: pageStarts.length, pageCount: 2, issues: [] },
    },
    scenes: pageStarts.map((pageStart, index) =>
      scene(`s${index + 1}`, {
        number: String(index + 1),
        heading: headings[index] ?? 'INT. EXTRA - DAY',
        set: sets[index] ?? 'EXTRA',
        intExt: (headings[index] ?? '').startsWith('EXT') ? 'EXT' : 'INT',
        timeOfDay: (headings[index] ?? '').includes('NIGHT') ? 'NIGHT' : 'DAY',
        pageStart,
      }),
    ),
  }
}

async function originalPdf(): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const first = doc.addPage([612, 792])
  first.drawText('INT. BARN - DAY', { x: 72, y: 700, size: 12, font })
  first.drawText('EXT. ROAD - NIGHT', { x: 72, y: 400, size: 12, font })
  const second = doc.addPage([612, 792])
  second.drawText('INT. GATE - DAY', { x: 72, y: 700, size: 12, font })
  return doc.save()
}

async function readPdf(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: bytes.slice(), disableWorkerRendering: true }).promise
  const meta = await doc.getMetadata()
  const info = meta.info as { Title?: string; Author?: string }
  const pages: string[][] = []
  for (let number = 1; number <= doc.numPages; number += 1) {
    const page = await doc.getPage(number)
    const content = await page.getTextContent()
    const words: string[] = []
    for (const item of content.items) {
      if ('str' in item && item.str.trim()) words.push(item.str)
    }
    pages.push(words)
  }
  return { pages: doc.numPages, info, words: pages }
}

function hidesUser(bytes: Uint8Array, known: string): boolean {
  if (username.trim().length < 3) return true
  if (known.includes(username)) return true
  return !containsText(bytes, username)
}

function containsText(bytes: Uint8Array, text: string): boolean {
  const raw = Buffer.from(bytes).toString('latin1')
  const utf16le = Buffer.from(text, 'utf16le').toString('latin1')
  const utf16be = Buffer.from(swap16(Buffer.from(text, 'utf16le'))).toString('latin1')
  return raw.includes(text) || raw.includes(utf16le) || raw.includes(utf16be)
}

function swap16(buffer: Buffer): Buffer {
  const out = Buffer.alloc(buffer.length)
  for (let index = 0; index + 1 < buffer.length; index += 2) {
    out[index] = buffer[index + 1] ?? 0
    out[index + 1] = buffer[index] ?? 0
  }
  return out
}

describe('sides PDF', () => {
  afterAll(async () => {
    await closeRaster()
  })

  it('prints the chosen scene, strikes the other, and names the production', async () => {
    const bytes = await sidesPdf(fountainProject(), { kind: 'scenes', sceneIds: ['s1'] }, fontBytes)
    const read = await readPdf(bytes)
    expect(read.pages).toBe(2)
    expect(read.info.Title).toBe('Barn')
    expect(read.info.Author).toBe('North Farm')
    expect(read.info.Author).not.toBe(username)
    expect(hidesUser(bytes, `${sharedSource} North Farm Barn NOT SHOOTING`)).toBe(true)
    const body = read.words[1]?.join('\n') ?? ''
    expect(body).toContain('INT. BARN - DAY')
    expect(body).toContain('She waits.')
    expect(body).toContain('NOT SHOOTING')
    expect(body).not.toContain('ROAD')
    expect(body).not.toContain('car')
  }, 60_000)

  it('matches the shared letter page within a tenth of a percent', async () => {
    const bytes = await sidesPdf(fountainProject(), { kind: 'scenes', sceneIds: ['s1'] }, fontBytes)
    const png = await renderPdfPng(bytes, 2)
    const ratio = await pixelRatio(png, readGolden('sides-letter-p2.png'))
    expect(ratio).toBeLessThan(0.001)
  }, 60_000)

  it('copies the original pages that hold the chosen scenes', async () => {
    const original = await originalPdf()
    const project = pdfProject([1, 1, 2])
    const bytes = await sidesPdf(project, { kind: 'scenes', sceneIds: ['s1'] }, fontBytes, original)
    const read = await readPdf(bytes)
    expect(read.pages).toBe(2)
    expect(read.info.Title).toBe('Barn')
    expect(read.info.Author).toBe('North Farm')
    expect(hidesUser(bytes, 'INT. BARN - DAY EXT. ROAD - NIGHT INT. GATE - DAY NOT SHOOTING North Farm Barn')).toBe(true)
    const text = read.words.flat().join('\n')
    expect(text).toContain('INT. BARN - DAY')
    expect(text).toContain('EXT. ROAD - NIGHT')
    expect(text).toContain('NOT SHOOTING')
    expect(text).not.toContain('GATE')
    const gate = await sidesPdf(project, { kind: 'scenes', sceneIds: ['s3'] }, fontBytes, original)
    const gateText = (await readPdf(gate)).words.flat().join('\n')
    expect(gateText).toContain('INT. GATE - DAY')
    expect(gateText).not.toContain('BARN')
    expect(gateText).not.toContain('NOT SHOOTING')
  }, 60_000)

  it('names the missing original page', async () => {
    const { PDFDocument } = await import('pdf-lib')
    const doc = await PDFDocument.create()
    doc.addPage([612, 792])
    const short = await doc.save()
    const missing = pdfProject([14])
    await expect(sidesPdf(missing, { kind: 'scenes', sceneIds: ['s1'] }, fontBytes, short)).rejects.toMatchObject({
      name: 'MissingPdfPageError',
      page: 14,
    })
    await expect(sidesPdf(missing, { kind: 'scenes', sceneIds: ['s1'] }, fontBytes)).rejects.toBeInstanceOf(
      MissingPdfPageError,
    )
    await expect(sidesPdf(missing, { kind: 'scenes', sceneIds: ['s1'] }, fontBytes)).rejects.toMatchObject({ page: 14 })
    await expect(
      sidesPdf(pdfProject([0]), { kind: 'scenes', sceneIds: ['s1'] }, fontBytes, short),
    ).rejects.toMatchObject({ page: 1 })
  })
})
