import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { apply, createProject } from '../../src/model'
import { reviseScript } from '../../src/model/tag'
import {
  buildSceneBoardOutlineLines,
  sceneBoardCardsPdf,
  sceneBoardOutlinePdf,
} from '../../src/pdf/scene-board'

const fontBytes = new Uint8Array(readFileSync('src/pdf/script-latin-400.ttf'))

const sampleFountain = [
  'Title: Harbor Signal',
  '',
  '# Act I — Setup',
  '',
  'INT. LIGHTHOUSE - NIGHT',
  '= Mara receives the encrypted distress code.',
  '',
  'MARA',
  'Who is out there?',
  '',
  '# Act II — Confrontation',
  '',
  'EXT. DOCKS - DAWN',
  '= Jonas reveals the sunken transponder.',
  '',
  'JONAS',
  'We only get one tide.',
  '',
  '# Parking Lot',
  '',
  'INT. BOATHOUSE - DAY',
  '= Optional alternate opening.',
  '',
  'Dust floats in shafts of light.',
  '',
].join('\n')

function buildProject() {
  let project = createProject({ id: 'p-sb-pdf', title: 'Harbor Signal' })
  const revised = reviseScript(
    {
      ...project,
      script: {
        source: 'fountain',
        fountain: '',
        titlePage: {},
        locked: false,
        importReport: { sceneCount: 0, pageCount: 0, issues: [] },
      },
    },
    sampleFountain,
  )
  project = apply(project, {
    type: 'set-script',
    script: revised.script,
    scenes: revised.scenes,
  })
  project = apply(project, {
    type: 'upsert-story-tag',
    tag: { id: 'tag-1', name: 'Signal Mystery', color: 'cobalt' },
  })
  project = apply(project, {
    type: 'update-scene',
    sceneId: project.scenes[0]!.id,
    patch: { storyTagIds: ['tag-1'] },
  })
  return project
}

async function extractPdfText(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: bytes.slice(), disableWorkerRendering: true }).promise
  const pages: string[] = []
  for (let p = 1; p <= doc.numPages; p += 1) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    const strings = content.items
      .filter((item): item is { str: string } & typeof item => 'str' in item)
      .map((item) => item.str)
    pages.push(strings.join(' '))
  }
  return { numPages: doc.numPages, text: pages.join('\n') }
}

describe('Scene Board PDF exports', () => {
  it('builds structured outline lines and renders a clean black-on-white Outline PDF', async () => {
    const project = buildProject()
    const lines = buildSceneBoardOutlineLines(project, sampleFountain)
    const joined = lines.join('\n')
    expect(joined).toContain('ACT I — SETUP')
    expect(joined).toContain('INT. LIGHTHOUSE - NIGHT')
    expect(joined).toContain('Tags: Signal Mystery')
    expect(joined).toContain('PARKING LOT')

    const bytes = await sceneBoardOutlinePdf(project, sampleFountain, fontBytes)
    expect(bytes.byteLength).toBeGreaterThan(500)
    const parsed = await extractPdfText(bytes)
    expect(parsed.numPages).toBeGreaterThanOrEqual(1)
    expect(parsed.text).toContain('HARBOR SIGNAL')
    expect(parsed.text).toContain('INT. LIGHTHOUSE - NIGHT')
    expect(parsed.text).toContain('Signal Mystery')
  })

  it('renders a clean black-on-white 2x3 Index Cards PDF with card metadata', async () => {
    const project = buildProject()
    const bytes = await sceneBoardCardsPdf(project, sampleFountain, fontBytes)
    expect(bytes.byteLength).toBeGreaterThan(500)
    const parsed = await extractPdfText(bytes)
    expect(parsed.numPages).toBe(1)
    expect(parsed.text).toContain('INDEX CARDS')
    expect(parsed.text).toContain('INT. LIGHTHOUSE - NIGHT')
    expect(parsed.text).toContain('EXT. DOCKS - DAWN')
    expect(parsed.text).toContain('INT. BOATHOUSE - DAY')
  })
})
