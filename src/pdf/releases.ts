import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import type { Project } from '../model/types'
import { copy } from '../ui/copy'
import { renderPdf, type PdfPageSpec, type PdfRun, type PdfSpec } from './engine'
import { printTokens } from './print-tokens'

export const RELEASE_LEGAL_NOTICE =
  'Standard indie template for convenience — have production counsel review before use.'

const point = 72
const margin = 0.75 * point

const pageSize = {
  letter: { width: 8.5 * point, height: 11 * point },
  a4: { width: 8.27 * point, height: 11.7 * point },
}

interface ReleaseLine {
  text: string
  bold?: boolean
  gapAfter?: number
}

export interface TalentReleaseInput {
  talentName: string
  role: string
  shootDates: string
  compensation: string
  phone?: string
  email?: string
  notes?: string
}

export interface LocationReleaseInput {
  locationName: string
  address: string
  ownerName: string
  shootDates: string
  conditions: string
  phone?: string
  email?: string
}

export interface DealMemoInput {
  crewName: string
  department: string
  role: string
  dayRate: string
  shootDates: string
  kitFee: string
  notes: string
  phone?: string
  email?: string
}

function productionHeader(project: Project): { title: string; company: string } {
  return {
    title: project.title.trim() || 'Untitled Production',
    company: project.company?.trim() || 'Production Company',
  }
}

/** Build printable lines for a Talent / Appearance Release PDF. */
export function buildTalentReleaseLines(
  project: Project,
  input: TalentReleaseInput,
): string[] {
  return buildTalentReleaseEntries(project, input).map((entry) => entry.text)
}

function buildTalentReleaseEntries(
  project: Project,
  input: TalentReleaseInput,
): ReleaseLine[] {
  const { title, company } = productionHeader(project)
  const talent = input.talentName.trim() || '________________________________________'
  const role = input.role.trim() || '________________________________________'
  const dates = input.shootDates.trim() || '________________________________________'
  const compensation = input.compensation.trim() || 'Credit, copy of finished work, and/or agreed consideration'
  const contactLine = [input.phone?.trim(), input.email?.trim()].filter(Boolean).join('  |  ')

  const entries: ReleaseLine[] = [
    { text: 'TALENT / APPEARANCE RELEASE', bold: true, gapAfter: 6 },
    { text: `Production Title: ${title}`, bold: true },
    { text: `Production Company / Producer: ${company}`, gapAfter: 6 },
    { text: `Talent Name: ${talent}` },
    { text: `Role / Capacity: ${role}` },
    { text: `Shoot Date(s): ${dates}` },
    ...(contactLine ? [{ text: `Contact: ${contactLine}` }] : []),
    { text: `Compensation / Consideration: ${compensation}`, gapAfter: 8 },
    { text: '1. GRANT OF RIGHTS', bold: true, gapAfter: 2 },
    {
      text: `For good and valuable consideration, receipt of which is acknowledged, I ("Talent") grant to ${company} ("Producer"), its successors, assigns, and licensees, the irrevocable, perpetual, worldwide right to photograph, film, record, edit, exhibit, distribute, and advertise my name, voice, likeness, performance, and biographical material in connection with the motion picture currently titled "${title}" in all media now known or hereafter devised.`,
      gapAfter: 6,
    },
    { text: '2. OWNERSHIP & NO OBLIGATION TO USE', bold: true, gapAfter: 2 },
    {
      text: 'Producer owns all rights, title, and copyright in the recordings and finished production. Producer has no obligation to include my performance in the final work. I waive any right to inspect or approve the finished production or related publicity materials.',
      gapAfter: 6,
    },
    { text: '3. REPRESENTATIONS & RELEASE', bold: true, gapAfter: 2 },
    {
      text: 'I confirm I am at least 18 years of age (or that a parent/legal guardian signs below) and have full authority to enter into this release. I release Producer from any claims arising from the authorized use of my likeness or performance.',
      gapAfter: 6,
    },
  ]

  if (input.notes?.trim()) {
    entries.push({ text: 'SPECIAL TERMS / NOTES', bold: true, gapAfter: 2 })
    entries.push({ text: input.notes.trim(), gapAfter: 8 })
  }

  entries.push(
    { text: 'AGREED AND ACCEPTED:', bold: true, gapAfter: 6 },
    { text: 'Talent Signature: __________________________________   Date: ________________', gapAfter: 6 },
    { text: `Printed Name: ${talent}`, gapAfter: 6 },
    { text: 'Parent/Guardian (if minor): ________________________   Date: ________________', gapAfter: 6 },
    { text: 'Producer Representative: ___________________________   Date: ________________' },
  )

  return entries
}

/** Render a printable black-on-white Letter/A4 Talent / Appearance Release PDF. */
export async function talentReleasePdf(
  project: Project,
  input: TalentReleaseInput,
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const { title } = productionHeader(project)
  return renderReleaseDocument(
    project,
    `${title} — Talent Release`,
    buildTalentReleaseEntries(project, input),
    fontBytes,
  )
}

/** Build printable lines for a Location Release PDF. */
export function buildLocationReleaseLines(
  project: Project,
  input: LocationReleaseInput,
): string[] {
  return buildLocationReleaseEntries(project, input).map((entry) => entry.text)
}

function buildLocationReleaseEntries(
  project: Project,
  input: LocationReleaseInput,
): ReleaseLine[] {
  const { title, company } = productionHeader(project)
  const locationName = input.locationName.trim() || '________________________________________'
  const address = input.address.trim() || '________________________________________'
  const ownerName = input.ownerName.trim() || '________________________________________'
  const dates = input.shootDates.trim() || '________________________________________'
  const contactLine = [input.phone?.trim(), input.email?.trim()].filter(Boolean).join('  |  ')

  const entries: ReleaseLine[] = [
    { text: 'LOCATION RELEASE AGREEMENT', bold: true, gapAfter: 6 },
    { text: `Production Title: ${title}`, bold: true },
    { text: `Production Company / Producer: ${company}`, gapAfter: 6 },
    { text: `Property / Location Name: ${locationName}` },
    { text: `Property Address: ${address}` },
    { text: `Owner / Authorized Representative: ${ownerName}` },
    ...(contactLine ? [{ text: `Owner Contact: ${contactLine}` }] : []),
    { text: `Scheduled Shoot Date(s): ${dates}`, gapAfter: 8 },
    { text: '1. PERMISSION TO ENTER & FILM', bold: true, gapAfter: 2 },
    {
      text: `Owner grants ${company} ("Producer"), its cast, crew, vehicles, and equipment permission to enter and remain upon the Property listed above on the Scheduled Shoot Date(s) to film, photograph, and record sound for the production currently titled "${title}".`,
      gapAfter: 6,
    },
    { text: '2. RIGHTS IN RECORDINGS', bold: true, gapAfter: 2 },
    {
      text: 'Producer owns all rights in all photographs, video, and audio captured at the Property, with the perpetual, worldwide right to exhibit and distribute the production in all media. Producer may depict the Property as a fictional setting unless restricted below.',
      gapAfter: 6,
    },
    { text: '3. CARE OF PROPERTY', bold: true, gapAfter: 2 },
    {
      text: 'Producer agrees to leave the Property in substantially the same condition as found, reasonable wear and tear excepted, and to remove all equipment and trash upon wrap.',
      gapAfter: 6,
    },
  ]

  if (input.conditions.trim()) {
    entries.push({ text: 'SPECIAL CONDITIONS / FEES / RESTRICTIONS', bold: true, gapAfter: 2 })
    entries.push({ text: input.conditions.trim(), gapAfter: 8 })
  }

  entries.push(
    { text: 'AGREED AND ACCEPTED:', bold: true, gapAfter: 6 },
    { text: 'Owner / Representative Signature: ___________________   Date: _______________', gapAfter: 6 },
    { text: `Printed Name: ${ownerName}`, gapAfter: 6 },
    { text: 'Producer Representative: ____________________________   Date: _______________' },
  )

  return entries
}

/** Render a printable black-on-white Letter/A4 Location Release PDF. */
export async function locationReleasePdf(
  project: Project,
  input: LocationReleaseInput,
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const { title } = productionHeader(project)
  return renderReleaseDocument(
    project,
    `${title} — Location Release`,
    buildLocationReleaseEntries(project, input),
    fontBytes,
  )
}

/** Build printable lines for a Crew Deal Memo PDF. */
export function buildDealMemoLines(
  project: Project,
  input: DealMemoInput,
): string[] {
  return buildDealMemoEntries(project, input).map((entry) => entry.text)
}

function buildDealMemoEntries(
  project: Project,
  input: DealMemoInput,
): ReleaseLine[] {
  const { title, company } = productionHeader(project)
  const crewName = input.crewName.trim() || '________________________________________'
  const department = input.department.trim() || '________________________________________'
  const role = input.role.trim() || '________________________________________'
  const dayRate = input.dayRate.trim() || '________________________________________'
  const shootDates = input.shootDates.trim() || '________________________________________'
  const kitFee = input.kitFee.trim() || 'None'
  const contactLine = [input.phone?.trim(), input.email?.trim()].filter(Boolean).join('  |  ')

  const entries: ReleaseLine[] = [
    { text: 'CREW DEAL MEMO', bold: true, gapAfter: 6 },
    { text: `Production Title: ${title}`, bold: true },
    { text: `Production Company / Producer: ${company}`, gapAfter: 6 },
    { text: `Crew Member Name: ${crewName}` },
    { text: `Department: ${department}   |   Role / Position: ${role}` },
    ...(contactLine ? [{ text: `Contact: ${contactLine}` }] : []),
    { text: `Shoot / Work Date(s): ${shootDates}` },
    { text: `Agreed Rate: ${dayRate}   |   Kit / Box Rental: ${kitFee}`, gapAfter: 8 },
    { text: '1. SERVICES & SCHEDULE', bold: true, gapAfter: 2 },
    {
      text: `Crew Member agrees to render services in the Role listed above for "${title}" on the scheduled work dates as directed by Producer. Call times, locations, and meal breaks will be issued on the daily call sheet.`,
      gapAfter: 6,
    },
    { text: '2. WORK MADE FOR HIRE & CREDIT', bold: true, gapAfter: 2 },
    {
      text: `All results and proceeds of Crew Member's services are a work made for hire owned exclusively by ${company}. Screen credit will be accorded in the Position listed above subject to completion of assigned services.`,
      gapAfter: 6,
    },
    { text: '3. CONFIDENTIALITY & SAFETY', bold: true, gapAfter: 2 },
    {
      text: 'Crew Member agrees not to post behind-the-scenes photos, script excerpts, or confidential production details publicly without Producer approval, and to follow all on-set safety protocols.',
      gapAfter: 6,
    },
  ]

  if (input.notes.trim()) {
    entries.push({ text: 'ADDITIONAL TERMS / KIT DETAILS / NOTES', bold: true, gapAfter: 2 })
    entries.push({ text: input.notes.trim(), gapAfter: 8 })
  }

  entries.push(
    { text: 'AGREED AND ACCEPTED:', bold: true, gapAfter: 6 },
    { text: 'Crew Member Signature: ______________________________   Date: _______________', gapAfter: 6 },
    { text: `Printed Name: ${crewName}`, gapAfter: 6 },
    { text: 'Producer Representative: ____________________________   Date: _______________' },
  )

  return entries
}

/** Render a printable black-on-white Letter/A4 Crew Deal Memo PDF. */
export async function dealMemoPdf(
  project: Project,
  input: DealMemoInput,
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const { title } = productionHeader(project)
  return renderReleaseDocument(
    project,
    `${title} — Crew Deal Memo`,
    buildDealMemoEntries(project, input),
    fontBytes,
  )
}

/** Save a generated release PDF to disk. */
export async function saveReleasePdf(
  bytes: Uint8Array,
  title: string,
  kind: 'talent-release' | 'location-release' | 'deal-memo',
): Promise<'saved' | 'aborted'> {
  try {
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    await fileSave(new Blob([body], { type: 'application/pdf' }), {
      description: copy.fullName,
      extensions: ['.pdf'],
      mimeTypes: ['application/pdf'],
      id: `avps-${kind}-pdf`,
      fileName: reportFileName(title || 'project', kind, 'pdf'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

async function renderReleaseDocument(
  project: Project,
  title: string,
  entries: readonly ReleaseLine[],
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const paper = project.settings.paper ?? 'letter'
  const size = pageSize[paper]
  const width = size.width - margin * 2
  const headerBaseline = size.height - margin - printTokens.smallPt
  const footerNoticeY = margin + printTokens.smallPt + 4
  const bottom = footerNoticeY + printTokens.smallPt + 12
  const contentStart = headerBaseline - 20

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
    const lineStep = printTokens.smallPt + 3.5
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
        text: RELEASE_LEGAL_NOTICE,
        x: margin,
        y: footerNoticeY,
        size: printTokens.smallPt - 1,
      },
      {
        text: `${title}  |  Page ${index + 1} of ${total}`,
        x: margin,
        y: margin,
        size: printTokens.smallPt - 1,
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
