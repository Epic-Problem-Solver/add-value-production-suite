import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import type { Contact, Project } from '../model'
import { copy } from '../ui/copy'
import { renderPdf, type PdfPageSpec, type PdfRun, type PdfSpec } from './engine'
import { printTokens } from './print-tokens'

const point = 72
const margin = 0.75 * point

const pageSize = {
  letter: { width: 8.5 * point, height: 11 * point },
  a4: { width: 8.27 * point, height: 11.7 * point },
}

export interface CrewListRow {
  department: string
  role: string
  name: string
  phone: string
  email: string
}

export interface CrewListOptions {
  watermark?: string
}

/** Build flat crew rows sorted by department, then role, then name. */
export function buildCrewListRows(project: Project | undefined, contacts: readonly Contact[]): CrewListRow[] {
  const byId = new Map(contacts.map((contact) => [contact.id, contact]))
  const deptById = new Map((project?.departments ?? []).map((department) => [department.id, department.name]))
  const rows: CrewListRow[] = []
  const assignedIds = new Set<string>()

  if (project) {
    for (const ref of project.contacts) {
      const contact = byId.get(ref.contactId)
      if (!contact) continue
      assignedIds.add(contact.id)
      rows.push({
        department: deptById.get(ref.departmentId) ?? 'General',
        role: ref.role,
        name: contact.name,
        phone: contact.phone ?? '',
        email: contact.email ?? '',
      })
    }
  }

  for (const contact of contacts) {
    if (assignedIds.has(contact.id)) continue
    rows.push({
      department: project ? 'Unassigned' : 'Contacts',
      role: '-',
      name: contact.name,
      phone: contact.phone ?? '',
      email: contact.email ?? '',
    })
  }

  return rows.sort(
    (a, b) =>
      a.department.localeCompare(b.department) ||
      a.role.localeCompare(b.role) ||
      a.name.localeCompare(b.name),
  )
}

/** Print-accurate Crew List PDF (black on white, Letter/A4, optional footer watermark text). */
export async function crewListPdf(
  project: Project | undefined,
  contacts: readonly Contact[],
  fontBytes: Uint8Array,
  options: CrewListOptions = {},
): Promise<Uint8Array> {
  const paper = project?.settings.paper ?? 'letter'
  const size = pageSize[paper]
  const width = size.width - margin * 2
  const headerBaseline = size.height - margin - printTokens.smallPt
  const bottom = margin + printTokens.smallPt + 8
  const contentStart = headerBaseline - 16
  const rows = buildCrewListRows(project, contacts)

  const headerLine = formatCrewColumns(['DEPT', 'ROLE', 'NAME', 'PHONE', 'EMAIL'])
  const pages: PdfRun[][] = []
  let runs: PdfRun[] = []
  let baseline = contentStart

  const startPage = () => {
    if (runs.length > 0) pages.push(runs)
    runs = []
    baseline = contentStart
    runs.push({ text: headerLine, x: margin, y: baseline, size: printTokens.smallPt, bold: true })
    baseline -= printTokens.smallPt + 6
  }

  startPage()

  if (rows.length === 0) {
    runs.push({ text: 'No contacts on this crew list.', x: margin, y: baseline, size: printTokens.smallPt })
  } else {
    for (const row of rows) {
      const line = formatCrewColumns([
        row.department || '-',
        row.role || '-',
        row.name,
        row.phone || '-',
        row.email || '-',
      ])
      const wrapped = wrapText(line, printTokens.smallPt, width)
      const needed = wrapped.length * (printTokens.smallPt + 3) + 4
      if (baseline - needed < bottom) startPage()
      for (const wrappedLine of wrapped) {
        runs.push({ text: wrappedLine, x: margin, y: baseline, size: printTokens.smallPt })
        baseline -= printTokens.smallPt + 3
      }
      baseline -= 3
    }
  }
  if (runs.length > 0) pages.push(runs)

  const titleBase = project?.title?.trim() || 'Contacts'
  const title = `${titleBase} — Crew List`
  const watermark = options.watermark?.trim() ?? ''
  const total = pages.length

  const pageSpecs: PdfPageSpec[] = pages.map((pageRuns, index) => {
    const footerParts = [`${title}  Page ${index + 1} of ${total}`]
    if (watermark) footerParts.push(watermark)
    return {
      width: size.width,
      height: size.height,
      runs: [
        { text: title, x: margin, y: headerBaseline, size: printTokens.smallPt, bold: true },
        ...pageRuns,
        {
          text: footerParts.join('  |  '),
          x: margin,
          y: margin,
          size: printTokens.smallPt,
        },
      ],
    }
  })

  const spec: PdfSpec = {
    title,
    fontName: printTokens.fontScript,
    fontBytes,
    pages: pageSpecs,
  }
  const author = project?.company?.trim()
  if (author) spec.author = author
  return renderPdf(spec, 'pdfmake')
}

export async function saveCrewListPdf(bytes: Uint8Array, title?: string): Promise<'saved' | 'aborted'> {
  try {
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    await fileSave(new Blob([body], { type: 'application/pdf' }), {
      description: copy.fullName,
      extensions: ['.pdf'],
      mimeTypes: ['application/pdf'],
      id: 'avps-crew-list-pdf',
      fileName: reportFileName(title ?? 'contacts', 'crew list', 'pdf'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function formatCrewColumns(cells: readonly string[]): string {
  const widths = [14, 14, 18, 16, 22]
  return cells
    .map((cell, index) => {
      const width = widths[index] ?? cell.length
      return cell.length >= width ? cell : cell.padEnd(width)
    })
    .join(' ')
    .trimEnd()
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

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
