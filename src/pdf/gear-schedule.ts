import { fileSave } from 'browser-fs-access'
import { stripWindowsName } from '../files/name'
import { GEAR_CATEGORY_LABELS, type StudioGearItem, type StudioGearKit, type StudioProfile } from '../studio'
import { copy } from '../ui/copy'
import { renderPdf, type PdfPageSpec, type PdfRun, type PdfSpec } from './engine'
import { printTokens } from './print-tokens'

const point = 72
const margin = 0.65 * point
const letter = { width: 8.5 * point, height: 11 * point }

interface ScheduleLine {
  text: string
  bold?: boolean
  gapAfter?: number
}

function formatUsd(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount)
}

export function totalInsuredValue(items: readonly StudioGearItem[]): number {
  return items
    .filter((item) => item.status !== 'retired')
    .reduce((sum, item) => sum + Math.max(0, item.replacementValue) * Math.max(1, item.quantity), 0)
}

export function buildGearScheduleLines(
  profile: StudioProfile,
  kits: readonly StudioGearKit[],
  items: readonly StudioGearItem[],
): ScheduleLine[] {
  const activeItems = items.filter((item) => item.status !== 'retired')
  const studioName = profile.name.trim() || 'Production Studio'
  const totalValue = totalInsuredValue(activeItems)
  const totalUnits = activeItems.reduce((sum, item) => sum + Math.max(1, item.quantity), 0)
  const today = new Date().toISOString().slice(0, 10)

  const lines: ScheduleLine[] = [
    { text: 'EQUIPMENT INSURANCE SCHEDULE', bold: true, gapAfter: 4 },
    { text: studioName, bold: true },
  ]
  const contactBits = [profile.phone.trim(), profile.email.trim(), profile.website.trim()].filter(Boolean)
  if (profile.address.trim()) {
    lines.push({ text: profile.address.trim().replace(/\s*\n\s*/g, '  |  ') })
  }
  if (contactBits.length > 0) {
    lines.push({ text: contactBits.join('  |  ') })
  }
  if (profile.taxId.trim()) {
    lines.push({ text: `Tax / Business ID: ${profile.taxId.trim()}` })
  }
  lines.push(
    { text: `Prepared: ${today}   |   Active Items: ${activeItems.length} (${totalUnits} units)`, gapAfter: 2 },
    { text: `TOTAL INSURED REPLACEMENT VALUE: ${formatUsd(totalValue)}`, bold: true, gapAfter: 10 },
  )

  const kitMap = new Map(kits.map((kit) => [kit.id, kit]))
  const grouped = new Map<string, StudioGearItem[]>()
  for (const item of activeItems) {
    const key = item.kitId && kitMap.has(item.kitId) ? item.kitId : '__loose__'
    const bucket = grouped.get(key) ?? []
    bucket.push(item)
    grouped.set(key, bucket)
  }

  const orderedKeys = [...kits.map((k) => k.id).filter((id) => grouped.has(id))]
  if (grouped.has('__loose__')) orderedKeys.push('__loose__')

  for (const key of orderedKeys) {
    const groupItems = grouped.get(key) ?? []
    const kit = key === '__loose__' ? undefined : kitMap.get(key)
    const groupValue = groupItems.reduce(
      (sum, item) => sum + Math.max(0, item.replacementValue) * Math.max(1, item.quantity),
      0,
    )
    const heading = kit
      ? `${kit.name.toUpperCase()}${kit.caseLabel ? ` (${kit.caseLabel})` : ''}  —  Subtotal: ${formatUsd(groupValue)}`
      : `INDIVIDUAL / LOOSE EQUIPMENT  —  Subtotal: ${formatUsd(groupValue)}`
    lines.push({ text: heading, bold: true, gapAfter: 4 })

    for (const item of groupItems) {
      const qty = Math.max(1, item.quantity)
      const lineTotal = Math.max(0, item.replacementValue) * qty
      const serial = item.serialNumber.trim() ? `S/N: ${item.serialNumber.trim()}` : 'S/N: —'
      const cat = GEAR_CATEGORY_LABELS[item.category]
      const qtyLabel = qty > 1 ? ` x${qty}` : ''
      lines.push({
        text: `• ${item.name}${qtyLabel}  [${cat}]  |  ${serial}  |  Value: ${formatUsd(lineTotal)}`,
        gapAfter: item.notes.trim() ? 1 : 3,
      })
      if (item.notes.trim()) {
        lines.push({ text: `    Notes: ${item.notes.trim()}`, gapAfter: 3 })
      }
    }
    lines.push({ text: '', gapAfter: 6 })
  }

  if (activeItems.length === 0) {
    lines.push({ text: 'No active gear items recorded.', gapAfter: 8 })
  }

  lines.push({
    text: `GRAND TOTAL REPLACEMENT VALUE: ${formatUsd(totalValue)}`,
    bold: true,
    gapAfter: 4,
  })

  return lines
}

export async function gearSchedulePdf(
  profile: StudioProfile,
  kits: readonly StudioGearKit[],
  items: readonly StudioGearItem[],
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const studioName = profile.name.trim() || 'Studio'
  const title = `${studioName} — Equipment Insurance Schedule`
  const entries = buildGearScheduleLines(profile, kits, items)
  const width = letter.width - margin * 2
  const headerBaseline = letter.height - margin - printTokens.smallPt
  const bottom = margin + printTokens.smallPt + 16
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

  const totalPages = pages.length
  const pageSpecs: PdfPageSpec[] = pages.map((pageRuns, index) => ({
    width: letter.width,
    height: letter.height,
    runs: [
      { text: title, x: margin, y: headerBaseline, size: printTokens.smallPt, bold: true },
      ...pageRuns,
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

export async function saveGearSchedulePdf(
  profile: StudioProfile,
  kits: readonly StudioGearKit[],
  items: readonly StudioGearItem[],
  fontBytes: Uint8Array,
): Promise<'saved' | 'aborted'> {
  const bytes = await gearSchedulePdf(profile, kits, items, fontBytes)
  const cleanName = stripWindowsName(profile.name.trim() || 'studio').replace(/[. ]+$/g, '') || 'studio'
  const fileName = `${cleanName} equipment schedule.pdf`
  try {
    await fileSave(new Blob([bytes as BlobPart], { type: 'application/pdf' }), {
      description: copy.fullName,
      extensions: ['.pdf'],
      mimeTypes: ['application/pdf'],
      id: 'avps-studio-gear-schedule-pdf',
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
