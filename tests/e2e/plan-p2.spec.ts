import { openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

const scriptText = [
  'INT. BARN - DAY',
  '',
  'MAYA',
  'We start at dawn.',
  '',
  'EXT. ROAD - DAY',
  '',
  'JON',
  'I will hold the gate.',
  '',
  'INT. BARN - NIGHT',
  '',
  'MAYA',
  'Last scene of the shoot.',
].join('\n')

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

test('Stage P2: Production Calendar, Prep Tasks, and Live Hold-Day Budget Link', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')

  // Import a 3-scene script with MAYA in Sc 1 & Sc 3 and JON in Sc 2.
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'p2-plan.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(scriptText),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown', level: 1 })).toBeVisible()

  // Add a shoot location ("Red Barn").
  await openSection(page, 'Locations')
  const addLocForm = page.getByRole('form', { name: copy.addLocation })
  await addLocForm.getByLabel(copy.locationName).fill('Red Barn')
  await addLocForm.getByRole('button', { name: copy.addLocation }).click()
  await expect(page.getByRole('article', { name: 'Red Barn' })).toBeVisible()

  // Go to Stripboard: assign cast & location, set start date, and schedule 3 days:
  // Day 1: Scene 1 (MAYA, Red Barn)
  // Day 2: Scene 2 (JON)
  // Day 3: Scene 3 (MAYA, Red Barn)
  // => MAYA has 2 work days & 1 hold day (Day 2), Red Barn has 2 location days.
  await openSection(page, 'Stripboard')
  await expect(page.getByRole('heading', { name: 'Stripboard', level: 1 })).toBeVisible()

  const castBulk = page.locator('.element-form', { has: page.getByRole('button', { name: copy.assignCast }) })
  const locBulk = page.locator('.element-form', { has: page.getByRole('button', { name: copy.assignLocation }) })

  // Assign MAYA & Red Barn to Scene 1 and Scene 3.
  await page.getByRole('checkbox', { name: 'INT. BARN - DAY' }).check()
  await page.getByRole('checkbox', { name: 'INT. BARN - NIGHT' }).check()
  await castBulk.getByRole('combobox', { name: copy.sortCast }).selectOption({ label: 'MAYA' })
  await page.getByRole('button', { name: copy.assignCast }).click()
  await locBulk.getByRole('combobox', { name: copy.shootLocation }).selectOption({ label: 'Red Barn' })
  await page.getByRole('button', { name: copy.assignLocation }).click()
  await page.getByRole('checkbox', { name: 'INT. BARN - DAY' }).uncheck()
  await page.getByRole('checkbox', { name: 'INT. BARN - NIGHT' }).uncheck()

  // Assign JON to Scene 2.
  await page.getByRole('checkbox', { name: 'EXT. ROAD - DAY' }).check()
  await castBulk.getByRole('combobox', { name: copy.sortCast }).selectOption({ label: 'JON' })
  await page.getByRole('button', { name: copy.assignCast }).click()
  await page.getByRole('checkbox', { name: 'EXT. ROAD - DAY' }).uncheck()

  // Set schedule start date so shoot days appear on Production Calendar.
  await page.getByLabel(copy.scheduleStartDate).fill('2026-12-01')

  // Build Day 1 -> Scene 1, Day 2 -> Scene 2, Day 3 -> Scene 3 via Split view.
  await page.getByRole('button', { name: copy.splitView }).click()
  await page.getByRole('button', { name: copy.addDayBreak }).click()
  await page.locator('li.strip', { hasText: 'INT. BARN - DAY' }).getByRole('button', { name: copy.moveToBoard }).click()

  await page.getByRole('button', { name: copy.addDayBreak }).click()
  await page.locator('li.strip', { hasText: 'EXT. ROAD - DAY' }).getByRole('button', { name: copy.moveToBoard }).click()

  await page.getByRole('button', { name: copy.addDayBreak }).click()
  await page.locator('li.strip', { hasText: 'INT. BARN - NIGHT' }).getByRole('button', { name: copy.moveToBoard }).click()

  const metricsBar = page.getByRole('region', { name: copy.metricsBarLabel })
  await expect(metricsBar.locator('[data-metric="shoot-days"]')).toHaveText('3')
  await expect(metricsBar.locator('[data-metric="hold-days"]')).toHaveText('1')

  // P2.1 — Navigate to Calendar
  await openSection(page, 'Calendar')
  await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible()
  await expect(page.getByTestId('calendar-month-label')).toHaveText('December 2026')

  // Month grid shows Day 1 on 2026-12-01 and navigates prev/next month.
  await expect(page.locator('[data-date="2026-12-01"]')).toContainText('Day 1')
  await page.getByRole('button', { name: copy.calendarNextMonth }).click()
  await expect(page.getByTestId('calendar-month-label')).toHaveText('January 2027')
  await page.getByRole('button', { name: copy.calendarPrevMonth }).click()
  await expect(page.getByTestId('calendar-month-label')).toHaveText('December 2026')

  // Add a custom Tech Scout milestone linked to Red Barn.
  await page.getByLabel(copy.calendarEventTitle).fill('Tech Scout Barn')
  await page.getByLabel(copy.calendarEventKind).selectOption('scout')
  await page.getByLabel(copy.calendarEventDate, { exact: true }).fill('2026-12-05')
  await page.getByLabel(copy.calendarEventLocation).selectOption({ label: 'Red Barn' })
  await page.getByLabel(copy.calendarEventNotes).fill('Bring sun seeker')
  await page.getByRole('button', { name: copy.calendarAddEventAction }).click()

  // Switch to Agenda view and verify milestone + shoot days appear.
  await page.getByRole('button', { name: copy.calendarViewAgenda }).click()
  const agenda = page.getByTestId('calendar-agenda-list')
  await expect(agenda).toContainText('Day 1')
  await expect(agenda).toContainText('Tech Scout Barn')
  await expect(agenda).toContainText('Red Barn')
  await expect(page.getByRole('button', { name: copy.calendarExportIcs })).toBeEnabled()
  await axe(page)

  // P2.2 — Switch to Prep tasks tab inside Calendar.
  await page.getByRole('tab', { name: /Prep tasks/ }).click()
  await expect(page.getByTestId('prep-tasks-summary')).toContainText('0 of 0 complete')

  await page.getByLabel(copy.prepTaskTitle).fill('Lock camera truck')
  await page.getByLabel(copy.prepTaskDepartment, { exact: true }).fill('Camera')
  await page.getByLabel(copy.prepTaskDueDate).fill('2026-11-29')
  await page.getByRole('button', { name: copy.prepTaskAddAction }).click()

  await page.getByLabel(copy.prepTaskTitle).fill('Pull barn lanterns')
  await page.getByLabel(copy.prepTaskDepartment, { exact: true }).fill('Art')
  await page.getByRole('button', { name: copy.prepTaskAddAction }).click()

  await expect(page.getByTestId('prep-tasks-summary')).toContainText('0 of 2 complete')

  // Toggle first task complete and test Department & Status filters.
  await page.getByRole('checkbox', { name: 'Mark Lock camera truck complete' }).check()
  await expect(page.getByTestId('prep-tasks-summary')).toContainText('1 of 2 complete')

  await page.getByLabel(copy.prepTaskFilterDepartment).selectOption('Camera')
  await expect(page.locator('.prep-task-row')).toHaveCount(1)
  await page.getByLabel(copy.prepTaskFilterStatus).selectOption('open')
  await expect(page.getByText(copy.prepTasksFilteredEmpty)).toBeVisible()
  await page.getByLabel(copy.prepTaskFilterDepartment).selectOption('')
  await page.getByLabel(copy.prepTaskFilterStatus).selectOption('all')
  await expect(page.locator('.prep-task-row')).toHaveCount(2)
  await axe(page)

  // P2.3 — Navigate to Budget and add schedule-linked lines (Cast hold days + Location days).
  await openSection(page, 'Budget')
  await expect(page.getByRole('heading', { name: 'Budget', level: 1 })).toBeVisible()

  // Add MAYA Cast hold-day line: rate $500 * 1 hold day = $500.00
  const addForm = page.locator('form.calendar-card')
  await addForm.getByLabel(copy.budgetCategoryLabel).selectOption('cast')
  await addForm.getByLabel(copy.budgetDescriptionLabel).fill('Maya Hold Rate')
  await addForm.getByLabel(copy.budgetLinkModeLabel).selectOption('cast-hold-days')
  await addForm.getByLabel(copy.budgetLinkTargetCast).selectOption({ label: '1 MAYA' })
  await expect(page.getByTestId('budget-add-auto-qty')).toContainText('Auto: 1 day')
  await addForm.getByLabel(copy.budgetRateLabel).fill('500')
  await addForm.getByRole('button', { name: copy.budgetAddLineAction }).click()

  // Add Red Barn location-day line: rate $1000 * 2 location days = $2,000.00
  await addForm.getByLabel(copy.budgetCategoryLabel).selectOption('locations')
  await addForm.getByLabel(copy.budgetDescriptionLabel).fill('Red Barn Location Fee')
  await addForm.getByLabel(copy.budgetLinkModeLabel).selectOption('location-days')
  await addForm.getByRole('combobox', { name: copy.budgetLinkTargetLocation, exact: true }).selectOption({ label: 'Red Barn' })
  await expect(page.getByTestId('budget-add-auto-qty')).toContainText('Auto: 2 days')
  await addForm.getByLabel(copy.budgetRateLabel).fill('1000')
  await addForm.getByLabel(copy.budgetActualLabel).fill('500')
  await addForm.getByRole('button', { name: copy.budgetAddLineAction }).click()

  // Verify live totals: Estimated $2,500.00, Actual $500.00, Variance $2,000.00, Hold-day cost $500.00
  await expect(page.getByTestId('budget-estimated-total')).toHaveText('$2,500.00')
  await expect(page.getByTestId('budget-actual-total')).toHaveText('$500.00')
  await expect(page.getByTestId('budget-variance-total')).toHaveText('$2,000.00')
  await expect(page.getByTestId('budget-hold-day-cost')).toHaveText('$500.00')
  await expect(page.getByRole('button', { name: copy.budgetExportCsv })).toBeEnabled()
  await expect(page.getByRole('button', { name: copy.budgetExportPdf })).toBeEnabled()
  await axe(page)

  // Move Scene 3 (MAYA at Red Barn) on Stripboard from Day 3 to Day 1 -> 0 hold days & 1 Red Barn day!
  await openSection(page, 'Stripboard')
  const sc3Handle = page.getByRole('button', { name: 'Move strip, scene 3', exact: true })
  await sc3Handle.dragTo(page.locator('li.strip', { hasText: 'INT. BARN - DAY' }), { steps: 12 })
  await expect(page.getByRole('region', { name: copy.metricsBarLabel }).locator('[data-metric="hold-days"]')).toHaveText('0')

  // Return to Budget: Hold-day cost MUST drop immediately to $0.00 and Estimated total to $1,000.00!
  await openSection(page, 'Budget')
  await expect(page.getByTestId('budget-hold-day-cost')).toHaveText('$0.00')
  await expect(page.getByTestId('budget-estimated-total')).toHaveText('$1,000.00')

  // Currency switch updates formatted totals
  await page.getByLabel(copy.budgetCurrencyLabel).selectOption('EUR')
  await expect(page.getByTestId('budget-estimated-total')).toContainText('1,000.00')

  // Check dark theme + 360px mobile zero horizontal overflow on both Budget and Calendar!
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 360, height: 800 })
  await axe(page)
  const budgetFits = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
  )
  expect(budgetFits).toBe(true)

  await openSection(page, 'Calendar')
  await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible()
  const calMonthFits = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
  )
  expect(calMonthFits).toBe(true)

  await page.getByRole('button', { name: copy.calendarViewAgenda }).click()
  const calAgendaFits = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
  )
  expect(calAgendaFits).toBe(true)

  await page.getByRole('tab', { name: /Prep tasks/ }).click()
  const tasksFits = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
  )
  expect(tasksFits).toBe(true)
  await axe(page)
})
