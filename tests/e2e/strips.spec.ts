import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

const script = ['INT. BARN - DAY', '', 'She waits.', '', 'EXT. ROAD - NIGHT', '', 'A car passes.', ''].join('\n')

test('a schedule with no script can add a strip by hand', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.getByRole('button', { name: copy.newProject }).click()
  await page.getByRole('link', { name: copy.newProject }).click()
  await page.getByRole('link', { name: 'Stripboard' }).click()
  await expect(page.getByText(copy.stripsEmpty)).toBeVisible()
  await page.getByRole('textbox', { name: copy.stripTitle }).fill('Pickup')
  await page.getByRole('spinbutton', { name: copy.eighths }).fill('4')
  await page.getByRole('button', { name: copy.addStrip }).click()
  await expect(page.getByRole('option', { name: 'Pickup' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Boneyard (1)' })).toBeVisible()
  await expect(page.getByText(copy.stripsEmpty)).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(page.getByText(copy.stripsEmpty)).toBeVisible()
  await axe(page)
})

test('each scene gets a labelled strip', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await page.getByRole('link', { name: 'Stripboard' }).click()
  await expect(page.getByRole('option', { name: 'INT DAY' })).toContainText('INT. BARN - DAY')
  await expect(page.getByRole('option', { name: 'EXT NIGHT' })).toContainText('EXT. ROAD - NIGHT')
  await expect(page.locator('[data-paper="int-day"]')).toBeVisible()
  await expect(page.locator('[data-paper="ext-night"]')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Boneyard (2)' })).toBeVisible()
  await axe(page)
})
