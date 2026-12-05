import { layoutLines, type LayoutKind, type LayoutLine } from '../paginate/liner'
import { profileForPaper, type PrintProfile } from '../paginate/profiles'
import type { PdfBackend, PdfPageSpec, PdfRun, PdfSpec } from './engine'
import { renderPdf } from './engine'
import { printTokens } from './print-tokens'
import fontUrl from './script-latin-400.ttf?url'

const point = 72
const charWidth = 0.1 * point
const topMargin = 1 * point
const rightMargin = 1 * point
const pageNumberTop = 0.5 * point
const sceneNumberX = 0.5 * point

const pageSize = {
  letter: { width: 8.5 * point, height: 11 * point },
  a4: { width: 8.27 * point, height: 11.7 * point },
}

const feed: Record<LayoutKind, number> = {
  scene_heading: 1.5 * point,
  action: 1.5 * point,
  character: 3.5 * point,
  parenthetical: 3 * point,
  dialogue: 2.5 * point,
  transition: 0,
  blank: 1.5 * point,
}

export interface ScriptPdfInput {
  fountain: string
  paper: 'letter' | 'a4'
  title: string
  author?: string
  sceneNumbers?: readonly string[]
  fontBytes: Uint8Array
}

/** One PDF page per pagination page. Line count and page breaks come from the same map as eighths. */
export function scriptSpec(input: ScriptPdfInput): PdfSpec {
  const profile = profileForPaper(input.paper)
  const lines = layoutLines(input.fountain, profile)
  const size = pageSize[profile.id]
  const pages: PdfPageSpec[] = []
  for (let start = 0; start < lines.length; start += profile.linesPerPage) {
    const slice = lines.slice(start, start + profile.linesPerPage)
    const pageNumber = pages.length + 1
    const runs: PdfRun[] = []
    if (pageNumber > 1) runs.push(pageNumberRun(pageNumber, size.width, size.height))
    slice.forEach((line, index) => {
      const y = baseline(index, size.height)
      if (line.text) runs.push({ text: line.text, x: xFor(line, size.width), y, size: printTokens.bodyPt })
      const number = input.sceneNumbers?.[line.sceneIndex]
      if (number && isHeadingStart(lines, start + index)) {
        runs.push({ text: number, x: sceneNumberX, y, size: printTokens.bodyPt })
      }
    })
    pages.push({ width: size.width, height: size.height, runs })
  }
  const spec: PdfSpec = {
    title: input.title,
    fontName: printTokens.fontScript,
    fontBytes: input.fontBytes,
    pages,
  }
  const author = input.author?.trim()
  if (author) spec.author = author
  return spec
}

export async function scriptPdf(input: ScriptPdfInput, backend: PdfBackend = 'pdf-lib'): Promise<Uint8Array> {
  return renderPdf(scriptSpec(input), backend)
}

export async function loadScriptFont(): Promise<Uint8Array> {
  const response = await fetch(fontUrl)
  if (!response.ok) throw new Error('Script font is missing.')
  return new Uint8Array(await response.arrayBuffer())
}

export function paperProfile(paper: 'letter' | 'a4'): PrintProfile {
  return profileForPaper(paper)
}

function baseline(lineIndex: number, pageHeight: number): number {
  return pageHeight - topMargin - (lineIndex + 1) * printTokens.linePt
}

function xFor(line: LayoutLine, pageWidth: number): number {
  if (line.kind === 'transition') return pageWidth - rightMargin - line.text.length * charWidth
  return feed[line.kind]
}

function isHeadingStart(lines: LayoutLine[], index: number): boolean {
  const line = lines[index]
  if (!line || line.kind !== 'scene_heading') return false
  const previous = lines[index - 1]
  return !previous || previous.sceneIndex !== line.sceneIndex
}

function pageNumberRun(pageNumber: number, pageWidth: number, pageHeight: number): PdfRun {
  const text = String(pageNumber)
  return {
    text,
    x: pageWidth - rightMargin - text.length * charWidth,
    y: pageHeight - pageNumberTop - printTokens.linePt,
    size: printTokens.bodyPt,
  }
}
