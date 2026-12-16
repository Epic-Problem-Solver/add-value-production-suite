import { openSection } from './helpers/nav'
import { expect, test } from '@playwright/test'
import { copy } from '../../src/ui/copy'

const script = `INT. BARN - DAY #12#

She waits.
`

test('a locked insert after 12 is 12A and an omitted scene can be restored', async ({ page }) => {
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'INT. BARN - DAY' })).toBeVisible()
  await openSection(page, 'Script')
  await page.getByRole('button', { name: copy.scriptSettings }).click()
  await page.getByRole('button', { name: copy.lockScript }).click()
  await expect(page.getByRole('button', { name: copy.unlockScript })).toBeVisible()
  await openSection(page, 'Breakdown')
  await expect(page.getByText(copy.scriptLocked)).toBeVisible()
  await page.getByRole('button', { name: `${copy.breakdownSceneActions}, 12` }).click()
  await page.getByRole('button', { name: copy.insertScene }).click()
  await page.getByRole('button', { name: `${copy.breakdownSceneActions}, 12A` }).click()
  await expect(page.getByRole('textbox', { name: copy.sceneNumber })).toHaveValue('12A')
  await page.getByRole('button', { name: `${copy.breakdownSceneActions}, 12`, exact: true }).click()
  await page.getByRole('button', { name: copy.omitScene }).click()
  await expect(page.getByText(copy.omitted)).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'INT. BARN - DAY' })).toHaveCount(0)
  await page.getByRole('button', { name: `${copy.breakdownSceneActions}, 12`, exact: true }).click()
  await page.getByRole('button', { name: copy.restoreScene }).click()
  await expect(page.getByText(copy.omitted)).toHaveCount(0)
  await expect(page.getByRole('listitem').filter({ hasText: 'INT. BARN - DAY' })).toBeVisible()
  await page.getByRole('button', { name: `${copy.breakdownSceneActions}, 12A` }).click()
  await expect(page.getByRole('textbox', { name: copy.sceneNumber })).toHaveValue('12A')
})
