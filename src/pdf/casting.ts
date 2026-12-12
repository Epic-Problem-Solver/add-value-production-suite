import { fileSave } from 'browser-fs-access'
import { formatMoney } from '../budget/calc'
import {
  buildCastingBreakdownText,
  castingRankLabels,
  castingRoleTypeLabels,
  castingStageLabels,
  castingUnionLabels,
  listCastCharacters,
} from '../casting/helpers'
import { reportFileName } from '../files/name'
import type { CastingCandidate, CastingConsideration, CastingRank, Project } from '../model'
import { copy } from '../ui/copy'
import { printTokens } from './print-tokens'
import type { EmbeddedImage } from './visual'

const point = 72
const margin = 0.75 * point
const fixedDate = new Date(Date.UTC(2026, 0, 1))

const pageSize = {
  letter: { width: 8.5 * point, height: 11 * point },
  a4: { width: 8.27 * point, height: 11.7 * point },
}

export interface CastingLookbookOptions {
  /** Export only one character's full face board; omit for the full project ensemble lookbook. */
  elementId?: string
  /** Optional filter for ensemble exports: 'all' | 'shortlist' | 1 | 2 | 3. */
  mode?: 'all' | 'shortlist' | CastingRank
}

interface LookbookCard {
  characterName: string
  castId?: number
  candidate: CastingCandidate
  consideration: CastingConsideration
  booked: boolean
}

/** Print-ready black-on-white Casting Face Board / Lookbook PDF with embedded headshots, ranks, and notes. */
export async function castingLookbookPdf(
  project: Project,
  fontBytes: Uint8Array,
  imagesByHash: ReadonlyMap<string, EmbeddedImage> = new Map(),
  options: CastingLookbookOptions = {},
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
  const badgeFill = rgb(0.92, 0.92, 0.92)
  const size = pageSize[project.settings.paper]
  const currency = project.budgetCurrency ?? 'USD'

  const characters = listCastCharacters(project).filter((item) =>
    options.elementId ? item.element.id === options.elementId : true,
  )
  const candidatesById = new Map((project.castingCandidates ?? []).map((cand) => [cand.id, cand]))
  const mode = options.mode ?? (options.elementId ? 'all' : 'shortlist')

  const cards: LookbookCard[] = []
  for (const ch of characters) {
    for (const item of ch.considerations) {
      const candidate = candidatesById.get(item.candidateId)
      if (!candidate) continue
      const booked = ch.bookedCandidate?.id === candidate.id || item.stage === 'booked'
      if (mode === 'shortlist' && !booked && item.rank === undefined) continue
      if (typeof mode === 'number' && item.rank !== mode) continue
      if (mode === 'all' && item.stage === 'passed') continue
      cards.push({
        characterName: ch.element.name,
        ...(ch.element.castId !== undefined ? { castId: ch.element.castId } : {}),
        candidate,
        consideration: item,
        booked,
      })
    }
  }

  const subtitle = options.elementId
    ? `Casting Face Board — ${characters[0]?.element.name ?? 'Character'}`
    : mode === 'shortlist'
      ? 'Casting Lookbook — Shortlisted & Booked Choices'
      : typeof mode === 'number'
        ? `Casting Lookbook — ${castingRankLabels[mode]} Ensemble`
        : 'Casting Lookbook — Active Candidates'
  const title = `${project.title} — ${subtitle}`.trim()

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
  const totalPages = Math.max(1, Math.ceil(cards.length / perPage))

  const usableWidth = size.width - margin * 2
  const headerY = size.height - margin - 10
  const subHeaderY = headerY - 13
  const footerY = margin
  const gridTop = subHeaderY - 16
  const gridBottom = footerY + 20
  const gapX = 16
  const gapY = 16
  const cardWidth = (usableWidth - gapX) / cols
  const cardHeight = (gridTop - gridBottom - gapY * (rowsPerPage - 1)) / rowsPerPage
  const photoHeight = cardHeight * 0.54

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex += 1) {
    const page = pdfDoc.addPage([size.width, size.height])
    page.drawText(project.title.trim() || 'Untitled Production', {
      x: margin,
      y: headerY,
      size: printTokens.smallPt,
      font,
      color: ink,
    })
    page.drawText(subtitle, { x: margin, y: subHeaderY, size: printTokens.smallPt, font, color: muted })
    page.drawText(`${title}  Page ${pageIndex + 1} of ${totalPages}`, {
      x: margin,
      y: footerY,
      size: printTokens.smallPt,
      font,
      color: ink,
    })

    const slice = cards.slice(pageIndex * perPage, (pageIndex + 1) * perPage)
    if (slice.length === 0) {
      page.drawText('No casting candidates match this lookbook filter.', {
        x: margin,
        y: gridTop - 16,
        size: printTokens.smallPt,
        font,
        color: ink,
      })
      continue
    }

    for (let i = 0; i < slice.length; i += 1) {
      const card = slice[i]!
      const col = i % cols
      const row = Math.floor(i / cols)
      const x = margin + col * (cardWidth + gapX)
      const y = gridTop - (row + 1) * cardHeight - row * gapY

      page.drawRectangle({ x, y, width: cardWidth, height: cardHeight, borderColor: border, borderWidth: 0.75 })
      const imgBoxY = y + cardHeight - photoHeight
      page.drawRectangle({
        x,
        y: imgBoxY,
        width: cardWidth,
        height: photoHeight,
        borderColor: border,
        borderWidth: 0.5,
      })

      const embedded = await embedImage(pdfDoc, card.candidate.headshot ? imagesByHash.get(card.candidate.headshot) : undefined)
      if (embedded) {
        const scale = Math.min((cardWidth - 6) / embedded.width, (photoHeight - 6) / embedded.height)
        const drawW = embedded.width * scale
        const drawH = embedded.height * scale
        page.drawImage(embedded, {
          x: x + (cardWidth - drawW) / 2,
          y: imgBoxY + (photoHeight - drawH) / 2,
          width: drawW,
          height: drawH,
        })
      } else {
        page.drawText(card.candidate.name, {
          x: x + 8,
          y: imgBoxY + photoHeight / 2,
          size: printTokens.smallPt,
          font,
          color: muted,
        })
      }

      // Badge strip inside card
      const badgeParts = [
        card.booked ? 'BOOKED' : null,
        card.consideration.rank ? castingRankLabels[card.consideration.rank].toUpperCase() : null,
        castingStageLabels[card.consideration.stage],
      ].filter(Boolean)
      const badgeText = badgeParts.join(' · ')
      page.drawRectangle({
        x: x + 4,
        y: imgBoxY - 14,
        width: cardWidth - 8,
        height: 12,
        color: badgeFill,
      })
      page.drawText(badgeText.slice(0, 42), {
        x: x + 7,
        y: imgBoxY - 11,
        size: Math.max(7, printTokens.smallPt - 2),
        font,
        color: ink,
      })

      let cursorY = imgBoxY - 26
      const roleHeader = `${card.castId !== undefined ? `#${card.castId} ` : ''}${card.characterName} — ${card.candidate.name}`
      const metaParts = [
        card.candidate.unionStatus ? castingUnionLabels[card.candidate.unionStatus] : null,
        card.candidate.dayRate !== undefined ? `${formatMoney(card.candidate.dayRate, currency)}/d` : null,
        card.candidate.location?.trim() || null,
        card.consideration.auditionTapes.length > 0
          ? `${card.consideration.auditionTapes.length} tape${card.consideration.auditionTapes.length === 1 ? '' : 's'}`
          : null,
      ].filter(Boolean)

      const noteLines: string[] = [
        ...wrapText(roleHeader, printTokens.smallPt, cardWidth - 12).slice(0, 2),
      ]
      if (metaParts.length > 0) {
        noteLines.push(...wrapText(metaParts.join(' | '), printTokens.smallPt - 1, cardWidth - 12).slice(0, 1))
      }
      const dirNote = card.consideration.directorNotes.trim() || card.candidate.directorNotes.trim()
      const cdNote = card.consideration.castingNotes.trim() || card.candidate.castingNotes.trim()
      if (dirNote) {
        noteLines.push(...wrapText(`Dir: ${dirNote}`, printTokens.smallPt - 1, cardWidth - 12).slice(0, 2))
      }
      if (cdNote) {
        noteLines.push(...wrapText(`CD: ${cdNote}`, printTokens.smallPt - 1, cardWidth - 12).slice(0, 2))
      }

      for (const line of noteLines) {
        if (cursorY < y + 6) break
        page.drawText(line, { x: x + 6, y: cursorY, size: Math.max(7, printTokens.smallPt - 1), font, color: ink })
        cursorY -= printTokens.smallPt + 1
      }
    }
  }

  return pdfDoc.save()
}

/** Print-ready black-on-white Casting Character Breakdown Sheet PDF. */
export async function castingBreakdownPdf(
  project: Project,
  fontBytes: Uint8Array,
  elementId?: string,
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
  const size = pageSize[project.settings.paper]
  const usableWidth = size.width - margin * 2
  const title = `${project.title} — Casting Breakdown`.trim()

  pdfDoc.setTitle(title)
  pdfDoc.setProducer('Add Value Production Suite')
  pdfDoc.setCreator('Add Value Production Suite')
  pdfDoc.setCreationDate(fixedDate)
  pdfDoc.setModificationDate(fixedDate)

  const characters = listCastCharacters(project).filter((item) =>
    elementId ? item.element.id === elementId : true,
  )
  const rawLines =
    characters.length > 0
      ? buildCastingBreakdownText(project, elementId).split('\n')
      : [
          `CASTING BREAKDOWN — ${project.title.toUpperCase()}`,
          '',
          'No cast characters listed yet.',
        ]

  const wrappedLines: string[] = []
  for (const raw of rawLines) {
    if (!raw.trim()) {
      wrappedLines.push('')
      continue
    }
    wrappedLines.push(...wrapText(raw, printTokens.smallPt, usableWidth))
  }

  const lineStep = printTokens.smallPt + 4
  const contentTop = size.height - margin - 24
  const contentBottom = margin + 20
  const linesPerPage = Math.max(10, Math.floor((contentTop - contentBottom) / lineStep))
  const totalPages = Math.max(1, Math.ceil(wrappedLines.length / linesPerPage))

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex += 1) {
    const page = pdfDoc.addPage([size.width, size.height])
    page.drawText(title, { x: margin, y: size.height - margin - 8, size: printTokens.smallPt, font, color: muted })
    let y = contentTop
    const slice = wrappedLines.slice(pageIndex * linesPerPage, (pageIndex + 1) * linesPerPage)
    for (const line of slice) {
      if (line.length > 0) {
        page.drawText(line, { x: margin, y, size: printTokens.smallPt, font, color: ink })
      }
      y -= lineStep
    }
    page.drawText(`${title}  Page ${pageIndex + 1} of ${totalPages}`, {
      x: margin,
      y: margin,
      size: printTokens.smallPt,
      font,
      color: muted,
    })
  }

  // Keep castingRoleTypeLabels referenced cleanly in case callers use breakdown PDF metadata
  void castingRoleTypeLabels
  return pdfDoc.save()
}

export async function saveCastingPdf(
  bytes: Uint8Array,
  title: string,
  suffix = 'casting-lookbook',
): Promise<'saved' | 'aborted'> {
  try {
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    await fileSave(new Blob([body], { type: 'application/pdf' }), {
      description: copy.fullName,
      extensions: ['.pdf'],
      mimeTypes: ['application/pdf'],
      id: `avps-${suffix}-pdf`,
      fileName: reportFileName(title || 'project', suffix, 'pdf'),
    })
    return 'saved'
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError') {
      return 'aborted'
    }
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
