import { expect, test } from '@playwright/test'
import { copy } from '../../src/ui/copy'

const barn = ['INT. BARN - DAY', '', 'JON', 'Go.', '', 'MAYA (V.O.)', 'Wait.', '', "JON (CONT'D)", 'Now.'].join('\n')

test('an import numbers speaking characters and renumber keeps that order', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(barn),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown' })).toBeVisible()
  await page.getByRole('tab', { name: new RegExp(`^${copy.breakdownTabElements}`) }).click()
  await expect(page.getByRole('listitem').filter({ hasText: '1 JON' })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: '2 MAYA' })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'MAYA' })).toHaveCount(1)
  await page.getByRole('button', { name: copy.renumberCast }).click()
  await expect(page.getByRole('listitem').filter({ hasText: '1 JON' })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: '2 MAYA' })).toBeVisible()
})
