import type { MoodBoard, Project } from '../model'
import { formatSwatchLabel } from '../visual/palette'
import { printTokens } from './print-tokens'
import type { EmbeddedImage } from './visual'

const point = 72
const margin = 0.75 * point
const fixedDate = new Date(Date.UTC(2026, 0, 1))

const pageSize = {
  letter: { width: 8.5 * point, height: 11 * point },
  a4: { width: 8.27 * point, height: 11.7 * point },
}

/** Print-accurate Mood Board / Lookbook PDF with embedded PNG/JPEG reference images, palettes, and captions. */
export async function moodBoardPdf(
  project: Project,
  board: MoodBoard,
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
  const muted = rgb(0.32, 0.32, 0.32)
  const border = rgb(0.25, 0.25, 0.25)
  const size = pageSize[project.settings.paper]
  const title = `${project.title} — ${board.name}`.trim()
  const scopeText = formatScopeHeading(project, board)

  pdfDoc.setTitle(title)
  pdfDoc.setProducer('Add Value Production Suite')
  pdfDoc.setCreator('Add Value Production Suite')
  pdfDoc.setCreationDate(fixedDate)
  pdfDoc.setModificationDate(fixedDate)
  const author = project.company?.trim()
  if (author) pdfDoc.setAuthor(author)

  const cols = 2
  const rowsPerPage = 2
  const perPage = cols * rowsPerPage
  const totalPages = Math.max(1, Math.ceil(board.items.length / perPage))

  const usableWidth = size.width - margin * 2
  const headerY = size.height - margin - 10
  const subHeaderY = headerY - 13
  const footerY = margin
  const gridTop = subHeaderY - (board.notes.trim() ? 24 : 14)
  const gridBottom = footerY + 20
  const gapX = 16
  const gapY = 16
  const cardWidth = (usableWidth - gapX) / cols
  const cardHeight = (gridTop - gridBottom - gapY * (rowsPerPage - 1)) / rowsPerPage
  const imageHeight = cardHeight * 0.62

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex += 1) {
    const page = pdfDoc.addPage([size.width, size.height])
    page.drawText(title, { x: margin, y: headerY, size: printTokens.smallPt, font, color: ink })
    page.drawText(scopeText, { x: margin, y: subHeaderY, size: printTokens.smallPt, font, color: muted })
    if (board.notes.trim()) {
      const noteLine = wrapText(board.notes.trim(), printTokens.smallPt, usableWidth)[0] ?? ''
      page.drawText(noteLine, { x: margin, y: subHeaderY - 12, size: printTokens.smallPt, font, color: ink })
    }
    page.drawText(`${title}  Page ${pageIndex + 1} of ${totalPages}`, {
      x: margin,
      y: footerY,
      size: printTokens.smallPt,
      font,
      color: ink,
    })

    const slice = board.items.slice(pageIndex * perPage, (pageIndex + 1) * perPage)
    if (slice.length === 0) {
      page.drawText('No reference images in this mood board.', {
        x: margin,
        y: gridTop - 16,
        size: printTokens.smallPt,
        font,
        color: ink,
      })
      continue
    }

    for (let i = 0; i < slice.length; i += 1) {
      const item = slice[i]!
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

      const kind = item.kind ?? 'image'
      const embedded = item.image ? await embedImage(pdfDoc, imagesByHash.get(item.image)) : null
      if (embedded) {
        const scale = Math.min((cardWidth - 6) / embedded.width, (imageHeight - 6) / embedded.height)
        const drawW = embedded.width * scale
        const drawH = embedded.height * scale
        page.drawImage(embedded, {
          x: x + (cardWidth - drawW) / 2,
          y: imgBoxY + (imageHeight - drawH) / 2,
          width: drawW,
          height: drawH,
        })
      } else if (kind === 'swatch' && item.swatch) {
        page.drawRectangle({
          x: x + 8,
          y: imgBoxY + 8,
          width: cardWidth - 16,
          height: imageHeight - 16,
          color: rgb(item.swatch.r / 255, item.swatch.g / 255, item.swatch.b / 255),
          borderColor: border,
          borderWidth: 0.5,
        })
      } else if (kind !== 'image') {
        const previewLines = wrapText(
          item.caption.trim() || item.notes.trim() || kind.toUpperCase(),
          printTokens.smallPt,
          cardWidth - 16,
        ).slice(0, 6)
        let boxY = imgBoxY + imageHeight - 18
        for (const line of previewLines) {
          if (boxY < imgBoxY + 8) break
          page.drawText(line, { x: x + 8, y: boxY, size: printTokens.smallPt, font, color: ink })
          boxY -= printTokens.smallPt + 3
        }
      }

      let cursorY = imgBoxY - 12
      const swatches = item.palette ?? []
      if (swatches.length > 0) {
        const swatchSize = 10
        const swatchGap = 4
        swatches.slice(0, 6).forEach((swatch, index) => {
          page.drawRectangle({
            x: x + 6 + index * (swatchSize + swatchGap),
            y: cursorY - 2,
            width: swatchSize,
            height: swatchSize,
            color: rgb(swatch.r / 255, swatch.g / 255, swatch.b / 255),
            borderColor: border,
            borderWidth: 0.4,
          })
        })
        const firstLabel = swatches[0] ? formatSwatchLabel(swatches[0]) : ''
        if (firstLabel) {
          page.drawText(firstLabel, {
            x: x + 6 + Math.min(swatches.length, 6) * (swatchSize + swatchGap) + 4,
            y: cursorY,
            size: Math.max(7, printTokens.smallPt - 2),
            font,
            color: muted,
          })
        }
        cursorY -= 14
      }

      const caption = item.caption.trim() || `Reference ${pageIndex * perPage + i + 1}`
      const captionLines = [
        ...wrapText(caption, printTokens.smallPt, cardWidth - 12).slice(0, 2),
        ...(item.notes.trim() ? wrapText(item.notes.trim(), printTokens.smallPt, cardWidth - 12).slice(0, 3) : []),
      ]
      for (const line of captionLines) {
        if (cursorY < y + 6) break
        page.drawText(line, { x: x + 6, y: cursorY, size: printTokens.smallPt, font, color: ink })
        cursorY -= printTokens.smallPt + 2
      }
    }
  }

  return pdfDoc.save()
}

function formatScopeHeading(project: Project, board: MoodBoard): string {
  if (board.scope === 'scene') {
    const scene = board.targetId ? project.scenes.find((item) => item.id === board.targetId) : undefined
    return scene ? `Scope: Scene ${scene.number} — ${scene.heading}` : 'Scope: Scene'
  }
  if (board.scope === 'character') {
    const element = board.targetId ? project.elements.find((item) => item.id === board.targetId) : undefined
    return element ? `Scope: Character — ${element.name}` : 'Scope: Character'
  }
  if (board.scope === 'location') {
    const location = board.targetId ? project.locations.find((item) => item.id === board.targetId) : undefined
    return location ? `Scope: Location — ${location.name}` : 'Scope: Location'
  }
  return 'Scope: Overall look'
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
