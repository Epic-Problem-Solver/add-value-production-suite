import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { packArchive, unpackArchive } from '../../src/files/archive'
import { parsePdf } from '../../src/import/pdf'
import { apply, createProject } from '../../src/model'
import { copy } from '../../src/ui/copy'
import { scannedPdf, textLayerPdf } from '../fixtures/pdf/screenplay-pdf'

const fixturePath = join(dirname(fileURLToPath(import.meta.url)), '../fixtures/pdf')

const textPdf = textLayerPdf([
  [
    { text: 'INT. BARN - DAY', x: 108, y: 700 },
    { text: 'MAYA lifts the lamp.', x: 108, y: 670 },
    { text: 'MAYA', x: 260, y: 640 },
    { text: 'Found it.', x: 180, y: 620 },
  ],
  [
    { text: '2', x: 36, y: 700 },
    { text: 'EXT. ROAD - NIGHT', x: 108, y: 700 },
    { text: 'A car passes.', x: 108, y: 670 },
  ],
])

const scanPdf = scannedPdf()

function ids() {
  let n = 0
  return () => {
    n += 1
    return `pdf-${n}`
  }
}

describe('PDF import', () => {
  it('reads a text-layer fixture within the issue rate and keeps the original', async () => {
    const bytes = new Uint8Array(readFileSync(join(fixturePath, 'barn.pdf')))
    expect(Buffer.from(bytes)).toEqual(Buffer.from(textPdf))
    const parsed = await parsePdf(bytes, 'barn.pdf', ids())
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.pages).toBe(2)
    expect(parsed.script.importReport.issues.length * 10).toBeLessThanOrEqual(parsed.pages * 2)
    expect(parsed.script.importReport.pageCount).toBe(2)
    expect(parsed.script.source).toBe('pdf')
    expect(parsed.scenes.map((scene) => scene.heading)).toEqual(['INT. BARN - DAY', 'EXT. ROAD - NIGHT'])
    expect(parsed.scenes.map((scene) => scene.pageStart)).toEqual([1, 2])
    expect(parsed.scenes.map((scene) => scene.number)).toEqual(['1', '2'])
    expect(parsed.scenes.every((scene) => scene.eighths === 0)).toBe(true)
    expect(parsed.script.fountain).toContain('MAYA lifts the lamp.')
    expect(parsed.script.fountain).toContain('Found it.')
    expect(parsed.script.pdfPages).toMatch(/^[0-9a-f]{64}$/)

    const project = apply(createProject({ title: 'Barn', id: 'barn', timeZone: 'UTC', scheduleId: 'barn-schedule' }), {
      type: 'set-script',
      script: parsed.script,
      scenes: parsed.scenes,
    })
    const unpacked = unpackArchive(packArchive({ project, originals: [parsed.original] }))
    expect(unpacked?.originals).toEqual([{ name: 'barn.pdf', bytes }])
  })

  it('shows the spec message for a scanned PDF and creates nothing', async () => {
    const bytes = new Uint8Array(readFileSync(join(fixturePath, 'scanned.pdf')))
    expect(Buffer.from(bytes)).toEqual(Buffer.from(scanPdf))
    const parsed = await parsePdf(bytes, 'scanned.pdf', ids())
    expect(parsed).toEqual({ ok: false, message: copy.pdfNoText })
  })
})
