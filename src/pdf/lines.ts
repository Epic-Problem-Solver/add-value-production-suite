import type { PdfPageSpec, PdfRun, PdfSpec } from './engine'
import { printTokens } from './print-tokens'

const point = 72
const margin = 0.75 * point
const charWidth = (0.1 * point * printTokens.smallPt) / printTokens.bodyPt

const pageSize = {
  letter: { width: 8.5 * point, height: 11 * point },
  a4: { width: 8.27 * point, height: 11.7 * point },
}

export interface LinesInput {
  title: string
  author?: string
  paper: 'letter' | 'a4'
  fontBytes: Uint8Array
  lines: readonly string[]
}

/** Left-aligned report lines. A blank string keeps its gap. Page numbers start on page 2. */
export function linesSpec(input: LinesInput): PdfSpec {
  const size = pageSize[input.paper]
  const columns = Math.max(1, Math.floor((size.width - margin * 2) / charWidth))
  const wrapped: string[] = []
  for (const line of input.lines) {
    for (const piece of wrap(line, columns)) wrapped.push(piece)
  }
  if (wrapped.length === 0) wrapped.push(' ')
  const spec: PdfSpec = {
    title: input.title,
    fontName: printTokens.fontScript,
    fontBytes: input.fontBytes,
    pages: paginate(wrapped, size.width, size.height),
  }
  const author = input.author?.trim()
  if (author) spec.author = author
  return spec
}

function paginate(lines: readonly string[], width: number, height: number): PdfPageSpec[] {
  const pages: PdfPageSpec[] = []
  let runs: PdfRun[] = []
  let index = 0
  const flush = () => {
    pages.push({ width, height, runs })
    runs = []
    index = 0
  }
  for (const text of lines) {
    if (index > 0 && baseline(height, index) < margin) flush()
    const y = baseline(height, index)
    if (text) runs.push({ text, x: margin, y, size: printTokens.smallPt })
    index += 1
  }
  flush()
  if (pages.length > 1) {
    pages.forEach((page, pageIndex) => {
      if (pageIndex === 0) return
      const text = String(pageIndex + 1)
      page.runs.unshift({
        text,
        x: width - margin - text.length * charWidth,
        y: height - margin,
        size: printTokens.smallPt,
      })
    })
  }
  return pages
}

function baseline(height: number, index: number): number {
  return height - margin - (index + 1) * printTokens.linePt
}

function wrap(text: string, width: number): string[] {
  if (text.length === 0 || text.length <= width) return [text]
  const pieces: string[] = []
  let rest = text
  while (rest.length > width) {
    let cut = rest.lastIndexOf(' ', width)
    if (cut <= 0) cut = width
    pieces.push(rest.slice(0, cut).trimEnd())
    rest = rest.slice(cut).trimStart()
  }
  if (rest.length > 0) pieces.push(rest)
  return pieces
}
