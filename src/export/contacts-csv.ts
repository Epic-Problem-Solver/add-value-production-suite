import { fileSave } from 'browser-fs-access'
import { emailProblem, phoneProblem } from '../contacts/check'
import { formatCsv, parseCsv } from '../files/csv'
import { stripWindowsName } from '../files/name'
import { contactSchema, newId, shareModes, type Contact, type Project, type ShareOnCallSheet } from '../model'
import { copy } from '../ui/copy'

const contactsHeader = ['Name', 'Phone', 'Email', 'Department', 'Role', 'Share on call sheets', 'Notes']

export interface ParsedContactRow {
  contact: Contact
  department?: string
  role?: string
}

export interface ContactsCsvImportResult {
  rows: ParsedContactRow[]
  skipped: number
}

/** Export device contacts (with active project department/role when a project is open) to CSV. */
export function contactsToCsv(contacts: readonly Contact[], project?: Project): string {
  const deptById = new Map((project?.departments ?? []).map((dept) => [dept.id, dept.name]))
  const rows: string[][] = [contactsHeader]
  for (const contact of contacts) {
    const assignments = (project?.contacts ?? []).filter((ref) => ref.contactId === contact.id)
    const departments = unique(
      assignments.map((ref) => deptById.get(ref.departmentId) ?? '').filter((name) => name.length > 0),
    ).join('; ')
    const roles = unique(assignments.map((ref) => ref.role).filter((role) => role.length > 0)).join('; ')
    rows.push([
      contact.name,
      contact.phone ?? '',
      contact.email ?? '',
      departments,
      roles,
      contact.shareOnCallSheet,
      contact.notes,
    ])
  }
  return formatCsv(rows)
}

/** Parse a contacts CSV with flexible header names (Name or First/Last Name, Phone, Email, Department, Role, Notes). */
export function parseContactsCsv(csvText: string, ids: () => string = newId): ContactsCsvImportResult {
  const table = parseCsv(csvText)
  if (table.length < 2) return { rows: [], skipped: 0 }

  const headers = table[0]!.map((value) => value.trim().toLowerCase())
  const firstName = findColumn(headers, ['first name', 'first', 'given name'])
  const lastName = findColumn(headers, ['last name', 'last', 'surname', 'family name'])
  const idx = {
    name: findColumn(headers, ['name', 'full name', 'contact name', 'contact', 'person'], [firstName, lastName]),
    firstName,
    lastName,
    phone: findColumn(headers, ['phone', 'phone number', 'mobile', 'cell', 'telephone']),
    email: findColumn(headers, ['email', 'e-mail', 'email address']),
    department: findColumn(headers, ['department', 'dept']),
    role: findColumn(headers, ['role', 'title', 'position', 'job title', 'credit']),
    share: findColumn(headers, ['share on call sheets', 'share', 'privacy']),
    notes: findColumn(headers, ['notes', 'note', 'comments']),
  }

  const rows: ParsedContactRow[] = []
  let skipped = 0

  for (const rawRow of table.slice(1)) {
    const directName = cellAt(rawRow, idx.name)
    const combinedName = [cellAt(rawRow, idx.firstName), cellAt(rawRow, idx.lastName)]
      .filter((part) => part.length > 0)
      .join(' ')
    const name = (directName || combinedName).trim()
    if (!name) {
      skipped += 1
      continue
    }

    const rawPhone = cellAt(rawRow, idx.phone)
    const rawEmail = cellAt(rawRow, idx.email)
    const validPhone = rawPhone && !phoneProblem(rawPhone) ? rawPhone : undefined
    const validEmail = rawEmail && !emailProblem(rawEmail) ? rawEmail : undefined
    const share = parseShareMode(cellAt(rawRow, idx.share))
    const notes = cellAt(rawRow, idx.notes)
    const department = cellAt(rawRow, idx.department)
    const role = cellAt(rawRow, idx.role)

    const contact: Contact = contactSchema.parse({
      id: ids(),
      name,
      notes,
      shareOnCallSheet: share,
      ...(validPhone ? { phone: validPhone } : {}),
      ...(validEmail ? { email: validEmail } : {}),
    })

    rows.push({
      contact,
      ...(department ? { department } : {}),
      ...(role ? { role } : {}),
    })
  }

  return { rows, skipped }
}

export function contactsCsvName(title?: string): string {
  const cleaned = stripWindowsName(title ?? '').replace(/[. ]+$/g, '').trim()
  const base = cleaned.length > 0 ? cleaned : 'contacts'
  return `${base} contacts.csv`
}

export async function saveContactsCsv(
  contacts: readonly Contact[],
  project?: Project,
): Promise<'saved' | 'aborted'> {
  try {
    await fileSave(new Blob([contactsToCsv(contacts, project)], { type: 'text/csv;charset=utf-8' }), {
      description: copy.fullName,
      extensions: ['.csv'],
      mimeTypes: ['text/csv'],
      id: 'avps-contacts-csv',
      fileName: contactsCsvName(project?.title),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function findColumn(
  headers: readonly string[],
  candidates: readonly string[],
  exclude: readonly number[] = [],
): number {
  const skip = new Set(exclude.filter((index) => index >= 0))
  for (const candidate of candidates) {
    const exact = headers.findIndex((header, index) => !skip.has(index) && header === candidate)
    if (exact >= 0) return exact
  }
  for (const candidate of candidates) {
    const partial = headers.findIndex((header, index) => !skip.has(index) && header.includes(candidate))
    if (partial >= 0) return partial
  }
  return -1
}

function cellAt(row: readonly string[], index: number): string {
  if (index < 0) return ''
  return (row[index] ?? '').trim()
}

function parseShareMode(raw: string): ShareOnCallSheet {
  const normalized = raw.trim().toLowerCase()
  if ((shareModes as readonly string[]).includes(normalized)) return normalized as ShareOnCallSheet
  if (normalized.includes('email')) return 'name-role-phone-email'
  if (normalized.includes('phone')) return 'name-role-phone'
  return 'name-role'
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)]
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
