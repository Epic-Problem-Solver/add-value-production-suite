import { calculateBudget, formatMoney } from '../budget/calc'
import type {
  CastingCandidate,
  CastingConsideration,
  CastingRank,
  CastingRoleBrief,
  CastingRoleType,
  CastingStage,
  CastingUnionStatus,
  Element,
  Project,
} from '../model'
import { castOnScene } from '../schedule/cast'
import { shootDays } from '../schedule/days'

export const castingStageLabels: Record<CastingStage, string> = {
  idea: 'Idea',
  submitted: 'Submitted',
  'self-tape': 'Self-tape',
  callback: 'Callback',
  chemistry: 'Chemistry read',
  pinned: 'Pinned / Avail',
  offer: 'Offer out',
  booked: 'Booked',
  passed: 'Passed',
}

export const castingStageOrder: Record<CastingStage, number> = {
  booked: 0,
  offer: 1,
  pinned: 2,
  chemistry: 3,
  callback: 4,
  'self-tape': 5,
  submitted: 6,
  idea: 7,
  passed: 8,
}

export const castingRankLabels: Record<CastingRank, string> = {
  1: '1st choice',
  2: '2nd choice',
  3: '3rd choice',
}

export const castingUnionLabels: Record<CastingUnionStatus, string> = {
  'non-union': 'Non-union',
  'sag-aftra': 'SAG-AFTRA',
  'fi-core': 'Fi-Core',
  actra: 'ACTRA',
  equity: 'Equity',
  other: 'Other',
}

export const castingRoleTypeLabels: Record<CastingRoleType, string> = {
  lead: 'Lead',
  supporting: 'Supporting',
  'series-regular': 'Series regular',
  recurring: 'Recurring',
  'guest-star': 'Guest star',
  'co-star': 'Co-star',
  'day-player': 'Day player',
  cameo: 'Cameo',
  voice: 'Voice / VO',
  background: 'Background',
}

export interface CastCharacterSummary {
  element: Element
  brief?: CastingRoleBrief
  sceneIds: string[]
  sceneCount: number
  shootDayDates: Array<{ dayLabel: string; date?: string }>
  workDays: number
  holdDays: number
  considerations: CastingConsideration[]
  firstChoice?: CastingCandidate
  secondChoice?: CastingCandidate
  thirdChoice?: CastingCandidate
  bookedCandidate?: CastingCandidate
}

export interface ScheduleConflictHit {
  date: string
  dayLabel: string
}

/** Return the Cast category id for a project (builtin-cast or named Cast). */
export function castCategoryId(project: Project): string | undefined {
  return (
    project.categories.find((cat) => cat.id === 'builtin-cast')?.id ??
    project.categories.find((cat) => cat.name.trim().toLowerCase() === 'cast')?.id
  )
}

/** List all Cast characters in castId order with scenes, DOOD days, shortlist choices, and booked status. */
export function listCastCharacters(project: Project): CastCharacterSummary[] {
  const catId = castCategoryId(project)
  const castElements = project.elements
    .filter((el) => el.castId !== undefined || (catId ? el.categoryIds.includes(catId) : false))
    .sort((a, b) => {
      if (a.castId !== undefined && b.castId !== undefined && a.castId !== b.castId) {
        return a.castId - b.castId
      }
      if (a.castId !== undefined) return -1
      if (b.castId !== undefined) return 1
      return a.name.localeCompare(b.name)
    })

  const rolesByElement = new Map((project.castingRoles ?? []).map((role) => [role.elementId, role]))
  const candidatesById = new Map((project.castingCandidates ?? []).map((cand) => [cand.id, cand]))
  const considerationsByElement = new Map<string, CastingConsideration[]>()
  for (const item of project.castingConsiderations ?? []) {
    const list = considerationsByElement.get(item.elementId) ?? []
    list.push(item)
    considerationsByElement.set(item.elementId, list)
  }

  const budgetFacts = calculateBudget(project).facts
  const days = shootDays(project)
  const scenesById = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const activeScenes = project.scenes.filter((scene) => !scene.omitted)

  return castElements.map((element) => {
    const brief = rolesByElement.get(element.id)
    const sceneIds = activeScenes
      .filter((scene) => scene.elementIds.includes(element.id))
      .map((scene) => scene.id)

    const shootDayDates: Array<{ dayLabel: string; date?: string }> = []
    for (const day of days) {
      let appears = false
      for (const item of day.items) {
        if (item.kind === 'scene') {
          const scene = scenesById.get(item.sceneId)
          if (scene && castOnScene(project, scene).some((el) => el.id === element.id)) {
            appears = true
            break
          }
        } else if (item.kind === 'manual' && item.castIds.includes(element.id)) {
          appears = true
          break
        }
      }
      if (appears) {
        shootDayDates.push(day.date ? { dayLabel: day.label, date: day.date } : { dayLabel: day.label })
      }
    }

    const rawConsiderations = considerationsByElement.get(element.id) ?? []
    const sorted = sortConsiderationsForBoard(rawConsiderations, candidatesById)
    const byRank = (rank: CastingRank) => {
      const found = sorted.find((item) => item.rank === rank)
      return found ? candidatesById.get(found.candidateId) : undefined
    }

    const bookedId =
      brief?.bookedCandidateId ?? sorted.find((item) => item.stage === 'booked')?.candidateId
    const bookedCandidate = bookedId ? candidatesById.get(bookedId) : undefined

    const dood = budgetFacts.castDaysByElementId.get(element.id)
    const firstChoice = byRank(1)
    const secondChoice = byRank(2)
    const thirdChoice = byRank(3)

    const summary: CastCharacterSummary = {
      element,
      sceneIds,
      sceneCount: sceneIds.length,
      shootDayDates,
      workDays: dood?.workDays ?? shootDayDates.length,
      holdDays: dood?.holdDays ?? 0,
      considerations: sorted,
    }
    if (brief) summary.brief = brief
    if (firstChoice) summary.firstChoice = firstChoice
    if (secondChoice) summary.secondChoice = secondChoice
    if (thirdChoice) summary.thirdChoice = thirdChoice
    if (bookedCandidate) summary.bookedCandidate = bookedCandidate
    return summary
  })
}

/** Sort candidates on a character face board: Booked -> 1st/2nd/3rd choice -> pipeline stage -> name. */
export function sortConsiderationsForBoard(
  items: readonly CastingConsideration[],
  candidatesById: ReadonlyMap<string, CastingCandidate>,
): CastingConsideration[] {
  return [...items].sort((a, b) => {
    const aBooked = a.stage === 'booked' ? 0 : 1
    const bBooked = b.stage === 'booked' ? 0 : 1
    if (aBooked !== bBooked) return aBooked - bBooked

    const aRank = a.rank ?? 99
    const bRank = b.rank ?? 99
    if (aRank !== bRank) return aRank - bRank

    const aStage = castingStageOrder[a.stage]
    const bStage = castingStageOrder[b.stage]
    if (aStage !== bStage) return aStage - bStage

    const aName = candidatesById.get(a.candidateId)?.name ?? ''
    const bName = candidatesById.get(b.candidateId)?.name ?? ''
    return aName.localeCompare(bName) || a.id.localeCompare(b.id)
  })
}

/** Check whether a candidate's blackout dates clash with a character's scheduled shoot days. */
export function candidateScheduleConflicts(
  character: CastCharacterSummary | undefined,
  blackoutDates: readonly string[] | undefined,
): ScheduleConflictHit[] {
  if (!character || !blackoutDates || blackoutDates.length === 0) return []
  const unavailable = new Set(blackoutDates)
  const hits: ScheduleConflictHit[] = []
  for (const day of character.shootDayDates) {
    if (day.date && unavailable.has(day.date)) {
      hits.push({ date: day.date, dayLabel: day.dayLabel })
    }
  }
  return hits
}

/** Preview estimated cast cost for a candidate based on the character's DOOD work + hold days. */
export function estimateCandidateCastCost(
  character: CastCharacterSummary | undefined,
  dayRate: number | undefined,
): { workDays: number; holdDays: number; paidDays: number; total: number } | null {
  if (!character || dayRate === undefined || !Number.isFinite(dayRate) || dayRate < 0) return null
  const workDays = character.workDays
  const holdDays = character.holdDays
  const paidDays = Math.max(workDays + holdDays, workDays > 0 ? workDays : 1)
  return {
    workDays,
    holdDays,
    paidDays,
    total: Math.round(paidDays * dayRate * 100) / 100,
  }
}

/** Extract actor initials for headshot placeholder avatars. */
export function candidateInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return (parts[0] ?? '?').slice(0, 2).toUpperCase()
  return `${(parts[0] ?? '')[0] ?? ''}${(parts[parts.length - 1] ?? '')[0] ?? ''}`.toUpperCase()
}

/** Validate an external URL (http/https only) and optionally resolve an embeddable player URL for YouTube/Vimeo. */
export function safeExternalUrl(raw: string | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed.toString()
  } catch {
    return null
  }
}

export function embeddableVideoUrl(raw: string | undefined): string | null {
  const safe = safeExternalUrl(raw)
  if (!safe) return null
  try {
    const url = new URL(safe)
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      const id = url.searchParams.get('v')
      if (id && /^[\w-]{6,}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}`
      const shortMatch = url.pathname.match(/^\/(?:shorts|embed)\/([\w-]{6,})/)
      if (shortMatch?.[1]) return `https://www.youtube-nocookie.com/embed/${shortMatch[1]}`
    }
    if (host === 'youtu.be') {
      const id = url.pathname.replace(/^\/+/, '').split('/')[0]
      if (id && /^[\w-]{6,}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}`
    }
    if (host === 'vimeo.com') {
      const match = url.pathname.match(/^\/(\d+)/)
      if (match?.[1]) return `https://player.vimeo.com/video/${match[1]}`
    }
    if (host === 'player.vimeo.com' && /^\/video\/\d+/.test(url.pathname)) {
      return url.toString()
    }
  } catch {
    return null
  }
  return null
}

/** Format paste-ready Casting Breakdown text (Actors Access / Backstage / Casting Networks style). */
export function buildCastingBreakdownText(project: Project, elementId?: string): string {
  const characters = listCastCharacters(project).filter((item) =>
    elementId ? item.element.id === elementId : true,
  )
  const currency = project.budgetCurrency ?? 'USD'
  const lines: string[] = [
    `CASTING BREAKDOWN — ${project.title.toUpperCase()}`,
    ...(project.company?.trim() ? [`Production Company: ${project.company.trim()}`] : []),
    '',
  ]

  if (characters.length === 0) {
    lines.push('No cast characters listed yet.')
    return lines.join('\n')
  }

  for (const ch of characters) {
    const headerParts = [
      ch.element.castId !== undefined ? `#${ch.element.castId}` : null,
      ch.element.name.toUpperCase(),
      ch.brief?.roleType ? `[${castingRoleTypeLabels[ch.brief.roleType]}]` : null,
      ch.brief?.ageRange ? `Age: ${ch.brief.ageRange}` : null,
    ].filter(Boolean)
    lines.push(headerParts.join(' · '))

    const dates = ch.shootDayDates.map((d) => d.date).filter((d): d is string => Boolean(d))
    const dateSpan =
      dates.length > 0
        ? dates.length === 1
          ? dates[0]!
          : `${dates[0]} to ${dates[dates.length - 1]} (${ch.workDays} work days)`
        : `${ch.sceneCount} scene${ch.sceneCount === 1 ? '' : 's'}`
    const ratePart =
      ch.brief?.targetDayRate !== undefined
        ? ` | Target rate: ${formatMoney(ch.brief.targetDayRate, currency)}/day`
        : ''
    lines.push(`Schedule: ${dateSpan}${ratePart}`)

    if (ch.brief?.description.trim()) {
      lines.push(ch.brief.description.trim())
    } else if (ch.element.notes.trim()) {
      lines.push(ch.element.notes.trim())
    }

    if (ch.brief?.auditionSceneIds && ch.brief.auditionSceneIds.length > 0) {
      const sceneLabels = ch.brief.auditionSceneIds
        .map((id) => project.scenes.find((scene) => scene.id === id))
        .filter((scene): scene is NonNullable<typeof scene> => Boolean(scene))
        .map((scene) => `Sc. ${scene.number} (${scene.heading})`)
      if (sceneLabels.length > 0) {
        lines.push(`Audition sides: ${sceneLabels.join(', ')}`)
      }
    }
    lines.push('')
  }

  return lines.join('\n').trimEnd()
}
