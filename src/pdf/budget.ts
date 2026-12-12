import { fileSave } from 'browser-fs-access'
import { budgetUnitLabels, calculateBudget, formatMoney } from '../budget/calc'
import { reportFileName } from '../files/name'
import type { Project } from '../model/types'
import { copy } from '../ui/copy'
import { renderPdf, type PdfPageSpec, type PdfRun, type PdfSpec } from './engine'
import { printTokens } from './print-tokens'

const point = 72
const margin = 0.75 * point

const pageSize = {
  letter: { width: 8.5 * point, height: 11 * point },
  a4: { width: 8.27 * point, height: 11.7 * point },
}

interface ReportLine {
  text: string
  bold?: boolean
  gapAfter?: number
}

/** Build structured printable text lines for the Production Budget PDF. */
export function buildBudgetPdfLines(project: Project, scheduleId?: string): string[] {
  return buildBudgetEntries(project, scheduleId).map((entry) => entry.text)
}

function buildBudgetEntries(project: Project, scheduleId?: string): ReportLine[] {
  const summary = calculateBudget(project, scheduleId)
  const money = (value: number) => formatMoney(value, summary.currency)
  const entries: ReportLine[] = [
    {
      text: `SUMMARY (${summary.currency})`,
      bold: true,
      gapAfter: 2,
    },
    {
      text: `  Estimated Total: ${money(summary.estimatedTotal)}   |   Actual Spent: ${money(summary.actualTotal)}   |   Remaining: ${money(summary.varianceTotal)}`,
      bold: true,
      gapAfter: 4,
    },
    {
      text: 'SCHEDULE COST IMPACT',
      bold: true,
      gapAfter: 2,
    },
    {
      text: `  Shoot Days (${summary.impact.shootDaysCount}): ${money(summary.impact.shootDaysCost)}   |   Cast Work (${summary.impact.castWorkDays}d): ${money(summary.impact.castWorkCost)}`,
    },
    {
      text: `  Cast Hold Days (${summary.impact.castHoldDays}d): ${money(summary.impact.castHoldCost)}   |   Location Days (${summary.impact.locationDays}d): ${money(summary.impact.locationDaysCost)}`,
      gapAfter: 8,
    },
  ]

  if (summary.lines.length === 0) {
    entries.push({ text: 'No budget line items recorded yet.' })
    return entries
  }

  const colHeader = formatColumns(
    ['DESCRIPTION', 'QTY', 'UNIT', 'RATE', 'ESTIMATED', 'ACTUAL'],
    [25, 5, 5, 11, 12, 12],
  )

  for (const group of summary.categories) {
    entries.push({
      text: `${group.label.toUpperCase()} — Subtotal: ${money(group.estimated)} (Actual: ${money(group.actual)})`,
      bold: true,
      gapAfter: 2,
    })
    entries.push({ text: colHeader, bold: true, gapAfter: 2 })

    for (const item of group.lines) {
      const line = formatColumns(
        [
          truncate(item.line.description, 24),
          String(item.resolvedQuantity),
          budgetUnitLabels[item.line.unit],
          money(item.line.rate),
          money(item.estimated),
          money(item.actual),
        ],
        [25, 5, 5, 11, 12, 12],
      )
      entries.push({ text: line })
      if (item.isLinked) {
        entries.push({ text: `    Link: ${item.linkSummary}` })
      }
      const notes = item.line.notes.trim()
      if (notes) {
        entries.push({ text: `    Notes: ${notes}`, gapAfter: 2 })
      }
    }
    entries.push({ text: '', gapAfter: 6 })
  }

  entries.push({
    text: `GRAND TOTAL: Estimated ${money(summary.estimatedTotal)} | Actual ${money(summary.actualTotal)} | Variance ${money(summary.varianceTotal)}`,
    bold: true,
  })

  return entries
}

/** Print-accurate Production Budget PDF (black on white, Letter/A4, pdfmake). */
export async function budgetPdf(
  project: Project,
  fontBytes: Uint8Array,
  scheduleId?: string,
): Promise<Uint8Array> {
  const title = `${project.title.trim() || 'Project'} — Production Budget`
  const entries = buildBudgetEntries(project, scheduleId)
  const paper = project.settings.paper ?? 'letter'
  const size = pageSize[paper]
  const width = size.width - margin * 2
  const headerBaseline = size.height - margin - printTokens.smallPt
  const bottom = margin + printTokens.smallPt + 10
  const contentStart = headerBaseline - 18

  const pages: PdfRun[][] = []
  let runs: PdfRun[] = []
  let baseline = contentStart

  const startPage = () => {
    if (runs.length > 0) pages.push(runs)
    runs = []
    baseline = contentStart
  }

  for (const entry of entries) {
    if (entry.text === '') {
      baseline -= entry.gapAfter ?? 4
      continue
    }
    const wrapped = wrapText(entry.text, printTokens.smallPt, width)
    const lineStep = printTokens.smallPt + 3
    const needed = wrapped.length * lineStep + (entry.gapAfter ?? 0)
    if (baseline - needed < bottom && runs.length > 0) startPage()
    for (const piece of wrapped) {
      runs.push({
        text: piece,
        x: margin,
        y: baseline,
        size: printTokens.smallPt,
        ...(entry.bold ? { bold: true } : {}),
      })
      baseline -= lineStep
    }
    baseline -= entry.gapAfter ?? 0
  }
  if (runs.length > 0 || pages.length === 0) pages.push(runs)

  const total = pages.length
  const pageSpecs: PdfPageSpec[] = pages.map((pageRuns, index) => ({
    width: size.width,
    height: size.height,
    runs: [
      { text: title, x: margin, y: headerBaseline, size: printTokens.smallPt, bold: true },
      ...pageRuns,
      {
        text: `${title}  |  Page ${index + 1} of ${total}`,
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

export async function saveBudgetPdf(bytes: Uint8Array, title?: string): Promise<'saved' | 'aborted'> {
  try {
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    await fileSave(new Blob([body], { type: 'application/pdf' }), {
      description: copy.fullName,
      extensions: ['.pdf'],
      mimeTypes: ['application/pdf'],
      id: 'avps-budget-pdf',
      fileName: reportFileName(title ?? 'project', 'budget', 'pdf'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function formatColumns(cells: readonly string[], widths: readonly number[]): string {
  return cells
    .map((cell, index) => {
      const width = widths[index] ?? cell.length
      if (index === cells.length - 1) return cell
      return cell.length >= width ? `${cell} ` : cell.padEnd(width)
    })
    .join(' ')
    .trimEnd()
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, Math.max(1, max - 1))}…`
}

function wrapText(text: string, size: number, width: number): string[] {
  const columns = Math.max(12, Math.floor(width / (size * 0.6)))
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
