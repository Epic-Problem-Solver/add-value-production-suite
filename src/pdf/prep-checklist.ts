import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import type { Contact, Element, PrepStatus, Project } from '../model'
import {
  castElementsForContinuity,
  effectivePrepStatus,
  elementSceneNumbers,
  findContinuityEntry,
  storyDaysForContinuity,
} from '../model/continuity'
import { copy } from '../ui/copy'
import { renderPdf, type PdfPageSpec, type PdfRun, type PdfSpec } from './engine'
import { printTokens } from './print-tokens'

const point = 72
const margin = 0.75 * point

const pageSize = {
  letter: { width: 8.5 * point, height: 11 * point },
  a4: { width: 8.27 * point, height: 11.7 * point },
}

export interface PullListOptions {
  categoryId?: string
  status?: PrepStatus | 'all'
  contacts?: readonly Contact[]
}

export const prepStatusLabels: Record<PrepStatus, string> = {
  needed: 'Needed',
  sourced: 'Sourced',
  rented: 'Rented',
  ready: 'Ready on Set',
}

interface ReportLine {
  text: string
  bold?: boolean
  gapAfter?: number
}

function resolveVendor(element: Element, contactsById: Map<string, Contact>): string {
  const manual = element.vendor?.trim()
  if (manual) return manual
  if (element.vendorContactId) {
    const contact = contactsById.get(element.vendorContactId)
    if (contact) return contact.name
  }
  return '-'
}

/** Build structured printable lines for the Department Pull List PDF. */
export function buildPullListLines(project: Project, options: PullListOptions = {}): string[] {
  return buildPullListEntries(project, options).map((entry) => entry.text)
}

function buildPullListEntries(project: Project, options: PullListOptions = {}): ReportLine[] {
  const categoryFilter = options.categoryId?.trim() || undefined
  const statusFilter = options.status && options.status !== 'all' ? options.status : undefined
  const contactsById = new Map((options.contacts ?? []).map((contact) => [contact.id, contact]))

  const filtered = project.elements.filter((element) => {
    if (categoryFilter && !element.categoryIds.includes(categoryFilter)) return false
    if (statusFilter && effectivePrepStatus(element) !== statusFilter) return false
    return true
  })

  const readyCount = filtered.filter((element) => effectivePrepStatus(element) === 'ready').length
  const entries: ReportLine[] = [
    {
      text: `Summary: ${readyCount} of ${filtered.length} ready on set`,
      bold: true,
      gapAfter: 6,
    },
  ]

  if (filtered.length === 0) {
    entries.push({ text: 'No breakdown elements match the current filters.' })
    return entries
  }

  const groups: Array<{ heading: string; items: Element[] }> = []
  for (const category of project.categories) {
    if (categoryFilter && category.id !== categoryFilter) continue
    const items = filtered.filter((element) => element.categoryIds.includes(category.id))
    if (items.length === 0) continue
    groups.push({ heading: `${category.letter}  ${category.name.toUpperCase()} (${items.length})`, items })
  }

  if (!categoryFilter) {
    const uncategorized = filtered.filter((element) => element.categoryIds.length === 0)
    if (uncategorized.length > 0) {
      groups.push({ heading: `UNCATEGORIZED (${uncategorized.length})`, items: uncategorized })
    }
  }

  const colHeader = formatColumns(['CHK', 'STATUS', 'ELEMENT', 'VENDOR / SOURCE', 'SCENES'], [4, 13, 22, 18, 16])

  for (const group of groups) {
    entries.push({ text: group.heading, bold: true, gapAfter: 2 })
    entries.push({ text: colHeader, bold: true, gapAfter: 2 })
    for (const element of group.items) {
      const status = effectivePrepStatus(element)
      const box = status === 'ready' ? '[x]' : '[ ]'
      const scenes = elementSceneNumbers(project, element.id)
      const sceneLabel = scenes.length > 0 ? scenes.join(', ') : '-'
      const vendor = resolveVendor(element, contactsById)
      const line = formatColumns(
        [box, prepStatusLabels[status], element.name, vendor, sceneLabel],
        [4, 13, 22, 18, 16],
      )
      entries.push({ text: line })
      const notes = element.notes.trim()
      if (notes) {
        entries.push({ text: `    Notes: ${notes}`, gapAfter: 2 })
      }
    }
    entries.push({ text: '', gapAfter: 4 })
  }

  return entries
}

/** Build structured printable lines for the Cast x Story Day Wardrobe & HMU Continuity Sheet PDF. */
export function buildContinuitySheetLines(project: Project): string[] {
  return buildContinuityEntries(project).map((entry) => entry.text)
}

function buildContinuityEntries(project: Project): ReportLine[] {
  const cast = castElementsForContinuity(project)
  const days = storyDaysForContinuity(project)
  const entries: ReportLine[] = []

  if (cast.length === 0) {
    entries.push({ text: 'No cast elements found. Add Cast elements or renumber cast first.' })
    return entries
  }
  if (days.length === 0) {
    entries.push({ text: 'No story days recorded yet. Assign story days on scenes or add custom story days.' })
    return entries
  }

  entries.push({ text: 'STORY DAYS OVERVIEW', bold: true, gapAfter: 2 })
  for (const day of days) {
    const sceneText =
      day.scenes.length > 0
        ? `Scenes: ${day.scenes.map((scene) => scene.number).join(', ')}`
        : 'Custom story day (no assigned scenes)'
    entries.push({ text: `  ${day.label} — ${sceneText}` })
  }
  entries.push({ text: '', gapAfter: 6 })

  for (const actor of cast) {
    const castLabel = actor.castId !== undefined ? `#${actor.castId} ${actor.name}` : actor.name
    entries.push({ text: castLabel.toUpperCase(), bold: true, gapAfter: 2 })
    let hasAnyRow = false
    for (const day of days) {
      const entry = findContinuityEntry(project, actor.id, day.storyDay)
      const present = day.presentCastIds.has(actor.id)
      if (!entry && !present) continue
      hasAnyRow = true
      const look = entry?.lookLabel.trim() || '(No look set)'
      entries.push({ text: `  ${day.headerText} — ${look}`, bold: Boolean(entry?.lookLabel.trim()) })
      if (entry?.wardrobe.trim()) {
        entries.push({ text: `    Wardrobe: ${entry.wardrobe.trim()}` })
      }
      if (entry?.hairMakeup.trim()) {
        entries.push({ text: `    Hair & Makeup: ${entry.hairMakeup.trim()}` })
      }
      if (entry?.notes.trim()) {
        entries.push({ text: `    Notes: ${entry.notes.trim()}` })
      }
      if (entry && entry.photos.length > 0) {
        entries.push({
          text: `    Reference photos: ${entry.photos.length}`,
        })
      }
      entries.push({ text: '', gapAfter: 2 })
    }
    if (!hasAnyRow) {
      entries.push({ text: '  No story-day looks recorded.', gapAfter: 2 })
    }
    entries.push({ text: '', gapAfter: 4 })
  }

  return entries
}

/** Print-accurate Department Pull List PDF (black on white, Letter/A4, pdfmake). */
export async function departmentPullListPdf(
  project: Project,
  fontBytes: Uint8Array,
  options: PullListOptions = {},
): Promise<Uint8Array> {
  const title = `${project.title.trim() || 'Project'} — Department Pull List`
  const entries = buildPullListEntries(project, options)
  return renderStructuredReportPdf(project, title, entries, fontBytes)
}

/** Print-accurate Cast x Story Day Wardrobe & HMU Continuity Sheet PDF (black on white, Letter/A4, pdfmake). */
export async function continuitySheetPdf(
  project: Project,
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const title = `${project.title.trim() || 'Project'} — Wardrobe & HMU Continuity`
  const entries = buildContinuityEntries(project)
  return renderStructuredReportPdf(project, title, entries, fontBytes)
}

function renderStructuredReportPdf(
  project: Project,
  title: string,
  entries: readonly ReportLine[],
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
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

export async function savePullListPdf(bytes: Uint8Array, title?: string): Promise<'saved' | 'aborted'> {
  return saveNamedPdf(bytes, title ?? 'project', 'department pull list', 'avps-pull-list-pdf')
}

export async function saveContinuitySheetPdf(bytes: Uint8Array, title?: string): Promise<'saved' | 'aborted'> {
  return saveNamedPdf(bytes, title ?? 'project', 'continuity sheet', 'avps-continuity-sheet-pdf')
}

async function saveNamedPdf(
  bytes: Uint8Array,
  title: string,
  label: string,
  pickerId: string,
): Promise<'saved' | 'aborted'> {
  try {
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    await fileSave(new Blob([body], { type: 'application/pdf' }), {
      description: copy.fullName,
      extensions: ['.pdf'],
      mimeTypes: ['application/pdf'],
      id: pickerId,
      fileName: reportFileName(title, label, 'pdf'),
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
