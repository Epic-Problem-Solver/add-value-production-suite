import { parseCsv } from '../files/csv'
import { newId } from '../model'
import type { StudioGearCategory, StudioGearItem, StudioGearKit } from './types'

export interface ParsedGearQuickInput {
  name: string
  serialNumber: string
  replacementValue: number
  dayRate: number
  quantity: number
  kitName?: string
  category: StudioGearCategory
}

/**
 * Parse natural 1-line gear shorthand:
 * e.g. "Sony FX6 #SN042 $6000 $250/d x2 @A-Cam"
 */
export function parseGearQuickInput(raw: string): ParsedGearQuickInput | null {
  let working = raw.trim()
  if (!working) return null

  let kitName: string | undefined
  const kitMatch = working.match(/@([A-Za-z0-9][A-Za-z0-9\-_&/ ]{0,32}?)(?=\s+[#$x]|\s*$)/)
  if (kitMatch) {
    kitName = kitMatch[1]!.trim()
    working = working.replace(kitMatch[0], ' ')
  }

  let serialNumber = ''
  const serialMatch = working.match(/#([A-Za-z0-9\-_.]+)/)
  if (serialMatch) {
    serialNumber = serialMatch[1]!.trim()
    working = working.replace(serialMatch[0], ' ')
  }

  let dayRate = 0
  const rateMatch = working.match(/\$(\d+(?:,\d{3})*(?:\.\d+)?)\s*\/\s*d(?:ay)?\b/i)
  if (rateMatch) {
    dayRate = parseMoneyToken(rateMatch[1]!)
    working = working.replace(rateMatch[0], ' ')
  }

  let replacementValue = 0
  const valueMatch = working.match(/\$(\d+(?:,\d{3})*(?:\.\d+)?k?)\b/i)
  if (valueMatch) {
    replacementValue = parseMoneyToken(valueMatch[1]!)
    working = working.replace(valueMatch[0], ' ')
  }

  let quantity = 1
  const qtyMatch = working.match(/\bx(\d+)\b/i)
  if (qtyMatch) {
    quantity = Math.max(1, Number.parseInt(qtyMatch[1]!, 10) || 1)
    working = working.replace(qtyMatch[0], ' ')
  }

  const name = working.replace(/\s+/g, ' ').trim()
  if (!name) return null

  return {
    name,
    serialNumber,
    replacementValue,
    dayRate,
    quantity,
    ...(kitName ? { kitName } : {}),
    category: inferGearCategory(name),
  }
}

export interface ParsedCrewQuickInput {
  name: string
  role: string
  dayRate: number
  gearOwned: string
  email?: string
  phone?: string
}

/**
 * Parse natural 1-line crew shorthand:
 * e.g. "Maya Lin - Gaffer $750/d +3ton grip truck maya@studio.co"
 */
export function parseCrewQuickInput(raw: string): ParsedCrewQuickInput | null {
  let working = raw.trim()
  if (!working) return null

  let email: string | undefined
  const emailMatch = working.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i)
  if (emailMatch) {
    email = emailMatch[0]
    working = working.replace(emailMatch[0], ' ')
  }

  let dayRate = 0
  const rateMatch = working.match(/\$(\d+(?:,\d{3})*(?:\.\d+)?)(?:\s*\/\s*d(?:ay)?)?/i)
  if (rateMatch) {
    dayRate = parseMoneyToken(rateMatch[1]!)
    working = working.replace(rateMatch[0], ' ')
  }

  let gearOwned = ''
  const gearMatch = working.match(/\+([^$-]+)$/)
  if (gearMatch) {
    gearOwned = gearMatch[1]!.trim()
    working = working.replace(gearMatch[0], ' ')
  }

  const parts = working.split(/\s+[-—–]\s+/)
  const name = (parts[0] ?? '').replace(/\s+/g, ' ').trim()
  const role = (parts.slice(1).join(' - ') || '').replace(/\s+/g, ' ').trim()
  if (!name) return null

  return {
    name,
    role,
    dayRate,
    gearOwned,
    ...(email ? { email } : {}),
  }
}

export interface ParsedClientQuickInput {
  name: string
  company: string
  email: string
}

/**
 * Parse natural 1-line client shorthand:
 * e.g. "Sarah Chen @Apex Running sarah@apex.co"
 */
export function parseClientQuickInput(raw: string): ParsedClientQuickInput | null {
  let working = raw.trim()
  if (!working) return null

  let email = ''
  const emailMatch = working.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i)
  if (emailMatch) {
    email = emailMatch[0]
    working = working.replace(emailMatch[0], ' ')
  }

  let company = ''
  const atMatch = working.match(/@([^@]+)$/)
  if (atMatch) {
    company = atMatch[1]!.trim()
    working = working.replace(atMatch[0], ' ')
  }

  const name = working.replace(/\s+/g, ' ').trim()
  if (!name && !company) return null

  return {
    name: name || company,
    company: company || name,
    email,
  }
}

export interface GearCsvImportResult {
  items: StudioGearItem[]
  newKits: StudioGearKit[]
  skipped: number
}

/** Forgiving CSV importer for existing studio gear spreadsheets. */
export function parseGearCsv(
  csvText: string,
  existingKits: readonly StudioGearKit[],
  ids: () => string = newId,
): GearCsvImportResult {
  const table = parseCsv(csvText)
  if (table.length < 2) return { items: [], newKits: [], skipped: 0 }

  const headers = table[0]!.map((h) => h.trim().toLowerCase())
  const idx = {
    name: findCol(headers, ['item', 'name', 'equipment', 'gear', 'description', 'model']),
    category: findCol(headers, ['category', 'department', 'type', 'group']),
    kit: findCol(headers, ['kit', 'package', 'case', 'pelican', 'bag']),
    serial: findCol(headers, ['serial', 'serial number', 's/n', 'sn', 'asset', 'barcode']),
    value: findCol(headers, ['value', 'replacement', 'replacement value', 'insured', 'cost', 'price']),
    rate: findCol(headers, ['day rate', 'rate', 'rental', 'rental rate']),
    qty: findCol(headers, ['qty', 'quantity', 'count']),
    notes: findCol(headers, ['notes', 'note', 'comments']),
  }

  const kitByLower = new Map<string, string>(
    existingKits.map((kit) => [kit.name.trim().toLowerCase(), kit.id]),
  )
  const newKits: StudioGearKit[] = []
  const items: StudioGearItem[] = []
  let skipped = 0

  for (const row of table.slice(1)) {
    const name = cell(row, idx.name)
    if (!name) {
      skipped += 1
      continue
    }
    const rawKit = cell(row, idx.kit)
    let kitId: string | undefined
    if (rawKit) {
      const key = rawKit.toLowerCase()
      kitId = kitByLower.get(key)
      if (!kitId) {
        kitId = ids()
        kitByLower.set(key, kitId)
        newKits.push({
          id: kitId,
          name: rawKit,
          caseLabel: '',
          dayRate: 0,
          notes: '',
        })
      }
    }
    const rawCategory = cell(row, idx.category)
    const category = rawCategory ? parseCategory(rawCategory, name) : inferGearCategory(name)
    const replacementValue = parseMoneyToken(cell(row, idx.value))
    const dayRate = parseMoneyToken(cell(row, idx.rate))
    const quantity = Math.max(1, Number.parseInt(cell(row, idx.qty), 10) || 1)
    items.push({
      id: ids(),
      name,
      category,
      ...(kitId ? { kitId } : {}),
      serialNumber: cell(row, idx.serial),
      replacementValue,
      dayRate,
      quantity,
      status: 'ready',
      notes: cell(row, idx.notes),
      maintenanceNotes: '',
    })
  }

  return { items, newKits, skipped }
}

export function inferGearCategory(name: string): StudioGearCategory {
  const lower = name.toLowerCase()
  if (/\b(fx6|fx3|alexa|red|komodo|c70|r5|bmpcc|ursa|gh6|body|camera|cam)\b/.test(lower)) return 'camera'
  if (/\b(mm|lens|prime|zoom|anamorphic|diopter|nd|filter|matte)\b/.test(lower)) return 'lens'
  if (/\b(aputure|nanlite|skypanel|led|cob|tube|light|softbox|lantern|fresnel|1200d|600d|300d)\b/.test(lower))
    return 'lighting'
  if (/\b(mic|boom|lav|sound|mixer|recorder|sennheiser|rode|dpa|tentacle|audio|xlr|shotgun)\b/.test(lower))
    return 'audio'
  if (/\b(c-stand|stand|sandbag|flag|floppy|silk|apple box|mafer|clamp|grip|combo|cart)\b/.test(lower))
    return 'grip'
  if (/\b(tripod|head|sachtler|oconnor|gimbal|ronin|easyrig|slider|dolly|shoulder|rig)\b/.test(lower))
    return 'support'
  if (/\b(battery|v-mount|gold mount|cfexpress|sd card|ssd|charger|power|d-tap)\b/.test(lower)) return 'media'
  if (/\b(monitor|smallhd|atomos|teradek|wireless|video village|focus|nucleus|follow focus)\b/.test(lower))
    return 'monitoring'
  return 'other'
}

function parseCategory(raw: string, fallbackName: string): StudioGearCategory {
  const lower = raw.toLowerCase()
  if (lower.includes('cam')) return 'camera'
  if (lower.includes('lens') || lower.includes('optic')) return 'lens'
  if (lower.includes('light') || lower.includes('g&e') || lower.includes('electric')) return 'lighting'
  if (lower.includes('audio') || lower.includes('sound')) return 'audio'
  if (lower.includes('grip')) return 'grip'
  if (lower.includes('support') || lower.includes('rig') || lower.includes('tripod')) return 'support'
  if (lower.includes('media') || lower.includes('power') || lower.includes('batt')) return 'media'
  if (lower.includes('monit') || lower.includes('video')) return 'monitoring'
  return inferGearCategory(fallbackName)
}

function parseMoneyToken(raw: string): number {
  const cleaned = raw.replace(/[$,\s]/g, '').toLowerCase()
  if (!cleaned) return 0
  if (cleaned.endsWith('k')) {
    const n = Number.parseFloat(cleaned.slice(0, -1))
    return Number.isFinite(n) ? Math.round(n * 1000) : 0
  }
  const n = Number.parseFloat(cleaned)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0
}

function findCol(headers: readonly string[], candidates: readonly string[]): number {
  for (const c of candidates) {
    const exact = headers.findIndex((h) => h === c)
    if (exact >= 0) return exact
  }
  for (const c of candidates) {
    const partial = headers.findIndex((h) => h.includes(c))
    if (partial >= 0) return partial
  }
  return -1
}

function cell(row: readonly string[], index: number): string {
  if (index < 0) return ''
  return (row[index] ?? '').trim()
}
