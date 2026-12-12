import type { Project } from '../model/types'
import { analyzeScheduleConflicts } from './conflicts'
import { shootDays } from './days'
import { doodChart, doodTotals } from './dood'

export interface ScheduleMetrics {
  shootDays: number
  totalEighths: number
  avgEighthsPerDay: number
  castHoldDays: number
  castTravelDays: number
  locationMoves: number
  activeConflicts: number
  scheduledScenes: number
  boneyardScenes: number
}

export function scheduleMetrics(project: Project, scheduleId?: string): ScheduleMetrics {
  const targetId = scheduleId ?? project.activeScheduleId
  const schedule = project.schedules.find((item) => item.id === targetId)
  if (!schedule) {
    return {
      shootDays: 0,
      totalEighths: 0,
      avgEighthsPerDay: 0,
      castHoldDays: 0,
      castTravelDays: 0,
      locationMoves: 0,
      activeConflicts: 0,
      scheduledScenes: 0,
      boneyardScenes: 0,
    }
  }

  const days = shootDays(project, targetId)
  const totalEighths = days.reduce((sum, day) => sum + day.eighths, 0)
  const scheduledScenes = days.reduce((sum, day) => sum + day.scenes, 0)
  const boneyardScenes = schedule.strips.filter(
    (strip) => (strip.kind === 'scene' || strip.kind === 'manual') && strip.dayId === null,
  ).length
  const chart = doodChart(project, targetId)
  const totals = doodTotals(chart)
  const analysis = analyzeScheduleConflicts(project, targetId)

  return {
    shootDays: days.length,
    totalEighths,
    avgEighthsPerDay: days.length > 0 ? totalEighths / days.length : 0,
    castHoldDays: totals.holdDays,
    castTravelDays: totals.travelDays,
    locationMoves: analysis.locationMoves,
    activeConflicts: analysis.conflicts.length,
    scheduledScenes,
    boneyardScenes,
  }
}

export function formatAvgPages(avgEighths: number): string {
  if (avgEighths <= 0) return '0.0'
  return (avgEighths / 8).toFixed(1)
}
