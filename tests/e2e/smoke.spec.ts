import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

test('empty app shows its name and has no serious axe violations', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await expect(page.getByText('Production Suite', { exact: true })).toBeVisible()
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
})
