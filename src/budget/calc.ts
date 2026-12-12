import {
  budgetCategories,
  type BudgetCategory,
  type BudgetLine,
  type BudgetLinkKind,
  type BudgetUnit,
  type Project,
} from '../model/types'
import { shootDays } from '../schedule/days'
import { doodChart, doodTotals, type DoodCode } from '../schedule/dood'

export const DEFAULT_BUDGET_CURRENCY = 'USD'

export const budgetCategoryLabels: Record<BudgetCategory, string> = {
  'above-the-line': 'Above-the-Line',
  crew: 'Crew',
  cast: 'Cast',
  locations: 'Locations',
  gear: 'Gear',
  post: 'Post',
  other: 'Other',
}

export const budgetUnitLabels: Record<BudgetUnit, string> = {
  flat: 'Flat',
  day: 'Day',
  week: 'Week',
}

export const budgetLinkLabels: Record<BudgetLinkKind, string> = {
  manual: 'Manual',
  'shoot-days': 'Shoot days',
  'cast-work-days': 'Cast work days',
  'cast-hold-days': 'Cast hold days',
  'location-days': 'Location days',
}

export interface CastScheduleDays {
  workDays: number
  holdDays: number
  travelDays: number
}

export interface ScheduleBudgetFacts {
  shootDaysCount: number
  castDaysByElementId: Map<string, CastScheduleDays>
  locationDaysByLocationId: Map<string, number>
  totalDoodWorkDays: number
  totalDoodHoldDays: number
}

export interface ResolvedBudgetLine {
  line: BudgetLine
  effectiveLinkKind: BudgetLinkKind
  isLinked: boolean
  resolvedQuantity: number
  targetName?: string
  linkSummary: string
  estimated: number
  actual: number
  variance: number
}

export interface BudgetCategoryGroup {
  category: BudgetCategory
  label: string
  lines: ResolvedBudgetLine[]
  estimated: number
  actual: number
  variance: number
}

export interface ScheduleCostImpact {
  shootDaysCount: number
  shootDaysCost: number
  castWorkDays: number
  castWorkCost: number
  castHoldDays: number
  castHoldCost: number
  locationDays: number
  locationDaysCost: number
  totalDoodHoldDays: number
}

export interface BudgetSummary {
  currency: string
  lines: ResolvedBudgetLine[]
  categories: BudgetCategoryGroup[]
  estimatedTotal: number
  actualTotal: number
  varianceTotal: number
  impact: ScheduleCostImpact
  facts: ScheduleBudgetFacts
}

function isWorkCode(code: DoodCode | ''): boolean {
  return code === 'SW' || code === 'W' || code === 'WF' || code === 'SWF' || code === 'WD' || code === 'PW'
}

function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(value * 100) / 100
}

/** Resolve live schedule quantities (shoot days, DOOD cast work/hold days, and distinct location days). */
export function resolveScheduleBudgetFacts(project: Project, scheduleId?: string): ScheduleBudgetFacts {
  const targetId = scheduleId ?? project.activeScheduleId
  const days = shootDays(project, targetId)
  const chart = doodChart(project, targetId)
  const totals = doodTotals(chart)

  const castDaysByElementId = new Map<string, CastScheduleDays>()
  for (const element of project.elements) {
    if (element.castId === undefined) continue
    const row =
      chart.rows.find((candidate) => candidate.castId === element.castId && candidate.name === element.name) ??
      chart.rows.find((candidate) => candidate.castId === element.castId)
    if (!row) {
      castDaysByElementId.set(element.id, { workDays: 0, holdDays: 0, travelDays: 0 })
      continue
    }
    let workDays = 0
    let holdDays = 0
    let travelDays = 0
    for (const code of row.codes) {
      if (isWorkCode(code)) workDays += 1
      else if (code === 'H') holdDays += 1
      else if (code === 'T') travelDays += 1
    }
    castDaysByElementId.set(element.id, { workDays, holdDays, travelDays })
  }

  const scenesById = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const locationDaysByLocationId = new Map<string, number>()
  for (const day of days) {
    const locationsToday = new Set<string>()
    for (const item of day.items) {
      if (item.kind !== 'scene') continue
      const scene = scenesById.get(item.sceneId)
      if (scene?.locationId) locationsToday.add(scene.locationId)
    }
    for (const locId of locationsToday) {
      locationDaysByLocationId.set(locId, (locationDaysByLocationId.get(locId) ?? 0) + 1)
    }
  }

  return {
    shootDaysCount: days.length,
    castDaysByElementId,
    locationDaysByLocationId,
    totalDoodWorkDays: totals.workDays,
    totalDoodHoldDays: totals.holdDays,
  }
}

/** Resolve the live quantity for a single budget line against current schedule facts. */
export function resolveBudgetLineQuantity(line: BudgetLine, facts: ScheduleBudgetFacts): number {
  const kind = line.linkedKind ?? 'manual'
  if (kind === 'manual') return line.quantity
  if (kind === 'shoot-days') return facts.shootDaysCount
  if (kind === 'cast-work-days') {
    if (!line.linkedId) return 0
    return facts.castDaysByElementId.get(line.linkedId)?.workDays ?? 0
  }
  if (kind === 'cast-hold-days') {
    if (!line.linkedId) return 0
    return facts.castDaysByElementId.get(line.linkedId)?.holdDays ?? 0
  }
  if (kind === 'location-days') {
    if (!line.linkedId) return 0
    return facts.locationDaysByLocationId.get(line.linkedId) ?? 0
  }
  return line.quantity
}

/** Compute full budget totals, category subtotals, and live schedule cost impact. */
export function calculateBudget(project: Project, scheduleId?: string): BudgetSummary {
  const currency = project.budgetCurrency?.trim().toUpperCase() || DEFAULT_BUDGET_CURRENCY
  const facts = resolveScheduleBudgetFacts(project, scheduleId)
  const elementsById = new Map(project.elements.map((el) => [el.id, el]))
  const locationsById = new Map(project.locations.map((loc) => [loc.id, loc]))
  const rawLines = project.budget ?? []

  let estimatedTotal = 0
  let actualTotal = 0
  let shootDaysCost = 0
  let castWorkDays = 0
  let castWorkCost = 0
  let castHoldDays = 0
  let castHoldCost = 0
  let locationDays = 0
  let locationDaysCost = 0

  const resolvedLines: ResolvedBudgetLine[] = rawLines.map((line) => {
    const effectiveLinkKind: BudgetLinkKind = line.linkedKind ?? 'manual'
    const isLinked = effectiveLinkKind !== 'manual'
    const resolvedQuantity = resolveBudgetLineQuantity(line, facts)
    const estimated = roundMoney(line.rate * resolvedQuantity)
    const actual = roundMoney(line.actual ?? 0)
    const variance = roundMoney(estimated - actual)

    let targetName: string | undefined
    if (effectiveLinkKind === 'cast-work-days' || effectiveLinkKind === 'cast-hold-days') {
      targetName = line.linkedId ? elementsById.get(line.linkedId)?.name : undefined
    } else if (effectiveLinkKind === 'location-days') {
      targetName = line.linkedId ? locationsById.get(line.linkedId)?.name : undefined
    }

    const linkSummary = formatLinkSummary(effectiveLinkKind, targetName, resolvedQuantity)

    estimatedTotal = roundMoney(estimatedTotal + estimated)
    actualTotal = roundMoney(actualTotal + actual)

    if (effectiveLinkKind === 'shoot-days') {
      shootDaysCost = roundMoney(shootDaysCost + estimated)
    } else if (effectiveLinkKind === 'cast-work-days') {
      castWorkDays += resolvedQuantity
      castWorkCost = roundMoney(castWorkCost + estimated)
    } else if (effectiveLinkKind === 'cast-hold-days') {
      castHoldDays += resolvedQuantity
      castHoldCost = roundMoney(castHoldCost + estimated)
    } else if (effectiveLinkKind === 'location-days') {
      locationDays += resolvedQuantity
      locationDaysCost = roundMoney(locationDaysCost + estimated)
    }

    return {
      line,
      effectiveLinkKind,
      isLinked,
      resolvedQuantity,
      ...(targetName ? { targetName } : {}),
      linkSummary,
      estimated,
      actual,
      variance,
    }
  })

  const categories: BudgetCategoryGroup[] = []
  for (const category of budgetCategories) {
    const groupLines = resolvedLines.filter((item) => item.line.category === category)
    if (groupLines.length === 0) continue
    const catEstimated = roundMoney(groupLines.reduce((sum, item) => sum + item.estimated, 0))
    const catActual = roundMoney(groupLines.reduce((sum, item) => sum + item.actual, 0))
    categories.push({
      category,
      label: budgetCategoryLabels[category],
      lines: groupLines,
      estimated: catEstimated,
      actual: catActual,
      variance: roundMoney(catEstimated - catActual),
    })
  }

  return {
    currency,
    lines: resolvedLines,
    categories,
    estimatedTotal,
    actualTotal,
    varianceTotal: roundMoney(estimatedTotal - actualTotal),
    impact: {
      shootDaysCount: facts.shootDaysCount,
      shootDaysCost,
      castWorkDays,
      castWorkCost,
      castHoldDays,
      castHoldCost,
      locationDays,
      locationDaysCost,
      totalDoodHoldDays: facts.totalDoodHoldDays,
    },
    facts,
  }
}

function formatLinkSummary(kind: BudgetLinkKind, targetName: string | undefined, qty: number): string {
  const dayWord = qty === 1 ? 'day' : 'days'
  if (kind === 'manual') return budgetLinkLabels.manual
  if (kind === 'shoot-days') return `${budgetLinkLabels['shoot-days']} (${qty} ${dayWord})`
  const prefix = targetName ? `${targetName} — ` : 'Unlinked — '
  return `${prefix}${budgetLinkLabels[kind]} (${qty} ${dayWord})`
}

export function formatMoney(amount: number, currency = DEFAULT_BUDGET_CURRENCY): string {
  const code = currency.trim().toUpperCase() || DEFAULT_BUDGET_CURRENCY
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount)
  } catch {
    const sign = amount < 0 ? '-' : ''
    return `${sign}${code} ${Math.abs(amount).toFixed(2)}`
  }
}
