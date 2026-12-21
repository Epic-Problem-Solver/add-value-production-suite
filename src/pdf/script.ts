import { layoutLines, paginateLayoutLines, type LayoutKind, type LayoutLine } from '../paginate/liner'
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
const changeBarOffset = 0.2 * point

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
  changedLines?: ReadonlySet<number>
  revisedPagesOnly?: boolean
  revisionHeader?: string
  moresAndContinueds?: boolean
  sceneContinueds?: boolean
}

/** One PDF page per pagination page. Line count and page breaks come from the same map as eighths. */
export function scriptSpec(input: ScriptPdfInput): PdfSpec {
  const profile = profileForPaper(input.paper)
  const lines = layoutLines(input.fountain, profile)
  const pagedLines = paginateLayoutLines(lines, profile.linesPerPage, {
    moresAndContinueds: input.moresAndContinueds,
    sceneContinueds: input.sceneContinueds,
  })
  const size = pageSize[profile.id]
  const pages: PdfPageSpec[] = []
  const changedLines = input.changedLines
  const revisionHeader = input.revisionHeader?.trim()
  const seenHeadings = new Set<number>()
  pagedLines.forEach((slice, pageIdx) => {
    const pageNumber = pageIdx + 1
    const pageHasChange = changedLines
      ? slice.some((line) => !line.synthetic && changedLines.has(line.sourceLine))
      : false
    if (input.revisedPagesOnly && !pageHasChange) return
    const runs: PdfRun[] = []
    if (revisionHeader) {
      runs.push(revisionHeaderRun(revisionHeader, size.height))
    }
    if (pageNumber > 1) runs.push(pageNumberRun(pageNumber, size.width, size.height))
    slice.forEach((line, index) => {
      const y = baseline(index, size.height)
      if (line.text) {
        runs.push({ text: line.text, x: xFor(line, size.width), y, size: printTokens.bodyPt })
        if (!line.synthetic && changedLines?.has(line.sourceLine)) {
          runs.push({ text: '*', x: changeBarX(size.width), y, size: printTokens.bodyPt })
        }
      }
      const number = input.sceneNumbers?.[line.sceneIndex]
      if (number && !line.synthetic && line.kind === 'scene_heading' && !seenHeadings.has(line.sceneIndex)) {
        seenHeadings.add(line.sceneIndex)
        runs.push({ text: number, x: sceneNumberX, y, size: printTokens.bodyPt })
      }
    })
    pages.push({ width: size.width, height: size.height, runs })
  })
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

let cachedFont: Promise<Uint8Array> | null = null

export function loadScriptFont(): Promise<Uint8Array> {
  if (!cachedFont) {
    cachedFont = fetch(fontUrl)
      .then((response) => {
        if (!response.ok) throw new Error('Script font is missing.')
        return response.arrayBuffer()
      })
      .then((buffer) => new Uint8Array(buffer))
      .catch((error: unknown) => {
        cachedFont = null
        throw error
      })
  }
  return cachedFont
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

function pageNumberRun(pageNumber: number, pageWidth: number, pageHeight: number): PdfRun {
  const text = String(pageNumber)
  return {
    text,
    x: pageWidth - rightMargin - text.length * charWidth,
    y: pageHeight - pageNumberTop - printTokens.linePt,
    size: printTokens.bodyPt,
  }
}

function revisionHeaderRun(text: string, pageHeight: number): PdfRun {
  return {
    text,
    x: feed.scene_heading,
    y: pageHeight - pageNumberTop - printTokens.linePt,
    size: printTokens.smallPt,
  }
}

function changeBarX(pageWidth: number): number {
  return pageWidth - rightMargin + changeBarOffset
}
