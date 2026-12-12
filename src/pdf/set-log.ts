import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import type { GearItem, Project } from '../model/types'
import { calculateDprProgress, formatEighths, summarizeGear } from '../shoot/dpr'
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

export interface GearPackPdfOptions {
  department?: string
  ownership?: string
  dayId?: string
}

/** Build structured printable lines for the Daily Production Report PDF. */
export function buildDprPdfLines(
  project: Project,
  dayId: string,
  scheduleId?: string,
): string[] {
  return buildDprEntries(project, dayId, scheduleId).map((entry) => entry.text)
}

function buildDprEntries(
  project: Project,
  dayId: string,
  scheduleId?: string,
): ReportLine[] {
  const progress = calculateDprProgress(project, dayId, scheduleId)
  if (!progress) {
    return [{ text: 'No shoot day data found for this Daily Production Report.' }]
  }

  const report = progress.report
  const dateText = report?.date?.trim() || progress.day.date || 'Unscheduled date'
  const company = project.company?.trim()

  const entries: ReportLine[] = [
    {
      text: `${project.title.trim() || 'Project'}${company ? `  |  ${company}` : ''}`,
      bold: true,
      gapAfter: 2,
    },
    {
      text: `Shoot Day: ${progress.day.label} (Day ${progress.day.number})   |   Date: ${dateText}`,
      bold: true,
      gapAfter: 8,
    },
    { text: 'SCHEDULED VS. SHOT SUMMARY', bold: true, gapAfter: 2 },
    {
      text: `  Scenes Shot: ${progress.scenesShot} / ${progress.scenesTotal}   |   Pages Shot: ${formatEighths(progress.eighthsShot)} / ${formatEighths(progress.eighthsTotal)} (${progress.eighthsShot} / ${progress.eighthsTotal} eighths)   |   Shots Completed: ${progress.shotsCompleted} / ${progress.shotsTotal}`,
      gapAfter: 8,
    },
    { text: 'DAILY TIMESTAMPS', bold: true, gapAfter: 2 },
    {
      text: `  Crew Call: ${report?.crewCall || '—'}   |   First Shot: ${report?.firstShot || '—'}   |   Camera Wrap: ${report?.cameraWrap || '—'}`,
    },
    {
      text: `  Meal 1 In: ${report?.mealIn || '—'}   |   Meal 1 Out: ${report?.mealOut || '—'}`,
      gapAfter: report?.secondMealIn || report?.secondMealOut ? 0 : 8,
    },
  ]

  if (report?.secondMealIn || report?.secondMealOut) {
    entries.push({
      text: `  Meal 2 In: ${report.secondMealIn || '—'}   |   Meal 2 Out: ${report.secondMealOut || '—'}`,
      gapAfter: 8,
    })
  }

  const completedScenes = progress.scenes.filter((row) => row.completed)
  const remainingScenes = progress.scenes.filter((row) => !row.completed)

  entries.push({ text: `COMPLETED SCENES (${completedScenes.length})`, bold: true, gapAfter: 2 })
  if (completedScenes.length === 0) {
    entries.push({ text: '  None marked completed.', gapAfter: 6 })
  } else {
    for (const row of completedScenes) {
      entries.push({
        text: `  [SHOT] Sc. ${row.scene.number} — ${row.scene.heading} (${formatEighths(row.scene.eighths)})`,
      })
    }
    entries.push({ text: '', gapAfter: 6 })
  }

  entries.push({ text: `REMAINING SCENES (${remainingScenes.length})`, bold: true, gapAfter: 2 })
  if (remainingScenes.length === 0) {
    entries.push({ text: '  All scheduled scenes completed.', gapAfter: 6 })
  } else {
    for (const row of remainingScenes) {
      entries.push({
        text: `  [OPEN] Sc. ${row.scene.number} — ${row.scene.heading} (${formatEighths(row.scene.eighths)})`,
      })
    }
    entries.push({ text: '', gapAfter: 6 })
  }

  entries.push({
    text: `PLANNED SHOTS (${progress.shotsCompleted} / ${progress.shotsTotal} COMPLETED)`,
    bold: true,
    gapAfter: 2,
  })
  if (progress.plannedShots.length === 0) {
    entries.push({ text: '  No planned shots linked to this day’s scenes.', gapAfter: 6 })
  } else {
    for (const planned of progress.plannedShots) {
      const done = progress.completedShotIds.has(planned.shot.id)
      const details = [planned.shot.size, planned.shot.lens, planned.shot.movement]
        .filter((part) => part.trim().length > 0)
        .join(' / ')
      entries.push({
        text: `  [${done ? 'DONE' : 'OPEN'}] Sc. ${planned.sceneNumber} Shot ${planned.shot.number}: ${planned.shot.description || '(Untitled shot)'}${details ? ` — ${details}` : ''}`,
      })
    }
    entries.push({ text: '', gapAfter: 6 })
  }

  entries.push({ text: 'DELAYS', bold: true, gapAfter: 2 })
  entries.push({
    text: report?.delays.trim() ? `  ${report.delays.trim()}` : '  None reported.',
    gapAfter: 6,
  })

  entries.push({ text: 'WRAP NOTES', bold: true, gapAfter: 2 })
  entries.push({
    text: report?.notes.trim() ? `  ${report.notes.trim()}` : '  None.',
  })

  return entries
}

/** Print-ready black-on-white Letter/A4 Daily Production Report (DPR) PDF. */
export async function dprPdf(
  project: Project,
  dayId: string,
  fontBytes: Uint8Array,
  scheduleId?: string,
): Promise<Uint8Array> {
  const progress = calculateDprProgress(project, dayId, scheduleId)
  const dayTag = progress ? progress.day.label : 'Shoot Day'
  const title = `${project.title.trim() || 'Project'} — Daily Production Report (${dayTag})`
  const entries = buildDprEntries(project, dayId, scheduleId)
  return renderLinesDocument(project, title, entries, fontBytes)
}

/** Save the Daily Production Report PDF to disk. */
export async function saveDprPdf(
  bytes: Uint8Array,
  title: string,
  dayLabel: string,
): Promise<'saved' | 'aborted'> {
  return savePdfBytes(bytes, 'avps-dpr-pdf', reportFileName(title || 'project', `DPR ${dayLabel}`, 'pdf'))
}

/** Build structured printable lines for the Gear Pack Sheet PDF. */
export function buildGearPackPdfLines(
  project: Project,
  options: GearPackPdfOptions = {},
): string[] {
  return buildGearPackEntries(project, options).map((entry) => entry.text)
}

function filterGear(items: readonly GearItem[], options: GearPackPdfOptions): GearItem[] {
  return items.filter((item) => {
    if (options.department && options.department !== 'all' && item.department !== options.department) {
      return false
    }
    if (options.ownership && options.ownership !== 'all' && item.ownership !== options.ownership) {
      return false
    }
    if (options.dayId && options.dayId !== 'all' && item.dayIds.length > 0 && !item.dayIds.includes(options.dayId)) {
      return false
    }
    return true
  })
}

function buildGearPackEntries(
  project: Project,
  options: GearPackPdfOptions,
): ReportLine[] {
  const filtered = filterGear(project.gearItems ?? [], options)
  const stats = summarizeGear(filtered)
  const entries: ReportLine[] = [
    {
      text: `SUMMARY: ${stats.totalItems} items (${stats.totalUnits} total units)   |   Packed: ${stats.packedItems}/${stats.totalItems}   |   Returned: ${stats.returnedItems}/${stats.totalItems}`,
      bold: true,
      gapAfter: 8,
    },
  ]

  if (filtered.length === 0) {
    entries.push({ text: 'No equipment items match the selected filter.' })
    return entries
  }

  const byDept = new Map<string, GearItem[]>()
  for (const item of filtered) {
    const dept = item.department.trim() || 'General'
    const bucket = byDept.get(dept)
    if (bucket) bucket.push(item)
    else byDept.set(dept, [item])
  }

  const colHeader = formatColumns(
    ['PACK', 'RET', 'QTY', 'EQUIPMENT', 'OWNERSHIP', 'VENDOR'],
    [5, 5, 4, 24, 10, 18],
  )

  for (const [dept, list] of [...byDept.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    entries.push({ text: `${dept.toUpperCase()} (${list.length})`, bold: true, gapAfter: 2 })
    entries.push({ text: colHeader, bold: true, gapAfter: 2 })
    for (const item of list) {
      const row = formatColumns(
        [
          item.packed ? '[X]' : '[ ]',
          item.returned ? '[X]' : '[ ]',
          String(item.quantity),
          truncate(item.name, 23),
          item.ownership,
          truncate(item.vendor?.trim() || '—', 18),
        ],
        [5, 5, 4, 24, 10, 18],
      )
      entries.push({ text: row })
      if (item.notes.trim()) {
        entries.push({ text: `    Notes: ${item.notes.trim()}`, gapAfter: 2 })
      }
    }
    entries.push({ text: '', gapAfter: 6 })
  }

  return entries
}

/** Print-ready black-on-white Letter/A4 Gear Pack Sheet PDF. */
export async function gearPackPdf(
  project: Project,
  fontBytes: Uint8Array,
  options: GearPackPdfOptions = {},
): Promise<Uint8Array> {
  const title = `${project.title.trim() || 'Project'} — Gear Pack Sheet`
  const entries = buildGearPackEntries(project, options)
  return renderLinesDocument(project, title, entries, fontBytes)
}

/** Save the Gear Pack Sheet PDF to disk. */
export async function saveGearPackPdf(
  bytes: Uint8Array,
  title: string,
): Promise<'saved' | 'aborted'> {
  return savePdfBytes(bytes, 'avps-gear-pack-pdf', reportFileName(title || 'project', 'gear-pack-sheet', 'pdf'))
}

async function renderLinesDocument(
  project: Project,
  title: string,
  entries: readonly ReportLine[],
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const paper = project.settings.paper ?? 'letter'
  const size = pageSize[paper]
  const width = size.width - margin * 2
  const headerBaseline = size.height - margin - printTokens.smallPt
  const bottom = margin + printTokens.smallPt + 12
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

async function savePdfBytes(
  bytes: Uint8Array,
  id: string,
  fileName: string,
): Promise<'saved' | 'aborted'> {
  try {
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    await fileSave(new Blob([body], { type: 'application/pdf' }), {
      description: copy.fullName,
      extensions: ['.pdf'],
      mimeTypes: ['application/pdf'],
      id,
      fileName,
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
