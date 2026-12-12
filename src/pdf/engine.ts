import { printTokens } from './print-tokens'

export interface PdfRun {
  text: string
  x: number
  y: number
  size: number
  bold?: boolean
}

export interface PdfPageSpec {
  width: number
  height: number
  runs: PdfRun[]
}

export interface PdfSpec {
  title: string
  author?: string
  fontName: string
  fontBytes: Uint8Array
  pages: PdfPageSpec[]
}

export type PdfBackend = 'pdf-lib' | 'pdfmake'

interface PlacedText {
  text: string
  pageBreak?: 'before'
  absolutePosition?: { x: number; y: number }
  fontSize?: number
  font?: string
}

const fontFile = 'script-font.ttf'
const fixedDate = new Date(Date.UTC(2026, 0, 1))
let pdfMakeUrlPolicySet = false
let lastVfsFontBytes: Uint8Array | null = null
let lastVfsFontName: string | null = null

/** Render a positioned document. `pdf-lib` is the script default. `pdfmake` draws the same runs. */
export async function renderPdf(spec: PdfSpec, backend: PdfBackend = 'pdf-lib'): Promise<Uint8Array> {
  if (spec.pages.length === 0) throw new Error('Nothing to print.')
  if (backend === 'pdfmake') return renderPdfMake(spec)
  return renderPdfLib(spec)
}

async function renderPdfLib(spec: PdfSpec): Promise<Uint8Array> {
  const { PDFDocument, rgb } = await import('pdf-lib')
  const pdfDoc = await PDFDocument.create()
  const loaded = (await import('@pdf-lib/fontkit')) as unknown as {
    default: Parameters<typeof pdfDoc.registerFontkit>[0]
  }
  pdfDoc.registerFontkit(loaded.default)
  const font = await pdfDoc.embedFont(Uint8Array.from(spec.fontBytes), { subset: true })
  const [red, green, blue] = channels(printTokens.ink)
  const color = rgb(red, green, blue)
  pdfDoc.setTitle(spec.title)
  pdfDoc.setProducer('Add Value Production Suite')
  pdfDoc.setCreator('Add Value Production Suite')
  pdfDoc.setCreationDate(fixedDate)
  pdfDoc.setModificationDate(fixedDate)
  if (spec.author) pdfDoc.setAuthor(spec.author)
  for (const pageSpec of spec.pages) {
    const page = pdfDoc.addPage([pageSpec.width, pageSpec.height])
    for (const run of pageSpec.runs) {
      page.drawText(run.text, { x: run.x, y: run.y, size: run.size, font, color })
    }
  }
  return pdfDoc.save()
}

async function renderPdfMake(spec: PdfSpec): Promise<Uint8Array> {
  const { default: pdfMake } = await import('pdfmake/build/pdfmake.js')
  const first = spec.pages[0]
  if (!first) throw new Error('Nothing to print.')
  if (!pdfMakeUrlPolicySet) {
    pdfMake.setUrlAccessPolicy(() => false)
    pdfMakeUrlPolicySet = true
  }
  if (lastVfsFontBytes !== spec.fontBytes) {
    pdfMake.addVirtualFileSystem({ [fontFile]: toBase64(spec.fontBytes) })
    lastVfsFontBytes = spec.fontBytes
    lastVfsFontName = null
  }
  if (lastVfsFontName !== spec.fontName) {
    pdfMake.setFonts({
      [spec.fontName]: { normal: fontFile, bold: fontFile, italics: fontFile, bolditalics: fontFile },
    })
    lastVfsFontName = spec.fontName
  }
  const content: PlacedText[] = []
  spec.pages.forEach((page, index) => {
    if (index > 0) content.push({ text: '', pageBreak: 'before' as const })
    if (page.runs.length === 0) {
      content.push({ text: ' ', absolutePosition: { x: 0, y: 0 }, fontSize: printTokens.smallPt })
      return
    }
    for (const run of page.runs) {
      const y = page.height - run.y - run.size
      content.push({
        text: run.text,
        font: spec.fontName,
        fontSize: run.size,
        absolutePosition: { x: run.x, y },
      })
      if (run.bold) {
        content.push({
          text: run.text,
          font: spec.fontName,
          fontSize: run.size,
          absolutePosition: { x: run.x + 0.4, y },
        })
      }
    }
  })
  const info = {
    title: spec.title,
    author: spec.author,
    creator: 'Add Value Production Suite',
    producer: 'Add Value Production Suite',
    creationDate: fixedDate,
    modDate: fixedDate,
  }
  const buffer = await pdfMake
    .createPdf({
      pageSize: { width: first.width, height: first.height },
      pageMargins: [0, 0, 0, 0],
      defaultStyle: { font: spec.fontName, fontSize: printTokens.bodyPt },
      info,
      content,
    })
    .getBuffer()
  return new Uint8Array(buffer)
}

function channels(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace('#', ''), 16)
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255]
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const step = 0x8000
  for (let index = 0; index < bytes.length; index += step) {
    binary += String.fromCharCode(...bytes.subarray(index, index + step))
  }
  return btoa(binary)
}
