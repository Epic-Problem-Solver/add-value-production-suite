import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { openSection } from './helpers/nav'

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

const script = [
  'INT. STUDIO - DAY',
  '',
  'ADA',
  'First scene on Day 1.',
  '',
  'INT. HALLWAY - DAY',
  '',
  'BEN',
  'Only Ben works Day 2.',
  '',
  'EXT. ROOFTOP - DAY',
  '',
  'ADA',
  'Ada returns on Day 3.',
].join('\n')

test('Day Out of Days actor tracker displays grid, shorthand codes, drop/pickup, rehearsal/travel, and passes axe', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'dood-tracker.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown' })).toBeVisible()

  // Set up a 3-day schedule on Stripboard so ADA works Day 1 & Day 3 (with Hold on Day 2) and BEN works Day 2 only (SWF)
  await openSection(page, 'Stripboard')
  const bulkCast = page.locator('.element-form', { has: page.getByRole('button', { name: copy.assignCast }) })
  await page.getByRole('checkbox', { name: 'INT. STUDIO - DAY' }).check()
  await page.getByRole('checkbox', { name: 'EXT. ROOFTOP - DAY' }).check()
  await bulkCast.getByRole('combobox', { name: copy.sortCast }).selectOption({ label: 'ADA' })
  await page.getByRole('button', { name: copy.assignCast }).click()
  await page.getByRole('checkbox', { name: 'INT. STUDIO - DAY' }).uncheck()
  await page.getByRole('checkbox', { name: 'EXT. ROOFTOP - DAY' }).uncheck()

  await page.getByRole('checkbox', { name: 'INT. HALLWAY - DAY' }).check()
  await bulkCast.getByRole('combobox', { name: copy.sortCast }).selectOption({ label: 'BEN' })
  await page.getByRole('button', { name: copy.assignCast }).click()
  await page.getByRole('checkbox', { name: 'INT. HALLWAY - DAY' }).uncheck()

  await page.getByLabel(copy.scheduleStartDate).fill('2026-09-10')
  await page.getByRole('button', { name: copy.splitView }).click()

  await page.getByRole('button', { name: copy.addDayBreak }).click()
  await page.locator('li.strip', { hasText: 'INT. STUDIO - DAY' }).getByRole('button', { name: copy.moveToBoard }).click()

  await page.getByRole('button', { name: copy.addDayBreak }).click()
  await page.locator('li.strip', { hasText: 'INT. HALLWAY - DAY' }).getByRole('button', { name: copy.moveToBoard }).click()

  await page.getByRole('button', { name: copy.addDayBreak }).click()
  await page.locator('li.strip', { hasText: 'EXT. ROOFTOP - DAY' }).getByRole('button', { name: copy.moveToBoard }).click()

  // Switch to embedded Day Out of Days view inside Stripboard
  await page.getByRole('button', { name: copy.stripViewDood }).click()
  const table = page.getByRole('table', { name: copy.doodTableCaption })
  await expect(table).toBeVisible()
  await expect(table).toContainText('ADA')
  await expect(table).toContainText('BEN')
  await expect(table.getByRole('button', { name: /ADA, Day 1/ })).toContainText('SW')
  await expect(table.getByRole('button', { name: /ADA, Day 2/ })).toContainText('H')
  await expect(table.getByRole('button', { name: /ADA, Day 3/ })).toContainText('WF')
  await expect(table.getByRole('button', { name: /BEN, Day 2/ })).toContainText('SWF')

  // All 10 shorthand code pills appear in the legend
  const legend = page.getByRole('region', { name: copy.doodLegendHeading })
  for (const code of ['SW', 'W', 'WF', 'SWF', 'H', 'I', 'T', 'R', 'WD', 'PW']) {
    await expect(legend).toContainText(code)
  }

  // Navigate to dedicated Plan -> Day Out of Days module
  await openSection(page, 'Day Out of Days')
  await expect(page.getByRole('heading', { name: 'Day Out of Days', level: 1 })).toBeVisible()
  await expect(table).toBeVisible()

  // Add a Rehearsal day (2026-09-09) and Travel day (2026-09-08) via the Travel/Rehearsal panel
  await page.locator('.dood-non-shoot-panel summary').click()
  await page.locator('.dood-non-shoot-form').getByLabel(copy.nonShootDate).fill('2026-09-09')
  await page.locator('.dood-non-shoot-form').getByLabel(copy.nonShootKind).selectOption('rehearsal')
  await page.locator('.dood-non-shoot-form').getByLabel(copy.nonShootLabel).fill('Table Read')
  await page.locator('.dood-non-shoot-form').getByRole('button', { name: copy.doodAddCalendarDay }).click()

  await page.locator('.dood-non-shoot-form').getByLabel(copy.nonShootDate).fill('2026-09-08')
  await page.locator('.dood-non-shoot-form').getByLabel(copy.nonShootKind).selectOption('travel')
  await page.locator('.dood-non-shoot-form').getByLabel(copy.nonShootLabel).fill('Fly In')
  await page.locator('.dood-non-shoot-form').getByRole('button', { name: copy.doodAddCalendarDay }).click()

  // Both Travel (T) and Rehearsal (R) columns appear with auto T and R codes for ADA
  await expect(table).toContainText('Fly In')
  await expect(table).toContainText('Table Read')
  await expect(table.getByRole('button', { name: /ADA, Fly In/ })).toContainText('T')
  await expect(table.getByRole('button', { name: /ADA, Table Read/ })).toContainText('R')
  await expect(page.locator('[data-dood-metric="travel"]')).toHaveText('1')
  await expect(page.locator('[data-dood-metric="rehearsal"]')).toHaveText('1')

  // Inspect ADA's Hold (H) cell on Day 2 and convert the gap to Work Drop (WD) -> Idle (I) -> Pickup Work (PW)
  const adaDay2 = table.getByRole('button', { name: /ADA, Day 2/ })
  await adaDay2.click()
  const editor = page.locator('.dood-cell-editor')
  await expect(editor).toBeVisible()
  await editor.getByRole('button', { name: copy.doodEditorDropGap }).click()

  await expect(table.getByRole('button', { name: /ADA, Day 1/ })).toContainText('WD')
  await expect(table.getByRole('button', { name: /ADA, Day 2/ })).toContainText('I')
  await expect(table.getByRole('button', { name: /ADA, Day 3/ })).toContainText('PW')
  await expect(page.locator('[data-dood-metric="hold"]')).toHaveText('0')
  await expect(page.locator('[data-dood-metric="idle"]')).toHaveText('1')

  // Use quick-paint brush to stamp Rehearsal (R) on BEN for Table Read
  await page.locator('.dood-brush-bar').getByRole('button', { name: /R\s*Rehearsal/ }).click()
  const benRehearsal = table.getByRole('button', { name: /BEN, Table Read/ })
  await benRehearsal.click()
  await expect(benRehearsal).toContainText('R')
  await expect(page.locator('[data-dood-metric="rehearsal"]')).toHaveText('2')

  // Accessibility check in dark and light themes
  await axe(page, 'DOOD desktop dark theme')
  await page.emulateMedia({ colorScheme: 'light' })
  await axe(page, 'DOOD desktop light theme')

  // Phone viewport has zero document horizontal overflow (table scrolls cleanly inside .dood-grid-wrap)
  await page.setViewportSize({ width: 390, height: 844 })
  const noOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
  )
  expect(noOverflow).toBe(true)

  // Reset overrides clears manual marks cleanly
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.getByRole('button', { name: /Reset overrides/ }).click()
  await expect(page.getByText(copy.doodResetOverridesDone)).toBeVisible()
  await expect(page.locator('[data-dood-metric="idle"]')).toHaveText('0')
  await expect(page.locator('[data-dood-metric="hold"]')).toHaveText('1')
})
