import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { shotListCsv, storyboardCsv } from '../../src/export/visual-csv'
import { apply, createProject, type ShotList, type Storyboard } from '../../src/model'
import { shotListPdf, storyboardPdf, type EmbeddedImage } from '../../src/pdf/visual'

const fontBytes = new Uint8Array(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../src/pdf/script-latin-400.ttf')),
)

// Valid 1x1 red PNG
const tinyPng = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00,
  0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
  0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00, 0x03, 0x01, 0x01, 0x00, 0x18,
  0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
])

function projectWithVisuals() {
  let project = createProject({ title: 'Night Shoot', id: 'p-vis', timeZone: 'UTC', scheduleId: 's1' })
  project = apply(project, {
    type: 'batch',
    commands: [
      { type: 'set-project-meta', company: 'Add Value Studios' },
      {
        type: 'add-scene',
        scene: {
          id: 'sc1',
          number: '1',
          omitted: false,
          intExt: 'EXT',
          set: 'BARN',
          timeOfDay: 'NIGHT',
          heading: 'EXT. BARN - NIGHT',
          lineStart: 1,
          lineEnd: 5,
          pageStart: 1,
          eighths: 8,
          synopsis: '',
          notes: '',
          elementIds: [],
          highlights: [],
        },
      },
    ],
  })
  const list: ShotList = {
    id: 'sl1',
    name: 'Main Unit',
    group: 'Day 1',
    shots: [
      {
        id: 'sh1',
        number: '1A',
        sceneId: 'sc1',
        description: 'Wide on barn, "rain" falling',
        size: 'Wide',
        angle: 'Low',
        movement: 'Dolly',
        lens: '24mm',
        equipment: 'Track',
        group: 'Establishing',
        color: 'chip-vehicles',
        notes: 'Check generator',
        quote: 'Rain hits the roof.',
      },
    ],
  }
  const board: Storyboard = {
    id: 'sb1',
    name: 'Barn Sequence',
    frames: Array.from({ length: 7 }, (_, index) => ({
      id: `fr${index + 1}`,
      number: String(index + 1),
      sceneId: 'sc1',
      title: `Beat ${index + 1}`,
      notes: 'Keep lantern in frame',
      shotSize: 'Wide',
      image: index === 0 ? 'hash-png-1' : undefined,
      quote: index === 0 ? 'Rain hits the roof.' : undefined,
    })),
  }
  project = apply(project, {
    type: 'batch',
    commands: [
      { type: 'add-shot-list', shotList: list },
      { type: 'add-storyboard', storyboard: board },
    ],
  })
  return { project, list, board }
}

describe('Stage 9 visual exports (CSV and PDF)', () => {
  it('exports shot list CSV with RFC 4180 quoting and scene details', () => {
    const { project, list } = projectWithVisuals()
    const csv = shotListCsv(project, list)
    expect(csv).toContain('Shot,Scene,Group,Size,Angle,Movement,Lens,Equipment,Description,Script Quote,Color,Notes')
    expect(csv).toContain('1A,1 EXT. BARN - NIGHT,Establishing,Wide,Low,Dolly,24mm,Track')
    expect(csv).toContain('"Wide on barn, ""rain"" falling"')
    expect(csv).toContain('Rain hits the roof.')
  })

  it('exports storyboard CSV with frame rows and image flag', () => {
    const { project, board } = projectWithVisuals()
    const csv = storyboardCsv(project, board)
    expect(csv).toContain('Frame,Scene,Title,Shot Size,Script Quote,Has Image,Notes')
    expect(csv).toContain('1,1 EXT. BARN - NIGHT,Beat 1,Wide,Rain hits the roof.,Yes,Keep lantern in frame')
    expect(csv).toContain('2,1 EXT. BARN - NIGHT,Beat 2,Wide,,No,Keep lantern in frame')
  })

  it('renders a valid black-on-white Shot List PDF', async () => {
    const { project, list } = projectWithVisuals()
    const pdf = await shotListPdf(project, list, fontBytes)
    expect(pdf.length).toBeGreaterThan(1000)
    expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe('%PDF-')
  })

  it('renders a multi-page Storyboard PDF with embedded PNG frame images', async () => {
    const { project, board } = projectWithVisuals()
    const images = new Map<string, EmbeddedImage>([['hash-png-1', { mime: 'image/png', bytes: tinyPng }]])
    const pdf = await storyboardPdf(project, board, fontBytes, images)
    expect(pdf.length).toBeGreaterThan(2000)
    expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe('%PDF-')
  })
})
