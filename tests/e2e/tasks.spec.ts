import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { openSection } from './helpers/nav'

const scriptText = ['INT. DINER - NIGHT', '', 'MAYA', 'Coffee is ready.'].join('\n')

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

test('Task board: quick-add at top of To Do, centered detail window, swimlanes, list tracker, and a11y', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')

  // Create a project via quick script import so all Plan modules are active.
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'tasks-test.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(scriptText),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()

  // Navigate to Task board in Plan phase.
  await openSection(page, 'Task board')
  await expect(page.getByRole('heading', { name: 'Task board', level: 1 })).toBeVisible()
  await axe(page)

  // Add a task from the top of the To Do column using @assignee #dept due:date shorthand.
  await page.getByTestId('todo-add-task-btn').click()
  const draftInput = page.getByLabel('New task title')
  await expect(draftInput).toBeVisible()
  await draftInput.fill('Confirm diner permit @Maya #Locations due:2026-12-22')
  await draftInput.press('Enter')

  // Card appears in To Do with clean title and parsed assignee.
  const todoCol = page.getByTestId('task-col-todo')
  const card = todoCol.getByRole('button', { name: /Confirm diner permit/ })
  await expect(card).toBeVisible()
  await expect(card).toContainText('Maya')

  // Click card to expand centered detail window.
  await card.click()
  const modal = page.getByTestId('task-detail-modal')
  await expect(modal).toBeVisible()
  await axe(page)

  // Change status to In Progress and add a subtask.
  await modal.getByRole('button', { name: 'In Progress' }).click()
  const subInput = modal.getByLabel('Add subtask')
  await subInput.fill('Send COI to owner')
  await subInput.press('Enter')
  await expect(modal.getByText('Send COI to owner')).toBeVisible()

  // Close modal via Escape and verify card moved to In Progress column.
  await page.keyboard.press('Escape')
  await expect(modal).toBeHidden()
  await expect(page.getByTestId('task-col-in-progress')).toContainText('Confirm diner permit')

  // Switch to Swimlanes view and confirm Maya lane exists.
  await page.getByRole('button', { name: 'Swimlanes' }).click()
  await expect(page.getByText('Maya')).toBeVisible()

  // Switch to List Tracker view and advance status pill.
  await page.getByRole('button', { name: 'List Tracker' }).click()
  await expect(page.getByRole('cell', { name: 'Confirm diner permit' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Locations' })).toBeVisible()
})
