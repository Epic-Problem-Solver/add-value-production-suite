import { fileSave } from 'browser-fs-access'
import { budgetCategoryLabels, budgetUnitLabels, calculateBudget } from '../budget/calc'
import { formatCsv } from '../files/csv'
import { reportFileName } from '../files/name'
import type { Project } from '../model/types'

const budgetHeader = [
  'Category',
  'Description',
  'Schedule Link',
  'Rate',
  'Quantity',
  'Unit',
  'Estimated',
  'Actual',
  'Variance',
  'Currency',
  'Notes',
]

export function budgetToCsv(project: Project, scheduleId?: string): string {
  const summary = calculateBudget(project, scheduleId)
  const rows: string[][] = [budgetHeader]

  for (const group of summary.categories) {
    for (const item of group.lines) {
      rows.push([
        budgetCategoryLabels[item.line.category],
        item.line.description,
        item.linkSummary,
        item.line.rate.toFixed(2),
        String(item.resolvedQuantity),
        budgetUnitLabels[item.line.unit],
        item.estimated.toFixed(2),
        item.actual.toFixed(2),
        item.variance.toFixed(2),
        summary.currency,
        item.line.notes,
      ])
    }
  }

  rows.push([
    'TOTAL',
    'Grand Total',
    '',
    '',
    '',
    '',
    summary.estimatedTotal.toFixed(2),
    summary.actualTotal.toFixed(2),
    summary.varianceTotal.toFixed(2),
    summary.currency,
    `Cast work: ${summary.impact.castWorkCost.toFixed(2)}; Cast hold: ${summary.impact.castHoldCost.toFixed(2)}; Location days: ${summary.impact.locationDaysCost.toFixed(2)}`,
  ])

  return formatCsv(rows)
}

export async function saveBudgetCsv(project: Project, scheduleId?: string): Promise<'saved' | 'aborted'> {
  try {
    const csv = budgetToCsv(project, scheduleId)
    await fileSave(new Blob([csv], { type: 'text/csv;charset=utf-8' }), {
      description: 'CSV',
      extensions: ['.csv'],
      mimeTypes: ['text/csv'],
      id: 'avps-budget-csv',
      fileName: reportFileName(project.title, 'budget', 'csv'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
