import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

const script = ['INT. BARN - DAY', '', 'MAE', 'She waits.', '', 'EXT. ROAD - NIGHT', '', 'A car passes.', ''].join('\n')

test('an empty day shows zero and the board zooms', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.getByRole('button', { name: copy.newProject }).click()
  await page.getByRole('link', { name: copy.newProject }).click()
  await page.getByRole('link', { name: 'Stripboard' }).click()
  await page.getByRole('button', { name: copy.addDayBreak }).click()
  const day = page.locator('li', { has: page.getByRole('button', { name: 'Move strip, Day 1', exact: true }) })
  await expect(day).toContainText(copy.noScenesDay)
  await expect(day).toContainText('0')
  await expect(day).toContainText('0:00')
  const board = page.locator('[data-zoom]')
  await expect(board).toHaveAttribute('data-zoom', '1')
  await page.getByRole('button', { name: copy.zoomIn }).click()
  await expect(board).toHaveAttribute('data-zoom', '1.25')
  await page.keyboard.press('Control+=')
  await expect(board).toHaveAttribute('data-zoom', '1.5')
  await page.keyboard.press('Control+-')
  await expect(board).toHaveAttribute('data-zoom', '1.25')
  await axe(page)
})

test('a strip edits the scene, and selected strips share a location and cast', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await page.getByRole('link', { name: 'Stripboard' }).click()
  await page.locator('[data-paper="int-day"]').getByRole('button', { name: copy.editStrip }).click()
  const set = page.getByRole('textbox', { name: copy.setName })
  await expect(set).toHaveValue('BARN')
  await set.fill('Yard')
  await set.blur()
  await expect(set).toHaveValue('Yard')

  await page.getByRole('textbox', { name: copy.locationName }).fill('North road')
  await page.getByRole('button', { name: copy.addLocation }).click()
  await expect(page.locator('.scene-panel').locator('option:checked')).toHaveText('North road')

  await page.getByRole('checkbox', { name: 'EXT. ROAD - NIGHT' }).check()
  const bulk = page.locator('.element-form', { has: page.getByRole('button', { name: copy.assignLocation }) })
  await bulk.getByRole('combobox', { name: copy.shootLocation }).selectOption({ label: 'North road' })
  await page.getByRole('button', { name: copy.assignLocation }).click()
  await bulk.getByRole('combobox', { name: copy.sortCast }).selectOption({ label: 'MAE' })
  await page.getByRole('button', { name: copy.assignCast }).click()

  await page.locator('[data-paper="ext-night"]').getByRole('button', { name: copy.editStrip }).click()
  await expect(page.locator('.scene-panel').locator('option:checked')).toHaveText('North road')
  await expect(page.getByRole('checkbox', { name: 'MAE' })).toBeChecked()
  await axe(page)
})
