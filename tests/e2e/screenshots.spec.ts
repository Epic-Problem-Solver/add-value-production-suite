import { expect, test } from '@playwright/test'

test('empty app screenshot', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Production Suite' })).toBeVisible()
  await page.screenshot({ path: 'test-results/empty-app.png', fullPage: true })
})
