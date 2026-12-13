import { readFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { afterAll, describe, expect, it } from 'vitest'
import { paginate } from '../../src/paginate/paginate'
import { letterProfile } from '../../src/paginate/profiles'
import type { PdfBackend } from '../../src/pdf/engine'
import { scriptPdf } from '../../src/pdf/script'
import { closeRaster, pixelRatio, readGolden, renderPdfPng } from './raster'

const fontBytes = new Uint8Array(readFileSync('src/pdf/script-latin-400.ttf'))
const username = userInfo().username

const source = `INT. BARN - DAY

She waits.

MAE
Found it.

EXT. ROAD - NIGHT

A car passes.
`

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

function hidesUser(bytes: Uint8Array): boolean {
  if (username.trim().length < 3) return true
  if (source.includes(username) || 'North Farm'.includes(username) || 'Barn'.includes(username)) return true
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

const letterScript = {
  fountain: source,
  paper: 'letter' as const,
  title: 'Barn',
  author: 'North Farm',
  sceneNumbers: ['1', '2'],
  fontBytes,
}

describe('script PDF', () => {
  afterAll(async () => {
    await closeRaster()
  })

  it.each(['pdf-lib', 'pdfmake'] as const)('%s matches the pagination and names the production', async (backend: PdfBackend) => {
    const bytes = await scriptPdf(letterScript, backend)
    const read = await readPdf(bytes)
    expect(read.pages).toBe(paginate(source, letterProfile).pageCount)
    expect(read.pages).toBe(1)
    expect(read.info.Title).toBe('Barn')
    expect(read.info.Author).toBe('North Farm')
    expect(read.info.Author).not.toBe(username)
    expect(hidesUser(bytes)).toBe(true)
    const text = read.words.flat().join('\n')
    expect(text).toContain('INT. BARN - DAY')
    expect(text).toContain('MAE')
    expect(text).toContain('Found it.')
    expect(text).toContain('EXT. ROAD - NIGHT')
  })

  it('matches the letter page within a tenth of a percent', async () => {
    const bytes = await scriptPdf(letterScript, 'pdf-lib')
    const png = await renderPdfPng(bytes, 1)
    const ratio = await pixelRatio(png, readGolden('script-letter-p1.png'))
    expect(ratio).toBeLessThan(0.001)
  }, 60_000)
})
