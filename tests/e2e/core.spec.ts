import { openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

const script = [
  'Title: Night Harvest',
  '',
  'INT. BARN - DAY',
  '',
  'MAE lifts a red umbrella beside the pickup truck.',
  '',
  'MAE',
  'Roll camera.',
  '',
  'EXT. FIELD - NIGHT',
  '',
  'ELI checks the lantern as a dog barks.',
  '',
  'ELI',
  'All clear.',
].join('\n')

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

test('core pipeline, Elements route, Project settings, and keyboard shortcuts work end to end', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'night-harvest.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown', level: 1 })).toBeVisible()

  // Estimator batch "Read script" runs in one undoable step.
  await page.getByRole('button', { name: copy.readScript }).click()
  await expect(page.getByRole('button', { name: copy.acceptAllInScene })).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('button', { name: copy.acceptAllInScene })).toHaveCount(0)
  await page.keyboard.press('Control+y')
  await expect(page.getByRole('button', { name: copy.acceptAllInScene })).toBeVisible()
  await page.getByRole('button', { name: copy.acceptAllInScene }).click()
  await expect(page.getByRole('button', { name: copy.acceptAllInScene })).toHaveCount(0)

  // Elements nav route renders Categories / Elements manager cleanly instead of an empty screen.
  await openSection(page, 'Elements')
  await expect(page.getByRole('heading', { name: 'Elements', level: 1 })).toBeVisible()
  await page.locator('summary', { hasText: copy.categoriesHeading }).click()
  await expect(page.getByRole('heading', { name: copy.categoriesHeading })).toBeVisible()
  await axe(page, 'elements view')

  // Settings exposes Project settings (Paper size, Company, Day length, Time zone) and Shortcuts dialog.
  await openSection(page, 'Settings')
  await expect(page.getByRole('heading', { name: copy.projectSettingsHeading })).toBeVisible()
  await page.getByLabel(copy.paperSize).selectOption('a4')
  await expect(page.getByLabel(copy.paperSize)).toHaveValue('a4')
  await page.getByLabel(copy.productionCompany).fill('Add Value Studios')
  await page.getByLabel(copy.productionCompany).blur()
  await expect(page.getByLabel(copy.productionCompany)).toHaveValue('Add Value Studios')
  await axe(page, 'settings view')

  // Pressing '?' opens keyboard shortcuts dialog and Escape closes it.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('?')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: copy.shortcutsHeading })).toBeVisible()
  await axe(page, 'shortcuts dialog')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // Stripboard -> Day break -> move scene 1 onto Day 1 -> Call sheet auto-fill -> Sides ready.
  await openSection(page, 'Stripboard')
  await expect(page.getByRole('heading', { name: 'Stripboard', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: copy.addDayBreak }).click()
  const day = page.getByRole('button', { name: 'Move strip, Day 1', exact: true })
  await expect(day).toBeVisible()
  const handle = page.getByRole('button', { name: 'Move strip, scene 1', exact: true })
  await handle.focus()
  await page.keyboard.press('Space')
  await expect(handle).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('li', { has: day })).toHaveAttribute('data-over', 'true')
  await page.keyboard.press('Space')
  await expect(page.locator('.strip-live')).toContainText('Scene 1 moved to day 1')

  await openSection(page, 'Call sheets')
  await expect(page.getByRole('heading', { name: 'Call sheets', level: 1 })).toBeVisible()
  await page.getByLabel(copy.shootDay).selectOption({ index: 1 })
  await expect(page.getByRole('button', { name: copy.exportCallSheetPdf })).toBeEnabled()
  await page.getByRole('tab', { name: new RegExp(`^${copy.callSheetTabDayDetails}`) }).click()
  await expect(page.getByRole('heading', { name: copy.scenes })).toBeVisible()

  await openSection(page, 'Sides')
  await expect(page.getByRole('heading', { name: 'Sides', level: 1 })).toBeVisible()
  await page.getByLabel(copy.shootDay).selectOption({ index: 1 })
  await expect(page.getByRole('button', { name: copy.exportSidesPdf })).toBeEnabled()
})
