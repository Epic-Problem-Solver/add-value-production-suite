import { readFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { afterAll, describe, expect, it } from 'vitest'
import { createProject, type Element, type Project, type Scene } from '../../src/model'
import { breakdownPdf, type BreakdownKind } from '../../src/pdf/breakdown'
import { closeRaster, pixelRatio, readGolden, renderPdfPng } from './raster'

const fontBytes = new Uint8Array(readFileSync('src/pdf/script-latin-400.ttf'))
const username = userInfo().username

const kinds = ['sheets', 'summary', 'elements', 'characters'] as const

const goldenName: Record<BreakdownKind, string> = {
  sheets: 'breakdown-sheets-p1.png',
  summary: 'breakdown-summary-p1.png',
  elements: 'breakdown-elements-p1.png',
  characters: 'breakdown-characters-p1.png',
}

function barn(): Project {
  const base = createProject({ title: 'Barn', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
  return {
    ...base,
    company: 'North Farm',
    scenes: [
      scene('s1', { number: '1', heading: 'INT. BARN - DAY', set: 'BARN', eighths: 8, synopsis: 'She waits.', elementIds: ['mae', 'umbrella'] }),
      scene('s2', { number: '2', heading: 'EXT. ROAD - NIGHT', intExt: 'EXT', set: 'ROAD', timeOfDay: 'NIGHT', eighths: 4, elementIds: ['mae'] }),
    ],
    elements: [element('mae', 'MAE', ['builtin-cast'], 1), element('umbrella', 'Red umbrella', ['builtin-props'])],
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

function element(id: string, name: string, categoryIds: string[], castId?: number): Element {
  return { id, name, categoryIds, castId, notes: '', source: 'manual', status: 'accepted' }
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
  if ('North Farm'.includes(username) || 'Barn'.includes(username) || 'MAE'.includes(username)) return true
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

describe('breakdown PDFs', () => {
  afterAll(async () => {
    await closeRaster()
  })

  it.each(kinds)('pdfmake %s names the production and matches the page', async (kind) => {
    const bytes = await breakdownPdf(barn(), kind, {}, fontBytes)
    const read = await readPdf(bytes)
    expect(read.pages).toBe(1)
    expect(read.info.Title).toBe('Barn')
    expect(read.info.Author).toBe('North Farm')
    expect(read.info.Author).not.toBe(username)
    expect(hidesUser(bytes)).toBe(true)
    expect(read.text).toContain('Barn')
    if (kind === 'sheets') expect(read.text).toContain('INT. BARN - DAY')
    if (kind === 'characters') expect(read.text).not.toContain('Red umbrella')
    const png = await renderPdfPng(bytes, 1)
    expect(await pixelRatio(png, readGolden(goldenName[kind]))).toBeLessThan(0.001)
  }, 60_000)

  it('pdf-lib draws the same breakdown sheet', async () => {
    const { renderPdf } = await import('../../src/pdf/engine')
    const { linesSpec } = await import('../../src/pdf/lines')
    const { breakdownLines } = await import('../../src/pdf/breakdown')
    const sample = barn()
    const bytes = await renderPdf(
      linesSpec({
        title: sample.title,
        author: sample.company,
        paper: 'letter',
        fontBytes,
        lines: breakdownLines(sample, 'sheets'),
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
