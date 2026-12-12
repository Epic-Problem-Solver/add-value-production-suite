import { openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

const script = ['INT. BARN - DAY', '', 'She waits.', '', 'EXT. ROAD - NIGHT', '', 'A car passes.', ''].join('\n')

test('a schedule can be renamed, duplicated, and switched', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await openSection(page, 'Stripboard')

  const schedule = page.getByRole('combobox', { name: copy.switchSchedule })
  const name = page.getByRole('textbox', { name: copy.scheduleName })
  const day = page.getByRole('button', { name: 'Move strip, Day 1', exact: true })
  await expect(schedule.locator('option:checked')).toHaveText('Schedule 1')
  await expect(name).toHaveValue('Schedule 1')
  await expect(page.getByRole('button', { name: copy.renameSchedule })).toBeDisabled()

  await name.fill('Alt')
  await page.getByRole('button', { name: copy.renameSchedule }).click()
  await expect(schedule.locator('option:checked')).toHaveText('Alt')
  await expect(name).toHaveValue('Alt')

  await page.getByRole('button', { name: copy.duplicateSchedule }).click()
  await expect(schedule.locator('option')).toHaveText(['Alt', 'Alt copy'])
  await expect(schedule.locator('option:checked')).toHaveText('Alt')

  await page.getByRole('button', { name: copy.addDayBreak }).click()
  await expect(day).toBeVisible()
  await expect(page.getByText(copy.noScenesDay)).toBeVisible()

  await schedule.selectOption({ label: 'Alt copy' })
  await expect(schedule.locator('option:checked')).toHaveText('Alt copy')
  await expect(name).toHaveValue('Alt copy')
  await expect(day).toHaveCount(0)
  await expect(page.locator('[data-paper="int-day"]')).toContainText('INT. BARN - DAY')
  await expect(page.locator('[data-paper="ext-night"]')).toContainText('EXT. ROAD - NIGHT')

  await schedule.selectOption({ label: 'Alt' })
  await expect(day).toBeVisible()

  await page.locator('h1').click()
  await page.keyboard.press('Control+z')
  await expect(schedule.locator('option:checked')).toHaveText('Alt copy')
  await expect(day).toHaveCount(0)

  await page.keyboard.press('Control+z')
  await expect(schedule.locator('option:checked')).toHaveText('Alt')
  await expect(day).toBeVisible()

  await page.keyboard.press('Control+z')
  await expect(day).toHaveCount(0)
  await expect(schedule.locator('option')).toHaveText(['Alt', 'Alt copy'])

  await page.keyboard.press('Control+z')
  await expect(schedule.locator('option')).toHaveText(['Alt'])

  await page.keyboard.press('Control+z')
  await expect(schedule.locator('option:checked')).toHaveText('Schedule 1')
  await expect(name).toHaveValue('Schedule 1')
  await axe(page)
})
