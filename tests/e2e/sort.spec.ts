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

test('sorting strips can be undone', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await openSection(page, 'Stripboard')
  await page.getByRole('combobox', { name: copy.sortStrips }).selectOption({ label: copy.sortIntExt })
  await page.getByRole('button', { name: copy.sortStrips }).click()
  await expect(page.getByText(copy.stripsSortedUndo)).toBeVisible()
  const items = page.getByRole('list', { name: 'Boneyard (2)' }).getByRole('listitem')
  await expect(items.nth(0)).toContainText('EXT. ROAD - NIGHT')
  await expect(items.nth(1)).toContainText('INT. BARN - DAY')
  await page.getByRole('button', { name: copy.undo }).click()
  await expect(items.nth(0)).toContainText('INT. BARN - DAY')
  await expect(items.nth(1)).toContainText('EXT. ROAD - NIGHT')
  await axe(page)
})
