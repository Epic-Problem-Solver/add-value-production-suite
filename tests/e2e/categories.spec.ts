import { createNewProject, openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

test('categories show their letters and an element can use two', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page)
  await openSection(page, 'Breakdown')
  await expect(page.getByRole('heading', { name: 'Breakdown' })).toBeVisible()
  await expect(page.getByText(copy.breakdownEmpty)).toBeVisible()

  await page.getByRole('tab', { name: new RegExp(`^${copy.breakdownTabCategories}`) }).click()
  await expect(page.locator('.chip[data-color="color-cat-cast"]')).toHaveText('C')
  await expect(page.locator('.chip[data-color="color-cat-props"]')).toHaveText('P')

  const letter = page.getByRole('textbox', { name: `${copy.categoryLetter}, Cast`, exact: true })
  await letter.fill('K')
  await letter.blur()
  await expect(page.locator('.chip[data-color="color-cat-cast"]')).toHaveText('K')

  await page.getByRole('textbox', { name: copy.categoryName, exact: true }).fill('Greenery')
  await page.getByRole('button', { name: copy.addCategory }).click()
  await expect(page.getByRole('button', { name: `${copy.removeCategory} Greenery` })).toBeVisible()
  await page.getByRole('button', { name: `${copy.removeCategory} Greenery` }).click()
  await expect(page.getByRole('button', { name: `${copy.removeCategory} Greenery` })).toHaveCount(0)

  await page.getByRole('tab', { name: new RegExp(`^${copy.breakdownTabElements}`) }).click()
  await page.getByRole('button', { name: copy.elementsNewElementToggle }).click()
  await page.getByRole('checkbox', { name: /Cast/ }).check()
  await page.getByRole('checkbox', { name: /Props/ }).check()
  await page.getByRole('textbox', { name: copy.elementName }).fill('Red umbrella')
  await page.getByRole('button', { name: copy.addElement }).click()
  const row = page.getByRole('listitem').filter({ hasText: 'Red umbrella' })
  await expect(row.locator('.chip')).toHaveText(['K', 'P'])
  await axe(page)
})
