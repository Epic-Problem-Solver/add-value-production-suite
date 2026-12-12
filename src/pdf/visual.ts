import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import type { Project, ShotList, Storyboard } from '../model'
import { copy } from '../ui/copy'
import { renderPdf, type PdfPageSpec, type PdfRun, type PdfSpec } from './engine'
import { printTokens } from './print-tokens'

const point = 72
const margin = 0.75 * point
const fixedDate = new Date(Date.UTC(2026, 0, 1))

const pageSize = {
  letter: { width: 8.5 * point, height: 11 * point },
  a4: { width: 8.27 * point, height: 11.7 * point },
}

export interface EmbeddedImage {
  mime: string
  bytes: Uint8Array
}

/** Print-accurate Shot List PDF (black on white, repeating table header per page, embedded font). */
export async function shotListPdf(
  project: Project,
  list: ShotList,
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const size = pageSize[project.settings.paper]
  const width = size.width - margin * 2
  const headerBaseline = size.height - margin - printTokens.smallPt
  const bottom = margin + printTokens.smallPt + 8
  const contentStart = headerBaseline - 16
  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))

  const headerLine = formatShotColumns(['SHOT', 'SC', 'SIZE', 'ANGLE', 'MOVE', 'LENS', 'DESCRIPTION'])
  const pages: PdfRun[][] = []
  let runs: PdfRun[] = []
  let baseline = contentStart

  const startPage = () => {
    if (runs.length > 0) pages.push(runs)
    runs = []
    baseline = contentStart
    runs.push({ text: headerLine, x: margin, y: baseline, size: printTokens.smallPt, bold: true })
    baseline -= printTokens.smallPt + 6
  }

  startPage()

  if (list.shots.length === 0) {
    runs.push({ text: 'No shots in this list.', x: margin, y: baseline, size: printTokens.smallPt })
  } else {
    for (const shot of list.shots) {
      const scene = shot.sceneId ? sceneById.get(shot.sceneId) : undefined
      const desc = [shot.description, shot.quote ? `"${shot.quote}"` : '', shot.notes]
        .filter((part) => part.trim().length > 0)
        .join(' — ')
      const primary = formatShotColumns([
        shot.number || '-',
        scene?.number ?? '-',
        shot.size || '-',
        shot.angle || '-',
        shot.movement || '-',
        shot.lens || '-',
        desc || '-',
      ])
      const wrapped = wrapText(primary, printTokens.smallPt, width)
      const needed = wrapped.length * (printTokens.smallPt + 3) + 4
      if (baseline - needed < bottom) startPage()
      for (const line of wrapped) {
        runs.push({ text: line, x: margin, y: baseline, size: printTokens.smallPt })
        baseline -= printTokens.smallPt + 3
      }
      baseline -= 4
    }
  }
  if (runs.length > 0) pages.push(runs)

  const title = `${project.title} — ${list.name}`.trim()
  const total = pages.length
  const pageSpecs: PdfPageSpec[] = pages.map((pageRuns, index) => ({
    width: size.width,
    height: size.height,
    runs: [
      { text: title, x: margin, y: headerBaseline, size: printTokens.smallPt, bold: true },
      ...pageRuns,
      {
        text: `${title}  Page ${index + 1} of ${total}`,
        x: margin,
        y: margin,
        size: printTokens.smallPt,
      },
    ],
  }))

  const spec: PdfSpec = {
    title,
    fontName: printTokens.fontScript,
    fontBytes,
    pages: pageSpecs,
  }
  const author = project.company?.trim()
  if (author) spec.author = author
  return renderPdf(spec, 'pdfmake')
}

/** Print-accurate Storyboard PDF (2x3 frame grid per page with embedded PNG/JPEG frames when available). */
export async function storyboardPdf(
  project: Project,
  board: Storyboard,
  fontBytes: Uint8Array,
  imagesByHash: ReadonlyMap<string, EmbeddedImage> = new Map(),
): Promise<Uint8Array> {
  const { PDFDocument, rgb } = await import('pdf-lib')
  const pdfDoc = await PDFDocument.create()
  const loaded = (await import('@pdf-lib/fontkit')) as unknown as {
    default: Parameters<typeof pdfDoc.registerFontkit>[0]
  }
  pdfDoc.registerFontkit(loaded.default)
  const font = await pdfDoc.embedFont(Uint8Array.from(fontBytes), { subset: true })

  const ink = rgb(0, 0, 0)
  const border = rgb(0.25, 0.25, 0.25)
  const size = pageSize[project.settings.paper]
  const title = `${project.title} — ${board.name}`.trim()

  pdfDoc.setTitle(title)
  pdfDoc.setProducer('Add Value Production Suite')
  pdfDoc.setCreator('Add Value Production Suite')
  pdfDoc.setCreationDate(fixedDate)
  pdfDoc.setModificationDate(fixedDate)
  const author = project.company?.trim()
  if (author) pdfDoc.setAuthor(author)

  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const cols = 2
  const rowsPerPage = 3
  const perPage = cols * rowsPerPage
  const totalPages = Math.max(1, Math.ceil(board.frames.length / perPage))

  const usableWidth = size.width - margin * 2
  const headerY = size.height - margin - 10
  const footerY = margin
  const gridTop = headerY - 18
  const gridBottom = footerY + 20
  const gapX = 16
  const gapY = 14
  const cardWidth = (usableWidth - gapX) / cols
  const cardHeight = (gridTop - gridBottom - gapY * (rowsPerPage - 1)) / rowsPerPage
  const imageHeight = cardHeight * 0.56

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex += 1) {
    const page = pdfDoc.addPage([size.width, size.height])
    page.drawText(title, { x: margin, y: headerY, size: printTokens.smallPt, font, color: ink })
    page.drawText(`${title}  Page ${pageIndex + 1} of ${totalPages}`, {
      x: margin,
      y: footerY,
      size: printTokens.smallPt,
      font,
      color: ink,
    })

    const slice = board.frames.slice(pageIndex * perPage, (pageIndex + 1) * perPage)
    if (slice.length === 0) {
      page.drawText('No frames in this storyboard.', {
        x: margin,
        y: gridTop - 16,
        size: printTokens.smallPt,
        font,
        color: ink,
      })
      continue
    }

    for (let i = 0; i < slice.length; i += 1) {
      const frame = slice[i]!
      const col = i % cols
      const row = Math.floor(i / cols)
      const x = margin + col * (cardWidth + gapX)
      const y = gridTop - (row + 1) * cardHeight - row * gapY

      page.drawRectangle({ x, y, width: cardWidth, height: cardHeight, borderColor: border, borderWidth: 0.75 })
      const imgBoxY = y + cardHeight - imageHeight
      page.drawRectangle({
        x,
        y: imgBoxY,
        width: cardWidth,
        height: imageHeight,
        borderColor: border,
        borderWidth: 0.5,
      })

      const embedded = frame.image ? await embedImage(pdfDoc, imagesByHash.get(frame.image)) : null
      if (embedded) {
        const scale = Math.min((cardWidth - 4) / embedded.width, (imageHeight - 4) / embedded.height)
        const drawW = embedded.width * scale
        const drawH = embedded.height * scale
        page.drawImage(embedded, {
          x: x + (cardWidth - drawW) / 2,
          y: imgBoxY + (imageHeight - drawH) / 2,
          width: drawW,
          height: drawH,
        })
      }

      const scene = frame.sceneId ? sceneById.get(frame.sceneId) : undefined
      const heading = [`#${frame.number || String(pageIndex * perPage + i + 1)}`, scene ? `Sc ${scene.number}` : '', frame.shotSize ?? '', frame.title]
        .filter((part) => part.trim().length > 0)
        .join(' · ')
      const captionLines = [
        ...wrapText(heading, printTokens.smallPt, cardWidth - 10).slice(0, 2),
        ...(frame.quote ? wrapText(`"${frame.quote}"`, printTokens.smallPt, cardWidth - 10).slice(0, 1) : []),
        ...(frame.notes ? wrapText(frame.notes, printTokens.smallPt, cardWidth - 10).slice(0, 2) : []),
      ]
      let textY = imgBoxY - 12
      for (const line of captionLines) {
        if (textY < y + 4) break
        page.drawText(line, { x: x + 5, y: textY, size: printTokens.smallPt, font, color: ink })
        textY -= printTokens.smallPt + 2
      }
    }
  }

  return pdfDoc.save()
}

export async function saveVisualPdf(
  bytes: Uint8Array,
  projectTitle: string,
  label: string,
): Promise<'saved' | 'aborted'> {
  try {
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    await fileSave(new Blob([body], { type: 'application/pdf' }), {
      description: copy.fullName,
      extensions: ['.pdf'],
      mimeTypes: ['application/pdf'],
      id: 'avps-visual-pdf',
      fileName: reportFileName(projectTitle, label, 'pdf'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

async function embedImage(
  pdfDoc: Awaited<ReturnType<typeof import('pdf-lib')['PDFDocument']['create']>>,
  image: EmbeddedImage | undefined,
) {
  if (!image) return null
  try {
    if (image.mime === 'image/png' || isPng(image.bytes)) return await pdfDoc.embedPng(image.bytes)
    if (image.mime === 'image/jpeg' || image.mime === 'image/jpg' || isJpeg(image.bytes)) {
      return await pdfDoc.embedJpg(image.bytes)
    }
  } catch {
    return null
  }
  return null
}

function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
}

function formatShotColumns(cells: readonly string[]): string {
  const widths = [6, 5, 14, 10, 10, 6, 26]
  return cells
    .map((cell, index) => {
      const width = widths[index] ?? cell.length
      return cell.length >= width ? cell : cell.padEnd(width)
    })
    .join(' ')
    .trimEnd()
}

function wrapText(text: string, size: number, width: number): string[] {
  const columns = Math.max(8, Math.floor(width / (size * 0.6)))
  if (text.length <= columns) return [text]
  const out: string[] = []
  let rest = text
  while (rest.length > columns) {
    let cut = rest.lastIndexOf(' ', columns)
    if (cut <= 0) cut = columns
    out.push(rest.slice(0, cut).trimEnd())
    rest = rest.slice(cut).trimStart()
  }
  if (rest.length > 0) out.push(rest)
  return out.length > 0 ? out : [text]
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
