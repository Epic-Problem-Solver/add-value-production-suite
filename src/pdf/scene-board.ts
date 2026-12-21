import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import type { Project, StoryTag } from '../model'
import { formatEighths } from '../script/outline'
import { extractBoardModel, type BoardCard, type BoardColumn } from '../script/scene-board'
import { copy } from '../ui/copy'
import { renderPdf, type PdfPageSpec, type PdfRun, type PdfSpec } from './engine'
import { printTokens } from './print-tokens'
import { loadScriptFont } from './script'

export type SceneBoardPdfMode = 'outline' | 'cards'

const point = 72
const margin = 0.65 * point

const pageSize = {
  letter: { width: 8.5 * point, height: 11 * point },
  a4: { width: 8.27 * point, height: 11.7 * point },
}

const fixedDate = new Date(Date.UTC(2026, 0, 1))

interface OutlineEntry {
  text: string
  size?: number
  indent?: number
  gapAfter?: number
}

function tagNamesForCard(card: BoardCard, tagById: Map<string, StoryTag>): string[] {
  return card.storyTagIds
    .map((id) => tagById.get(id)?.name)
    .filter((name): name is string => Boolean(name))
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const words = clean.split(' ')
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    if (!current) {
      if (word.length <= maxChars) {
        current = word
      } else {
        for (let i = 0; i < word.length; i += maxChars) {
          lines.push(word.slice(i, i + maxChars))
        }
      }
      continue
    }
    if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`
    } else {
      lines.push(current)
      current = word.length <= maxChars ? word : word.slice(0, maxChars)
    }
  }
  if (current) lines.push(current)
  return lines
}

function orderedColumnsForPrint(columns: readonly BoardColumn[], parking: BoardColumn): BoardColumn[] {
  const list = [...columns]
  if (parking.cards.length > 0 || list.length === 0) {
    list.push(parking)
  }
  return list
}

/** Build printable outline text lines for the Scene Board Outline PDF (also unit-testable). */
export function buildSceneBoardOutlineLines(project: Project, fountain: string): string[] {
  return buildOutlineEntries(project, fountain).map((entry) => entry.text)
}

function buildOutlineEntries(project: Project, fountain: string): OutlineEntry[] {
  const board = extractBoardModel(project, fountain)
  const tagById = new Map((project.storyTags ?? []).map((tag) => [tag.id, tag]))
  const columns = orderedColumnsForPrint(board.columns, board.parkingColumn)
  const entries: OutlineEntry[] = [
    {
      text: `SCENE BOARD OUTLINE — ${board.pacing.totalActiveScenes} active scenes · ${board.pacing.totalActivePagesFormatted} pages${board.pacing.parkingScenes > 0 ? ` · ${board.pacing.parkingScenes} parked` : ''}`,
      size: printTokens.smallPt,
      gapAfter: 8,
    },
  ]

  if (board.allCards.length === 0) {
    entries.push({ text: 'No scenes in script yet.' })
    return entries
  }

  for (const col of columns) {
    const colSummary = col.isParkingLot
      ? `${col.title.toUpperCase()} (${col.sceneCount} ${col.sceneCount === 1 ? 'scene' : 'scenes'} · ${col.formattedPages} pg)`
      : `${col.depth === 2 ? '  ' : ''}${col.title.toUpperCase()} (${col.sceneCount} ${col.sceneCount === 1 ? 'scene' : 'scenes'} · ${col.formattedPages} pg · ${col.percent}%)`
    entries.push({ text: colSummary, size: printTokens.bodyPt - 1, gapAfter: 2 })
    entries.push({ text: '-'.repeat(72), size: printTokens.smallPt, gapAfter: 3 })

    if (col.cards.length === 0) {
      entries.push({ text: '(No scenes assigned)', indent: 12, gapAfter: 6 })
      continue
    }

    for (const card of col.cards) {
      const len = `p.${card.outline.pageStart} (${formatEighths(card.outline.eighths)} pg)`
      const omittedLabel = card.omitted ? ' [OMITTED]' : ''
      entries.push({
        text: `${card.outline.number}. ${card.outline.heading}${omittedLabel}  —  ${len}`,
        indent: 8,
        gapAfter: 1,
      })
      const tags = tagNamesForCard(card, tagById)
      if (tags.length > 0) {
        entries.push({
          text: `Tags: ${tags.join(', ')}`,
          size: printTokens.smallPt,
          indent: 20,
          gapAfter: 1,
        })
      }
      if (card.characters.length > 0) {
        entries.push({
          text: `Cast: ${card.characters.join(', ')}`,
          size: printTokens.smallPt,
          indent: 20,
          gapAfter: 1,
        })
      }
      const synopsis = card.outline.synopsis.trim()
      if (synopsis) {
        for (const line of wrapText(synopsis, 74)) {
          entries.push({ text: line, size: printTokens.smallPt, indent: 20 })
        }
      }
      entries.push({ text: '', gapAfter: 4 })
    }
    entries.push({ text: '', gapAfter: 4 })
  }

  return entries
}

/** Build a pure PdfSpec for the black-on-white Scene Board Outline PDF. */
export function sceneBoardOutlineSpec(
  project: Project,
  fountain: string,
  fontBytes: Uint8Array,
): PdfSpec {
  const size = pageSize[project.settings.paper]
  const entries = buildOutlineEntries(project, fountain)
  const headerY = size.height - margin
  const bodyTop = headerY - 24
  const bottomY = margin + 18
  const pages: PdfPageSpec[] = []
  let runs: PdfRun[] = []
  let y = bodyTop

  const startPage = (pageNum: number) => {
    runs = [
      { text: `${project.title.toUpperCase()} — SCENE BOARD OUTLINE`, x: margin, y: headerY, size: printTokens.bodyPt },
      { text: `Page ${pageNum}`, x: size.width - margin - 46, y: headerY, size: printTokens.smallPt },
    ]
    y = bodyTop
  }

  startPage(1)

  for (const entry of entries) {
    const fontSize = entry.size ?? printTokens.smallPt
    const lineHeight = fontSize + 3
    if (y - lineHeight < bottomY) {
      pages.push({ width: size.width, height: size.height, runs })
      startPage(pages.length + 1)
    }
    if (entry.text) {
      runs.push({
        text: entry.text,
        x: margin + (entry.indent ?? 0),
        y,
        size: fontSize,
      })
    }
    y -= lineHeight + (entry.gapAfter ?? 0)
  }

  pages.push({ width: size.width, height: size.height, runs })
  return {
    title: `${project.title} — Scene Board Outline`,
    fontName: printTokens.fontScript,
    fontBytes,
    pages,
  }
}

/** Render the Scene Board Outline PDF bytes (black ink on white paper). */
export async function sceneBoardOutlinePdf(
  project: Project,
  fountain: string,
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  return renderPdf(sceneBoardOutlineSpec(project, fountain, fontBytes), 'pdf-lib')
}

/** Render a clean black-on-white 2x3 bordered Index Cards PDF (6 cards per page). */
export async function sceneBoardCardsPdf(
  project: Project,
  fountain: string,
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const { PDFDocument, rgb } = await import('pdf-lib')
  const pdfDoc = await PDFDocument.create()
  const loaded = (await import('@pdf-lib/fontkit')) as unknown as {
    default: Parameters<typeof pdfDoc.registerFontkit>[0]
  }
  pdfDoc.registerFontkit(loaded.default)
  const font = await pdfDoc.embedFont(Uint8Array.from(fontBytes), { subset: true })

  const ink = hexToRgb(printTokens.ink, rgb)
  const muted = hexToRgb(printTokens.muted, rgb)
  const rule = hexToRgb(printTokens.rule, rgb)

  const board = extractBoardModel(project, fountain)
  const tagById = new Map((project.storyTags ?? []).map((tag) => [tag.id, tag]))
  const columns = orderedColumnsForPrint(board.columns, board.parkingColumn)
  const cards: Array<{ card: BoardCard; sectionTitle: string }> = []
  for (const col of columns) {
    for (const card of col.cards) {
      cards.push({ card, sectionTitle: col.title })
    }
  }

  const size = pageSize[project.settings.paper]
  const cols = 2
  const rows = 3
  const perPage = cols * rows
  const gapX = 16
  const gapY = 16
  const headerBand = 28
  const usableW = size.width - margin * 2
  const usableH = size.height - margin * 2 - headerBand
  const cardW = (usableW - gapX * (cols - 1)) / cols
  const cardH = (usableH - gapY * (rows - 1)) / rows

  pdfDoc.setTitle(`${project.title} — Index Cards`)
  pdfDoc.setProducer('Add Value Production Suite')
  pdfDoc.setCreator('Add Value Production Suite')
  pdfDoc.setCreationDate(fixedDate)
  pdfDoc.setModificationDate(fixedDate)

  const totalPages = Math.max(1, Math.ceil(cards.length / perPage))

  for (let p = 0; p < totalPages; p += 1) {
    const page = pdfDoc.addPage([size.width, size.height])
    const pageTop = size.height - margin
    page.drawText(`${project.title.toUpperCase()} — INDEX CARDS`, {
      x: margin,
      y: pageTop - 10,
      size: printTokens.bodyPt - 1,
      font,
      color: ink,
    })
    page.drawText(`Page ${p + 1} of ${totalPages}`, {
      x: size.width - margin - 72,
      y: pageTop - 10,
      size: printTokens.smallPt,
      font,
      color: muted,
    })

    if (cards.length === 0) {
      page.drawText('No scenes in script yet.', {
        x: margin,
        y: pageTop - 44,
        size: printTokens.smallPt,
        font,
        color: muted,
      })
      continue
    }

    const slice = cards.slice(p * perPage, (p + 1) * perPage)
    slice.forEach((entry, idx) => {
      const col = idx % cols
      const row = Math.floor(idx / cols)
      const x = margin + col * (cardW + gapX)
      const yTop = pageTop - headerBand - row * (cardH + gapY)
      const yBottom = yTop - cardH

      // Outer index-card border (black rule on white paper).
      page.drawRectangle({
        x,
        y: yBottom,
        width: cardW,
        height: cardH,
        borderColor: rule,
        borderWidth: 1,
      })

      // Top header divider line inside the card.
      const headerH = 22
      page.drawLine({
        start: { x, y: yTop - headerH },
        end: { x: x + cardW, y: yTop - headerH },
        color: rule,
        thickness: 0.75,
      })

      const pad = 8
      const { card, sectionTitle } = entry
      const leftMeta = `SC ${card.outline.number}  ·  ${sectionTitle.slice(0, 20)}`
      const rightMeta = `p.${card.outline.pageStart} (${formatEighths(card.outline.eighths)})`

      page.drawText(leftMeta, {
        x: x + pad,
        y: yTop - 15,
        size: printTokens.smallPt - 1,
        font,
        color: ink,
      })
      page.drawText(rightMeta, {
        x: x + cardW - pad - rightMeta.length * 4.9,
        y: yTop - 15,
        size: printTokens.smallPt - 1,
        font,
        color: muted,
      })

      // Scene heading (wrapped up to 2 lines).
      let cursorY = yTop - headerH - 14
      const headingLines = wrapText(card.outline.heading, 34).slice(0, 2)
      for (const hLine of headingLines) {
        page.drawText(hLine, {
          x: x + pad,
          y: cursorY,
          size: printTokens.smallPt,
          font,
          color: ink,
        })
        cursorY -= 12
      }

      // Tags & cast summary line.
      const tags = tagNamesForCard(card, tagById)
      if (tags.length > 0) {
        cursorY -= 2
        const tagText = `Tags: ${tags.join(', ')}`.slice(0, 42)
        page.drawText(tagText, {
          x: x + pad,
          y: cursorY,
          size: printTokens.smallPt - 1,
          font,
          color: muted,
        })
        cursorY -= 11
      }

      // Synopsis body wrapped inside remaining card height.
      const synopsis = card.outline.synopsis.trim() || '(No beat summary)'
      cursorY -= 4
      const synLines = wrapText(synopsis, 40)
      const maxLines = Math.max(1, Math.floor((cursorY - (yBottom + 20)) / 11))
      for (const sLine of synLines.slice(0, maxLines)) {
        page.drawText(sLine, {
          x: x + pad,
          y: cursorY,
          size: printTokens.smallPt - 1,
          font,
          color: card.outline.synopsis.trim() ? ink : muted,
        })
        cursorY -= 11
      }

      // Bottom cast footer inside card.
      if (card.characters.length > 0) {
        const castLine = `Cast: ${card.characters.join(', ')}`.slice(0, 42)
        page.drawText(castLine, {
          x: x + pad,
          y: yBottom + 8,
          size: printTokens.smallPt - 1.5,
          font,
          color: muted,
        })
      }
    })
  }

  return pdfDoc.save()
}

/** Generate and save a printable black-on-white Scene Board PDF (outline or index cards). */
export async function exportSceneBoardPdf(
  project: Project,
  fountain: string,
  mode: SceneBoardPdfMode,
): Promise<'saved' | 'aborted'> {
  const fontBytes = await loadScriptFont()
  const bytes =
    mode === 'cards'
      ? await sceneBoardCardsPdf(project, fountain, fontBytes)
      : await sceneBoardOutlinePdf(project, fountain, fontBytes)
  const suffix = mode === 'cards' ? 'scene-board-cards' : 'scene-board-outline'
  try {
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    await fileSave(new Blob([body], { type: 'application/pdf' }), {
      description: copy.fullName,
      extensions: ['.pdf'],
      mimeTypes: ['application/pdf'],
      id: 'avps-scene-board-pdf',
      fileName: reportFileName(project.title, suffix, 'pdf'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function hexToRgb<T>(hex: string, factory: (r: number, g: number, b: number) => T): T {
  const n = parseInt(hex.slice(1), 16)
  return factory(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
