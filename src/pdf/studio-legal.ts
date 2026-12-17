import { fileSave } from 'browser-fs-access'
import { stripWindowsName } from '../files/name'
import {
  DEFAULT_STUDIO_LEGAL_NOTICE,
  LEGAL_KIND_LABELS,
  type StudioLegalDoc,
  type StudioProfile,
} from '../studio'
import { copy } from '../ui/copy'
import { renderPdf, type PdfPageSpec, type PdfRun, type PdfSpec } from './engine'
import { printTokens } from './print-tokens'

const point = 72
const margin = 0.72 * point
const letter = { width: 8.5 * point, height: 11 * point }

interface DocLine {
  text: string
  bold?: boolean
  gapAfter?: number
}

export function buildStudioLegalLines(profile: StudioProfile, doc: StudioLegalDoc): DocLine[] {
  const studioName = profile.name.trim() || 'Production Company'
  const party = doc.partyName.trim() || '________________________________________'
  const project = doc.projectTitle.trim() || '________________________________________'
  const dates = doc.datesSummary.trim() || '________________________________________'
  const comp = doc.compensation.trim() || 'As mutually agreed in writing'
  const contactLine = [doc.partyPhone.trim(), doc.partyEmail.trim()].filter(Boolean).join('  |  ')
  const studioContact = [profile.phone.trim(), profile.email.trim(), profile.website.trim()]
    .filter(Boolean)
    .join('  |  ')

  const lines: DocLine[] = [
    { text: studioName.toUpperCase(), bold: true, gapAfter: 1 },
    ...(profile.address.trim()
      ? [{ text: profile.address.trim().replace(/\s*\n\s*/g, '  |  '), gapAfter: 1 }]
      : []),
    ...(studioContact ? [{ text: studioContact, gapAfter: 8 }] : [{ text: '', gapAfter: 6 }]),
    { text: (doc.title.trim() || LEGAL_KIND_LABELS[doc.kind]).toUpperCase(), bold: true, gapAfter: 6 },
    { text: `Effective Date: ${doc.effectiveDate || '____________________'}` },
    { text: `Production / Project: ${project}` },
    { text: `Counterparty: ${party}${doc.partyRole.trim() ? ` (${doc.partyRole.trim()})` : ''}` },
    ...(contactLine ? [{ text: `Counterparty Contact: ${contactLine}` }] : []),
    { text: `Schedule / Dates: ${dates}` },
    { text: `Compensation / Terms: ${comp}`, gapAfter: 10 },
  ]

  for (const clause of doc.clauses) {
    if (clause.heading.trim()) {
      lines.push({ text: clause.heading.trim(), bold: true, gapAfter: 2 })
    }
    if (clause.body.trim()) {
      lines.push({ text: clause.body.trim(), gapAfter: 7 })
    }
  }

  if (doc.specialTerms.trim()) {
    lines.push({ text: 'SPECIAL TERMS & RIDERS', bold: true, gapAfter: 2 })
    lines.push({ text: doc.specialTerms.trim(), gapAfter: 8 })
  }

  if (doc.governingLaw.trim()) {
    lines.push({
      text: `Governing Law: This agreement is governed by the laws of ${doc.governingLaw.trim()}.`,
      gapAfter: 10,
    })
  }

  lines.push(
    { text: 'AGREED AND ACCEPTED:', bold: true, gapAfter: 8 },
    {
      text: `${party} Signature: _______________________________   Date: ______________`,
      gapAfter: 8,
    },
    {
      text: `${studioName} Representative: ___________________________   Date: ______________`,
      gapAfter: 6,
    },
    {
      text: `Printed Name / Title: ____________________________________________________`,
    },
  )

  return lines
}

export async function studioLegalPdf(
  profile: StudioProfile,
  doc: StudioLegalDoc,
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const title = doc.title.trim() || LEGAL_KIND_LABELS[doc.kind]
  const entries = buildStudioLegalLines(profile, doc)
  const width = letter.width - margin * 2
  const headerBaseline = letter.height - margin - printTokens.smallPt
  const noticeY = margin + printTokens.smallPt + 4
  const bottom = noticeY + printTokens.smallPt + 12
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
    const step = printTokens.smallPt + 3.5
    const needed = wrapped.length * step + (entry.gapAfter ?? 0)
    if (baseline - needed < bottom && runs.length > 0) startPage()
    for (const line of wrapped) {
      runs.push({
        text: line,
        x: margin,
        y: baseline,
        size: printTokens.smallPt,
        ...(entry.bold ? { bold: true } : {}),
      })
      baseline -= step
    }
    baseline -= entry.gapAfter ?? 0
  }
  if (runs.length > 0 || pages.length === 0) pages.push(runs)

  const legalNotice = profile.legalNotice.trim() || DEFAULT_STUDIO_LEGAL_NOTICE
  const totalPages = pages.length
  const pageSpecs: PdfPageSpec[] = pages.map((pageRuns, index) => ({
    width: letter.width,
    height: letter.height,
    runs: [
      { text: title, x: margin, y: headerBaseline, size: printTokens.smallPt, bold: true },
      ...pageRuns,
      { text: legalNotice, x: margin, y: noticeY, size: printTokens.smallPt - 1 },
      {
        text: `${title}  |  Page ${index + 1} of ${totalPages}`,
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
    ...(profile.name.trim() ? { author: profile.name.trim() } : {}),
  }
  return renderPdf(spec, 'pdfmake')
}

export async function saveStudioLegalPdf(
  profile: StudioProfile,
  doc: StudioLegalDoc,
  fontBytes: Uint8Array,
): Promise<'saved' | 'aborted'> {
  const bytes = await studioLegalPdf(profile, doc, fontBytes)
  const base = stripWindowsName(doc.title.trim() || LEGAL_KIND_LABELS[doc.kind]).replace(/[. ]+$/g, '') || 'agreement'
  const fileName = `${base}.pdf`
  try {
    await fileSave(new Blob([bytes as BlobPart], { type: 'application/pdf' }), {
      description: copy.fullName,
      extensions: ['.pdf'],
      mimeTypes: ['application/pdf'],
      id: 'avps-studio-legal-pdf',
      fileName,
    })
    return 'saved'
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError') {
      return 'aborted'
    }
    throw error
  }
}

function wrapText(text: string, size: number, width: number): string[] {
  const columns = Math.max(16, Math.floor(width / (size * 0.6)))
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
