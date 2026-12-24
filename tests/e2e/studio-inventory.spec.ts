import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

async function assertCleanA11y(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(bad, label).toEqual([])
}

test('Studio props and costume inventories support inline edits and item photos', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 })
  await page.goto('/')

  const studioNav = page.getByRole('navigation', { name: 'Studio tools' })
  await studioNav.getByRole('button', { name: 'Inventory' }).click()
  await expect(page.getByRole('heading', { name: 'Inventory' })).toBeVisible()
  await studioNav.getByRole('button', { name: 'Props' }).click()
  await expect(page.getByRole('heading', { name: 'Props Inventory' })).toBeVisible()
  await assertCleanA11y(page, 'studio props inventory empty')

  await page.getByRole('button', { name: '+ New Bin' }).click()
  const binName = page.locator('input[aria-label="Prop bin name"][value=""]')
  await expect(binName).toBeFocused()
  await binName.fill('Hero Props')
  await page.keyboard.press('Enter')
  await expect(page.locator('input[aria-label="Prop bin name"][value="Hero Props"]')).toBeVisible()

  await page.getByRole('button', { name: '+ Add item to Hero Props' }).click()
  const propName = page.locator('input[aria-label="Prop name"][value=""]')
  await expect(propName).toBeFocused()
  await propName.fill('Hero Lantern')
  await page.keyboard.press('Enter')
  await expect(page.locator('input[aria-label="Prop name"][value="Hero Lantern"]')).toBeVisible()

  const propRow = page.locator('.studio-gear-row').filter({ has: page.locator('input[aria-label="Prop name"][value="Hero Lantern"]') })
  await propRow.locator('input[type="file"]').setInputFiles({
    name: 'lantern.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  })
  await expect(propRow.locator('img.studio-item-photo-img')).toBeVisible()
  await assertCleanA11y(page, 'studio props inventory with photo')

  await studioNav.getByRole('button', { name: 'Costumes' }).click()
  await expect(page.getByRole('heading', { name: 'Costume Inventory' })).toBeVisible()
  await page.getByRole('button', { name: '+ Add Costume' }).click()
  const costumeName = page.locator('input[aria-label="Costume name"][value=""]')
  await expect(costumeName).toBeFocused()
  await costumeName.fill('Detective Overcoat')
  await page.keyboard.press('Enter')
  await expect(page.locator('input[aria-label="Costume name"][value="Detective Overcoat"]')).toBeVisible()

  const costumeRow = page
    .locator('.studio-gear-row')
    .filter({ has: page.locator('input[aria-label="Costume name"][value="Detective Overcoat"]') })
  await costumeRow.locator('input[type="file"]').setInputFiles({
    name: 'overcoat.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  })
  await expect(costumeRow.locator('img.studio-item-photo-img')).toBeVisible()
  await assertCleanA11y(page, 'studio costume inventory with photo')

  await page.getByRole('button', { name: 'Remove Detective Overcoat' }).click()
  await expect(page.locator('input[aria-label="Costume name"][value="Detective Overcoat"]')).toHaveCount(0)
  await page.locator('.studio-undo-toast').getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('input[aria-label="Costume name"][value="Detective Overcoat"]')).toBeVisible()

  await studioNav.getByRole('button', { name: 'Stop Motion' }).click()
  await expect(page.getByRole('heading', { name: 'Stop Motion Inventory' })).toBeVisible()
  await page.getByRole('button', { name: '+ New Case' }).click()
  const caseName = page.locator('input[aria-label="Stop motion case name"][value=""]')
  await expect(caseName).toBeFocused()
  await caseName.fill('Lead Puppet Case')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: '+ Add item to Lead Puppet Case' }).click()
  const stopMotionName = page.locator('input[aria-label="Stop motion item name"][value=""]')
  await expect(stopMotionName).toBeFocused()
  await stopMotionName.fill('Moss Mouth Kit')
  await page.keyboard.press('Enter')
  await page.locator('select[aria-label="Stop motion category"]').selectOption('mouth-preset')
  await expect(page.locator('input[aria-label="Stop motion item name"][value="Moss Mouth Kit"]')).toBeVisible()

  const stopMotionRow = page
    .locator('.studio-gear-row')
    .filter({ has: page.locator('input[aria-label="Stop motion item name"][value="Moss Mouth Kit"]') })
  await stopMotionRow.locator('input[type="file"]').setInputFiles({
    name: 'mouths.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  })
  await expect(stopMotionRow.locator('img.studio-item-photo-img')).toBeVisible()
  await assertCleanA11y(page, 'studio stop motion inventory with photo')
})
