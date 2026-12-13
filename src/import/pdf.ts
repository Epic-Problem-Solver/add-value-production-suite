// Adapted from nachobust/FilmOrganizer/src/pdf-import.ts at f3e4252ad03a78aeff54aa1dc09f9ffd2d882107. MIT. (c) 2026 nachobust.
// parsePDF and parasFromLayout. The no-text message is the spec sentence. Scene eighths stay 0 until pagination (step 2.6).
// A margin number and a number printed on the heading are kept as the scene number (the heading number wins).
// The issue list has no mismatch kind, so a disagreement is not a separate report row.

import { newId } from '../model/ids'
import type { Scene, Script } from '../model/types'
import { pdfWorkerUrl } from '../pdf/worker'
import { copy } from '../ui/copy'
import { parseFountain } from './fountain'

export interface PdfScript {
  ok: true
  script: Script
  scenes: Scene[]
  /** PDF page count. `importReport.pageCount` uses this until pagination. */
  pages: number
  original: { name: string; bytes: Uint8Array }
}

export interface PdfRejected {
  ok: false
  message: string
}

interface Line {
  text: string
  x: number
  /** Distance from the top of the first page, in points. */
  pos: number
  page: number
}

interface Para {
  type: string
  text: string
  number?: string
  page?: number
}

const TEXT_HEIGHT = 648

const NOISE = [
  /^\(?\s*(MORE|CONTINUED|CONT'D|CONT’D|CONTINÚA|CONTINUA)\s*\)?\.?:?$/i,
  /^(CONTINUED|CONTINÚA|CONTINUA)\s*:?\s*(\(\d+\))?$/i,
  /^\d+[A-Z]?\.?$/,
  /^\*+$/,
]

const HEADING_RE =
  /^(INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|I\s*\/\s*E\.?|INT\.?|EXT\.?|EST\.?|INTERIOR|EXTERIOR)[\s.]/i

/** Import a text-layer PDF. A file with no text creates nothing. */
export async function parsePdf(
  data: Uint8Array,
  name: string,
  ids: () => string = newId,
): Promise<PdfScript | PdfRejected> {
  const bytes = new Uint8Array(data)
  const hash = await sha256Hex(bytes)
  const read = await readLines(bytes.slice())
  if (!read) return rejected()
  const paras = parasFromLayout(read.lines)
  const fountain = parasToFountain(paras)
  const parsed = parseFountain(fountain, ids)
  const headingPages = paras.filter((para) => para.type === 'Scene Heading').map((para) => para.page ?? 0)
  const scenes = parsed.scenes.map((scene, index) => ({
    ...scene,
    pageStart: headingPages[index] ?? scene.pageStart,
  }))
  const fileName = name.trim() || 'script.pdf'
  return {
    ok: true,
    script: {
      ...parsed.script,
      source: 'pdf',
      pdfPages: hash,
      importReport: { ...parsed.script.importReport, pageCount: read.pages },
    },
    scenes,
    pages: read.pages,
    original: { name: fileName, bytes },
  }
}

function rejected(): PdfRejected {
  return { ok: false, message: copy.pdfNoText }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copyBytes = new Uint8Array(bytes)
  const digest = await crypto.subtle.digest('SHA-256', copyBytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function runsInNode(): boolean {
  return typeof process !== 'undefined' && process.release?.name === 'node'
}

async function loadPdfJs(): Promise<typeof import('pdfjs-dist')> {
  if (runsInNode()) {
    const legacy = 'pdfjs-dist/legacy/build/pdf.mjs'
    return (await import(/* @vite-ignore */ legacy)) as typeof import('pdfjs-dist')
  }
  return await import('pdfjs-dist')
}

async function readLines(data: Uint8Array): Promise<{ lines: Line[]; pages: number } | null> {
  const pdfjs = await loadPdfJs()
  if (!runsInNode()) pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl
  const task = pdfjs.getDocument({ data, disableWorkerRendering: true })
  let doc: Awaited<typeof task.promise>
  try {
    doc = await task.promise
  } catch (error) {
    await task.destroy().catch(() => undefined)
    if (!isUnreadablePdf(error)) throw error
    return null
  }
  const lines: Line[] = []
  let textItems = 0
  try {
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber)
      try {
        const { height } = page.getViewport({ scale: 1 })
        const top = height - 72
        const scale = TEXT_HEIGHT / (height - 144)
        const content = await page.getTextContent()
        const rows = new Map<number, { x: number; w: number; s: string }[]>()
        for (const item of content.items) {
          if (!isTextItem(item) || !item.str.trim()) continue
          textItems += 1
          const y = Math.round(item.transform[5] ?? 0)
          const key = findRowKey(rows, y)
          const piece = { x: item.transform[4] ?? 0, w: item.width, s: item.str }
          const row = rows.get(key)
          if (row) row.push(piece)
          else rows.set(key, [piece])
        }
        for (const [y, pieces] of [...rows.entries()].sort((a, b) => b[0] - a[0])) {
          pieces.sort((a, b) => a.x - b.x)
          const first = pieces[0]
          if (!first) continue
          let segment = { x: first.x, end: first.x, text: '' }
          const flush = () => {
            const text = segment.text.replace(/\s+/g, ' ').trim()
            if (!text) return
            lines.push({
              text,
              x: segment.x,
              pos: (pageNumber - 1) * TEXT_HEIGHT + (top - y) * scale,
              page: pageNumber,
            })
          }
          for (const piece of pieces) {
            const gap = piece.x - segment.end
            if (segment.text && gap > 40) {
              flush()
              segment = { x: piece.x, end: piece.x, text: '' }
            }
            const space =
              segment.text && gap > 1.5 && !segment.text.endsWith(' ') && !piece.s.startsWith(' ') ? ' ' : ''
            segment.text += space + piece.s
            segment.end = piece.x + piece.w
          }
          flush()
        }
      } finally {
        page.cleanup()
      }
    }
    if (textItems === 0) return null
    return { lines, pages: doc.numPages }
  } finally {
    await task.destroy().catch(() => undefined)
  }
}

function findRowKey(rows: Map<number, unknown>, y: number): number {
  if (rows.has(y)) return y
  if (rows.has(y - 1)) return y - 1
  if (rows.has(y + 1)) return y + 1
  if (rows.has(y - 2)) return y - 2
  if (rows.has(y + 2)) return y + 2
  return y
}

function isTextItem(item: unknown): item is { str: string; transform: number[]; width: number } {
  if (typeof item !== 'object' || item === null) return false
  if (!('str' in item) || !('transform' in item) || !('width' in item)) return false
  const candidate = item as { str: unknown; transform: unknown; width: unknown }
  return typeof candidate.str === 'string' && Array.isArray(candidate.transform) && typeof candidate.width === 'number'
}

function isUnreadablePdf(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('name' in error)) return false
  const name = String((error as { name: unknown }).name)
  return name === 'InvalidPDFException' || name === 'PasswordException' || name === 'MissingPDFException'
}

function leftMargin(lines: Line[]): number {
  if (lines.length === 0) return 0
  const counts = new Map<number, number>()
  for (const line of lines) {
    const bucket = Math.round(line.x / 3) * 3
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1)
  }
  const minCount = Math.max(3, lines.length * 0.03)
  const candidates = [...counts.entries()].filter(([, count]) => count >= minCount).map(([x]) => x)
  if (candidates.length > 0) return Math.min(...candidates)
  return Math.min(...counts.keys())
}

function isCaps(value: string): boolean {
  return value === value.toUpperCase() && /\p{Lu}/u.test(value)
}

function parasFromLayout(raw: Line[]): Para[] {
  const usable = raw.filter((line) => !NOISE.some((pattern) => pattern.test(line.text)))
  const base = leftMargin(usable)
  const marginNumber = new Map<number, string>()
  for (const line of raw) {
    const match = /^(\d+[A-Z]?)\.?$/.exec(line.text)
    const number = match?.[1]
    if (number && (line.x < base - 20 || line.x > base + 380)) marginNumber.set(Math.round(line.pos), number)
  }

  const paras: Para[] = []
  let previous: { type: string; pos: number; page: number } | null = null
  const lineGap = 14

  for (const line of usable) {
    const dx = line.x - base
    if (dx < -20) continue
    const inDialogue = previous !== null && ['Character', 'Parenthetical', 'Dialogue'].includes(previous.type)
    if (dx < 36) {
      const inline = /^(\d+[A-Z]?)\s+(?=\S)/.exec(line.text)?.[1]
      const number = inline ?? marginNumber.get(Math.round(line.pos))
      const stripped = line.text.replace(/^\d+[A-Z]?\s+/, '').replace(/\s+\d+[A-Z]?\s*\*?$/, '')
      if (HEADING_RE.test(stripped) && isCaps(stripped)) {
        paras.push({ type: 'Scene Heading', text: stripped, number, page: line.page })
        previous = { type: 'Scene Heading', pos: line.pos, page: line.page }
        continue
      }
    }

    let type: string
    if (dx >= 250) type = isCaps(line.text) ? 'Transition' : 'Action'
    else if (dx >= 135 && isCaps(line.text.replace(/\(.*?\)/g, ''))) type = 'Character'
    else if (line.text.startsWith('(') && inDialogue) type = 'Parenthetical'
    else type = inDialogue ? 'Dialogue' : 'Action'

    const last = paras[paras.length - 1]
    const continues =
      last !== undefined &&
      previous !== null &&
      last.type === type &&
      (type === 'Action' || type === 'Dialogue' || (type === 'Parenthetical' && !last.text.endsWith(')'))) &&
      previous.page === line.page &&
      line.pos - previous.pos <= lineGap * 1.4
    if (continues && last) last.text += ` ${line.text}`
    else paras.push({ type, text: line.text })
    previous = { type, pos: line.pos, page: line.page }
  }
  return paras
}

function parasToFountain(paras: Para[]): string {
  const lines: string[] = []
  let previous = ''
  for (const para of paras) {
    const formatted = formatPara(para)
    if (!formatted) continue
    if (lines.length > 0 && blankBefore(previous, para.type)) lines.push('')
    lines.push(formatted)
    previous = para.type
  }
  if (lines.length === 0) return ''
  return `${lines.join('\n')}\n`
}

function formatPara(para: Para): string {
  if (para.type === 'Scene Heading') {
    const heading = para.text.toUpperCase()
    return para.number ? `${heading} #${para.number}#` : heading
  }
  if (para.type === 'Character' || para.type === 'Transition') return para.text.toUpperCase()
  if (para.type === 'Parenthetical') {
    const text = para.text.trim()
    if (text.startsWith('(') && text.endsWith(')')) return text
    return `(${text.replace(/^\(|\)$/g, '')})`
  }
  return para.text
}

function blankBefore(previous: string, next: string): boolean {
  if (previous === 'Character' && (next === 'Parenthetical' || next === 'Dialogue')) return false
  if (previous === 'Parenthetical' && (next === 'Dialogue' || next === 'Parenthetical')) return false
  return true
}
