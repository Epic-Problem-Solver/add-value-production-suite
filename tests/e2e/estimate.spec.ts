import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

const script = [
  'INT. BARN - DAY',
  '',
  'She lifts the red umbrella.',
  '',
  'JON',
  'The umbrella stays in the dialogue.',
  '',
  'EXT. ROAD - DAY',
  '',
  'A car passes in the rain.',
].join('\n')

test('suggestions stay suggested until accept, and the estimate names its pace', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown', level: 1 })).toBeFocused()

  const estimate = page.getByRole('region', { name: copy.estimateWord })
  await expect(estimate).toContainText('Estimate:')
  await expect(estimate).toContainText('1 speaking role')
  await expect(estimate).toContainText('2 locations')
  await expect(estimate).toContainText('6 to 8 pages a day')

  const pace = estimate.getByRole('spinbutton', { name: copy.pagesPerDay, exact: true })
  await pace.fill('10')
  await pace.blur()
  await expect(estimate).toContainText('8 to 10 pages a day')

  await estimate.getByRole('button', { name: copy.readScript }).click()
  await expect(estimate).toContainText('Suggested by the script reader (1)')
  await expect(estimate.getByRole('button', { name: 'Accept Umbrella', exact: true })).toBeVisible()
  await page.getByRole('tab', { name: new RegExp(`^${copy.breakdownTabElements}`) }).click()
  await expect(page.getByRole('heading', { name: 'Suggested (3)' })).toBeVisible()
  await page.getByRole('tab', { name: new RegExp(`^${copy.breakdownTabScenes}`) }).click()

  await estimate.getByRole('button', { name: 'Accept Umbrella', exact: true }).click()
  await expect(estimate.getByRole('button', { name: 'Accept Umbrella', exact: true })).toHaveCount(0)
  await page.getByRole('tab', { name: new RegExp(`^${copy.breakdownTabElements}`) }).click()
  await expect(page.getByRole('heading', { name: 'Suggested (2)' })).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('heading', { name: 'Suggested (3)' })).toBeVisible()
  await page.getByRole('tab', { name: new RegExp(`^${copy.breakdownTabScenes}`) }).click()
  await expect(estimate.getByRole('button', { name: 'Accept Umbrella', exact: true })).toBeVisible()

  await estimate.getByRole('button', { name: 'Reject Umbrella', exact: true }).click()
  await expect(estimate.getByRole('button', { name: 'Accept Umbrella', exact: true })).toHaveCount(0)
  await page.getByRole('tab', { name: new RegExp(`^${copy.breakdownTabElements}`) }).click()
  await expect(page.getByRole('heading', { name: 'Suggested (2)' })).toBeVisible()
  await axe(page)
})
