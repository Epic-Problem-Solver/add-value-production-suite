import { zip, type Zippable } from 'fflate'
import { callSheetView, type CallSheetView } from '../callsheet/document'
import { callSheetFileName, personInitials } from '../files/name'
import type { CallSheet, Contact, Project } from '../model/types'
import type { PdfPageSpec, PdfRun, PdfSpec } from './engine'
import { renderPdf } from './engine'
import { printTokens } from './print-tokens'

const point = 72
const margin = 0.75 * point
const headingPt = 11
const callPt = 20

const pageSize = {
  letter: { width: 8.5 * point, height: 11 * point },
  a4: { width: 8.27 * point, height: 11.7 * point },
}

interface Line {
  text: string
  size: number
  bold: boolean
}

/** Call sheet PDF. Crew call and a personal call are 20 pt. Headings are 11 pt. Body is at least 9 pt. */
export async function callSheetPdf(
  project: Project,
  sheet: CallSheet,
  people: readonly Contact[],
  fontBytes: Uint8Array,
  personId?: string,
): Promise<Uint8Array> {
  const view = callSheetView(project, sheet, people, personId)
  if (!view) throw new Error('Nothing to print.')
  return renderPdf(viewSpec(view, project.settings.paper, fontBytes), 'pdfmake')
}

export async function callSheetZip(
  project: Project,
  sheet: CallSheet,
  people: readonly Contact[],
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const shared = callSheetView(project, sheet, people)
  const personById = new Map(people.map((person) => [person.id, person]))
  const files: Zippable = {}
  const used = new Set<string>()
  for (const call of sheet.calls) {
    const person = personById.get(call.contactId)
    const name = uniqueName(
      callSheetFileName(shared?.date, shared?.dayNumber ?? 1, personInitials(person?.name ?? '')),
      used,
    )
    files[name] = await callSheetPdf(project, sheet, people, fontBytes, call.contactId)
  }
  return zipAsync(files)
}

function zipAsync(files: Zippable): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    zip(files, (error, data) => {
      if (error) reject(error)
      else resolve(data)
    })
  })
}

function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name)
    return name
  }
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  let count = 2
  let next = `${stem}_${count}${ext}`
  while (used.has(next)) {
    count += 1
    next = `${stem}_${count}${ext}`
  }
  used.add(next)
  return next
}

function viewSpec(view: CallSheetView, paper: 'letter' | 'a4', fontBytes: Uint8Array): PdfSpec {
  const spec: PdfSpec = {
    title: view.title || view.dayLabel,
    fontName: printTokens.fontScript,
    fontBytes,
    pages: paginate(view, paper),
  }
  if (view.author) spec.author = view.author
  return spec
}

function paginate(view: CallSheetView, paper: 'letter' | 'a4'): PdfPageSpec[] {
  const size = pageSize[paper]
  const width = size.width - margin * 2
  const headerBaseline = size.height - margin - printTokens.smallPt
  const bottom = margin + printTokens.smallPt + 4
  const contentStart = headerBaseline - 4
  const pages: PdfRun[][] = []
  let runs: PdfRun[] = []
  let baseline = contentStart

  function breakPage() {
    if (runs.length === 0) return
    pages.push(runs)
    runs = []
    baseline = contentStart
  }

  function place(line: Line) {
    const step = line.size + 3
    if (runs.length > 0 && baseline - step < bottom) breakPage()
    baseline -= step
    runs.push({ text: line.text, x: margin, y: baseline, size: line.size, bold: line.bold })
  }

  function placeTable(header: string[], rows: string[][]) {
    const head = wrap(rowLine(header), printTokens.smallPt, width).map((text) => line(text, 'body'))
    let headerOnPage = false
    for (const row of rows) {
      const body = wrap(rowLine(row), printTokens.smallPt, width).map((text) => line(text, 'body'))
      const step = body.reduce((sum, item) => sum + item.size + 3, 0)
      if (!headerOnPage) {
        for (const item of head) place(item)
        headerOnPage = true
      } else if (runs.length > 0 && baseline - step < bottom) {
        breakPage()
        for (const item of head) place(item)
      }
      for (const item of body) place(item)
    }
  }

  for (const block of view.blocks) {
    if (block.kind === 'table') {
      if (block.rows.length > 0) {
        placeTable(
          block.header,
          block.rows.map((row) => row.map((cell) => cell.text)),
        )
      }
      continue
    }
    for (const text of wrap(block.text, sizeOf(block.role), width)) place(line(text, block.role))
  }
  if (runs.length > 0 || pages.length === 0) pages.push(runs)
  const total = pages.length
  const header = `${view.title}  ${view.dayLabel}`.trim()
  return pages.map((pageRuns, index) => ({
    width: size.width,
    height: size.height,
    runs: [
      { text: header, x: margin, y: headerBaseline, size: printTokens.smallPt },
      ...pageRuns,
      {
        text: `${header}  Page ${index + 1} of ${total}`,
        x: margin,
        y: margin,
        size: printTokens.smallPt,
      },
    ],
  }))
}

function sizeOf(role: 'heading' | 'call' | 'body'): number {
  if (role === 'call') return callPt
  if (role === 'heading') return headingPt
  return printTokens.smallPt
}

function line(text: string, role: 'heading' | 'call' | 'body'): Line {
  return { text, size: sizeOf(role), bold: role !== 'body' }
}

function rowLine(cells: readonly string[]): string {
  const widths = [18, 18, 12, 16, 22]
  return cells
    .map((cell, index) => {
      const width = widths[index] ?? cell.length
      return cell.length >= width ? cell : cell.padEnd(width)
    })
    .join(' ')
    .trimEnd()
}

function wrap(text: string, size: number, width: number): string[] {
  const columns = Math.max(8, Math.floor(width / (size * 0.6)))
  if (text.length <= columns) return [text]
  const pieces: string[] = []
  let rest = text
  while (rest.length > columns) {
    let cut = rest.lastIndexOf(' ', columns)
    if (cut <= 0) cut = columns
    pieces.push(rest.slice(0, cut).trimEnd())
    rest = rest.slice(cut).trimStart()
  }
  if (rest.length > 0) pieces.push(rest)
  return pieces.length > 0 ? pieces : [text]
}
