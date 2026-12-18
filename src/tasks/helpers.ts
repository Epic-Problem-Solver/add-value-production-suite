import type { PrepTask, TaskStatus } from '../model'

export interface CrewMember {
  id: string
  name: string
  role?: string
  department?: string
}

export interface ResolvedAssignee {
  key: string
  contactId?: string
  name: string
  role?: string
  initials: string
  assigned: boolean
}

export interface ParsedQuickTask {
  title: string
  department: string
  assigneeContactId?: string
  assigneeName?: string
  dueDate?: string
}

export interface TaskProgressInfo {
  completed: number
  total: number
  percent: number
}

export interface BoardSummary {
  total: number
  todo: number
  inProgress: number
  blocked: number
  done: number
  unassigned: number
  overdue: number
  donePercent: number
  inProgressPercent: number
  blockedPercent: number
}

export interface AssigneeSwimlane {
  key: string
  contactId?: string
  assigneeName?: string
  label: string
  role?: string
  initials: string
  assigned: boolean
  tasks: PrepTask[]
  activeCount: number
  blockedCount: number
  doneCount: number
}

export function effectiveTaskStatus(task: Pick<PrepTask, 'status' | 'done'>): TaskStatus {
  if (task.status) return task.status
  return task.done ? 'done' : 'todo'
}

export function initialsForName(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase()
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase()
}

export function resolveTaskAssignee(
  task: Pick<PrepTask, 'assigneeContactId' | 'assigneeName'>,
  contacts: readonly CrewMember[],
): ResolvedAssignee {
  if (task.assigneeContactId) {
    const contact = contacts.find((c) => c.id === task.assigneeContactId)
    if (contact) {
      return {
        key: `contact:${contact.id}`,
        contactId: contact.id,
        name: contact.name,
        role: contact.role || contact.department || undefined,
        initials: initialsForName(contact.name),
        assigned: true,
      }
    }
  }
  const fallbackName = task.assigneeName?.trim()
  if (fallbackName) {
    return {
      key: `name:${fallbackName.toLowerCase()}`,
      name: fallbackName,
      initials: initialsForName(fallbackName),
      assigned: true,
    }
  }
  return {
    key: 'unassigned',
    name: 'Unassigned',
    initials: '?',
    assigned: false,
  }
}

export function todayIsoDate(referenceDate: Date = new Date()): string {
  const y = referenceDate.getFullYear()
  const m = String(referenceDate.getMonth() + 1).padStart(2, '0')
  const d = String(referenceDate.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
}

function parseDueToken(rawValue: string, referenceDate: Date): string | undefined {
  const value = rawValue.trim().toLowerCase()
  if (!value) return undefined
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value

  if (value === 'today') {
    return todayIsoDate(referenceDate)
  }
  if (value === 'tomorrow') {
    const next = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate() + 1)
    return todayIsoDate(next)
  }

  // Support forms like "Dec22", "Dec-22", "dec/22"
  const monthDay = value.match(/^([a-z]+)[-/\s]?(\d{1,2})$/)
  if (monthDay) {
    const monthIdx = MONTH_INDEX[monthDay[1]!]
    const day = Number(monthDay[2])
    if (monthIdx !== undefined && day >= 1 && day <= 31) {
      const candidate = new Date(referenceDate.getFullYear(), monthIdx, day)
      if (candidate.getMonth() === monthIdx && candidate.getDate() === day) {
        return todayIsoDate(candidate)
      }
    }
  }
  return undefined
}

export function matchContactByToken(token: string, contacts: readonly CrewMember[]): CrewMember | undefined {
  const needle = token.trim().toLowerCase()
  if (!needle) return undefined
  // 1. Exact full name match (ignoring spaces/hyphens/dots)
  const compactNeedle = needle.replace(/[\s._-]+/g, '')
  const exact = contacts.find((c) => c.name.trim().toLowerCase().replace(/[\s._-]+/g, '') === compactNeedle)
  if (exact) return exact
  // 2. First name exact match
  const firstExact = contacts.find((c) => {
    const first = c.name.trim().split(/\s+/)[0]?.toLowerCase()
    return first === needle
  })
  if (firstExact) return firstExact
  // 3. Prefix match on full name or any word
  return contacts.find((c) =>
    c.name
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .some((part) => part.startsWith(needle)),
  )
}

export function parseQuickTask(
  raw: string,
  contacts: readonly CrewMember[],
  referenceDate: Date = new Date(),
): ParsedQuickTask {
  let working = raw.trim()
  let assigneeContactId: string | undefined
  let assigneeName: string | undefined
  let department = ''
  let dueDate: string | undefined

  // Parse due:YYYY-MM-DD, due:today, due:tomorrow, due:Dec22, due:Dec-22, or due:"Dec 22" / due:Dec 22
  working = working.replace(
    /(?:^|\s)due:(?:"([^"]+)"|([a-z]{3,9}\s+\d{1,2})|(\S+))/gi,
    (match, quoted?: string, monthSpaceDay?: string, single?: string) => {
      const candidate = (quoted ?? monthSpaceDay ?? single ?? '').trim()
      const parsed = parseDueToken(candidate, referenceDate)
      if (parsed) {
        dueDate = parsed
        return ' '
      }
      return match
    },
  )

  // Parse @assignee (supports @"Maya Lin" or @Maya)
  working = working.replace(/(?:^|\s)@(?:"([^"]+)"|([A-Za-z0-9._-]+))/g, (_match, quoted?: string, single?: string) => {
    const token = (quoted ?? single ?? '').trim()
    if (token) {
      const matched = matchContactByToken(token, contacts)
      if (matched) {
        assigneeContactId = matched.id
        assigneeName = undefined
      } else {
        assigneeContactId = undefined
        assigneeName = token
      }
    }
    return ' '
  })

  // Parse #Department (supports #"Art Dept" or #Locations)
  working = working.replace(/(?:^|\s)#(?:"([^"]+)"|([A-Za-z0-9/&_-]+))/g, (_match, quoted?: string, single?: string) => {
    const token = (quoted ?? single ?? '').trim()
    if (token) {
      department = token.replace(/[-_]+/g, ' ')
    }
    return ' '
  })

  const title = working.replace(/\s+/g, ' ').trim() || raw.trim()
  return {
    title,
    department,
    assigneeContactId,
    assigneeName,
    dueDate,
  }
}

export function taskProgress(task: Pick<PrepTask, 'subtasks' | 'status' | 'done'>): TaskProgressInfo {
  const subs = task.subtasks ?? []
  if (subs.length > 0) {
    const completed = subs.filter((s) => s.done).length
    return {
      completed,
      total: subs.length,
      percent: Math.round((completed / subs.length) * 100),
    }
  }
  const isDone = effectiveTaskStatus(task) === 'done'
  return {
    completed: isDone ? 1 : 0,
    total: 0,
    percent: isDone ? 100 : 0,
  }
}

export function isTaskOverdue(
  task: Pick<PrepTask, 'dueDate' | 'status' | 'done'>,
  todayIso: string = todayIsoDate(),
): boolean {
  if (!task.dueDate) return false
  if (effectiveTaskStatus(task) === 'done') return false
  return task.dueDate < todayIso
}

export function formatShortDueDate(isoDate?: string): string {
  if (!isoDate) return ''
  const parts = isoDate.split('-').map(Number)
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return isoDate
  const date = new Date(parts[0]!, parts[1]! - 1, parts[2]!)
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export function computeBoardSummary(
  tasks: readonly PrepTask[],
  todayIso: string = todayIsoDate(),
): BoardSummary {
  let todo = 0
  let inProgress = 0
  let blocked = 0
  let done = 0
  let unassigned = 0
  let overdue = 0

  for (const task of tasks) {
    const status = effectiveTaskStatus(task)
    if (status === 'todo') todo += 1
    else if (status === 'in-progress') inProgress += 1
    else if (status === 'blocked') blocked += 1
    else if (status === 'done') done += 1

    if (!task.assigneeContactId && !task.assigneeName?.trim()) {
      unassigned += 1
    }
    if (isTaskOverdue(task, todayIso)) {
      overdue += 1
    }
  }

  const total = tasks.length
  const pct = (count: number) => (total === 0 ? 0 : Math.round((count / total) * 100))

  return {
    total,
    todo,
    inProgress,
    blocked,
    done,
    unassigned,
    overdue,
    donePercent: pct(done),
    inProgressPercent: pct(inProgress),
    blockedPercent: pct(blocked),
  }
}

export function buildAssigneeLanes(
  tasks: readonly PrepTask[],
  contacts: readonly CrewMember[],
): AssigneeSwimlane[] {
  const byKey = new Map<string, AssigneeSwimlane>()

  // Seed lanes for contacts that already have tasks first, plus unassigned if any.
  for (const task of tasks) {
    const resolved = resolveTaskAssignee(task, contacts)
    let lane = byKey.get(resolved.key)
    if (!lane) {
      lane = {
        key: resolved.key,
        contactId: resolved.contactId,
        assigneeName: resolved.contactId ? undefined : resolved.assigned ? resolved.name : undefined,
        label: resolved.name,
        role: resolved.role,
        initials: resolved.initials,
        assigned: resolved.assigned,
        tasks: [],
        activeCount: 0,
        blockedCount: 0,
        doneCount: 0,
      }
      byKey.set(resolved.key, lane)
    }
    lane.tasks.push(task)
    const st = effectiveTaskStatus(task)
    if (st === 'done') lane.doneCount += 1
    else if (st === 'blocked') {
      lane.blockedCount += 1
      lane.activeCount += 1
    } else {
      lane.activeCount += 1
    }
  }

  // Also include project contacts with zero tasks so the lead can drag tasks onto them.
  for (const contact of contacts) {
    const key = `contact:${contact.id}`
    if (!byKey.has(key)) {
      byKey.set(key, {
        key,
        contactId: contact.id,
        label: contact.name,
        role: contact.role || contact.department || undefined,
        initials: initialsForName(contact.name),
        assigned: true,
        tasks: [],
        activeCount: 0,
        blockedCount: 0,
        doneCount: 0,
      })
    }
  }

  // Sort: Unassigned first (if it has tasks), then lanes with tasks (most active first), then empty crew alphabetically.
  return [...byKey.values()].sort((a, b) => {
    if (!a.assigned && a.tasks.length > 0 && b.assigned) return -1
    if (!b.assigned && b.tasks.length > 0 && a.assigned) return 1
    if (a.tasks.length > 0 && b.tasks.length === 0) return -1
    if (b.tasks.length > 0 && a.tasks.length === 0) return 1
    if (b.activeCount !== a.activeCount) return b.activeCount - a.activeCount
    return a.label.localeCompare(b.label)
  })
}
